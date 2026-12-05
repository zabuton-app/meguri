// The Watch Later toggle on a Discovery slide: it reflects the shared membership
// passed down by the route, and activating it hits the same collection IPC the
// list views use. The mutation itself is covered by WatchLaterButton's own tests.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { renderWithProviders } from "@/test/renderWithProviders";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import {
  bumpThumbVersions,
  resetThumbVersionsForTest,
} from "@/lib/thumbVersionStore";

const mocks = vi.hoisted(() => ({
  collectionAddFile: vi.fn(),
  collectionRemoveFile: vi.fn(),
  openExternal: vi.fn(),
  fileSetFavorite: vi.fn(),
  fileRecordPlay: vi.fn(),
  fileSavePosition: vi.fn(),
  exclusivePlayback: vi.fn(),
}));

// Records which cards take part in audio/video exclusivity, then defers to the
// real hook so playback still behaves as in the app.
vi.mock("@/audio/useAudioPlayer", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/audio/useAudioPlayer")>();
  return {
    ...actual,
    useExclusivePlayback: (pause: () => void) => {
      mocks.exclusivePlayback();
      return actual.useExclusivePlayback(pause);
    },
  };
});

vi.mock("@/ipc/client", () => ({
  api: {
    collectionAddFile: (...args: unknown[]): Promise<void> =>
      mocks.collectionAddFile(...args) as Promise<void>,
    collectionRemoveFile: (...args: unknown[]): Promise<void> =>
      mocks.collectionRemoveFile(...args) as Promise<void>,
    openExternal: (...args: unknown[]): Promise<void> =>
      mocks.openExternal(...args) as Promise<void>,
    fileSetFavorite: (...args: unknown[]): Promise<void> =>
      mocks.fileSetFavorite(...args) as Promise<void>,
    fileRecordPlay: (...args: unknown[]): Promise<void> =>
      mocks.fileRecordPlay(...args) as Promise<void>,
    fileSavePosition: (...args: unknown[]): Promise<void> =>
      mocks.fileSavePosition(...args) as Promise<void>,
  },
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
}));

const { DiscoverCard } = await import("../DiscoverCard");

const file: FileRow = {
  id: 7,
  workspaceId: "ws",
  relPath: "clips/sample.mp4",
  kind: "video",
  size: 1024,
  duration: 120,
  width: 1920,
  height: 1080,
  thumbStatus: "none",
  favorite: 0,
  rating: 0,
} as FileRow;

const membership = (included: boolean): WatchLaterMembership => ({
  id: "watch-later",
  has: () => included,
});

function Harness({
  included,
  workspaceId = file.workspaceId,
}: {
  included: boolean;
  workspaceId?: string;
}) {
  const { t, lang } = useI18n();
  return (
    <DiscoverCard
      file={{ ...file, workspaceId }}
      mediaBase=""
      onRate={() => {}}
      watchLater={membership(included)}
      isActive={false}
      t={t}
      lang={lang}
    />
  );
}

/** The Watch Later control is the card's only clock-iconed button. */
function watchLaterButton(): HTMLButtonElement {
  const el = document
    .querySelector("svg.lucide-clock")
    ?.closest("button") as HTMLButtonElement | null;
  if (!el) throw new Error("Watch Later toggle not rendered");
  return el;
}

describe("DiscoverCard watch later", () => {
  beforeEach(() => {
    mocks.collectionAddFile.mockReset().mockResolvedValue(undefined);
    mocks.collectionRemoveFile.mockReset().mockResolvedValue(undefined);
  });

  it("renders the toggle unpressed for a file that is not queued", () => {
    renderWithProviders(<Harness included={false} />);

    expect(watchLaterButton().getAttribute("aria-pressed")).toBe("false");
  });

  it("renders the toggle pressed for a queued file", () => {
    renderWithProviders(<Harness included />);

    expect(watchLaterButton().getAttribute("aria-pressed")).toBe("true");
  });

  it("queues the file through the collection IPC on activation", async () => {
    renderWithProviders(<Harness included={false} />);

    fireEvent.click(watchLaterButton());

    await waitFor(() =>
      expect(mocks.collectionAddFile).toHaveBeenCalledWith(
        "watch-later",
        7,
        "ws",
      ),
    );
    expect(mocks.collectionRemoveFile).not.toHaveBeenCalled();
  });

  it("unqueues an already queued file", async () => {
    renderWithProviders(<Harness included />);

    fireEvent.click(watchLaterButton());

    await waitFor(() =>
      expect(mocks.collectionRemoveFile).toHaveBeenCalledWith(
        "watch-later",
        7,
        "ws",
      ),
    );
    expect(mocks.collectionAddFile).not.toHaveBeenCalled();
  });
});

