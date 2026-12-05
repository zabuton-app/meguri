import { describe, expect, it } from "vitest";
import { en } from "@/i18n/locales/en";
import { pickMessage } from "@/i18n/message";
import type { SearchQuery } from "@/ipc/types";
import { formatDate } from "@/lib/dates";
import {
  clearAllTarget,
  collapsedConditionCount,
  describeConditions,
  type ConditionDescriptor,
} from "@/lib/searchConditions";

const t = (key: keyof typeof en, params?: Record<string, string | number>) => {
  let s = pickMessage(en[key], new Intl.PluralRules("en"), params?.count);
  if (params) {
    for (const [k, v] of Object.entries(params))
      s = s.replace(`{${k}}`, String(v));
  }
  return s;
};

const describe_ = (query: SearchQuery) => describeConditions(query, t, "en");
const keys = (query: SearchQuery) => describe_(query).map((d) => d.key);
const find = (query: SearchQuery, key: string) =>
  describe_(query).find((d) => d.key === key) as ConditionDescriptor;

/**
 * Clear conditions one at a time until none is left, re-deriving after each.
 *
 * A descriptor describes the query it came from — `q`-token positions shift as
 * tokens are removed — so folding a stale list over a shrinking query is not a
 * thing any caller does. The bar rebuilds the list on every render; this mirrors
 * that, and fails loudly if a clear ever stops making progress.
 */
function clearEverything(query: SearchQuery): SearchQuery {
  let q = query;
  for (let guard = 0; guard < 50; guard++) {
    const [first] = describe_(q);
    if (!first) return q;
    const next = first.clear(q);
    if (JSON.stringify(next) === JSON.stringify(q))
      throw new Error(`clear made no progress on ${first.key}`);
    q = next;
  }
  throw new Error("clearEverything did not converge");
}

const EVERYTHING: SearchQuery = {
  q: "sunset tag:beach",
  tags: ["holiday", "4k"],
  kinds: ["video"],
  ratingMin: 3,
  favorite: true,
  onThisDay: true,
  played: false,
  capturedFrom: 1_700_000_000,
  btimeFrom: 1_700_000_000,
  btimeTo: 1_800_000_000,
  addedTo: 1_800_000_000,
  playedFrom: 1_700_000_000,
  playedTo: 1_800_000_000,
  duplicates: true,
  subtitles: true,
  sort: "name",
  sortDir: "desc",
};

