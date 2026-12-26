import { readFileSync } from "node:fs";

export type Decision = "opinion" | "analysis" | "unclear" | "near_miss";

export type Result = {
  /** The outlet's domain, as written in the rules file. */
  outlet: string;
  /** null means an ordinary link to a covered outlet: no label. */
  decision: Decision | null;
  reason: string;
};

type RuleFile = {
  url_rules: { host: string; path: string }[];
  title_rules: { host: string; title: string }[];
  page_rules: { host: string }[];
  analysis_rules: { host: string; path?: string; title?: string }[];
  shorteners_to_expand: string[];
  confidence: { grey_area: string[]; not_covered: string[] };
};

type Rule = { host: string; field: "path" | "title"; pattern: RegExp };

const DEFAULT_FILE = new URL("../rules/opinion-rules.json", import.meta.url);

/** Words that suggest a rule may be missing. They never produce a label. */
const NEAR_MISS = /\b(opinions?|op-?eds?|editorials?|commentary|columnists?|guest[ -]essay)\b/i;

const hostMatches = (host: string, ruleHost: string) =>
  host === ruleHost || host.endsWith(`.${ruleHost}`);

export class Rules {
  readonly #opinion: Rule[];
  readonly #analysis: Rule[];
  readonly #greyArea: string[];
  readonly #shorteners: string[];
  readonly #outlets: string[];

  constructor(file: RuleFile) {
    const rule = (host: string, field: Rule["field"], pattern: string): Rule => ({
      host,
      field,
      pattern: new RegExp(pattern, "i"),
    });
    this.#opinion = [
      ...file.url_rules.map((r) => rule(r.host, "path", r.path)),
      ...file.title_rules.map((r) => rule(r.host, "title", r.title)),
    ];
    this.#analysis = file.analysis_rules.map((r) => {
      if (r.path !== undefined) return rule(r.host, "path", r.path);
      if (r.title !== undefined) return rule(r.host, "title", r.title);
      throw new Error(`Analysis rule for ${r.host} needs a path or a title`);
    });
    this.#greyArea = file.confidence.grey_area;
    this.#shorteners = file.shorteners_to_expand;
    this.#outlets = [
      ...new Set([
        ...[...this.#opinion, ...this.#analysis].map((r) => r.host),
        ...file.page_rules.map((r) => r.host),
        ...file.confidence.not_covered,
      ]),
    ];
  }

  static load(file: string | URL = DEFAULT_FILE): Rules {
    return new Rules(JSON.parse(readFileSync(file, "utf8")) as RuleFile);
  }

  isShortLink(url: URL): boolean {
    return this.#shorteners.some((host) => hostMatches(url.hostname, host));
  }

  /**
   * Decide what a link is, from its address and its card headline.
   * Returns null when the link does not go to a covered outlet.
   */
  classify(url: URL, title: string): Result | null {
    const host = url.hostname;
    // The rules match "/opinion/<article>", so without the trailing slash an
    // opinion section's front page is not mistaken for an opinion piece.
    const path = url.pathname.replace(/\/+$/, "");
    const text = { path, title: title.trim() };
    const find = (rules: Rule[]) =>
      rules.find((r) => hostMatches(host, r.host) && r.pattern.test(text[r.field]));

    const opinion = find(this.#opinion);
    if (opinion) {
      return {
        outlet: opinion.host,
        decision: this.#greyArea.includes(opinion.host) ? "unclear" : "opinion",
        reason: `${opinion.field} matches ${opinion.pattern.source}`,
      };
    }
    const analysis = find(this.#analysis);
    if (analysis) {
      return {
        outlet: analysis.host,
        decision: "analysis",
        reason: `${analysis.field} matches ${analysis.pattern.source}`,
      };
    }
    // A short link says nothing about the article until it is followed.
    if (this.isShortLink(url)) return null;
    const outlet = this.#outlets.find((o) => hostMatches(host, o));
    if (!outlet) return null;
    const word = NEAR_MISS.exec(path) ?? NEAR_MISS.exec(text.title);
    return word
      ? { outlet, decision: "near_miss", reason: `contains "${word[0].toLowerCase()}" but no rule matched` }
      : { outlet, decision: null, reason: "" };
  }
}
