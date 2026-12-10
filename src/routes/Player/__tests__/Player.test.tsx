// @vitest-environment jsdom
// happy-dom's Animation.cancel() leaves its finished promise rejected and unhandled.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MediaNavProvider, type MediaNav } from "@/components/MediaNavContext";
import Player from "@/routes/Player";
import type { FileDetail, FileRow } from "@/ipc/types";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileDetail,
  sampleFileRow,
  WS_ID,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";
import { isImmersiveViewOpen } from "@/components/immersiveView";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn(),
  fileGet: vi.fn(),
  fileRecordPlay: vi.fn(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => mocks.appStatus(),
    fileGet: (id: number, ws: string) => mocks.fileGet(id, ws),
    fileRecordPlay: (...args: unknown[]) => mocks.fileRecordPlay(...args),
    openExternal: vi.fn().mockResolvedValue(undefined),
    workspacesList: () => Promise.resolve(defaultWorkspacesList),
  },
  events: {},
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

function row(id: number, kind: "video" | "image"): FileRow {
  return {
    ...sampleFileRow,
    id,
    kind,
    relPath:
      kind === "image" ? `photos/pic-${id}.jpg` : `videos/clip-${id}.mp4`,
  };
}

function detailFor(id: number, kind: "video" | "image"): FileDetail {
  return { ...sampleFileDetail, ...row(id, kind) };
}

function nav(items: FileRow[], overrides: Partial<MediaNav> = {}): MediaNav {
  return {
    items,
    listOffset: 0,
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchPreviousPage: vi.fn(),
    hasPreviousPage: false,
    isFetchingPreviousPage: false,
    ...overrides,
  };
}

function renderPlayer(items: FileRow[], overrides?: Partial<MediaNav>) {
  return renderWithProviders(
    <MediaNavProvider value={nav(items, overrides)}>
      <Player />
    </MediaNavProvider>,
    { route: "/play" },
  );
}

/** Seed the persisted preferences the player reads on mount. */
function setPrefs(prefs: Record<string, unknown>) {
  localStorage.setItem("meguri.prefs", JSON.stringify(prefs));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.appStatus.mockResolvedValue(defaultAppStatus);
  mocks.fileGet.mockImplementation((id: number) =>
    Promise.resolve(detailFor(id, id % 2 === 0 ? "image" : "video")),
  );
  mocks.fileRecordPlay.mockResolvedValue(undefined);
});

describe("Player chrome", () => {
  it("shows playback controls and the one way out to the detail view", async () => {
    renderPlayer([row(1, "video"), row(2, "image")]);
    await screen.findByLabelText("Play (Space)");
    expect(screen.getByLabelText("Next (N)")).toBeTruthy();
    expect(screen.getByLabelText("Previous (P)")).toBeTruthy();
    expect(screen.getByLabelText("Shuffle (S)")).toBeTruthy();
    expect(screen.getByLabelText("Repeat")).toBeTruthy();
    expect(screen.getByLabelText("Exit playback (Esc)")).toBeTruthy();
    expect(screen.getByLabelText("Open details (I)")).toBeTruthy();
  });

  it("shows no manual-browsing affordances beyond the detail button (FR-022)", async () => {
    renderPlayer([row(1, "video"), row(2, "image")]);
    await screen.findByLabelText("Play (Space)");
    // The detail button is the single exception, and it is a button that parks
    // the pass on its way out — not a bare link that would strand playback.
    expect(document.querySelectorAll("a")).toHaveLength(0);
    // No favorite / rating / tag editing, no scene rail, no open-externally.
    for (const label of [
      "Add to favorites",
      "Remove from favorites",
      "Open in external player",
      "Save current frame as an image",
    ]) {
      expect(screen.queryByLabelText(label)).toBeNull();
      expect(screen.queryByTitle(label)).toBeNull();
    }
  });

  it("names the folder it plays, from the workspace down", async () => {
    renderPlayer([row(1, "video")], { folder: "Albums/2024" });
    await screen.findByText("clip-1.mp4");
    await waitFor(() =>
      expect(screen.getByTestId("folder-scope").textContent).toBe(
        "Media / Albums / 2024",
      ),
    );
    expect(screen.getByTestId("folder-scope").getAttribute("aria-label")).toBe(
      "Playing \u201cMedia / Albums / 2024\u201d",
    );
  });

  it("names no folder when playing a list", async () => {
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    expect(screen.queryByTestId("folder-scope")).toBeNull();
  });

  it("names the current file, and only by its file name", async () => {
    renderPlayer([row(1, "video")]);
    expect(await screen.findByText("clip-1.mp4")).toBeTruthy();
  });

  it("reports progress through the queue", async () => {
    renderPlayer([row(1, "video"), row(2, "image"), row(3, "video")]);
    expect(await screen.findByText("1 / 3")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Next (N)"));
    expect(await screen.findByText("2 / 3")).toBeTruthy();
  });

  it("disables Previous until something has played", async () => {
    renderPlayer([row(1, "video"), row(2, "image")]);
    const prev = await screen.findByLabelText("Previous (P)");
    expect(prev).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByLabelText("Next (N)"));
    await waitFor(() => {
      expect(screen.getByLabelText("Previous (P)")).toHaveProperty(
        "disabled",
        false,
      );
    });
  });
});

