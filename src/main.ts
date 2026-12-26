import { config } from "./config.ts";
import { readFeed } from "./feed.ts";
import { Labeler } from "./labeler.ts";
import { Rules } from "./rules.ts";
import { followShortLink, ShortLinkWorker } from "./shortlinks.ts";
import { Store } from "./store.ts";

const HOUR = 60 * 60_000;
const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`);

const rules = Rules.load();
const store = new Store(config.databasePath);
const labeler = new Labeler(rules, store);
const worker = new ShortLinkWorker(store, labeler, (url) => followShortLink(url, rules, config.userAgent));

const stop = new AbortController();
for (const name of ["SIGINT", "SIGTERM"] as const) process.once(name, () => stop.abort());

// A failed write must stop the app rather than let it run without saving.
// The service manager restarts it from the last saved position.
let failure: unknown;
const guard = (task: () => void | Promise<void>) => async () => {
  try {
    if (!stop.signal.aborted) await task();
  } catch (error) {
    failure ??= error;
    stop.abort();
  }
};
const timers = [
  setInterval(guard(() => store.commit()), 1000),
  setInterval(guard(() => worker.run(stop.signal)), 1000),
  setInterval(guard(() => store.pruneShortLinks(Date.now() - 30 * 24 * HOUR)), HOUR),
  setInterval(
    guard(() => {
      const last = store.getState("last_event_at");
      const behind = last ? `${Math.round((Date.now() - Date.parse(last)) / 1000)} s behind` : "no events yet";
      const memory = Math.round(process.memoryUsage.rss() / 1024 / 1024);
      log(`${behind}, ${store.pendingCount()} short links waiting, ${memory} MB memory`);
    }),
    5 * 60_000,
  ),
];

log("test mode: recording what would be labeled, publishing nothing");
try {
  await readFeed(config.jetstreamUrl, store, labeler, stop.signal, log);
} catch (error) {
  failure ??= error;
}
stop.abort();
timers.forEach(clearInterval);
if (failure) console.error(failure);
store.close();
log("stopped");
process.exit(failure ? 1 : 0);