describe("describeConditions", () => {
  it("returns nothing for a query with no conditions", () => {
    expect(describe_({})).toEqual([]);
    // Neutral values are not conditions either.
    expect(
      describe_({ q: "", tags: [], ratingMin: 0, favorite: false }),
    ).toEqual([]);
  });

  it("emits one descriptor per active condition in a stable order", () => {
    expect(keys(EVERYTHING)).toEqual([
      "q",
      "directive-1",
      "tag-0",
      "tag-1",
      "kind",
      "rating",
      "favorite",
      "onThisDay",
      "played",
      "capturedAt",
      "btime",
      "addedAt",
      "playedAt",
      "duplicates",
      "subtitles",
      "sort",
    ]);
  });

  it("groups primary-row conditions apart from collapsed ones", () => {
    const byKey = Object.fromEntries(
      describe_(EVERYTHING).map((d) => [d.key, d.group]),
    );
    expect(byKey).toMatchObject({
      q: "primary",
      "tag-0": "primary",
      kind: "primary",
      rating: "primary",
      favorite: "primary",
      onThisDay: "primary",
      played: "collapsed",
      capturedAt: "collapsed",
      btime: "collapsed",
      addedAt: "collapsed",
      playedAt: "collapsed",
      duplicates: "collapsed",
      subtitles: "collapsed",
      sort: "collapsed",
    });
  });

  it("splits free text from the tag directives beside it", () => {
    // Both are conditions and both get a chip, but they are separate rows in the
    // list so each can be undone on its own.
    expect(keys({ q: "sunset tag:beach" })).toEqual(["q", "directive-1"]);
    expect(find({ q: "sunset tag:beach" }, "q").label).toBe('"sunset"');
    expect(find({ q: "sunset tag:beach" }, "directive-1").label).toBe(
      `${t("media.tags")}: beach`,
    );
  });

  it("names a hash: directive, apart from the free text (#302)", () => {
    expect(keys({ q: "trip hash:3fa9c1d2" })).toEqual(["q", "directive-1"]);
    expect(find({ q: "trip hash:3fa9c1d2" }, "directive-1").label).toBe(
      `${t("filter.hashChip")}: 3fa9c1d2`,
    );
  });

  it("names an ext: directive, apart from the free text (#538)", () => {
    expect(keys({ q: "trip ext:MP4" })).toEqual(["q", "directive-1"]);
    expect(find({ q: "trip ext:MP4" }, "q").label).toBe('"trip"');
    expect(find({ q: "trip ext:MP4" }, "directive-1").label).toBe(
      `${t("filter.extChip")}: mp4`,
    );
  });

  it("names rating: and is:fav apart from the rating and favorite controls (#525)", () => {
    const query = { q: "rating:>=4 is:fav", ratingMin: 2, favorite: true };
    expect(keys(query)).toEqual(
      expect.arrayContaining([
        "directive-0",
        "directive-1",
        "rating",
        "favorite",
      ]),
    );
    // Worded as the completion and the chip's tooltip read it (#732).
    expect(find(query, "directive-0").label).toBe("4 stars and up");
    // Told apart from the favorite control's chip, which reads the same word.
    expect(find(query, "directive-1").label).toBe(
      `${t("favorite.chip")} (is:fav)`,
    );
    expect(find(query, "favorite").label).toBe(`♥ ${t("favorite.chip")}`);
    // Each chip clears only its own: the directive leaves the control alone.
    expect(find(query, "directive-0").clear(query)).toEqual({
      q: "is:fav",
      ratingMin: 2,
      favorite: true,
    });
    expect(find(query, "rating").clear(query)).toEqual({
      q: "rating:>=4 is:fav",
      favorite: true,
    });
  });

  it("names each numeric directive of a range in its own chip (#524)", () => {
    const q = "trip size:>100mb size:<1gb";
    expect(keys({ q })).toEqual(["q", "directive-1", "directive-2"]);
    expect(find({ q }, "q").label).toBe('"trip"');
    expect(find({ q }, "directive-1").label).toBe("Size over 100mb");
    expect(find({ q }, "directive-2").label).toBe("Size under 1gb");
  });

  it("names a negated directive as an exclusion, and keeps negated text as text (#523)", () => {
    const query = { q: "-draft -tag:screenshot -ext:gif" };
    expect(keys(query)).toEqual(["q", "directive-1", "directive-2"]);
    expect(find(query, "q").label).toBe('"-draft"');
    expect(find(query, "directive-1").label).toBe(
      `${t("filter.excludeChip")}: ${t("media.tags")}: screenshot`,
    );
    expect(find(query, "directive-2").label).toBe(
      `${t("filter.excludeChip")}: ${t("filter.extChip")}: gif`,
    );
    expect(find(query, "directive-1").clear(query).q).toBe("-draft -ext:gif");
  });

  it("describes a directive-only query without a free-text chip", () => {
    expect(keys({ q: "tag:beach" })).toEqual(["directive-0"]);
  });

  it("keeps a quoted multi-word directive in one chip", () => {
    expect(find({ q: 'tag:"beach house"' }, "directive-0").label).toBe(
      `${t("media.tags")}: beach house`,
    );
  });

  it("gives the note directives chips of their own, apart from free text", () => {
    const query = { q: 'sunset note:"pexels clip" has:note' };
    expect(keys(query)).toEqual(["q", "directive-1", "directive-2"]);
    expect(find(query, "q").label).toBe('"sunset"');
    expect(find(query, "directive-1").label).toBe(
      `${t("media.note")}: "pexels clip"`,
    );
    expect(find(query, "directive-2").label).toBe(t("filter.hasNote"));
  });

  it("keeps the note directives when the free text is cleared, and drops each alone", () => {
    const query = { q: "sunset note:pexels has:note" };
    expect(find(query, "q").clear(query)).toEqual({
      q: "note:pexels has:note",
    });
    expect(find(query, "directive-2").clear(query)).toEqual({
      q: "sunset note:pexels",
    });
    expect(clearEverything(query)).toEqual({});
  });

  it("leaves a has: value other than note as text", () => {
    expect(keys({ q: "has:tags" })).toEqual(["q"]);
  });

  it("labels conditions with translated text", () => {
    expect(find({ kinds: ["video"] }, "kind").label).toBe(en["kind.video"]);
    expect(find({ ratingMin: 4 }, "rating").label).toBe("★4+");
    expect(find({ played: true }, "played").label).toBe(en["filter.played"]);
    expect(find({ played: false }, "played").label).toBe(en["filter.unplayed"]);
    expect(find({ btimeFrom: 1_700_000_000 }, "btime").label).toContain(
      en["filter.btime"],
    );
  });
});

