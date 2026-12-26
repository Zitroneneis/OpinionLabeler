export type Link = { url: URL; title: string };

/**
 * Parse a web address and reduce it to what identifies the article. Query and
 * fragment go because they hold tracking codes and subscribers' gift tokens.
 */
export function cleanUrl(raw: string, base?: URL): URL | null {
  const url = URL.parse(raw, base?.href);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
  const host = url.hostname.replace(/^www\./, "").replace(/\.$/, "");
  return URL.parse(`https://${host}${url.pathname}`);
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === "object" && v !== null ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * The links in a post record: its link card, and links in its text.
 * Records are written by anyone, so nothing about their shape is trusted.
 */
export function extractLinks(record: unknown): Link[] {
  const post = obj(record);
  const embed = obj(post.embed);
  // A post that quotes another post and has a card keeps the card in "media".
  const card = obj(embed.external ?? obj(embed.media).external);

  const links = new Map<string, Link>();
  const add = (raw: unknown, title: unknown) => {
    const url = typeof raw === "string" ? cleanUrl(raw) : null;
    if (url && !links.has(url.href)) {
      links.set(url.href, { url, title: typeof title === "string" ? title : "" });
    }
  };
  // The card goes first, because only the card has a headline.
  add(card.uri, card.title);
  for (const facet of list(post.facets)) {
    for (const feature of list(obj(facet).features)) add(obj(feature).uri, "");
  }
  return [...links.values()];
}
