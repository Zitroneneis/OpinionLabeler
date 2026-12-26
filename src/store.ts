import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { Decision, Result } from "./rules.ts";

export type Pending = { post_uri: string; url: string; title: string; seen_at: string; attempts: number };
export type Finding = {
  post_uri: string;
  url: string;
  outlet: string;
  decision: Decision;
  reason: string;
  title: string;
  seen_at: string;
};

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS counts (
    day TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, name)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS findings (
    post_uri TEXT NOT NULL, url TEXT NOT NULL, outlet TEXT NOT NULL, decision TEXT NOT NULL,
    reason TEXT NOT NULL, title TEXT NOT NULL, seen_at TEXT NOT NULL, PRIMARY KEY (post_uri, url)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS pending (
    post_uri TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, seen_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (post_uri, url)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS pending_url ON pending (url);
  CREATE TABLE IF NOT EXISTS short_links (
    url TEXT PRIMARY KEY, target TEXT, resolved_at INTEGER NOT NULL
  ) WITHOUT ROWID;
`;

/**
 * Everything the app remembers. Writes collect in one open transaction, and
 * commit() saves them together with the feed position. After a crash the feed
 * therefore resumes exactly where the saved results end, so nothing is lost
 * and nothing is counted twice.
 */
export class Store {
  readonly db: DatabaseSync;
  readonly #statements = new Map<string, StatementSync>();
  #counts = new Map<string, number>();

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
    this.db.exec(SCHEMA);
    this.db.exec("BEGIN");
  }

  #sql(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (!statement) this.#statements.set(sql, (statement = this.db.prepare(sql)));
    return statement;
  }

  commit(): void {
    for (const [key, n] of this.#counts) {
      const [day, name] = key.split(" ", 2) as [string, string];
      this.#sql(
        "INSERT INTO counts VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET n = n + excluded.n",
      ).run(day, name, n);
    }
    this.#counts.clear();
    this.db.exec("COMMIT; BEGIN");
  }

  close(): void {
    this.commit();
    this.db.exec("COMMIT");
    this.db.close();
  }

  /** @param at ISO time; its date is the day counted. @param name must not contain a space. */
  count(at: string, name: string): void {
    const key = `${at.slice(0, 10)} ${name}`;
    this.#counts.set(key, (this.#counts.get(key) ?? 0) + 1);
  }

  getState(key: string): string | undefined {
    return this.#sql("SELECT value FROM state WHERE key = ?").get(key)?.value as string | undefined;
  }

  setState(key: string, value: string | null): void {
    if (value === null) this.#sql("DELETE FROM state WHERE key = ?").run(key);
    else this.#sql("INSERT OR REPLACE INTO state VALUES (?, ?)").run(key, value);
  }

  addFinding(postUri: string, url: string, title: string, seenAt: string, result: Result): void {
    this.#sql("INSERT OR IGNORE INTO findings VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      postUri, url, result.outlet, result.decision, result.reason, title, seenAt,
    );
  }

  /** Forget a post its author deleted. */
  removePost(postUri: string): void {
    this.#sql("DELETE FROM findings WHERE post_uri = ?").run(postUri);
    this.#sql("DELETE FROM pending WHERE post_uri = ?").run(postUri);
  }

  addPending(postUri: string, url: string, title: string, seenAt: string): void {
    this.#sql("INSERT OR IGNORE INTO pending (post_uri, url, title, seen_at) VALUES (?, ?, ?, ?)").run(
      postUri, url, title, seenAt,
    );
  }

  pendingCount(): number {
    return this.#sql("SELECT count(*) AS n FROM pending").get()!.n as number;
  }

  /** Short links ready to be looked up, each once however many posts share it. */
  duePending(now: number, limit: number): { url: string; attempts: number }[] {
    return this.#sql(
      "SELECT url, max(attempts) AS attempts FROM pending GROUP BY url HAVING max(next_at) <= ? ORDER BY min(seen_at) LIMIT ?",
    ).all(now, limit) as { url: string; attempts: number }[];
  }

  takePending(url: string): Pending[] {
    return this.#sql(
      "DELETE FROM pending WHERE url = ? RETURNING post_uri, url, title, seen_at, attempts",
    ).all(url) as Pending[];
  }

  retryPending(url: string, attempts: number, nextAt: number): void {
    this.#sql("UPDATE pending SET attempts = ?, next_at = ? WHERE url = ?").run(attempts, nextAt, url);
  }

  /** undefined: never looked up. null: looked up, and it leads nowhere. */
  shortLinkTarget(url: string): string | null | undefined {
    return this.#sql("SELECT target FROM short_links WHERE url = ?").get(url)?.target as
      | string
      | null
      | undefined;
  }

  saveShortLink(url: string, target: string | null, now: number): void {
    this.#sql("INSERT OR REPLACE INTO short_links VALUES (?, ?, ?)").run(url, target, now);
  }

  pruneShortLinks(before: number): void {
    this.#sql("DELETE FROM short_links WHERE resolved_at < ?").run(before);
  }
}
