import { Jetstream, websocketTransport } from "@bsky/jetstream";
import type { Labeler } from "./labeler.ts";
import type { Store } from "./store.ts";

const POSTS = "app.bsky.feed.post";

/** The server refuses a saved position that has aged out of its history. */
function isRefusal(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ("status" in e && e.status === 400) return true;
  }
  return false;
}

/** Read new and deleted posts until the signal aborts. Throws if the feed fails for good. */
export async function readFeed(
  service: string,
  store: Store,
  labeler: Labeler,
  signal: AbortSignal,
  log: (message: string) => void,
): Promise<void> {
  // Positions from one server mean nothing to another.
  const cursorKey = `cursor:${new URL(service).host}`;
  const saved = store.getState(cursorKey);
  log(saved ? `resuming ${service} after ${saved}` : `starting ${service} from now`);

  try {
    const events = new Jetstream(service).live({
      collections: [POSTS],
      kinds: ["commit"],
      raw: true,
      signal,
      cursor: { load: async () => (saved ? Number(saved) : undefined), save: async () => {} },
      onError: (error) => log(`feed error: ${error.message}`),
      onInfo: (info) => log(`feed notice: ${info.name} ${info.message ?? ""}`),
      liveTransport: websocketTransport({
        onReconnect: (error, { attempt }) => log(`feed reconnecting (attempt ${attempt}): ${error}`),
      }),
    });
    for await (const event of events) {
      if (event.kind === "commit" && event.commit.collection === POSTS) {
        const uri = `at://${event.did}/${POSTS}/${event.commit.rkey}`;
        if (event.commit.operation === "create") labeler.handlePost(uri, event.commit.record, event.time);
        else if (event.commit.operation === "delete") labeler.handleDelete(uri);
      }
      store.setState(cursorKey, String(event.seq));
      store.setState("last_event_at", event.time);
    }
  } catch (error) {
    if (signal.aborted) return;
    if (!saved || !isRefusal(error)) throw error;
    log(`position ${saved} was refused, probably as too old. Posts since then are skipped.`);
    store.setState(cursorKey, null);
    store.commit();
    return readFeed(service, store, labeler, signal, log);
  }
}