describe("Player keyboard control", () => {
  it("wakes the control bar on a shortcut, so a keypress has an answer", async () => {
    // Shortcuts are handled on window; the root's own onKeyDown never sees them
    // because focus sits on <body>, so nothing used to bring the bar back.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPlayer([row(1, "video"), row(3, "video")]);
      await screen.findByLabelText("Next (N)");
      const chrome = () =>
        document.querySelector('[data-slot="player-chrome"]');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });
      expect(chrome()?.className).toContain("opacity-0");
      fireEvent.keyDown(window, { code: "KeyS" });
      expect(chrome()?.className).toContain("opacity-100");
    } finally {
      vi.useRealTimers();
    }
  });

  it("restarts the countdown when a control is pressed", async () => {
    // The bar used to keep counting from the last mouse *movement*, so pressing
    // Next and then holding still made it vanish moments later.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPlayer([row(1, "video"), row(3, "video")]);
      const nextButton = await screen.findByLabelText("Next (N)");
      const chrome = () =>
        document.querySelector('[data-slot="player-chrome"]');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      fireEvent.pointerDown(nextButton);
      // Past the point the original countdown would have expired.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(chrome()?.className).toContain("opacity-100");
      // And it still goes away once the new countdown runs out.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      expect(chrome()?.className).toContain("opacity-0");
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves focus into the player on open and keeps its keys working", async () => {
    renderPlayer([row(1, "video"), row(3, "video"), row(5, "video")]);
    await screen.findByText("1 / 3");
    const panel = screen.getByTestId("player-panel");
    expect(panel.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(window, { code: "KeyN" });
    expect(await screen.findByText("2 / 3")).toBeTruthy();
  });

  it("steps forward on N and back on P", async () => {
    renderPlayer([row(1, "video"), row(3, "video"), row(5, "video")]);
    await screen.findByText("1 / 3");
    fireEvent.keyDown(window, { code: "KeyN" });
    expect(await screen.findByText("2 / 3")).toBeTruthy();
    fireEvent.keyDown(window, { code: "KeyP" });
    expect(await screen.findByText("1 / 3")).toBeTruthy();
  });

  it("leaves the keys to a dialog open over it", async () => {
    renderPlayer([row(1, "video"), row(3, "video"), row(5, "video")]);
    await screen.findByText("1 / 3");
    // The shortcuts overlay, or a confirm dialog, on top of the player (#268).
    const layer = document.createElement("div");
    layer.setAttribute("role", "dialog");
    document.body.append(layer);
    fireEvent.keyDown(window, { code: "KeyN" });
    expect(screen.getByText("1 / 3")).toBeTruthy();
    layer.remove();
    fireEvent.keyDown(window, { code: "KeyN" });
    expect(await screen.findByText("2 / 3")).toBeTruthy();
  });

  it("closes on a click on the backdrop, not on the panel", async () => {
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    const panel = screen.getByTestId("player-panel");
    fireEvent.click(panel);
    expect(window.location.hash).toBe("#/play");
    fireEvent.click(panel.parentElement!);
    await waitFor(() => expect(window.location.hash).toBe("#/"));
  });

  it("covers the whole window, title bar included, while it is open", async () => {
    const { unmount } = renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    const backdrop = screen.getByTestId("player-panel").parentElement!;
    expect(backdrop.classList).toContain("modal-backdrop-full");
    // The title bar's window buttons step aside meanwhile.
    expect(isImmersiveViewOpen()).toBe(true);
    unmount();
    expect(isImmersiveViewOpen()).toBe(false);
  });

  it("stays open when a layer on top claimed the Escape", async () => {
    renderPlayer([row(1, "video"), row(3, "video")]);
    await screen.findByText("1 / 2");
    // What the shortcuts overlay and Radix's command menu do: take the key in
    // the capture phase, mark it as theirs and close themselves.
    const claim = (e: KeyboardEvent) => e.preventDefault();
    window.addEventListener("keydown", claim, true);
    try {
      fireEvent.keyDown(window, { code: "Escape", key: "Escape" });
    } finally {
      window.removeEventListener("keydown", claim, true);
    }
    // Leaving the player navigates to "/"; it is still on /play.
    expect(window.location.hash).toBe("#/play");
    // An Esc nobody claimed still leaves.
    fireEvent.keyDown(window, { code: "Escape", key: "Escape" });
    await waitFor(() => expect(window.location.hash).toBe("#/"));
  });

  it("steps with the arrow keys while an image is on screen", async () => {
    renderPlayer([row(2, "image"), row(4, "image")]);
    await screen.findByText("1 / 2");
    fireEvent.keyDown(window, { code: "ArrowRight" });
    expect(await screen.findByText("2 / 2")).toBeTruthy();
    fireEvent.keyDown(window, { code: "ArrowLeft" });
    expect(await screen.findByText("1 / 2")).toBeTruthy();
  });

  it("toggles pause on Space for images", async () => {
    renderPlayer([row(2, "image")]);
    await screen.findByLabelText("Pause (Space)");
    fireEvent.keyDown(window, { code: "KeyS" });
    fireEvent.keyDown(window, { code: "Space" });
    expect(await screen.findByLabelText("Play (Space)")).toBeTruthy();
  });

  it("toggles shuffle on S and persists the choice", async () => {
    renderPlayer([row(1, "video"), row(3, "video")]);
    const shuffle = await screen.findByLabelText("Shuffle (S)");
    expect(shuffle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(window, { code: "KeyS" });
    await waitFor(() => {
      expect(
        screen.getByLabelText("Shuffle (S)").getAttribute("aria-pressed"),
      ).toBe("true");
    });
    expect(localStorage.getItem("meguri.prefs")).toContain(
      '"playlistShuffle":true',
    );
  });

  it("ignores keys while a text field has focus", async () => {
    renderPlayer([row(1, "video"), row(3, "video")]);
    await screen.findByText("1 / 2");
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(window, { code: "KeyN" });
    expect(await screen.findByText("1 / 2")).toBeTruthy();
    input.remove();
  });
});

