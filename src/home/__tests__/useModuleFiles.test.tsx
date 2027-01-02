import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { FileRow, SearchQuery, WorkspacesList } from "@/ipc/types";
import { invalidateFileCaches } from "@/lib/queryCache";
import {
  markShown,
  resetShownForTest,
  shownThisSession,
} from "@/routes/Discover/utils";
import { defaultWorkspacesList, sampleFileRow, WS_ID } from "@/test/fixtures";
import { createTestQueryClient } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  filesSearch: vi.fn<(q: SearchQuery) => Promise<unknown>>(),
  filesRandom: vi.fn<(...a: unknown[]) => Promise<FileRow[]>>(),
  workspacesList: vi.fn<() => Promise<WorkspacesList>>(),
  scanUnreadableWorkspaces: vi.fn<() => Promise<string[]>>(),
}));
vi.mock("@/ipc/client", () => ({
  api: mocks,
  COLLECTION_ID_PREFIX: "collection:",
}));

const { useModuleFiles } = await import("../useModuleFiles");
const { QUERY_FILTERS, SUGGESTIONS_KEY } = await import("../modules");

const row = (id: number, over: Partial<FileRow> = {}): FileRow => ({
  ...sampleFileRow,
  id,
  lastAccessedAt: 100,
  ...over,
});
const ids = (files: FileRow[]) => files.map((f) => f.id);

function setup(
  query: keyof typeof QUERY_FILTERS,
  qc: QueryClient = createTestQueryClient(),
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return {
    qc,
    ...renderHook(() => useModuleFiles(query, QUERY_FILTERS[query]), {
      wrapper,
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetShownForTest();
  mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
  mocks.scanUnreadableWorkspaces.mockResolvedValue([]);
  mocks.filesSearch.mockResolvedValue({ items: [row(1)], nextCursor: 60 });
  mocks.filesRandom.mockResolvedValue([row(1), row(2)]);
});

describe("a module's files", () => {
  it("come from its query, 60 at most", async () => {
    const { result } = setup("favorites");
    await waitFor(() => expect(ids(result.current.files)).toEqual([1]));
    expect(mocks.filesSearch.mock.calls).toEqual([
      [
        {
          favorite: true,
          sort: "addedAt",
          sortDir: "desc",
          limit: 60,
        },
      ],
    ]);
  });

  it.each(["opened", "music"] as const)(
    "leave out files never opened from %s",
    async (query) => {
      mocks.filesSearch.mockResolvedValue({
        items: [row(1), row(2, { lastAccessedAt: null })],
        nextCursor: null,
      });
      const { result } = setup(query);
      await waitFor(() => expect(ids(result.current.files)).toEqual([1]));
    },
  );

  describe("with one content in several places", () => {
    const copies = [
      row(1, { contentHash: "a" }),
      row(2, { contentHash: "b" }),
      row(3, { contentHash: "a", workspaceId: "ws-other" }),
      row(4, { contentHash: "a" }),
      // Not hashed yet: nothing says they are the same.
      row(5, { contentHash: null }),
      row(6, { contentHash: null }),
    ];

    it.each(["opened", "suggestions"] as const)(
      "show it once in %s",
      async (query) => {
        mocks.filesSearch.mockResolvedValue({
          items: copies,
          nextCursor: null,
        });
        mocks.filesRandom.mockResolvedValue(copies);
        const { result } = setup(query);
        await waitFor(() =>
          expect(ids(result.current.files)).toEqual([1, 2, 5, 6]),
        );
      },
    );

    it("prefer a copy that can be read, in the first one's place", async () => {
      mocks.scanUnreadableWorkspaces.mockResolvedValue([WS_ID]);
      mocks.filesSearch.mockResolvedValue({ items: copies, nextCursor: null });
      const { result } = setup("opened");
      // Content with no readable copy stays.
      await waitFor(() =>
        expect(ids(result.current.files)).toEqual([3, 2, 5, 6]),
      );
    });
  });

  it("leave with their workspace", async () => {
    mocks.filesRandom.mockResolvedValue([
      row(1),
      row(2, { workspaceId: "ws-other" }),
    ]);
    const { result, qc } = setup("suggestions");
    await waitFor(() => expect(ids(result.current.files)).toEqual([1, 2]));
    act(() => {
      qc.setQueryData<WorkspacesList>(["workspaces_list"], {
        ...defaultWorkspacesList,
        workspaces: defaultWorkspacesList.workspaces.filter(
          (w) => w.id === WS_ID,
        ),
      });
    });
    await waitFor(() => expect(ids(result.current.files)).toEqual([1]));
  });

  it("report a failure and load again on reload", async () => {
    mocks.filesSearch.mockRejectedValueOnce(new Error("no"));
    const { result } = setup("continue");
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.loading).toBe(false);
    act(() => result.current.reload());
    await waitFor(() => expect(ids(result.current.files)).toEqual([1]));
    expect(result.current.error).toBeNull();
  });
});

describe("the suggestions", () => {
  it("are forgotten files, drawn past those already shown", async () => {
    markShown(row(9));
    const { result } = setup("suggestions");
    await waitFor(() => expect(ids(result.current.files)).toEqual([1, 2]));
    expect(mocks.filesRandom).toHaveBeenCalledWith(
      { limit: 60 },
      shownThisSession(),
      "forgotten",
    );
  });

  it("stay as drawn while files change and Home comes and goes", async () => {
    const { result, qc, unmount } = setup("suggestions");
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    await act(async () => {
      invalidateFileCaches(qc);
      await qc.invalidateQueries({ queryKey: SUGGESTIONS_KEY });
    });
    unmount();
    const again = setup("suggestions", qc);
    expect(again.result.current.files).toHaveLength(2);
    expect(mocks.filesRandom).toHaveBeenCalledTimes(1);
  });

  it("are drawn anew on reload", async () => {
    const { result } = setup("suggestions");
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    mocks.filesRandom.mockResolvedValue([row(3)]);
    act(() => result.current.reload());
    await waitFor(() => expect(ids(result.current.files)).toEqual([3]));
  });

  it("fill once there is something to suggest", async () => {
    mocks.filesRandom.mockResolvedValueOnce([]);
    const { result, qc } = setup("suggestions");
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.files).toEqual([]);
    await act(() => qc.invalidateQueries({ queryKey: SUGGESTIONS_KEY }));
    await waitFor(() => expect(result.current.files).toHaveLength(2));
  });

  it("are none for a deleted smart collection, whatever another one found", async () => {
    const qc = createTestQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    // No condition of its own: the same search as having none at all.
    const all = renderHook(() => useModuleFiles("saved:all", {}), { wrapper });
    await waitFor(() => expect(all.result.current.files).toHaveLength(1));
    const gone = renderHook(() => useModuleFiles("saved:gone", null), {
      wrapper,
    });
    expect(gone.result.current.files).toEqual([]);
  });
});
