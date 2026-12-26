import assert from "node:assert/strict";
import { test } from "node:test";
import { toCsv } from "../src/csv.ts";
import { cleanUrl, extractLinks } from "../src/links.ts";

const found = (record: unknown) => extractLinks(record).map((l) => [l.url.href, l.title]);
const facet = (uri: unknown) => ({ features: [{ $type: "app.bsky.richtext.facet#link", uri }] });

test("tracking codes, gift tokens and www are removed", () => {
  assert.equal(
    cleanUrl("http://WWW.nytimes.com/2026/12/25/opinion/a.html?unlocked_article_code=1.x&smid=bs#c")?.href,
    "https://nytimes.com/2026/12/25/opinion/a.html",
  );
  assert.equal(cleanUrl("javascript:alert(1)"), null);
  assert.equal(cleanUrl("not a link"), null);
});

test("links come from cards, cards beside quotes, and text", () => {
  const external = { uri: "https://a.example/1?x=1", title: "One" };
  assert.deepEqual(found({ embed: { external } }), [["https://a.example/1", "One"]]);
  assert.deepEqual(found({ embed: { record: {}, media: { external } } }), [["https://a.example/1", "One"]]);
  assert.deepEqual(found({ facets: [facet("https://b.example/2")] }), [["https://b.example/2", ""]]);
});

test("a link in both the card and the text counts once and keeps its headline", () => {
  assert.deepEqual(
    found({
      embed: { external: { uri: "https://a.example/1", title: "One" } },
      facets: [facet("https://www.a.example/1?utm_source=x")],
    }),
    [["https://a.example/1", "One"]],
  );
});

test("malformed posts are survived", () => {
  for (const record of [null, 1, "x", [], { embed: null, facets: {} }, { facets: [null, { features: [null, 3] }, facet(5)] }]) {
    assert.deepEqual(found(record), []);
  }
});

test("a headline cannot become a spreadsheet formula", () => {
  assert.equal(toCsv([["=1+1", 'say "hi"']]), `"'=1+1","say ""hi"""\r\n`);
});
