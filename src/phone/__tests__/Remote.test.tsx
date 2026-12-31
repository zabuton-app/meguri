import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import type { PlaybackState } from "@shared/ipc/schema";
import { WATCH_LATER_ID } from "@shared/workspaceIds";
import { I18nProvider } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";

type Handler = (channel: string, args?: unknown) => unknown;
const state = vi.hoisted(
  (): { handler: Handler; calls: { channel: string; args: unknown }[] } => ({
    handler: () => null,
    calls: [],
  }),
);
const stub = vi.hoisted(() => {
  const api = {
    invoke: async (channel: string, args?: unknown) => {
      state.calls.push({ channel, args });
      return state.handler(channel, args);
    },
    on: () => () => {},
  };
  (globalThis as unknown as { api: unknown }).api = api;
  return api;
});

// Before ../bridge, which replaces window.api: the client keeps the stub.
await import("@/ipc/client");
const { HttpError, NotSharedError } = await import("../bridge");
const { FileMenu } = await import("../FileMenu");
const { RemoteProvider } = await import("../remote/RemoteProvider");
const { AudioProvider } = await import("../player/AudioProvider");
const { useAudioActions } = await import("../player/audioContext");
const { RemoteMiniBar } = await import("../remote/RemoteMiniBar");
const { useRemote } = await import("../remote/remoteContext");
const { positionAt, problemOf } = await import("../remote/hostRemote");

const playing = (over: Partial<PlaybackState> = {}): PlaybackState => ({
  seq: 1,
  file: { workspaceId: "a", fileId: 5, kind: "video" },
  title: "clip.mp4",
  playing: true,
  position: 40,
  at: 0,
  rate: 1,
  duration: 100,
  canSeek: true,
  hasPrevious: false,
  hasNext: false,
  volume: 0.5,
  muted: false,
  hidden: false,
  ...over,
});