describe("Player video chrome", () => {
  /** Let the <video> report itself as loaded, which is what reveals its chrome. */
  function loadVideo() {
    const video = document.querySelector("video");
    expect(video).not.toBeNull();
    fireEvent.loadedMetadata(video!);
  }

  it("never shows the video's own controls on top of the player's", async () => {
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    loadVideo();
    // Paused (jsdom never actually plays), which is exactly when the video
    // player would otherwise raise its centre play button and control bar.
    expect(screen.queryByTitle("Play")).toBeNull();
    expect(screen.queryByTitle("Seek")).toBeNull();
    // The player's own bar carries the volume control; the video must not add
    // a second one behind it.
    expect(screen.getAllByTitle("Volume")).toHaveLength(1);
    // The player has a fullscreen control of its own; the video must not add a
    // second one behind it.
    expect(screen.getAllByTitle("Fullscreen (F)")).toHaveLength(1);
    expect(screen.getByLabelText("Fullscreen (F)")).toBeTruthy();
  });

  it("hands the video the whole stage instead of boxing it to its ratio", async () => {
    // The detail view's aspect-ratio box and 78vh cap leave room for metadata
    // below; in the player they only show up as bands above and below the video.
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    const video = document.querySelector("video");
    // The stage holds the picture's holder, which holds the video.
    const stage = video?.parentElement?.parentElement;
    expect(stage?.style.aspectRatio).toBeFalsy();
    expect(stage?.className).not.toContain("max-h-[78vh]");
    expect(video?.className).not.toContain("max-h-[78vh]");
  });

  it("lets the blurred backdrop show through the letterbox bars", async () => {
    // The stage paints a blurred cover of the same file behind the media; an
    // opaque video wrapper would hide it and leave flat black bars instead.
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    const stage = document.querySelector("video")?.parentElement?.parentElement;
    expect(stage?.className).not.toContain("bg-black");
  });

  it("grounds the stage in black under a dark appearance", async () => {
    localStorage.setItem("meguri.theme", "gruvbox-dark");
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    expect(document.querySelectorAll(".bg-white")).toHaveLength(0);
    expect(document.querySelectorAll(".bg-black").length).toBeGreaterThan(0);
  });

  it("grounds the stage in white under a light appearance", async () => {
    // A transparent image is composited straight onto the ground, so a fixed
    // black would swallow light artwork for anyone working in a light theme.
    localStorage.setItem("meguri.theme", "gruvbox-light");
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    expect(document.querySelectorAll(".bg-black")).toHaveLength(0);
    expect(document.querySelectorAll(".bg-white").length).toBeGreaterThan(0);
  });

  it("keeps the video's controls hidden after a play/pause keypress", async () => {
    // "K" is the video player's own play/pause chord; it used to surface the
    // chrome the playlist player deliberately replaces.
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    loadVideo();
    fireEvent.keyDown(window, { code: "KeyK" });
    expect(screen.queryByTitle("Play")).toBeNull();
    expect(screen.getAllByTitle("Volume")).toHaveLength(1);
  });
});