describe("sort", () => {
  it("is absent while the sort is the default", () => {
    expect(keys({})).not.toContain("sort");
  });

  it("appears once the key or the direction is set", () => {
    expect(keys({ sort: "name" })).toContain("sort");
    expect(keys({ sortDir: "asc" })).toContain("sort");
  });

  it("reaches both read-back surfaces", () => {
    // The badge says something is set; the chip is what says it is the sort,
    // without making the user open the panel to find out.
    const sort = find({ sort: "name" }, "sort");
    expect(sort.group).toBe("collapsed");
    expect(sort.chip).toBe(true);
  });

  it("names itself in the chip so it does not read as a narrowing filter", () => {
    expect(find({ sort: "name", sortDir: "asc" }, "sort").label).toBe(
      `${t("filter.sortSection")}: ${t("sort.name")} / ${t("sort.asc")}`,
    );
  });
});

describe("clear reducers", () => {
  it("names On this day in a chip that clears it alone", () => {
    const chip = find({ onThisDay: true, sort: "captured" }, "onThisDay");
    expect(chip?.label).toBe("On this day");
    expect(chip?.clear({ onThisDay: true, sort: "captured" })).toEqual({
      sort: "captured",
    });
  });

  it("keeps tag directives when clearing free text", () => {
    const before: SearchQuery = { q: "sunset tag:beach" };
    expect(find(before, "q").clear(before)).toEqual({ q: "tag:beach" });
  });

  it("drops the query entirely when only free text was in it", () => {
    const before: SearchQuery = { q: "sunset", kinds: ["video"] };
    expect(find(before, "q").clear(before)).toEqual({ kinds: ["video"] });
  });

  it("removes one tag by value, so clearing several in a row hits the right ones", () => {
    // Index-based removal would shift the remaining entries and delete the wrong tag.
    const before: SearchQuery = { tags: ["a", "b", "c"] };
    expect(clearEverything(before)).toEqual({});
  });

  it("removes a tag directive whole, leaving the free text beside it", () => {
    const before: SearchQuery = { q: "sunset tag:beach tag:4k" };
    expect(find(before, "directive-1").clear(before)).toEqual({
      q: "sunset tag:4k",
    });
  });

  it("drops the query when the last directive is removed", () => {
    const before: SearchQuery = { q: "tag:beach" };
    expect(find(before, "directive-0").clear(before)).toEqual({});
  });

  it("removes only one of two identical directives", () => {
    // Nothing stops the same directive being typed twice, and each chip stands
    // for one of them — matching by token text would take both.
    const before: SearchQuery = { q: "tag:beach tag:beach" };
    expect(find(before, "directive-0").clear(before)).toEqual({
      q: "tag:beach",
    });
  });

  it("clears both ends of a date range together", () => {
    const before: SearchQuery = { btimeFrom: 1, btimeTo: 2 };
    expect(find(before, "btime").clear(before)).toEqual({});
    const captured: SearchQuery = { capturedFrom: 1, capturedTo: 2 };
    expect(find(captured, "capturedAt").clear(captured)).toEqual({});
    const added: SearchQuery = { addedFrom: 1, addedTo: 2, kinds: ["video"] };
    expect(find(added, "addedAt").clear(added)).toEqual({ kinds: ["video"] });
    const played: SearchQuery = { playedFrom: 1, playedTo: 2, favorite: true };
    expect(find(played, "playedAt").clear(played)).toEqual({ favorite: true });
    expect(find({ playedTo: 1_700_000_000 }, "playedAt").label).toContain(
      en["filter.playedAt"],
    );
  });

  it("turns off the hash sort that the duplicates filter turned on", () => {
    const before: SearchQuery = { duplicates: true, sort: "hash" };
    expect(find(before, "duplicates").clear(before)).toEqual({});
  });

  it("is a no-op when duplicates is already off", () => {
    // The underlying patch is a toggle, so an unguarded clear would switch the
    // filter back on — and a non-idempotent reducer breaks any fold over the
    // descriptor list.
    const clear = find({ duplicates: true }, "duplicates").clear;
    expect(clear({ kinds: ["video"] })).toEqual({ kinds: ["video"] });
    expect(clear(clear({ duplicates: true }))).toEqual({});
  });

  it("drops keys instead of leaving them as explicit undefined", () => {
    // toEqual ignores undefined-valued keys, so this needs the strict form to
    // mean anything: the cleared query must not carry `kind: undefined`.
    const before: SearchQuery = { kinds: ["video"], favorite: true };
    expect(find(before, "kind").clear(before)).toStrictEqual({
      favorite: true,
    });
  });

  it("lists several kinds on one chip, cleared as a whole", () => {
    const before: SearchQuery = { kinds: ["video", "image"], favorite: true };
    const chip = find(before, "kind");
    expect(chip.label).toBe(`${t("kind.video")}, ${t("kind.image")}`);
    expect(chip.clear(before)).toStrictEqual({ favorite: true });
  });

  it("labels the audio kind", () => {
    expect(find({ kinds: ["audio"] }, "kind").label).toBe(t("kind.audio"));
  });

  it("shows an unrecognized kind verbatim rather than mislabelling it", () => {
    expect(find({ kinds: ["document"] }, "kind").label).toBe("document");
  });

  it("leaves an explicitly chosen sort alone when duplicates is cleared", () => {
    const before: SearchQuery = { duplicates: true, sort: "name" };
    expect(find(before, "duplicates").clear(before)).toEqual({ sort: "name" });
  });

  it("clears only its own condition", () => {
    const all = describe_(EVERYTHING);
    for (const d of all) {
      // Compared by label, not by key: tag keys are positional, so removing the
      // first tag renumbers the second one without changing what it stands for.
      expect(describe_(d.clear(EVERYTHING)).map((x) => x.label)).toEqual(
        all.filter((x) => x.key !== d.key).map((x) => x.label),
      );
    }
  });

  it("never mutates its input", () => {
    const before = structuredClone(EVERYTHING);
    for (const d of describe_(EVERYTHING)) d.clear(EVERYTHING);
    expect(EVERYTHING).toEqual(before);
  });

  it("empties the query once every descriptor has been cleared", () => {
    expect(describe_(clearEverything(EVERYTHING))).toEqual([]);
  });
});

