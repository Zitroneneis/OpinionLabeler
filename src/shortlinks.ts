import { cleanUrl } from "./links.ts";
import type { Labeler } from "./labeler.ts";
import type { Rules } from "./rules.ts";
import type { Store } from "./store.ts";

const MAX_HOPS = 5;
const TIMEOUT_MS = 10_000;
const BATCH = 4;
const RETRY_AFTER_MS = [60_000, 10 * 60_000, 60 * 60_000];

/**
 * Follow a short link to the article's address. Only the shortening services
 * in the rules file are ever contacted, never the page a link leads to.
 * @returns null if the link is dead. Throws if it is worth trying again.
 */
export async function followShortLink(
  start: URL,
  rules: Rules,
  userAgent: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  let url = start;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const response = await fetchImpl(url, {
      redirect: "manual",
      headers: { "user-agent": userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel();
    const { status } = response;
    const location = response.headers.get("location");
    if (status >= 300 && status < 400 && location) {
      const next = cleanUrl(location, url);
      if (!next) return null;
      if (!rules.isShortLink(next)) return next.href;
      url = next;
    } else if (status === 200 || status === 404 || status === 410) {
      return null;
    } else {
      throw new Error(`${url.hostname} answered ${status}`);
    }
  }
  return null;
}

/** Works through the waiting short links, a few at a time. */
export class ShortLinkWorker {
  readonly #store: Store;
  readonly #labeler: Labeler;
  readonly #follow: (url: URL) => Promise<string | null>;
  #running = false;

  constructor(store: Store, labeler: Labeler, follow: (url: URL) => Promise<string | null>) {
    this.#store = store;
    this.#labeler = labeler;
    this.#follow = follow;
  }

  /** Look up everything that is due. Does nothing if already working. */
  async run(signal?: AbortSignal): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      while (!signal?.aborted) {
        const due = this.#store.duePending(Date.now(), BATCH);
        if (due.length === 0) break;
        await Promise.all(due.map((d) => this.#lookUp(d.url, d.attempts, signal)));
      }
    } finally {
      this.#running = false;
    }
  }

  async #lookUp(url: string, attempts: number, signal?: AbortSignal): Promise<void> {
    let target: string | null;
    try {
      target = await this.#follow(new URL(url));
    } catch {
      if (signal?.aborted) return;
      const wait = RETRY_AFTER_MS[attempts];
      if (wait !== undefined) {
        this.#store.retryPending(url, attempts + 1, Date.now() + wait);
      } else {
        for (const p of this.#store.takePending(url)) this.#store.count(p.seen_at, "short-links-failed");
      }
      return;
    }
    if (signal?.aborted) return;
    this.#store.saveShortLink(url, target, Date.now());
    // Posts deleted during the lookup are no longer waiting, so they are skipped.
    for (const p of this.#store.takePending(url)) {
      this.#labeler.recordTarget(p.post_uri, target, p.title, p.seen_at);
    }
  }
}