describe("Player resume notice", () => {
  it("shows where it resumed as part of the chrome, so it takes clicks", async () => {
    // The chrome is a layer over the whole stage: a notice beside it, not in
    // it, sat under it and took no clicks.
    mocks.fileGet.mockResolvedValue({
      ...detailFor(1, "video"),
      duration: 120,
      resumePosition: 42,
    });
    renderPlayer([row(1, "video")]);
    const startOver = await screen.findByRole("button", { name: /Start over/ });
    expect(startOver.closest("[data-slot='player-chrome']")).not.toBeNull();
  });
});

describe("Player fullscreen", () => {
  it("does not take over the screen on its own", async () => {
    const request = vi.fn();
    Element.prototype.requestFullscreen = request;
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    expect(request).not.toHaveBeenCalled();
  });

  it("offers full screen as a control instead", async () => {
    const request = vi.fn().mockResolvedValue(undefined);
    Element.prototype.requestFullscreen = request;
    renderPlayer([row(1, "video")]);
    fireEvent.click(await screen.findByLabelText("Fullscreen (F)"));
    expect(request).toHaveBeenCalled();
  });

  it("takes the panel full screen, not the backdrop around it", async () => {
    const request = vi.fn().mockResolvedValue(undefined);
    Element.prototype.requestFullscreen = request;
    renderPlayer([row(1, "video")]);
    fireEvent.click(await screen.findByLabelText("Fullscreen (F)"));
    expect(request.mock.contexts[0]).toBe(screen.getByTestId("player-panel"));
  });

  it("toggles full screen on F", async () => {
    const request = vi.fn().mockResolvedValue(undefined);
    Element.prototype.requestFullscreen = request;
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    fireEvent.keyDown(window, { code: "KeyF" });
    expect(request).toHaveBeenCalled();
  });

  it("keeps playing when full screen is left", async () => {
    renderPlayer([row(1, "video"), row(3, "video")]);
    await screen.findByText("1 / 2");
    // Whatever route the user took out of full screen, the queue is untouched.
    fireEvent(document, new Event("fullscreenchange"));
    expect(screen.getByText("1 / 2")).toBeTruthy();
    expect(screen.getByLabelText("Next (N)")).toBeTruthy();
  });
});

