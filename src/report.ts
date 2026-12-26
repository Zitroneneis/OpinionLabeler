import { DatabaseSync } from "node:sqlite";
import { config } from "./config.ts";

const db = new DatabaseSync(config.databasePath, { readOnly: true });
const counts = new Map(
  db.prepare("SELECT name, sum(n) AS n FROM counts GROUP BY name").all().map((r) => [r.name as string, r.n as number]),
);
const span = db.prepare("SELECT min(day) AS first, max(day) AS last FROM counts").get()!;
const last = db.prepare("SELECT value FROM state WHERE key = 'last_event_at'").get();
const waiting = db.prepare("SELECT count(*) AS n FROM pending").get()!;

console.log(`Days: ${span.first ?? "none"} to ${span.last ?? "none"} (UTC). Last post read: ${last?.value ?? "never"}`);
console.log(`Posts read: ${counts.get("posts") ?? 0}`);
const short = (name: string) => counts.get(`short-links-${name}`) ?? 0;
console.log(
  `Short links: ${short("followed")} followed, ${short("dead")} dead, ${short("failed")} failed, ` +
    `${short("dropped")} dropped, ${waiting.n} waiting`,
);

type Row = { links: number; opinion: number; analysis: number; unclear: number; near_miss: number };
const table: Record<string, Row> = {};
const outlets = [...counts].filter(([name]) => name.startsWith("links:")).sort((a, b) => b[1] - a[1]);
for (const [name, links] of outlets) {
  table[name.slice("links:".length)] = { links, opinion: 0, analysis: 0, unclear: 0, near_miss: 0 };
}
for (const r of db.prepare("SELECT outlet, decision, count(*) AS n FROM findings GROUP BY 1, 2").all()) {
  const row = table[r.outlet as string];
  if (row) row[r.decision as Exclude<keyof Row, "links">] = r.n as number;
}
console.table(table);
