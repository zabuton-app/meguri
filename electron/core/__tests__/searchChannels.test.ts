// The size limits of a search query at the IPC boundary, and of the lists a
// connected PC answers with (#919).
import { describe, expect, it } from "vitest";
import {
  DuplicatesResultSchema,
  HistoryPageSchema,
  MAX_PAGE_SIZE,
  MissingFilesResultSchema,
  SearchQuerySchema,
  SearchResultSchema,
  TagListSchema,
} from "../../../shared/ipc/schema.js";
import {
  ACTIVITY_MAX_DAYS,
  ActivityDaysSchema,
} from "../../../shared/ipc/activity.js";
import {
  GRAPH_MAX_FILES_HARD,
  GraphPayloadSchema,
} from "../../../shared/ipc/graph.js";
import { MAX_DUPLICATE_GROUPS } from "../../../shared/duplicates.js";
import {
  MAX_BULK_FILES,
  MAX_SEARCH_TEXT,
  MAX_SEARCH_TOKENS,
  MAX_TAG_LIST,
  MAX_TAG_REF_NAME,
} from "../../../shared/tags.js";

const ok = (query: unknown) => SearchQuerySchema.safeParse(query).success;

describe("SearchQuerySchema", () => {
  it("takes search text up to MAX_SEARCH_TEXT", () => {
    expect(ok({ q: "a".repeat(MAX_SEARCH_TEXT) })).toBe(true);
    expect(ok({ q: "a".repeat(MAX_SEARCH_TEXT + 1) })).toBe(false);
  });

  it("takes up to MAX_SEARCH_TOKENS tags, each no longer than a tag reference", () => {
    const tags = Array.from({ length: MAX_SEARCH_TOKENS }, (_, i) => `t${i}`);
    expect(ok({ tags })).toBe(true);
    expect(ok({ tags: [...tags, "one-more"] })).toBe(false);
    expect(ok({ tags: ["a".repeat(MAX_TAG_REF_NAME)] })).toBe(true);
    expect(ok({ tags: ["a".repeat(MAX_TAG_REF_NAME + 1)] })).toBe(false);
  });

  it("bounds the short free-form fields", () => {
    expect(
      ok({ tagSource: "manual", playedVia: "browser", sort: "name" }),
    ).toBe(true);
    expect(ok({ tagSource: "x".repeat(33) })).toBe(false);
    expect(ok({ playedVia: "x".repeat(33) })).toBe(false);
    expect(ok({ sort: "x".repeat(33) })).toBe(false);
  });

  it("takes up to MAX_BULK_FILES file IDs", () => {
    const ids = Array.from({ length: MAX_BULK_FILES }, (_, i) => i + 1);
    expect(ok({ fileIds: ids })).toBe(true);
    expect(ok({ fileIds: [...ids, 0] })).toBe(false);
  });
});

describe("the lists in another PC's answers", () => {
  const rows = (n: number) => Array.from({ length: n }, () => ({}));

  // The elements are left invalid on purpose: a list over its cap is refused
  // on its length alone, before any element is read.
  it.each([
    ["search results", SearchResultSchema, "items", MAX_PAGE_SIZE],
    ["history", HistoryPageSchema, "items", MAX_PAGE_SIZE],
    ["missing files", MissingFilesResultSchema, "items", MAX_BULK_FILES],
    ["tags", TagListSchema, "tags", MAX_TAG_LIST],
    [
      "duplicate groups",
      DuplicatesResultSchema,
      "groups",
      MAX_DUPLICATE_GROUPS,
    ],
    ["activity days", ActivityDaysSchema, "days", ACTIVITY_MAX_DAYS],
  ] as const)(
    "refuses %s past their cap on the length alone",
    (_, schema, key, max) => {
      const r = schema.safeParse({ [key]: rows(max + 1) });
      expect(r.success).toBe(false);
      const listIssues = r.error!.issues.filter((i) => i.path[0] === key);
      expect(listIssues).toHaveLength(1);
      expect(listIssues[0].code).toBe("too_big");
    },
  );

  it("refuses a graph with more files than a caller may ask for", () => {
    const column = Array.from({ length: GRAPH_MAX_FILES_HARD + 1 }, () => 0);
    const r = GraphPayloadSchema.safeParse({ files: { id: column } });
    expect(r.success).toBe(false);
    expect(
      r.error!.issues.find((i) => i.path.join(".") === "files.id")?.code,
    ).toBe("too_big");
  });
});