describe("Player size", () => {
  it("toggles between the large and the compact panel, and remembers it", async () => {
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    const panel = screen.getByTestId("player-panel");
    expect(panel.classList).toContain("flex-1");
    fireEvent.click(screen.getByLabelText("Shrink modal"));
    expect(panel.classList).toContain("max-w-4xl");
    expect(panel.classList).not.toContain("flex-1");
    // The size Discover and the file details share.
    expect(localStorage.getItem("meguri.media.modalSize")).toBe("small");
    fireEvent.click(screen.getByLabelText("Enlarge modal"));
    expect(panel.classList).toContain("flex-1");
    expect(localStorage.getItem("meguri.media.modalSize")).toBe("large");
  });

  it("opens at the size Discover and the file details last used", async () => {
    localStorage.setItem("meguri.media.modalSize", "small");
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    expect(screen.getByTestId("player-panel").classList).toContain("max-w-4xl");
    expect(screen.getByLabelText("Enlarge modal")).toBeTruthy();
  });

  it("hides the size toggle in full screen, which takes the screen anyway", async () => {
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    const panel = screen.getByTestId("player-panel");
    expect(screen.getByLabelText("Shrink modal")).toBeTruthy();
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => panel,
    });
    try {
      fireEvent(document, new Event("fullscreenchange"));
      await waitFor(() =>
        expect(screen.queryByLabelText("Shrink modal")).toBeNull(),
      );
    } finally {
      // Out of full screen again (and nothing for unmount to exit).
      delete (document as { fullscreenElement?: unknown }).fullscreenElement;
    }
    fireEvent(document, new Event("fullscreenchange"));
    await waitFor(() =>
      expect(screen.getByLabelText("Shrink modal")).toBeTruthy(),
    );
  });
});

describe("Player paging keys", () => {
  it("steps with the preset's paging chords", async () => {
    // Default "normal" preset: [ and ] page between files elsewhere in the app.
    renderPlayer([row(1, "video"), row(3, "video"), row(5, "video")]);
    await screen.findByText("1 / 3");
    fireEvent.keyDown(window, { code: "BracketRight", key: "]" });
    expect(await screen.findByText("2 / 3")).toBeTruthy();
    fireEvent.keyDown(window, { code: "BracketLeft", key: "[" });
    expect(await screen.findByText("1 / 3")).toBeTruthy();
  });

  it("follows the configured preset rather than a fixed pair of keys", async () => {
    setPrefs({ keybindingPreset: "vim" });
    renderPlayer([row(1, "video"), row(3, "video")]);
    await screen.findByText("1 / 2");
    fireEvent.keyDown(window, { code: "KeyL", key: "l" });
    expect(await screen.findByText("2 / 2")).toBeTruthy();
    fireEvent.keyDown(window, { code: "KeyH", key: "h" });
    expect(await screen.findByText("1 / 2")).toBeTruthy();
  });

  it("leaves the normal preset's chords inert under another preset", async () => {
    setPrefs({ keybindingPreset: "vim" });
    renderPlayer([row(1, "video"), row(3, "video")]);
    await screen.findByText("1 / 2");
    fireEvent.keyDown(window, { code: "BracketRight", key: "]" });
    expect(screen.getByText("1 / 2")).toBeTruthy();
  });
});