describe("collapsedConditionCount", () => {
  it("is zero when nothing is hidden", () => {
    expect(
      collapsedConditionCount(describe_({ kinds: ["video"], favorite: true })),
    ).toBe(0);
  });

  it("counts only what lives inside the panel", () => {
    expect(collapsedConditionCount(describe_({ played: false }))).toBe(1);
    // Sort lives in the panel too, so it counts alongside the play state.
    expect(
      collapsedConditionCount(describe_({ played: false, sort: "name" })),
    ).toBe(2);
    // Turning on duplicates also selects the hash sort, so two conditions are
    // genuinely active and the badge says so.
    expect(
      collapsedConditionCount(describe_({ duplicates: true, sort: "hash" })),
    ).toBe(2);
  });
});

describe("folder", () => {
  const folder = { path: "Movie/2024", recursive: true };

  it("comes first, as a primary chip naming the path", () => {
    const [first] = describe_({ kinds: ["video"], folder });
    expect(first).toMatchObject({
      key: "folder",
      label: "Folder: Movie/2024",
      group: "primary",
      chip: true,
    });
  });

  it("is absent at the workspace root", () => {
    expect(keys({ folder: { path: "", recursive: true } })).toEqual([]);
  });

  it("clears only itself", () => {
    expect(
      find({ kinds: ["video"], folder }, "folder").clear({
        kinds: ["video"],
        folder,
      }),
    ).toEqual({ kinds: ["video"] });
  });

  it("does not count toward the collapsed panel's badge", () => {
    expect(collapsedConditionCount(describe_({ folder }))).toBe(0);
  });

  it("clears along with everything else", () => {
    expect(clearEverything({ ...EVERYTHING, folder })).toEqual({});
  });
});