let playback: () => unknown;
let allowed = true;
beforeEach(() => {
  // A phone: happy-dom's window is 1024 px, which is the tablet layout.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  (globalThis as unknown as { api: unknown }).api = stub;
  state.calls = [];
  allowed = true;
  playback = () => playing();
  state.handler = (channel) => {
    if (channel === "host_get")
      return { name: "LIVING-PC", playbackControl: allowed };
    if (channel === "playback_get") return playback();
    if (channel === "file_get")
      return {
        id: 5,
        relPath: "movies/clip.mp4",
        kind: "video",
        hasThumb: 0,
        bookmarks: [{ sec: 7 }],
      };
    return null;
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

const commands = () =>
  state.calls
    .filter((c) => c.channel === "playback_command")
    .map((c) => c.args);

/** What a file view's button does, without the file view. */
function PlayButton() {
  const { playOnPc } = useRemote();
  return (
    <button
      type="button"
      onClick={() => playOnPc({ workspaceId: "a", fileId: 5 }, 12)}
    >
      go
    </button>
  );
}

function mount(children = <PlayButton />) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <AudioProvider>
          <RemoteProvider>
            {children}
            <RemoteMiniBar />
          </RemoteProvider>
        </AudioProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

async function openRemote() {
  mount();
  fireEvent.click(screen.getByRole("button", { name: "go" }));
  return screen.findByRole("dialog", { name: "Controlling LIVING-PC" });
}

describe("the remote", () => {
  it("plays the file on the PC from the phone's position and shows it", async () => {
    const dialog = within(await openRemote());
    expect(commands()).toEqual([
      {
        type: "play_file",
        file: { workspaceId: "a", fileId: 5 },
        position: 12,
      },
    ]);
    expect(await dialog.findByText("clip.mp4")).toBeTruthy();
    expect(dialog.getByText("movies")).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Volume" })).toHaveProperty(
      "value",
      "50",
    );
  });

  it("stops the phone's own audio", async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause");
    function OpenAudio() {
      const { open } = useAudioActions();
      return (
        <button
          type="button"
          onClick={() =>
            open({
              id: 9,
              workspaceId: "a",
              relPath: "song.mp3",
              kind: "audio",
            } as FileRow)
          }
        >
          audio
        </button>
      );
    }
    mount(
      <>
        <OpenAudio />
        <PlayButton />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "audio" }));
    pause.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(pause).toHaveBeenCalled();
    pause.mockRestore();
  });

  it("pauses at once, before the PC answers", async () => {
    await openRemote();
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    await waitFor(() => expect(commands()).toContainEqual({ type: "pause" }));
  });

  it("skips 10 seconds as an absolute seek, within the file", async () => {
    playback = () => playing({ playing: false, position: 95 });
    await openRemote();
    fireEvent.click(
      await screen.findByRole("button", { name: "Forward 10 seconds" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Back 10 seconds" }));
    await waitFor(() =>
      expect(commands().slice(1)).toEqual([
        { type: "seek", position: 100 },
        { type: "seek", position: 90 },
      ]),
    );
  });

  it("shows a video's scenes and moves the PC to a tapped one", async () => {
    await openRemote();
    const scenes = within(await screen.findByRole("list", { name: "Scenes" }));
    expect(scenes.getByRole("img", { name: "Bookmark at 0:07" })).toBeTruthy();
    fireEvent.click(scenes.getByRole("button", { name: "Go to 0:07" }));
    await waitFor(() =>
      expect(commands()).toContainEqual({ type: "seek", position: 7 }),
    );
  });

  it("shows no scenes for audio", async () => {
    playback = () =>
      playing({ file: { workspaceId: "a", fileId: 5, kind: "audio" } });
    const dialog = within(await openRemote());
    await dialog.findByText("movies");
    expect(dialog.queryByRole("list", { name: "Scenes" })).toBeNull();
  });

  it("says how far the skip buttons went, for a moment", async () => {
    await openRemote();
    const forward = await screen.findByRole("button", {
      name: "Forward 10 seconds",
    });
    fireEvent.click(forward);
    expect(screen.getByText("+10")).toBeTruthy();
    fireEvent.click(forward);
    expect(screen.getByText("+20")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back 10 seconds" }));
    expect(screen.getByText("-10")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("-10")).toBeNull());
  });

  it("skips on from the last skip when the PC answers a tap late", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // A host 150 ms away in each direction, and taps every 200 ms: each state
    // the phone gets answers an earlier tap than the last.
    const later = <T,>(run: () => T) =>
      new Promise<T>((resolve) => {
        setTimeout(() => {
          const value = run();
          setTimeout(() => resolve(value), 75);
        }, 75);
      });
    let host = playing({ playing: false, position: 40, duration: 600 });
    const answer = state.handler;
    state.handler = (channel, args) => {
      if (channel === "playback_get") return later(() => host);
      if (channel !== "playback_command") return answer(channel, args);
      return later(() => {
        const { seq } = host;
        const command = args as { type: string; position: number };
        if (command.type === "seek")
          host = { ...host, seq: seq + 1, position: command.position };
        return seq;
      });
    };
    await openRemote();
    const forward = await screen.findByRole("button", {
      name: "Forward 10 seconds",
    });
    for (let i = 0; i < 6; i++) {
      fireEvent.click(forward);
      await act(() => vi.advanceTimersByTimeAsync(200));
    }
    expect(screen.getByText("+60")).toBeTruthy();
    expect(
      commands()
        .slice(1)
        .map((c) => (c as { position: number }).position),
    ).toEqual([50, 60, 70, 80, 90, 100]);
  });

  it("does not keep a command made offline for later", async () => {
    await openRemote();
    const pause = await screen.findByRole("button", { name: "Pause" });
    const answer = state.handler;
    state.handler = (channel, args) =>
      channel.startsWith("playback_")
        ? Promise.reject(new TypeError("Failed to fetch"))
        : answer(channel, args);
    const sent = commands().length;
    act(() => onlineManager.setOnline(false));
    fireEvent.click(pause);
    // Tried, and failed, at once: nothing is left to run when back online.
    await waitFor(() => expect(commands()).toHaveLength(sent + 1));
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
    act(() => onlineManager.setOnline(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(commands()).toHaveLength(sent + 1);
  });

  it("takes taps on the picture's left, middle and right as the buttons", async () => {
    playback = () => playing({ playing: false });
    await openRemote();
    const [left, middle, right] = (
      await screen.findByTestId("remote-tap-areas")
    ).querySelectorAll("button");
    fireEvent.click(left);
    fireEvent.click(right);
    fireEvent.click(middle);
    expect(screen.getByTestId("hint-play")).toBeTruthy();
    await waitFor(() =>
      expect(commands().slice(1)).toEqual([
        { type: "seek", position: 30 },
        { type: "seek", position: 40 },
        { type: "play" },
      ]),
    );
  });

  it("only plays or pauses from the picture where the file cannot seek", async () => {
    playback = () => playing({ canSeek: false });
    await openRemote();
    const [left, middle, right] = (
      await screen.findByTestId("remote-tap-areas")
    ).querySelectorAll("button");
    fireEvent.click(left);
    fireEvent.click(right);
    fireEvent.click(middle);
    await waitFor(() =>
      expect(commands().slice(1)).toEqual([{ type: "pause" }]),
    );
  });

  it("offers previous and next only where the PC has them", async () => {
    playback = () => playing({ hasNext: true });
    await openRemote();
    const next = await screen.findByRole("button", { name: "Next" });
    expect(next).toHaveProperty("disabled", false);
    expect(screen.getByRole("button", { name: "Previous" })).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.click(next);
    await waitFor(() => expect(commands()).toContainEqual({ type: "next" }));
  });

  it("sends the volume on release and mutes", async () => {
    await openRemote();
    const slider = await screen.findByRole("slider", { name: "Volume" });
    fireEvent.change(slider, { target: { value: "20" } });
    fireEvent.change(slider, { target: { value: "25" } });
    fireEvent.pointerUp(slider);
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    await waitFor(() =>
      expect(commands().slice(1)).toEqual([
        { type: "volume", volume: 0.2 },
        { type: "volume", volume: 0.25 },
        { type: "muted", muted: true },
      ]),
    );
  });

  it("names nothing of a file the PC does not share", async () => {
    playback = () => playing({ file: null, title: null, hidden: true });
    const dialog = within(await openRemote());
    expect(
      await dialog.findByText("Playing a file that isn't shared"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(dialog.queryByRole("list", { name: "Scenes" })).toBeNull();
  });

  it("says when nothing plays on the PC", async () => {
    playback = () => playing({ file: null, title: null, position: null });
    await openRemote();
    expect(
      await screen.findByText("Nothing is playing on LIVING-PC"),
    ).toBeTruthy();
  });

  it("says when the PC does not allow it", async () => {
    playback = () => {
      throw new NotSharedError("Not shared");
    };
    await openRemote();
    expect(
      await screen.findByText("LIVING-PC doesn't allow control from phones"),
    ).toBeTruthy();
  });

  it("keeps the last state faded while the PC cannot be reached, with a retry", async () => {
    const dialog = within(await openRemote());
    await dialog.findByText("clip.mp4");
    playback = () => {
      throw new Error("Failed to fetch");
    };
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1100));
    });
    expect(await screen.findByText("Can't reach LIVING-PC")).toBeTruthy();
    expect(dialog.getByText("clip.mp4")).toBeTruthy();
    playback = () => playing();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.queryByText("Can't reach LIVING-PC")).toBeNull(),
    );
  });

  it("closes, and the mini bar opens it again", async () => {
    await openRemote();
    fireEvent.click(
      await screen.findByRole("button", { name: "Close the remote" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const bar = await screen.findByRole("region", {
      name: "Playing on LIVING-PC",
    });
    expect(bar.textContent).toContain("clip.mp4");
    fireEvent.click(screen.getByRole("button", { name: /clip\.mp4/ }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("shows no mini bar before anything was played on the PC", async () => {
    mount();
    await waitFor(() =>
      expect(state.calls.some((c) => c.channel === "host_get")).toBe(true),
    );
    expect(screen.queryByRole("region")).toBeNull();
    expect(state.calls.some((c) => c.channel === "playback_get")).toBe(false);
  });
});

describe("the long-press menu", () => {
  const file = (over: Partial<FileRow> = {}) =>
    ({
      id: 7,
      workspaceId: "b",
      relPath: "x/song.mp3",
      kind: "audio",
      favorite: 0,
      rating: 0,
      ...over,
    }) as FileRow;
  const menu = (f: FileRow) =>
    mount(
      <FileMenu
        file={f}
        watchLater={{ id: WATCH_LATER_ID, has: () => false }}
        onClose={() => {}}
      />,
    );

  it("plays the file on the PC", async () => {
    menu(file());
    fireEvent.click(
      await screen.findByRole("button", { name: "Play on LIVING-PC" }),
    );
    await waitFor(() =>
      expect(commands()).toEqual([
        { type: "play_file", file: { workspaceId: "b", fileId: 7 } },
      ]),
    );
  });

  it("has no such row for an image, another PC's file or a PC that does not allow it", async () => {
    const { unmount } = menu(file({ kind: "image" }));
    await screen.findByText("song.mp3");
    expect(screen.queryByRole("button", { name: /Play on/ })).toBeNull();
    unmount();
    const other = menu(file({ workspaceId: "remote:p:a" }));
    await screen.findByText("song.mp3");
    expect(screen.queryByRole("button", { name: /Play on/ })).toBeNull();
    other.unmount();
    allowed = false;
    menu(file());
    await screen.findByText("song.mp3");
    await waitFor(() =>
      expect(state.calls.some((c) => c.channel === "host_get")).toBe(true),
    );
    expect(screen.queryByRole("button", { name: /Play on/ })).toBeNull();
  });
});

describe("hostRemote", () => {
  it("tells the failures apart", () => {
    expect(problemOf(new NotSharedError("x"))).toBe("notAllowed");
    expect(problemOf(new HttpError(503))).toBe("notReady");
    expect(problemOf(new HttpError(500))).toBe("offline");
    expect(problemOf(new TypeError("Failed to fetch"))).toBe("offline");
  });

  it("runs a playing position on from when it was received", () => {
    const s = { position: 10, playing: true, rate: 2, duration: 20 };
    expect(positionAt(s, 1000, 3000)).toBe(14);
    expect(positionAt(s, 1000, 60_000)).toBe(20);
    expect(positionAt({ ...s, playing: false }, 1000, 3000)).toBe(10);
    expect(positionAt(s, 3000, 1000)).toBe(10);
  });
});