describe("Player switching latency", () => {
  it("renders the media without waiting for its details", async () => {
    // file_get used to gate the whole stage, putting an IPC round trip between
    // the swap and the first pixel.
    let resolveDetail: (d: FileDetail) => void = () => {};
    mocks.fileGet.mockImplementation(
      () =>
        new Promise<FileDetail>((resolve) => {
          resolveDetail = resolve;
        }),
    );
    renderPlayer([row(1, "video")]);
    // Nothing has answered file_get yet, and the video is already streaming.
    await waitFor(() => {
      expect(
        document.querySelector("video")?.getAttribute("src") ?? "",
      ).toContain("/media/1");
    });
    expect(screen.queryByText("clip-1.mp4")).toBeNull();
    resolveDetail(detailFor(1, "video"));
    // The detail only fills in the label afterwards.
    expect(await screen.findByText("clip-1.mp4")).toBeTruthy();
  });

  it("warms the next item before it is reached", async () => {
    const requested: string[] = [];
    class SpyImage {
      set src(value: string) {
        requested.push(value);
      }
    }
    const original = globalThis.Image;
    globalThis.Image = SpyImage as unknown as typeof Image;
    try {
      renderPlayer([row(1, "video"), row(2, "image")]);
      await screen.findByText("clip-1.mp4");
      // The upcoming image is decoded ahead of the swap; a video only needs the
      // thumbnail its blurred backdrop is drawn from.
      await waitFor(() => {
        expect(requested.some((u) => u.includes("/media/2"))).toBe(true);
      });
    } finally {
      globalThis.Image = original;
    }
  });
});

describe("Player transitions", () => {
  afterEach(() => vi.unstubAllGlobals());

  function live(): HTMLElement | null {
    return document.querySelector('[data-slot="player-fade"]');
  }
  function outgoing(): HTMLElement | null {
    return document.querySelector('[data-slot="player-leaving"]');
  }

  it("swaps at once so the incoming item is on screen for the whole switch", async () => {
    // The item changes immediately; the one that left is held beside it as a
    // still rather than the stage going empty between the two.
    renderPlayer([row(1, "video"), row(3, "video")]);
    await screen.findByText("1 / 2");
    fireEvent.click(screen.getByLabelText("Next (N)"));
    expect(screen.getByText("2 / 2")).toBeTruthy();
  });

  it("holds no outgoing layer when there was no frame to freeze", async () => {
    // jsdom paints nothing, so there is nothing to capture — and a switch with
    // no still to animate against is a plain swap, not an empty stage.
    renderPlayer([row(1, "video"), row(3, "video")]);
    await screen.findByText("1 / 2");
    fireEvent.click(screen.getByLabelText("Next (N)"));
    expect(outgoing()).toBeNull();
    expect(live()?.style.opacity).toBeFalsy();
  });

  it("still moves two items when next is pressed twice in quick succession", async () => {
    renderPlayer([row(1, "video"), row(3, "video"), row(5, "video")]);
    await screen.findByText("1 / 3");
    fireEvent.click(screen.getByLabelText("Next (N)"));
    fireEvent.click(screen.getByLabelText("Next (N)"));
    expect(await screen.findByText("3 / 3")).toBeTruthy();
  });

  describe("with a still to animate against", () => {
    // jsdom loads no images, so an <img> never reports a currentSrc and there
    // is nothing to freeze. Report its src as loaded, so a switch has a still
    // and the outgoing layer appears whenever the switch is animated.
    beforeEach(() => {
      vi.spyOn(
        HTMLImageElement.prototype,
        "currentSrc",
        "get",
      ).mockImplementation(function (this: HTMLImageElement) {
        return this.src;
      });
    });
    afterEach(() => vi.restoreAllMocks());

    function stubReducedMotion(reduce: boolean) {
      // jsdom has no matchMedia to spy on.
      vi.stubGlobal(
        "matchMedia",
        (query: string): MediaQueryList =>
          ({
            matches: reduce && query.includes("prefers-reduced-motion"),
            media: query,
            onchange: null,
            addEventListener: () => {},
            removeEventListener: () => {},
            addListener: () => {},
            removeListener: () => {},
            dispatchEvent: () => false,
          }) as MediaQueryList,
      );
    }

    async function renderAndPressNext() {
      renderPlayer([row(2, "image"), row(4, "image")]);
      await screen.findByText("1 / 2");
      // The image gets its URL once the media server's address arrives.
      await waitFor(() =>
        expect(
          document.querySelector<HTMLImageElement>('[data-slot="player-media"]')
            ?.src,
        ).toBeTruthy(),
      );
      fireEvent.click(screen.getByLabelText("Next (N)"));
      expect(screen.getByText("2 / 2")).toBeTruthy();
    }

    it("holds the outgoing item while it animates out", async () => {
      // The control for the case below: same setup, reduced motion off.
      stubReducedMotion(false);
      await renderAndPressNext();
      expect(outgoing()).not.toBeNull();
    });

    it("swaps instantly when the OS asks for reduced motion", async () => {
      stubReducedMotion(true);
      await renderAndPressNext();
      expect(outgoing()).toBeNull();
    });
  });
});

