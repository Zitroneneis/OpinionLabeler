import { DatabaseSync } from "node:sqlite";
import { config } from "./config.ts";
import { toCsv } from "./csv.ts";
import type { Finding } from "./store.ts";

// Usage: npm run -s sample -- [decision] [how many] > review.csv
const [decision = "opinion", size = "200"] = process.argv.slice(2);
if (!["opinion", "analysis", "unclear", "near_miss"].includes(decision) || !/^\d+$/.test(size)) {
  console.error("Usage: npm run -s sample -- [opinion|analysis|unclear|near_miss] [how many]");
  process.exit(1);
}

const db = new DatabaseSync(config.databasePath, { readOnly: true });
// One row per article, so a widely shared piece does not fill the sample.
const rows = db
  .prepare("SELECT *, min(seen_at) FROM findings WHERE decision = ? GROUP BY url ORDER BY random() LIMIT ?")
  .all(decision, Number(size)) as unknown as Finding[];

const postLink = (uri: string) => {
  const [did, , rkey] = uri.slice("at://".length).split("/");
  return `https://bsky.app/profile/${did}/post/${rkey}`;
};
process.stdout.write(
  toCsv([
    ["correct?", "outlet", "headline", "article", "post", "reason"],
    ...rows.map((r) => ["", r.outlet, r.title, r.url, postLink(r.post_uri), r.reason]),
  ]),
);
