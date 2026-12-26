import { cleanUrl, extractLinks } from "./links.ts";
import type { Rules } from "./rules.ts";
import type { Store } from "./store.ts";

/** Stops a flood of short links from filling the disk or the queue. */
const MAX_PENDING = 10_000;

/**
 * Records what would be labeled, and why. This version is test mode only:
 * nothing here can publish a label.
 */
export class Labeler {
  readonly #rules: Rules;
  readonly #store: Store;

  constructor(rules: Rules, store: Store) {
    this.#rules = rules;
    this.#store = store;
  }

  handlePost(postUri: string, record: unknown, seenAt: string): void {
    this.#store.count(seenAt, "posts");
    for (const { url, title } of extractLinks(record)) {
      if (this.record(postUri, url, title, seenAt) || !this.#rules.isShortLink(url)) continue;

      const target = this.#store.shortLinkTarget(url.href);
      if (target !== undefined) {
        this.recordTarget(postUri, target, title, seenAt);
      } else if (this.#store.pendingCount() < MAX_PENDING) {
        this.#store.addPending(postUri, url.href, title, seenAt);
      } else {
        this.#store.count(seenAt, "short-links-dropped");
      }
    }
  }

  handleDelete(postUri: string): void {
    this.#store.removePost(postUri);
  }

  /** Record where a short link led. */
  recordTarget(postUri: string, target: string | null, title: string, seenAt: string): void {
    this.#store.count(seenAt, target === null ? "short-links-dead" : "short-links-followed");
    const url = target === null ? null : cleanUrl(target);
    if (url) this.record(postUri, url, title, seenAt);
  }

  /** @returns whether the link was recognized as a covered outlet's. */
  record(postUri: string, url: URL, title: string, seenAt: string): boolean {
    const result = this.#rules.classify(url, title);
    if (!result) return false;
    this.#store.count(seenAt, `links:${result.outlet}`);
    if (result.decision) this.#store.addFinding(postUri, url.href, title, seenAt, result);
    return true;
  }
}
