import { cleanUrl } from "./links.ts";
import { Rules } from "./rules.ts";

// Usage: npm run -s check -- <article address> ["headline"]
const [address = "", title = ""] = process.argv.slice(2);
const url = cleanUrl(address);
if (!url) {
  console.error('Usage: npm run -s check -- <article address> ["headline"]');
  process.exit(1);
}
const rules = Rules.load();
const result = rules.classify(url, title);
if (result) console.log(`${result.outlet}: ${result.decision ?? "no label"}${result.reason && ` (${result.reason})`}`);
else console.log(rules.isShortLink(url) ? "short link: needs a lookup first" : "not a covered outlet");