describe("DiscoverCard open externally", () => {
  it("toasts when the file cannot be opened (#682)", async () => {
    mocks.openExternal.mockReset().mockRejectedValue(new Error("gone"));
    const toastError = vi.spyOn(toast, "error");
    renderWithProviders(<Harness included={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Open externally" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Could not open externally", {
        description: "gone",
      }),
    );
    expect(mocks.openExternal).toHaveBeenCalledWith(7, "ws");
    toastError.mockRestore();
  });
});

// A paired PC's file (#845): its rating shows, nothing on the card edits it.
describe("DiscoverCard on a paired PC's file", () => {
  it("draws no favorite, Watch Later or open-externally button", () => {
    renderWithProviders(
      <Harness
        included={false}
        workspaceId="remote:0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f:a1b2c3d4"
      />,
    );
    expect(document.querySelector("svg.lucide-clock")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add to favorites" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open externally" }),
    ).toBeNull();
    for (const star of screen.getAllByRole("button", { name: /stars$/ }))
      expect(star.hasAttribute("disabled")).toBe(true);
  });

  it("a local file keeps them", () => {
    renderWithProviders(<Harness included={false} />);
    expect(
      screen.getByRole("button", { name: "Add to favorites" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Open externally" }),
    ).toBeTruthy();
  });
});

describe("DiscoverCard non-audio", () => {
  it("has no spectrum toggle for a video", () => {
    function Harness() {
      const { t, lang } = useI18n();
      return (
        <DiscoverCard
          file={{ ...file, kind: "video" }}
          mediaBase=""
          onRate={() => {}}
          watchLater={membership(false)}
          isActive={false}
          t={t}
          lang={lang}
        />
      );
    }
    renderWithProviders(<Harness />);
    expect(screen.queryByRole("button", { name: /spectrum/i })).toBeNull();
    expect(screen.queryByTestId("audio-spectrum")).toBeNull();
  });
});

/** An active video slide with a media server to play from. */
function ActiveVideoCard({
  overrides,
  isActive = true,
}: {
  overrides?: Partial<FileRow>;
  isActive?: boolean;
}) {
  const { t, lang } = useI18n();
  return (
    <DiscoverCard
      file={{ ...file, ...overrides }}
      mediaBase="http://127.0.0.1:17345"
      onRate={() => {}}
      watchLater={membership(false)}
      isActive={isActive}
      t={t}
      lang={lang}
    />
  );
}

