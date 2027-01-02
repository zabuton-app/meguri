import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { FileRow } from "@/ipc/types";
import { getFocusedFile, setFocusedFile } from "@/hooks/useFocusedFile";
import { fileHref } from "@/lib/fileHref";
import { mediaSortId } from "@/lib/mediaSortId";
import { sampleFileRow } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const playOrToggle = vi.hoisted(() => vi.fn());
const fileSetRating = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@/ipc/client", () => ({ api: { fileSetRating } }));
vi.mock("@/audio/useAudioPlayer", async (original) => ({
  ...(await original<object>()),
  useAudioActions: () => ({ playOrToggle, isCurrent: () => false }),
}));

const { HomeCard } = await import("../HomeCard");

const WATCH_LATER = { id: "watch-later", has: () => false };

function setup(
  over: Partial<FileRow> = {},
  props: Partial<Parameters<typeof HomeCard>[0]> = {},
) {
  const file = { ...sampleFileRow, ...over };
  const view = renderWithProviders(
    <HomeCard
      file={file}
      mediaBase="http://media"
      detail="4 min left"
      variant="caption"
      tabIndex={0}
      active
      watchLater={WATCH_LATER}
      {...props}
    />,
  );
  return { file, ...view };
}

beforeEach(() => {
  vi.clearAllMocks();
  act(() => setFocusedFile(null));
});

describe("HomeCard", () => {
  it("links to the file, named after it, with its detail", () => {
    const { file, container } = setup();
    const link = screen.getByRole("link", { name: "sample.mp4" });
    expect(link.getAttribute("href")).toBe(
      `#${fileHref(file.id, file.workspaceId)}`,
    );
    expect(screen.getByText("4 min left")).toBeTruthy();
    expect(
      container.querySelector(`[data-file-key="${mediaSortId(file)}"]`),
    ).toBeTruthy();
  });

  it("shows the rating, which can be set while it is in use", async () => {
    const { file, container } = setup({ rating: 3 });
    const stars = screen.getByRole("img", { name: "Rated 3 of 5" });
    // Buttons cannot be inside a link.
    expect(screen.getByRole("link").contains(stars)).toBe(false);
    expect(screen.queryByRole("button", { name: "4 stars" })).toBeNull();
    fireEvent.mouseEnter(container.querySelector("[data-file-key]")!);
    fireEvent.click(screen.getByRole("button", { name: "4 stars" }));
    await waitFor(() => expect(fileSetRating).toHaveBeenCalledOnce());
    expect(fileSetRating).toHaveBeenCalledWith(file.id, file.workspaceId, 4);
  });

  it("leaves a picture of the wall clear until it is rated or in use", () => {
    const { container } = setup({ rating: 0 }, { variant: "overlay" });
    expect(screen.queryByRole("img", { name: /^Rated/ })).toBeNull();
    fireEvent.mouseEnter(container.querySelector("[data-file-key]")!);
    expect(screen.getByRole("button", { name: "1 stars" })).toBeTruthy();
  });

  it("shows the rating of a picture of the wall", () => {
    setup({ rating: 2 }, { variant: "overlay" });
    expect(screen.getByRole("img", { name: "Rated 2 of 5" })).toBeTruthy();
  });

  it("is a row of a list, as far as a stylesheet can tell", () => {
    const { container } = setup({ rating: 3 }, { variant: "row" });
    const row = container.querySelector('[data-slot="media-row"]')!;
    expect(container.querySelector('[data-slot="media-card"]')).toBeNull();
    expect(row.textContent).toContain("sample.mp4");
    expect(row.textContent).toContain("4 min left");
    expect(screen.getByRole("img", { name: "Rated 3 of 5" })).toBeTruthy();
  });

  it("gives a narrow row's second line to the detail, or else to the stars", () => {
    const stars = () =>
      screen.getByRole("img", { name: "Rated 3 of 5" }).closest(".absolute")!;
    const { unmount } = setup({ rating: 3 }, { variant: "row" });
    expect(stars().classList.contains("hidden")).toBe(true);
    unmount();
    setup({ rating: 3 }, { variant: "row", detail: "" });
    expect(stars().classList.contains("hidden")).toBe(false);
  });

  it("has a line for the stars in a large row, however narrow", () => {
    const { container } = setup({ rating: 3 }, { variant: "row-large" });
    expect(container.querySelector('[data-slot="media-row"]')).toBeTruthy();
    expect(screen.getByText("4 min left")).toBeTruthy();
    const stars = screen.getByRole("img", { name: "Rated 3 of 5" });
    expect(stars.closest(".hidden")).toBeNull();
  });

  it("plays audio in the bar instead of opening it", () => {
    const { file } = setup({ kind: "audio", relPath: "song.mp3" });
    fireEvent.click(screen.getByRole("link", { name: "song.mp3" }));
    expect(playOrToggle).toHaveBeenCalledWith(file, file.workspaceId);
    expect(window.location.hash).toBe("#/");
  });

  it("reports that it was shown, once", () => {
    const onShown = vi.fn();
    const { file, rerender } = setup({}, { onShown });
    rerender(
      <HomeCard
        file={{ ...file, favorite: 1 }}
        mediaBase="http://media"
        detail=""
        variant="caption"
        tabIndex={0}
        active
        watchLater={WATCH_LATER}
        onShown={onShown}
      />,
    );
    expect(onShown.mock.calls).toEqual([[file]]);
  });

  it("is the focused file while it has the focus", () => {
    const { file } = setup();
    const link = screen.getByRole("link");
    act(() => link.focus());
    expect(getFocusedFile()).toEqual(file);
    act(() => link.blur());
    expect(getFocusedFile()).toBeNull();
  });

  it("stops being the focused file when it goes away", () => {
    const { unmount } = setup();
    act(() => screen.getByRole("link").focus());
    unmount();
    expect(getFocusedFile()).toBeNull();
  });

  // A module is one tab stop: a heart on every favorite would be one each.
  it("keeps a favorite's heart, out of the tab order until it is in use", () => {
    setup({ favorite: 1 });
    const heart = screen.getByRole("button", { name: "Remove from favorites" });
    expect(heart.tabIndex).toBe(-1);
    act(() => screen.getByRole("link").focus());
    expect(heart.isConnected).toBe(true);
    expect(heart.tabIndex).toBe(0);
  });

  it("keeps the clock of a file queued for later, in the same way", () => {
    setup({}, { watchLater: { ...WATCH_LATER, has: () => true } });
    const clock = screen.getByRole("button", {
      name: "Remove from Watch Later",
    });
    expect(clock.tabIndex).toBe(-1);
    act(() => screen.getByRole("link").focus());
    expect(clock.isConnected).toBe(true);
    expect(clock.tabIndex).toBe(0);
  });

  it("has its other buttons only while it is pointed at or focused", () => {
    setup({ favorite: 0 });
    expect(screen.queryAllByRole("button")).toEqual([]);
    act(() => screen.getByRole("link").focus());
    expect(
      screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")),
    ).toEqual([
      "Add to favorites",
      "Add to Watch Later",
      ...[1, 2, 3, 4, 5].map((n) => `${n} stars`),
    ]);
  });
});
