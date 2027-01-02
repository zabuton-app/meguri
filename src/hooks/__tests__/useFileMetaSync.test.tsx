// A favorite or rating changed from a phone reaches what this window already
// shows, and the lists it can now belong to.
import { expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FileMetaChanged } from "@shared/ipc/schema";

const sent = vi.hoisted((): { cb: ((c: unknown) => void) | null } => ({
  cb: null,
}));
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: () => Promise.resolve(null),
    on: (channel: string, cb: (c: unknown) => void) => {
      if (channel === "file:meta-changed") sent.cb = cb;
      return () => {
        sent.cb = null;
      };
    },
  };
});

const { useFileMetaSync } = await import("@/hooks/useFileMetaSync");

it("patches the cached row and detail when a phone edits a file", () => {
  const qc = new QueryClient();
  const file = { id: 1, workspaceId: "a", favorite: 0, rating: 2 };
  qc.setQueryData(["files_search", "a", {}], {
    pages: [{ items: [file, { ...file, id: 2 }], nextCursor: null }],
    pageParams: [null],
  });
  qc.setQueryData(["file_get", "a", 1], file);
  const { unmount } = renderHook(() => useFileMetaSync(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    ),
  });

  const change: FileMetaChanged = { workspaceId: "a", id: 1, favorite: 1 };
  act(() => sent.cb?.(change));

  expect(qc.getQueryData(["file_get", "a", 1])).toEqual({
    ...file,
    favorite: 1,
  });
  expect(qc.getQueryData(["files_search", "a", {}])).toMatchObject({
    pages: [
      {
        items: [
          { favorite: 1, rating: 2 },
          { id: 2, favorite: 0 },
        ],
      },
    ],
  });

  unmount();
  expect(sent.cb).toBeNull();
});

it.each([
  [{ favorite: 1 }, ["favorites", "typed", "days", "counts"]],
  [{ rating: 4 }, ["rated", "byRating"]],
])("reads again the lists %o can bring a file into", (patch, lists) => {
  const qc = new QueryClient();
  const keys = {
    plain: ["files_search", "a", {}],
    favorites: ["files_search", "a", { favorite: true }],
    typed: ["files_search", "__all__", { q: "is:fav" }],
    rated: ["files_search", "a", { ratingMin: 3 }],
    byRating: ["files_search", "a", { sort: "rating" }],
    days: ["activity_days", "a", { favorite: true }, "added", 0, 1],
    counts: ["timeline_counts", "a", { favorite: true }, "added"],
  };
  for (const key of Object.values(keys))
    qc.setQueryData(key, { pages: [], pageParams: [] });
  renderHook(() => useFileMetaSync(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    ),
  });

  act(() => sent.cb?.({ workspaceId: "a", id: 1, ...patch }));

  const stale = Object.entries(keys)
    .filter(([, key]) => qc.getQueryState(key)?.isInvalidated)
    .map(([name]) => name);
  expect(stale).toEqual(lists);
});

it.each([
  [{ lastAccessedAt: 9 }, ["opened", "played", "history", "duplicates"]],
  [
    { resumePosition: 30, progress: 0.3 },
    ["continue", "history", "duplicates"],
  ],
])("reads again the lists %o moves a file in", (patch, lists) => {
  const qc = new QueryClient();
  const keys = {
    plain: ["files_search", "a", {}],
    opened: ["files_search", "__home__", { sort: "accessed" }],
    played: ["files_search", "a", { played: false }],
    continue: ["files_search", "__home__", { inProgress: true }],
    history: ["history_list", "a"],
    duplicates: ["duplicates_list", "a"],
  };
  for (const key of Object.values(keys))
    qc.setQueryData(key, { pages: [], pageParams: [] });
  const file = { id: 1, workspaceId: "a", lastAccessedAt: null };
  qc.setQueryData(["file_get", "a", 1], file);
  renderHook(() => useFileMetaSync(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    ),
  });

  act(() => sent.cb?.({ workspaceId: "a", id: 1, ...patch }));

  const stale = Object.entries(keys)
    .filter(([, key]) => qc.getQueryState(key)?.isInvalidated)
    .map(([name]) => name);
  expect(stale).toEqual(lists);
  expect(qc.getQueryData(["file_get", "a", 1])).toEqual({ ...file, ...patch });
});