describe("DiscoverCard video", () => {
  beforeEach(() => {
    mocks.fileRecordPlay.mockReset().mockResolvedValue(undefined);
    mocks.fileSavePosition.mockReset().mockResolvedValue(undefined);
  });

  it("keeps Play in Discovery and labels the way to the details Open", () => {
    renderWithProviders(<ActiveVideoCard />);
    expect(screen.getAllByRole("button", { name: /^play$/i })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /^play$/i })).toBeNull();
    expect(screen.getByRole("link", { name: /^open$/i })).toBeTruthy();
  });

  it("does not start on arrival from a Play pressed while the slide was off stage", () => {
    const { rerender } = renderWithProviders(
      <ActiveVideoCard isActive={false} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    rerender(<ActiveVideoCard />);
    expect(document.querySelector("video")).toBeNull();
  });

  it("names the centre button Pause while the preview plays", () => {
    renderWithProviders(<ActiveVideoCard />);
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    fireEvent.play(document.querySelector("video") as HTMLVideoElement);
    // No "(Space)" hint: the player's shortcuts are off in Discovery.
    expect(screen.getByRole("button", { name: /^pause$/i })).toBeTruthy();
  });

  it("registers for exclusive playback only once a preview is mounted", () => {
    mocks.exclusivePlayback.mockReset();
    const { rerender } = renderWithProviders(
      <ActiveVideoCard isActive={false} />,
    );
    rerender(<ActiveVideoCard />);
    expect(mocks.exclusivePlayback).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    expect(mocks.exclusivePlayback).toHaveBeenCalled();
  });

  it("does not register an image card for exclusive playback", () => {
    mocks.exclusivePlayback.mockReset();
    renderWithProviders(
      <ActiveVideoCard overrides={{ kind: "image", duration: null }} />,
    );
    expect(mocks.exclusivePlayback).not.toHaveBeenCalled();
  });

  it("previews without counting a play, moving the resume point or taking the keyboard", () => {
    const { unmount } = renderWithProviders(<ActiveVideoCard />);
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    const video = document.querySelector("video") as HTMLVideoElement;
    Object.defineProperty(video, "readyState", {
      configurable: true,
      value: 1,
    });
    fireEvent.loadedMetadata(video);
    // Playing, as far as the element says: positions are only sampled then.
    Object.defineProperty(video, "paused", {
      configurable: true,
      value: false,
    });
    fireEvent.play(video);
    video.currentTime = 30;
    fireEvent.timeUpdate(video);

    // fireEvent returns false when a handler called preventDefault.
    expect(fireEvent.keyDown(window, { code: "Space" })).toBe(true);
    expect(fireEvent.keyDown(window, { code: "ArrowRight" })).toBe(true);

    unmount();
    // Not a play (#398): no history row, and the file stays in Watch Later.
    expect(mocks.fileRecordPlay).not.toHaveBeenCalled();
    expect(mocks.fileSavePosition).not.toHaveBeenCalled();
  });
});

