import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { WebSocketServer } from "ws";
import { readFeed } from "../src/feed.ts";
import { Labeler } from "../src/labeler.ts";
import { Rules } from "../src/rules.ts";
import { Store } from "../src/store.ts";

const NAME = "network.bsky.jetstream.subscribeEvents";
const DID = "did:plc:abcdefghijklmnopqrstuvwx";
const ARTICLE = "https://nytimes.com/2026/12/25/opinion/a.html";

const event = (seq: number, operation: "create" | "delete", rkey: string) =>
  JSON.stringify({
    $type: "message",
    payload: {
      $type: `${NAME}#commit`, did: DID, seq, time: "2026-12-26T12:00:00.000Z",
      operation, collection: "app.bsky.feed.post", rkey, rev: "3labcdefghi2a",
      ...(operation === "create" && {
        cid: "bafyreidfayvfuwqa7qlnopdjiqrxzs6blmoeu4rujcjtnci5beludirz2a",
        record: { $type: "app.bsky.feed.post", text: "", embed: { external: { uri: ARTICLE, title: "" } } },
      }),
    },
  });

/** A local stand-in for Jetstream that refuses position 1 as too old. */
async function startServer(events: string[]) {
  const requests: URL[] = [];
  const http = createServer();
  const sockets = new WebSocketServer({ noServer: true });
  http.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url!, "http://localhost");
    requests.push(url);
    if (url.searchParams.get("cursor") === "1") return socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    sockets.handleUpgrade(request, socket, head, (ws) => events.forEach((e) => ws.send(e)));
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const close = () => {
    sockets.clients.forEach((c) => c.terminate());
    http.close();
  };
  return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, requests, close };
}

async function readUntil(url: string, store: Store, seq: number): Promise<void> {
  const stop = new AbortController();
  const key = `cursor:${new URL(url).host}`;
  const timer = setInterval(() => store.getState(key) === String(seq) && stop.abort(), 5);
  const timeout = setTimeout(() => stop.abort(), 5000);
  try {
    await readFeed(url, store, new Labeler(Rules.load(), store), stop.signal, () => {});
  } finally {
    clearInterval(timer);
    clearTimeout(timeout);
  }
  assert.equal(store.getState(key), String(seq));
}

const posts = (store: Store) => store.db.prepare("SELECT post_uri FROM findings").all().map((r) => r.post_uri);

test("the feed records new posts, forgets deleted ones, and resumes without repeats", async () => {
  const server = await startServer([event(5, "create", "one"), event(6, "create", "two"), event(7, "delete", "one")]);
  const store = new Store(":memory:");
  try {
    await readUntil(server.url, store, 7);
    assert.deepEqual(posts(store), [`at://${DID}/app.bsky.feed.post/two`]);

    store.setState(`cursor:${new URL(server.url).host}`, "6");
    await readUntil(server.url, store, 7);
    assert.deepEqual(server.requests.map((r) => r.searchParams.get("cursor")), [null, "6"]);
    assert.equal(server.requests[0]!.pathname, `/xrpc/${NAME}`);
    assert.deepEqual(server.requests[0]!.searchParams.getAll("collections"), ["app.bsky.feed.post"]);
    store.commit();
    assert.equal(store.db.prepare("SELECT n FROM counts WHERE name = 'posts'").get()!.n, 2);
  } finally {
    server.close();
  }
});

test("a saved position the server refuses is dropped, and reading starts from now", async () => {
  const server = await startServer([event(9, "create", "nine")]);
  const store = new Store(":memory:");
  try {
    store.setState(`cursor:${new URL(server.url).host}`, "1");
    await readUntil(server.url, store, 9);
    assert.deepEqual(server.requests.map((r) => r.searchParams.get("cursor")), ["1", null]);
  } finally {
    server.close();
  }
});
