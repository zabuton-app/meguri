// The status bar: the scope's total, the folders and files the view shows on
// the left; last scan and processing on the right.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, screen, within } from "@testing-library/react";
import { StatusBar } from "@/components/StatusBar";
import { setListCounts } from "@/hooks/useListCounts";
import { defaultAppStatus } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const live = vi.hoisted(() => ({
  listeners: 0,
  progress: null as ((p: Progress) => void) | null,
}));
interface Progress {
  phase: string;
  done: number;
  total: number;
}
const listen = vi.hoisted(() => () => {
  live.listeners++;
  return () => {
    live.listeners--;
  };
});
const listenProgress = vi.hoisted(() => (cb: (p: Progress) => void) => {
  live.progress = cb;
  live.listeners++;
  return () => {
    live.listeners--;
    if (live.progress === cb) live.progress = null;
  };
});

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => Promise.resolve(defaultAppStatus),
    workspaceStats: () =>
      Promise.resolve({ fileCount: 1234, lastScanAt: null }),
    commandJobs: () => Promise.resolve([]),
  },
  events: {
    onScanProgress: listenProgress,
    onScanDone: listen,
    onWorkspaceChanged: listen,
    onCommandJobs: listen,
    onCommandsChanged: listen,
  },
  ALL_ID: "__all__",
}));

afterEach(() => setListCounts(null));

const bar = () => screen.getByRole("contentinfo", { name: "Status bar" });

describe("StatusBar counts", () => {
  it("shows the total as what is shown when nothing narrows the view", async () => {
    renderWithProviders(<StatusBar />);
    expect(await screen.findByText("1,234 files in total")).toBeTruthy();
    expect(screen.getByText("1,234 shown")).toBeTruthy();
    expect(screen.queryByText(/folders$/)).toBeNull();
  });

  it("shows a browsed folder's folders and files", async () => {
    renderWithProviders(<StatusBar />);
    await screen.findByText("1,234 files in total");
    act(() => setListCounts({ files: 8, more: false, folders: 3 }));
    expect(screen.getByText("3 folders")).toBeTruthy();
    expect(screen.getByText("8 shown")).toBeTruthy();
  });

  it("marks a count that more pages would raise", async () => {
    renderWithProviders(<StatusBar />);
    await screen.findByText("1,234 files in total");
    act(() => setListCounts({ files: 500, more: true, folders: null }));
    expect(screen.getByText("500+ shown")).toBeTruthy();
  });

  it("puts the last scan on the right, beside the processing status", async () => {
    renderWithProviders(<StatusBar />);
    await screen.findByText("1,234 files in total");
    const [left, right] = Array.from(bar().children);
    expect(within(left as HTMLElement).queryByText(/Last scan/)).toBeNull();
    expect(within(right as HTMLElement).getByText(/Last scan/)).toBeTruthy();
  });

  it("groups the digits of the scan's counts for the app's language", async () => {
    renderWithProviders(<StatusBar />);
    await screen.findByText("1,234 files in total");
    act(() => live.progress?.({ phase: "hash", done: 12345, total: 67890 }));
    expect(await screen.findByText(/12,345\/67,890/)).toBeTruthy();
  });

  it("groups the running count while the total is not known yet", async () => {
    renderWithProviders(<StatusBar />);
    await screen.findByText("1,234 files in total");
    act(() => live.progress?.({ phase: "hash", done: 12345, total: 0 }));
    const label = await screen.findByText(/12,345/);
    expect(label.textContent).not.toContain("/");
    expect(label.textContent).not.toContain("12345");
  });

  // A cleanup that runs in the same tick as the subscription (StrictMode's
  // replay, a quick unmount) must still take every listener down (#271).
  it("removes its event listeners when unmounted right after mounting", () => {
    const { unmount } = renderWithProviders(<StatusBar />);
    // Scan progress, scan done, workspace changed, the command jobs and the
    // commands.
    expect(live.listeners).toBe(5);
    unmount();
    expect(live.listeners).toBe(0);
  });
});