describe("DiscoverCard video hover scrub", () => {
  // The test DOM's Image never loads, so the frame's onload is driven by hand.
  class MockImage {
    static last: MockImage | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    src = "";
    constructor() {
      MockImage.last = this;
    }
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("Image", MockImage);
    MockImage.last = null;
    mocks.fileRecordPlay.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** Hover the media area long enough for a frame to be asked for. */
  function hover() {
    const link = document.querySelector(
      '[data-slot="discover-media"]',
    ) as HTMLAnchorElement;
    // The test DOM lays nothing out; the pointer's fraction needs a width.
    link.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect;
    fireEvent.mouseEnter(link, { clientX: 10 });
    fireEvent.mouseMove(link, { clientX: 10 });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    return link;
  }

  const withThumb = { thumbStatus: "done", hasThumb: 1 } as Partial<FileRow>;

  it("still scrubs over a paused preview, and steps the video aside for the frame", () => {
    renderWithProviders(<ActiveVideoCard overrides={withThumb} />);
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    const video = document.querySelector("video") as HTMLVideoElement;
    fireEvent.play(video);
    fireEvent.pause(video);

    hover();
    expect(MockImage.last?.src).toContain("/frame/7?t=");
    act(() => MockImage.last?.onload?.());

    expect(
      document
        .querySelector('[data-slot="discover-video"]')
        ?.classList.contains("invisible"),
    ).toBe(true);
  });

  it("does not scrub while the preview plays", () => {
    renderWithProviders(<ActiveVideoCard overrides={withThumb} />);
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    fireEvent.play(document.querySelector("video") as HTMLVideoElement);

    hover();
    expect(MockImage.last).toBeNull();
  });

  it("scrubs again once the preview pauses under the pointer", () => {
    renderWithProviders(<ActiveVideoCard overrides={withThumb} />);
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    const video = document.querySelector("video") as HTMLVideoElement;
    fireEvent.play(video);
    hover();
    expect(MockImage.last).toBeNull();

    // The pointer never leaves the media.
    fireEvent.pause(video);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(MockImage.last?.src).toContain("/frame/7?t=");
  });

  it("reveals the video for a seek made from the keyboard over a scrub frame", () => {
    renderWithProviders(<ActiveVideoCard overrides={withThumb} />);
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    const video = document.querySelector("video") as HTMLVideoElement;
    fireEvent.play(video);
    fireEvent.pause(video);
    const link = hover();
    act(() => MockImage.last?.onload?.());
    const layer = () =>
      document.querySelector('[data-slot="discover-video"]') as HTMLElement;
    expect(layer().classList.contains("invisible")).toBe(true);

    // Activated from the keyboard: the pointer stays over the media.
    const scene = screen.getAllByRole("button", { name: /^seek to/i })[0];
    scene.focus();
    fireEvent.click(scene);
    expect(layer().classList.contains("invisible")).toBe(false);

    // Moving the pointer over the media again brings the scrub back.
    fireEvent.mouseMove(link, { clientX: 10 });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    act(() => MockImage.last?.onload?.());
    expect(layer().classList.contains("invisible")).toBe(true);
  });

  it("scrubs under the pointer on a pause after a scene picked while playing", () => {
    renderWithProviders(<ActiveVideoCard overrides={withThumb} />);
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    const video = document.querySelector("video") as HTMLVideoElement;
    fireEvent.play(video);
    hover();
    const scene = screen.getAllByRole("button", { name: /^seek to/i })[0];
    scene.focus();
    fireEvent.click(scene);

    // The pointer never moves: the pause alone brings the scrub back.
    fireEvent.pause(video);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    act(() => MockImage.last?.onload?.());
    const layer = document.querySelector(
      '[data-slot="discover-video"]',
    ) as HTMLElement;
    expect(layer.classList.contains("invisible")).toBe(true);
  });
});

describe("DiscoverCard thumbnail fallback", () => {
  afterEach(() => {
    resetThumbVersionsForTest();
  });

  function renderCard(overrides: Partial<FileRow>) {
    function Harness() {
      const { t, lang } = useI18n();
      return (
        <DiscoverCard
          file={{ ...file, ...overrides }}
          mediaBase="http://127.0.0.1:1"
          onRate={() => {}}
          watchLater={membership(false)}
          isActive={false}
          t={t}
          lang={lang}
        />
      );
    }
    return renderWithProviders(<Harness />);
  }

  it("falls back to the kind icon when a recorded thumbnail fails to load", () => {
    // hasThumb is 1 but the file behind it is gone (stale row, deleted thumbs
    // dir). Without an onError handler the slide would show broken artwork.
    const { container } = renderCard({
      kind: "audio",
      thumbStatus: "done",
      hasThumb: 1,
    });
    const img = container.querySelector(`img[alt="${file.relPath}"]`);
    expect(img).not.toBeNull();
    fireEvent.error(img!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.lucide-music")).not.toBeNull();
  });

  it("retries a thumbnail whose URL changed after a failure", () => {
    // Keyed on the failed URL, not a sticky flag: a thumb:done bump produces a
    // new ?v= and deserves a fresh attempt.
    const { container } = renderCard({
      thumbStatus: "done",
      hasThumb: 1,
    });
    fireEvent.error(container.querySelector(`img[alt="${file.relPath}"]`)!);
    expect(container.querySelector("img")).toBeNull();
    act(() => {
      bumpThumbVersions(new Map([[`${file.workspaceId}:${file.id}`, 1]]));
    });
    expect(container.querySelector("img")).not.toBeNull();
  });
});

describe("DiscoverCard thumbnail version", () => {
  afterEach(() => {
    resetThumbVersionsForTest();
  });

  it("busts the cache of the card whose thumbnail was redone, and only that one", () => {
    const other = { ...file, id: file.id + 1, relPath: "videos/other.mp4" };
    function Harness() {
      const { t, lang } = useI18n();
      return (
        <>
          {[file, other].map((f) => (
            <DiscoverCard
              key={f.id}
              file={{ ...f, thumbStatus: "done", hasThumb: 1 }}
              mediaBase="http://127.0.0.1:1"
              onRate={() => {}}
              watchLater={membership(false)}
              isActive={false}
              t={t}
              lang={lang}
            />
          ))}
        </>
      );
    }
    const { container } = renderWithProviders(<Harness />);
    const srcOf = (f: FileRow) =>
      container.querySelector(`img[alt="${f.relPath}"]`)?.getAttribute("src");
    const before = { mine: srcOf(file), other: srcOf(other) };

    act(() => {
      bumpThumbVersions(new Map([[`${file.workspaceId}:${file.id}`, 1]]));
    });
    expect(srcOf(file)).not.toBe(before.mine);
    expect(srcOf(other)).toBe(before.other);
  });
});

describe("DiscoverCard audio", () => {
  function renderAudio() {
    function Harness() {
      const { t, lang } = useI18n();
      return (
        <DiscoverCard
          file={{ ...file, kind: "audio", relPath: "music/track.mp3" }}
          mediaBase=""
          onRate={() => {}}
          watchLater={membership(false)}
          isActive={false}
          t={t}
          lang={lang}
        />
      );
    }
    return renderWithProviders(<Harness />);
  }

  it("offers Play as a button that stays in Discover, not a link to the detail view", () => {
    renderAudio();
    const plays = screen.getAllByRole("button", { name: /^play$/i });
    // The centre affordance and the primary action, both buttons.
    expect(plays).toHaveLength(2);
    expect(screen.queryByRole("link", { name: /^play$/i })).toBeNull();
  });

  it("carries the spectrum toggle, which hides and shows the display", () => {
    vi.stubGlobal("AudioContext", undefined);
    renderAudio();
    expect(screen.queryByTestId("audio-spectrum")).not.toBeNull();
    const toggle = screen.getByRole("button", { name: "Hide spectrum" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(screen.queryByTestId("audio-spectrum")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Show spectrum" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    vi.unstubAllGlobals();
  });

  it("opens the detail view without autoplay when the card itself is clicked", () => {
    const { container } = renderAudio();
    const card = container.querySelector('a[href*="/file/"]');
    expect(card?.getAttribute("href")).toContain("autoplay=0");
  });

  it("flips Play to Pause once its track is playing, and hosts no transport", () => {
    // Discover stays a browsing surface: the slide only reflects whether its
    // own track is the one playing. Seeking and volume wait for the bar.
    mocks.fileRecordPlay.mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    let el: HTMLAudioElement | undefined;
    const capture = (instance: HTMLAudioElement) => {
      el = instance;
    };
    const OriginalAudio = window.Audio;
    vi.stubGlobal(
      "Audio",
      class extends OriginalAudio {
        constructor() {
          super();
          capture(this);
        }
      },
    );
    renderAudio();
    fireEvent.click(screen.getAllByRole("button", { name: /^play$/i })[0]);
    act(() => {
      el?.dispatchEvent(new Event("play"));
    });
    const pauses = screen.getAllByRole("button", { name: /^pause$/i });
    expect(pauses).toHaveLength(2);
    for (const b of pauses) expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("slider", { name: /seek/i })).toBeNull();
    expect(screen.queryByRole("region", { name: /audio player/i })).toBeNull();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});

// #770: the chip says why the card was picked; a card no factor raised has none.
describe("DiscoverCard pick reason", () => {
  function renderWith(discoverReason?: FileRow["discoverReason"]) {
    function ReasonHarness() {
      const { t, lang } = useI18n();
      return (
        <DiscoverCard
          file={{ ...file, discoverReason }}
          mediaBase=""
          onRate={() => {}}
          watchLater={membership(false)}
          isActive={false}
          t={t}
          lang={lang}
        />
      );
    }
    renderWithProviders(<ReasonHarness />);
  }

  it("shows a never-opened pick", () => {
    renderWith({ kind: "neverOpened" });
    expect(screen.getByText("Never opened")).toBeTruthy();
  });

  it("shows how long a pick has gone unopened", () => {
    renderWith({ kind: "notOpened", months: 8 });
    expect(screen.getByText("Not opened in 8 months")).toBeTruthy();
  });

  it("shows a forgotten favorite", () => {
    renderWith({ kind: "staleFavorite" });
    expect(
      screen.getByText("A favorite you haven't opened in a while"),
    ).toBeTruthy();
  });

  it("shows when a pick in the recent order was opened", () => {
    renderWith({ kind: "opened", days: 0 });
    expect(screen.getByText("Opened today")).toBeTruthy();
  });

  it("says yesterday, then counts the days", () => {
    renderWith({ kind: "opened", days: 1 });
    expect(screen.getByText("Opened yesterday")).toBeTruthy();
    renderWith({ kind: "opened", days: 12 });
    expect(screen.getByText("Opened 12 days ago")).toBeTruthy();
  });

  it("shows no reason chip when the pick has none", () => {
    renderWith(undefined);
    expect(screen.queryByText(/opened|favorite/i)).toBeNull();
  });
});
