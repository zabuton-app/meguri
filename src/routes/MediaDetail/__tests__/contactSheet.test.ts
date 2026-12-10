// Where a contact sheet's frames are taken and placed, and how they load (#699).
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTACT_SHEET_WIDTH,
  contactSheetLayout,
  contactSheetTimes,
  loadContactSheetFrames,
} from "../contactSheet";

describe("contactSheetTimes", () => {
  it("spreads the frames evenly, starting a little inside each end", () => {
    expect(contactSheetTimes(160, 16)).toEqual(
      Array.from({ length: 16 }, (_, i) => 5 + i * 10),
    );
  });

  it("keeps the frames of a short video apart", () => {
    const times = contactSheetTimes(5, 25);
    expect(new Set(times).size).toBe(25);
    expect(times[0]).toBe(0.1);
    expect(times[24]).toBe(4.9);
  });
});

describe("contactSheetLayout", () => {
  it.each([3, 4, 5])("fits a %i-wide grid in the sheet's width", (grid) => {
    const layout = contactSheetLayout(grid, 16 / 9);
    expect(layout.width).toBe(CONTACT_SHEET_WIDTH);
    const last = layout.cell(grid * grid - 1);
    expect(last.x + layout.cellW).toBeLessThanOrEqual(CONTACT_SHEET_WIDTH);
    expect(last.y + layout.cellH).toBeLessThan(layout.height);
  });

  it("sizes the cells after the frames' aspect", () => {
    const wide = contactSheetLayout(4, 16 / 9);
    const tall = contactSheetLayout(4, 9 / 16);
    expect(tall.cellW).toBe(wide.cellW);
    expect(tall.cellH).toBeGreaterThan(wide.cellH * 3);
    expect(tall.height).toBeGreaterThan(wide.height);
  });

  it("falls back to 16:9 for an unknown aspect", () => {
    expect(contactSheetLayout(4, NaN).cellH).toBe(
      contactSheetLayout(4, 16 / 9).cellH,
    );
  });
});

describe("loadContactSheetFrames", () => {
  const close = vi.fn();
  const bitmap = (name: string) => ({ name, close }) as unknown as ImageBitmap;

  afterEach(() => {
    vi.unstubAllGlobals();
    close.mockReset();
  });

  function stub(failing: Set<string>) {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          failing.has(url)
            ? new Response(null, { status: 500 })
            : new Response(url),
        ),
      ),
    );
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async (blob: Blob) => bitmap(await blob.text())),
    );
  }

  it("loads the frames in order, reporting each one", async () => {
    stub(new Set());
    const progress: number[] = [];

    const frames = await loadContactSheetFrames(
      ["a", "b", "c"],
      new AbortController().signal,
      (n) => progress.push(n),
    );

    expect(frames.map((f) => (f as unknown as { name: string }).name)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(progress).toEqual([1, 2, 3]);
  });

  it("leaves a frame that fails empty and goes on", async () => {
    stub(new Set(["b"]));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const frames = await loadContactSheetFrames(
      ["a", "b", "c"],
      new AbortController().signal,
      () => {},
    );

    expect(frames[1]).toBeNull();
    expect(frames[2]).not.toBeNull();
  });

  it("stops when aborted and closes what it loaded", async () => {
    stub(new Set());
    const ac = new AbortController();

    await expect(
      loadContactSheetFrames(["a", "b", "c"], ac.signal, (n) => {
        if (n === 2) ac.abort();
      }),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(2);
  });
});
