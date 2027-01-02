import { describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { ScanProgress } from "@/components/ScanProgress";
import { renderWithProviders } from "@/test/renderWithProviders";

type ProgressEvent = { phase: string; done: number; total: number };
const live = vi.hoisted(() => ({
  emit: undefined as ((event: ProgressEvent) => void) | undefined,
}));

vi.mock("@/ipc/client", () => ({
  api: { scanCancel: vi.fn() },
  events: {
    onScanProgress: (cb: (event: ProgressEvent) => void) => {
      live.emit = cb;
      return () => {};
    },
    onThumbDone: () => () => {},
    onScanDone: () => () => {},
  },
  ALL_ID: "__all__",
}));

describe("ScanProgress progress bar", () => {
  it("exposes value when total is known", () => {
    renderWithProviders(<ScanProgress />);
    act(() => live.emit?.({ phase: "hash", done: 3, total: 4 }));
    const bar = screen.getByRole("progressbar", { name: "Checking files" });
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(bar.getAttribute("aria-valuenow")).toBe("75");
  });

  it("has no value while total is unknown", () => {
    renderWithProviders(<ScanProgress />);
    act(() => live.emit?.({ phase: "walk", done: 5, total: 0 }));
    const bar = screen.getByRole("progressbar", { name: "Enumerating files" });
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
  });
});
