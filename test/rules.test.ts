import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanUrl } from "../src/links.ts";
import { Rules } from "../src/rules.ts";

const rules = Rules.load();
const decide = (address: string, title = "") => rules.classify(cleanUrl(address)!, title)?.decision;

// Real links from the outlet map, unless marked "made up".
const opinion: [address: string, title?: string][] = [
  ["https://www.nytimes.com/2026/12/25/opinion/farm-bill-fuel-prices.html"],
  ["https://www.nytimes.com/interactive/2026/12/25/opinion/made-up.html"],
  ["https://www.nytimes.com/video/opinion/100000011318915/the-devastating-ripple-effects-of-the-usaid-cuts.html"],
  ["https://washingtonpost.com/opinions/2026/12/25/democrats-may-resist-reckless-progressive-drive-pack-supreme-court"],
  ["https://www.theguardian.com/commentisfree/2026/dec/22/ai-agents-openai-wedding-planner"],
  ["https://www.theguardian.com/global/commentisfree/2026/dec/22/made-up"],
  ["https://www.wsj.com/opinion/musk-sets-an-example-for-the-buffetts-011d387b"],
  ["https://www.usatoday.com/story/opinion/columnist/2026/12/23/trump-accounts-kids-good-idea/93345703007/"],
  ["https://www.latimes.com/opinion/story/2026-12-22/trump-plan-for-cuba"],
  ["https://nypost.com/2026/12/22/opinion/trumps-secret-discounted-dc-land-grab-of-red-cross-hq-is-a-disgrace/"],
  ["https://www.foxnews.com/opinion/anthropic-undermining-human-control-claude-gunning-monopoly"],
  ["https://www.ms.now/opinion/elon-musk-spacex-donation-democrats-congress"],
  ["https://www.msnbc.com/opinion/made-up"],
  ["https://www.bloomberg.com/opinion/articles/2026-12-23/stellantis-isn-t-short-of-cash-it-s-short-of-credibility"],
  ["https://thehill.com/opinion/congress-blog/6295850-democratic-congressional-priorities-2026/"],
  ["https://www.aljazeera.com/opinions/2026/12/26/humiliation-is-a-pillar-of-zionism"],
  ["https://www.cnn.com/2023/01/02/opinions/made-up/index.html"],
  ["https://www.nbcnews.com/think/opinion/made-up-ncna1"],
  ["https://www.independent.co.uk/voices/made-up-b1.html"],
  ["https://www.economist.com/leaders/2026/12/22/made-up"],
  ["https://www.politico.com/news/magazine/2026/09/10/marc-andreessen-trump-biden-ai-opinion-01045516", "Opinion | Made up"],
  ["https://www.newsweek.com/america-future-will-be-decided-whether-we-can-build-together-12664043", "Made up | Opinion"],
  ["https://www.npr.org/transcripts/nx-s1-5504862", "Opinion: Made up"],
  ["https://www.yahoo.com/news/politics/articles/contributor-trump-no-plan-comes-110000707.html", "Contributor: Made up"],
  ["https://nyti.ms/made-up", "Opinion | Made up"],
];
for (const [address, title] of opinion) {
  test(`opinion: ${address}`, () => assert.equal(decide(address, title), "opinion"));
}

test("news stories get no label", () => {
  assert.equal(decide("https://www.nytimes.com/2026/12/25/us/politics/made-up.html"), null);
  assert.equal(decide("https://www.politico.com/news/magazine/2026/09/10/made-up", "A reported feature"), null);
  assert.equal(decide("https://time.com/article/2026/12/22/the-10-best-korean-dramas-of-2026"), null);
});

test("the word opinion in a news story is a near miss, not an opinion", () => {
  assert.equal(
    decide("https://www.nytimes.com/2024/12/02/world/icj-climate-change-opinion-hearings.html"),
    "near_miss",
  );
});

test("an opinion section's front page is not an opinion piece", () => {
  assert.notEqual(decide("https://www.wsj.com/opinion/"), "opinion");
  assert.notEqual(decide("https://www.washingtonpost.com/opinions/?itid=nb"), "opinion");
});

test("grey areas and analysis are kept apart from opinion", () => {
  assert.equal(decide("https://www.theatlantic.com/ideas/2026/12/made-up/1/"), "unclear");
  assert.equal(decide("https://www.reuters.com/commentary/breakingviews/made-up-2026-12-22/"), "unclear");
  assert.equal(decide("https://www.washingtonpost.com/world/2026/12/22/made-up/", "Analysis | Made up"), "analysis");
  assert.equal(decide("https://www.cnn.com/2026/12/22/politics/made-up-analysis"), "analysis");
});

test("look-alike domains and other sites are ignored", () => {
  assert.equal(decide("https://notwsj.com/opinion/made-up"), undefined);
  assert.equal(decide("https://wsj.com.example.org/opinion/made-up"), undefined);
});

test("short links are recognized, including those on an outlet's own domain", () => {
  for (const address of ["https://nyti.ms/x", "https://on.wsj.com/x", "https://bit.ly/x"]) {
    assert.equal(rules.isShortLink(cleanUrl(address)!), true);
    assert.equal(decide(address), undefined);
  }
  assert.equal(rules.isShortLink(cleanUrl("https://www.wsj.com/opinion/x")!), false);
});
