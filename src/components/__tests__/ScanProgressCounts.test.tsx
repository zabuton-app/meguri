// The scan progress box in the corner: its counts are grouped for the app's
// language, like the counts in the status bar.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { ScanProgress } from "@/components/ScanProgress";
import { renderWithProviders } from "@/test/renderWithProviders";
import { defaultAppStatus } from "@/test/fixtures";

type Progress = { phase: string; done: number; total: number };
const live = vi.hoisted(() => ({
  progress: null as ((p: Progress) => void) | null,
  done: null as (() => void) | null,
  thumbDone: null as ((e: unknown) => void) | null,
}));

vi.mock("@/ipc/client", () => ({
  api: {
    scanCancel: () => Promise.resolve(),
    appStatus: () => Promise.resolve(defaultAppStatus),
  },
  events: {
    onScanProgress: (cb: (p: Progress) => void) => {
      live.progress = cb;
      return () => {
        live.progress = null;
      };
    },
    onThumbDone: (cb: (e: unknown) => void) => {
      live.thumbDone = cb;
      return () => {
        live.thumbDone = null;
      };
    },
    onScanDone: (cb: () => void) => {
      live.done = cb;
      return () => {
        live.done = null;
      };
    },
  },
  ALL_ID: "__all__",
}));

beforeEach(() => {
  live.progress = null;
  live.done = null;
  live.thumbDone = null;
});

describe("ScanProgress counts", () => {
  it("groups both counts once the total is known", () => {
    renderWithProviders(<ScanProgress />);
    act(() => live.progress?.({ phase: "hash", done: 12345, total: 67890 }));
    expect(screen.getByText(/12,345\/67,890/)).toBeTruthy();
    expect(screen.getByText("18%")).toBeTruthy();
  });

  it("groups the running count while the total is not known yet", () => {
    renderWithProviders(<ScanProgress />);
    act(() => live.progress?.({ phase: "walk", done: 12345, total: 0 }));
    const label = screen.getByText(/12,345/);
    expect(label.textContent).not.toContain("/");
    expect(label.textContent).not.toContain("12345");
  });
});
