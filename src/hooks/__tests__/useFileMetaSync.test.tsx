// A favorite or rating changed from a phone reaches what this window already
// shows, without a refetch.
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
