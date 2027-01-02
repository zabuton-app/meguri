import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { HashRouter } from "react-router";
import type { ReactNode } from "react";
import type { FileRow } from "@/ipc/types";
import { fileHref } from "@/lib/fileHref";
import { sampleFileRow } from "@/test/fixtures";
import { createTestQueryClient } from "@/test/renderWithProviders";
import { HOME_ID } from "@shared/workspaceIds";
import { useHomeNav } from "../useHomeNav";

const rows = (...ids: number[]): FileRow[] =>
  ids.map((id) => ({ ...sampleFileRow, id }));

function setup() {
  window.location.hash = "#/";
  const qc = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <HashRouter>{children}</HashRouter>
    </QueryClientProvider>
  );
  const view = renderHook(() => useHomeNav(), { wrapper });
  const go = (path: string) =>
    act(() => {
      window.location.hash = `#${path}`;
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
  const open = (file: FileRow) => go(fileHref(file.id, file.workspaceId));
  const ids = () => view.result.current.nav.items.map((f) => f.id);
  return { qc, go, open, ids, touch: view.result.current.touch };
}

describe("useHomeNav", () => {
  it("follows the module a file was opened from, as it was then", () => {
    const { open, ids, touch } = setup();
    const module = rows(1, 2, 3);
    touch(module[1], module);
    expect(ids()).toEqual([]);
    open(module[1]);
    expect(ids()).toEqual([1, 2, 3]);
    // Stepping to the next file is not opening a card.
    open(module[2]);
    expect(ids()).toEqual([1, 2, 3]);
  });

  it("keeps it while another module's card is used but not opened", () => {
    const { open, ids, touch } = setup();
    const opened = rows(1, 2);
    touch(opened[0], opened);
    open(opened[0]);
    const other = rows(8, 9);
    touch(other[0], other);
    open(opened[1]);
    expect(ids()).toEqual([1, 2]);
  });

  it("tells files of two workspaces with one ID apart", () => {
    const { open, ids, touch } = setup();
    const module = rows(1, 2);
    touch(module[0], module);
    open({ ...module[0], workspaceId: "ws-other" });
    expect(ids()).toEqual([]);
  });

  it("has Home read again what opening a file changed", () => {
    const { qc, go, open } = setup();
    const key = ["files_search", HOME_ID, { sort: "accessed" }];
    const stale = () => qc.getQueryState(key)?.isInvalidated;
    qc.setQueryData(key, { pages: [], pageParams: [] });
    open(rows(1)[0]);
    expect(stale()).toBe(false);
    open(rows(2)[0]);
    expect(stale()).toBe(true);
    qc.setQueryData(key, { pages: [], pageParams: [] });
    go("/");
    expect(stale()).toBe(true);
  });
});