describe("the default saved search", () => {
  it("is where Clear all returns, and from there Clear all empties", () => {
    const def = { kinds: ["video"], sort: "btime" };
    expect(clearAllTarget({ q: "cat" }, def)).toEqual(def);
    expect(clearAllTarget({ sort: "btime", kinds: ["video"] }, def)).toEqual(
      {},
    );
    // A folder is where the view is, not a condition that differs.
    expect(
      clearAllTarget({ ...def, folder: { path: "A", recursive: true } }, def),
    ).toEqual({});
    expect(clearAllTarget({ q: "cat" }, null)).toEqual({});
  });

  it("matches tags in any order, repeats aside", () => {
    expect(clearAllTarget({ tags: ["b", "a"] }, { tags: ["a", "b"] })).toEqual(
      {},
    );
    expect(clearAllTarget({ tags: ["a", "a"] }, { tags: ["a"] })).toEqual({});
  });

  it("matches a sort whose direction is only spelled out", () => {
    const def = { sort: "name" };
    expect(clearAllTarget({ sort: "name", sortDir: "asc" }, def)).toEqual({});
  });

  it("gives its sort back when the sort chip is removed", () => {
    const def = { sort: "btime", sortDir: "asc" as const };
    const clear = (q: SearchQuery) =>
      describeConditions(q, t, "en", def)
        .find((d) => d.key === "sort")!
        .clear(q);
    expect(clear({ sort: "name", kinds: ["image"] })).toEqual({
      kinds: ["image"],
      sort: "btime",
      sortDir: "asc",
    });
    // Already on the default's sort, spelled out or not: the sort is dropped.
    expect(clear({ sort: "btime", sortDir: "asc" })).toEqual({});
    expect(
      describeConditions({ sort: "name", sortDir: "asc" }, t, "en", {
        sort: "name",
      })
        .find((d) => d.key === "sort")!
        .clear({ sort: "name", sortDir: "asc" }),
    ).toEqual({});
    // A default without a sort: the sort is just dropped.
    expect(
      describeConditions({ sort: "name" }, t, "en", { kinds: ["video"] })
        .find((d) => d.key === "sort")!
        .clear({ sort: "name" }),
    ).toEqual({});
  });
});

describe("a date range of one day", () => {
  it("reads as that day rather than as a range onto itself", () => {
    const start = Math.floor(new Date(2026, 2, 7).getTime() / 1000);
    const end = Math.floor(new Date(2026, 2, 8).getTime() / 1000) - 1;
    const day = formatDate(new Date(2026, 2, 7), "en");
    expect(find({ addedFrom: start, addedTo: end }, "addedAt").label).toBe(
      `Added date: ${day}`,
    );
    expect(
      find({ addedFrom: start, addedTo: end + 86_400 }, "addedAt").label,
    ).toContain("–");
  });
});

describe("a date in the chip", () => {
  it("is spelled in the language it is asked for, not in the OS locale", () => {
    const start = Math.floor(new Date(2026, 2, 7).getTime() / 1000);
    const label = (lang: "en" | "ja") =>
      describeConditions({ addedFrom: start }, t, lang).find(
        (d) => d.key === "addedAt",
      )!.label;

    expect(label("en")).toBe(
      `Added date: From ${formatDate(new Date(2026, 2, 7), "en")}`,
    );
    expect(label("ja")).toBe(
      `Added date: From ${formatDate(new Date(2026, 2, 7), "ja")}`,
    );
    expect(label("en")).not.toBe(label("ja"));
  });
});