describe("Player empty state", () => {
  it("explains that there is nothing to play instead of showing a blank screen", async () => {
    renderPlayer([]);
    expect(await screen.findByText("Nothing here can be played.")).toBeTruthy();
    expect(screen.queryByLabelText("Play (Space)")).toBeNull();
  });
});

describe("Player play recording", () => {
  it("records a play for images, which is what drops them from Watch Later", async () => {
    renderPlayer([row(2, "image")]);
    await waitFor(() => {
      expect(mocks.fileRecordPlay).toHaveBeenCalledWith(2, WS_ID, "browser");
    });
  });
});

describe("Player media session", () => {
  let session: {
    metadata: { title: string } | null;
    playbackState: string;
    setActionHandler: (
      action: string,
      handler: ((d: object) => void) | null,
    ) => void;
    setPositionState: (state?: {
      position: number;
      playbackRate: number;
    }) => void;
  };
  let positionState: { position: number; playbackRate: number } | undefined;
  const handlers = new Map<string, (d: object) => void>();
  const fire = (action: string) => {
    act(() => handlers.get(action)?.({ action }));
  };

  beforeEach(() => {
    handlers.clear();
    session = {
      metadata: null,
      playbackState: "none",
      setActionHandler: (action, h) => {
        if (h) handlers.set(action, h);
        else handlers.delete(action);
      },
      setPositionState: (state) => {
        positionState = state;
      },
    };
    positionState = undefined;
    Object.defineProperty(navigator, "mediaSession", {
      value: session,
      configurable: true,
    });
    vi.stubGlobal(
      "MediaMetadata",
      class {
        constructor(init: object) {
          Object.assign(this, init);
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "mediaSession");
  });

  it("shows the item on screen and moves through the queue on the OS next and previous", async () => {
    const { unmount } = renderPlayer([
      row(1, "video"),
      row(3, "video"),
      row(5, "video"),
    ]);
    await screen.findByText("1 / 3");
    await waitFor(() =>
      expect(session.metadata).toMatchObject({ title: "clip-1.mp4" }),
    );
    fire("nexttrack");
    expect(await screen.findByText("2 / 3")).toBeTruthy();
    await waitFor(() =>
      expect(session.metadata).toMatchObject({ title: "clip-3.mp4" }),
    );
    fire("previoustrack");
    expect(await screen.findByText("1 / 3")).toBeTruthy();

    unmount();
    expect(session.metadata).toBeNull();
  });

  it("shows where a video's own seek landed, and its speed, without a re-render of the player", async () => {
    renderPlayer([row(1, "video")]);
    await screen.findByText("clip-1.mp4");
    const video = document.querySelector("video")!;
    fireEvent.loadedMetadata(video);
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      value: 77,
    });
    fireEvent.seeked(video);
    await waitFor(() => expect(positionState?.position).toBe(77));
    fireEvent.keyDown(window, { code: "Period", key: ">", shiftKey: true });
    await waitFor(() => expect(positionState?.playbackRate).toBe(1.25));
  });
});
