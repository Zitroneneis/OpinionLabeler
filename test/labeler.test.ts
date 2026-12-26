import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Labeler } from "../src/labeler.ts";
import { Rules } from "../src/rules.ts";
import { followShortLink, ShortLinkWorker } from "../src/shortlinks.ts";
import { Store } from "../src/store.ts";

const rules = Rules.load();
const NOW = "2026-12-26T12:00:00Z";
const ARTICLE = "https://nytimes.com/2026/12/25/opinion/a.html";
const SHORT = "https://nyti.ms/abc";
const card = (uri: string, title = "") => ({ embed: { external: { uri, title } } });

function setup(follow: (url: URL) => Promise<string | null> = async () => null) {
  const store = new Store(":memory:");
  const labeler = new Labeler(rules, store);
  const findings = () => store.db.prepare("SELECT post_uri, url, decision FROM findings").all().map((r) => ({ ...r }));
  return { store, labeler, findings, worker: new ShortLinkWorker(store, labeler, follow) };
}

/** A stand-in for fetch that answers from a list of redirects. */
const redirects = (map: Record<string, string | number>) => {
  const asked: string[] = [];
  const impl = (async (url: URL) => {
    asked.push(url.href);
    const answer = map[url.href] ?? 404;
    return typeof answer === "number"
      ? new Response(null, { status: answer })
      : new Response(null, { status: 301, headers: { location: answer } });
  }) as unknown as typeof fetch;
  return { impl, asked };
};

test("an opinion link is recorded, and forgotten when the post is deleted", () => {
  const { labeler, findings } = setup();
  labeler.handlePost("at://a/p/1", card(ARTICLE), NOW);
  labeler.handlePost("at://a/p/2", card("https://nytimes.com/2026/12/25/us/a.html"), NOW);
  assert.deepEqual(findings(), [{ post_uri: "at://a/p/1", url: ARTICLE, decision: "opinion" }]);
  labeler.handleDelete("at://a/p/1");
  assert.deepEqual(findings(), []);
});

test("a short link is followed once and remembered", async () => {
  let lookups = 0;
  const { labeler, findings, worker, store } = setup(async () => (lookups++, ARTICLE));
  labeler.handlePost("at://a/p/1", card(SHORT), NOW);
  labeler.handlePost("at://a/p/2", card(SHORT), NOW);
  await worker.run();
  labeler.handlePost("at://a/p/3", card(SHORT), NOW);
  assert.equal(lookups, 1);
  assert.equal(findings().length, 3);
  assert.equal(store.pendingCount(), 0);
});

test("a post deleted during its short link lookup is not recorded", async () => {
  const { labeler, findings, worker } = setup(async () => {
    labeler.handleDelete("at://a/p/1");
    return ARTICLE;
  });
  labeler.handlePost("at://a/p/1", card(SHORT), NOW);
  await worker.run();
  assert.deepEqual(findings(), []);
});

test("a failed lookup waits before the next try, even if the link is posted again", async () => {
  let lookups = 0;
  const { labeler, worker, store } = setup(async () => {
    lookups++;
    throw new Error("busy");
  });
  labeler.handlePost("at://a/p/1", card(SHORT), NOW);
  await worker.run();
  labeler.handlePost("at://a/p/2", card(SHORT), NOW);
  await worker.run();
  assert.equal(lookups, 1);
  assert.equal(store.pendingCount(), 2);
});

test("short links are followed through shorteners, but the article is never fetched", async () => {
  const { impl, asked } = redirects({ "https://trib.al/x": SHORT, [SHORT]: `${ARTICLE}?smid=bs` });
  assert.equal(await followShortLink(new URL("https://trib.al/x"), rules, "test", impl), ARTICLE);
  assert.deepEqual(asked, ["https://trib.al/x", SHORT]);
});

test("dead and looping short links end, and server trouble is retried", async () => {
  const { impl } = redirects({ [SHORT]: SHORT, "https://bit.ly/busy": 503 });
  assert.equal(await followShortLink(new URL("https://bit.ly/gone"), rules, "test", impl), null);
  assert.equal(await followShortLink(new URL(SHORT), rules, "test", impl), null);
  await assert.rejects(followShortLink(new URL("https://bit.ly/busy"), rules, "test", impl), /503/);
});

test("after a crash, results and feed position go back to the same moment", () => {
  const dir = mkdtempSync(join(tmpdir(), "labeler-"));
  try {
    const path = join(dir, "labeler.db");
    const store = new Store(path);
    const labeler = new Labeler(rules, store);
    labeler.handlePost("at://a/p/1", card(ARTICLE), NOW);
    store.setState("cursor", "1");
    store.commit();
    labeler.handlePost("at://a/p/2", card(ARTICLE), NOW);
    store.setState("cursor", "2");
    store.db.close(); // Closed without a commit, as a crash would.

    const again = new Store(path);
    assert.equal(again.getState("cursor"), "1");
    assert.equal(again.db.prepare("SELECT count(*) AS n FROM findings").get()!.n, 1);
    assert.equal(again.db.prepare("SELECT n FROM counts WHERE name = 'posts'").get()!.n, 1);
    again.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});
