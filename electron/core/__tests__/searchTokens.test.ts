// The search box's alternatives syntax (shared/tags.ts).
import { describe, expect, it } from "vitest";
import {
  MAX_SEARCH_ALTERNATIVES,
  anyOfSearchToken,
  joinSearchTokens,
  parseNegatedSearchToken,
  searchTokenTerms,
  splitSearchTokens,
} from "../../../shared/tags.js";

describe("searchTokenTerms", () => {
  it("reads a plain token as one term", () => {
    expect(searchTokenTerms("yoga")).toEqual(["yoga"]);
  });

  it("reads alternatives, trimmed, dropping empty ones", () => {
    expect(searchTokenTerms("yoga|ヨガ")).toEqual(["yoga", "ヨガ"]);
    expect(searchTokenTerms("morning yoga | harbor walk")).toEqual([
      "morning yoga",
      "harbor walk",
    ]);
    expect(searchTokenTerms("a||b")).toEqual(["a", "b"]);
  });

  it("searches a separator with nothing beside it as typed", () => {
    expect(searchTokenTerms("yoga|")).toEqual(["yoga|"]);
    expect(searchTokenTerms("|yoga")).toEqual(["|yoga"]);
    expect(searchTokenTerms("|")).toEqual(["|"]);
  });

  it("takes an escaped separator as the character", () => {
    expect(searchTokenTerms("live\\|encore")).toEqual(["live|encore"]);
    expect(searchTokenTerms("a\\|b|c")).toEqual(["a|b", "c"]);
  });

  it("caps the alternatives of one token", () => {
    const many = Array.from({ length: 200 }, (_, i) => `t${i}`).join("|");
    expect(searchTokenTerms(many)).toHaveLength(MAX_SEARCH_ALTERNATIVES);
  });
});

describe("anyOfSearchToken", () => {
  /** What the search box would read back from the token. */
  const roundTrip = (terms: string[]) =>
    splitSearchTokens(anyOfSearchToken(terms)).flatMap(searchTokenTerms);

  it("joins terms into one token, without repeats that differ by case", () => {
    expect(anyOfSearchToken(["Yoga", "ヨガ", "yoga"])).toBe("Yoga|ヨガ");
  });

  it("survives the tokenizer with spaces, quotes and separators inside terms", () => {
    const terms = ["morning stretch", 'say "hi"', "live|encore", "ヨガ"];
    const token = anyOfSearchToken(terms);
    expect(splitSearchTokens(token)).toHaveLength(1);
    expect(roundTrip(terms)).toEqual(terms);
    // And through the search box's own re-serialization.
    expect(joinSearchTokens(splitSearchTokens(token))).toBe(token);
  });

  it("does not let a trailing backslash escape the next separator", () => {
    expect(roundTrip(["a\\", "b"])).toEqual(["a", "b"]);
  });

  it("keeps a first term starting with - as text, not an exclusion (#523)", () => {
    const token = anyOfSearchToken(["-intro", "outro"]);
    const tokens = splitSearchTokens(token);
    expect(tokens).toHaveLength(1);
    const { negated, body } = parseNegatedSearchToken(tokens[0]);
    expect(negated).toBe(false);
    expect(searchTokenTerms(body)).toEqual(["-intro", "outro"]);
    expect(joinSearchTokens(tokens)).toBe(token);
  });
});

describe("splitSearchTokens", () => {
  it("splits on whitespace outside quotes and trims each token", () => {
    expect(splitSearchTokens('  a   "b c"  -d ')).toEqual(["a", "b c", "-d"]);
    expect(splitSearchTokens('"  "')).toEqual([]);
  });

  it("reads a quoted - as text even after spaces inside the quotes", () => {
    expect(splitSearchTokens('" -a"')).toEqual(["\\-a"]);
    expect(splitSearchTokens('"\t-x\t"')).toEqual(["\\-x"]);
    expect(splitSearchTokens('"a -b"')).toEqual(["a -b"]);
    expect(splitSearchTokens('" "-x')).toEqual(["-x"]);
  });

  it("reads a long token in time linear in its length", () => {
    // Leading spaces inside quotes, then dashes: each dash used to re-trim
    // the whole token read so far.
    const long = `"${" ".repeat(200_000)}${"-".repeat(200_000)}"`;
    const started = performance.now();
    const tokens = splitSearchTokens(long);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(tokens).toEqual([`\\${"-".repeat(200_000)}`]);
  });
});
