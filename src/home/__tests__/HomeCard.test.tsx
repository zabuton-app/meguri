import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import type { FileRow } from "@/ipc/types";
import { getFocusedFile, setFocusedFile } from "@/hooks/useFocusedFile";
import { fileHref } from "@/lib/fileHref";
import { mediaSortId } from "@/lib/mediaSortId";
import { sampleFileRow } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const playOrToggle = vi.hoisted(() => vi.fn());
vi.mock("@/ipc/client", () => ({ api: {} }));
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
  it("has its buttons only while it is pointed at or focused", () => {
    setup({ favorite: 1 });
    expect(screen.queryAllByRole("button")).toEqual([]);
    act(() => screen.getByRole("link").focus());
    expect(
      screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Remove from favorites", "Add to Watch Later"]);
  });
});
