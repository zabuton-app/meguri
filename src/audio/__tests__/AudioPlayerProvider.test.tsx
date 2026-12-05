// Behavioural tests for the audio player context.
//
// jsdom implements no media pipeline: play()/pause() are absent and currentTime
// never advances on its own. So the element's methods are stubbed and its events
// are dispatched manually, which is also what lets these tests step playback
// state deterministically.
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { AudioPlayerProvider } from "@/audio/AudioPlayerProvider";
import {
  useAudioActions,
  useAudioPlayer,
  useAudioPosition,
  useExclusivePlayback,
} from "@/audio/useAudioPlayer";
import { setVolume } from "@/hooks/useVolume";
import { holdBarSession } from "@/audio/barSession";
import { PreferencesProvider } from "@/settings/PreferencesProvider";
import { defaultAppStatus, sampleAudioRow, WS_ID } from "@/test/fixtures";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn(),
  fileRecordPlay: vi.fn(),
  fileSavePosition: vi.fn(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: (): Promise<unknown> => mocks.appStatus() as Promise<unknown>,
    fileRecordPlay: (...args: unknown[]): Promise<void> =>
      mocks.fileRecordPlay(...args) as Promise<void>,
    fileSavePosition: (...args: unknown[]): Promise<void> =>
      mocks.fileSavePosition(...args) as Promise<void>,
  },
  ALL_ID: "__all__",
}));

/** The single element the provider creates, captured so tests can drive it. */
let el: HTMLAudioElement;
function capture(instance: HTMLAudioElement): void {
  el = instance;
}
let playSpy: ReturnType<typeof vi.fn>;
let pauseSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mocks.appStatus.mockReset().mockResolvedValue(defaultAppStatus);
  mocks.fileRecordPlay.mockReset().mockResolvedValue(undefined);
  mocks.fileSavePosition.mockReset().mockResolvedValue(undefined);
  localStorage.clear();
  // Volume lives in a module-level store shared with the video players, so
  // clearing storage alone would leave the previous case's level behind.
  setVolume(1);

  playSpy = vi.fn().mockResolvedValue(undefined);
  pauseSpy = vi.fn();
  // jsdom defines neither play() nor pause() on the prototype. Stub them there
  // rather than intercepting the constructor, so the provider builds its element
  // exactly as it does in production.
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
    playSpy as unknown as HTMLMediaElement["play"],
  );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(
    pauseSpy as unknown as HTMLMediaElement["pause"],
  );
  // Also unimplemented in jsdom; close() calls it to release buffered data.
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  // Capture the instance the provider creates so tests can drive its events.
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
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Drive the element the way the real media pipeline would. */
function emit(type: string) {
  act(() => {
    el.dispatchEvent(new Event(type));
  });
}

function setDuration(sec: number) {
  Object.defineProperty(el, "duration", {
    value: sec,
    configurable: true,
  });
  emit("loadedmetadata");
}

function setCurrentTime(sec: number) {
  Object.defineProperty(el, "currentTime", {
    value: sec,
    writable: true,
    configurable: true,
  });
  emit("timeupdate");
}

function Probe() {
  const { current, isPlaying, ended, duration, volume, muted, error, ...ctl } =
    useAudioPlayer();
  const position = useAudioPosition();
  return (
    <div>
      <span data-testid="current">{current?.file.relPath ?? "none"}</span>
      <span data-testid="playing">{String(isPlaying)}</span>
      <span data-testid="ended">{String(ended)}</span>
      <span data-testid="duration">{String(duration)}</span>
      <span data-testid="position">{String(position)}</span>
      <span data-testid="volume">{String(volume)}</span>
      <span data-testid="muted">{String(muted)}</span>
      <span data-testid="error">{error ?? "none"}</span>
      <button onClick={() => ctl.play(sampleAudioRow, WS_ID)}>play</button>
      <button
        onClick={() =>
          ctl.play({ ...sampleAudioRow, id: 9, relPath: "b.mp3" }, WS_ID)
        }
      >
        play-other
      </button>
      <button onClick={ctl.toggle}>toggle</button>
      <button onClick={ctl.pause}>pause</button>
      <button onClick={() => ctl.seek(30)}>seek-30</button>
      <button onClick={() => ctl.seek(-5)}>seek-negative</button>
      <button onClick={() => ctl.seek(9999)}>seek-past-end</button>
      <button onClick={() => ctl.setVolume(0.25)}>vol-25</button>
      <button onClick={ctl.toggleMuted}>toggle-muted</button>
      <span data-testid="rate">{String(ctl.playbackRate)}</span>
      <button onClick={() => ctl.setPlaybackRate(1.5)}>rate-150</button>
      <button onClick={() => ctl.setPlaybackRate((r) => r + 0.25)}>
        rate-up
      </button>
      <button onClick={ctl.close}>close</button>
      <button onClick={ctl.dismissError}>dismiss</button>
    </div>
  );
}

function Wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={qc}>
      <AudioPlayerProvider>{children}</AudioPlayerProvider>
    </QueryClientProvider>
  );
}

function setup() {
  render(<Probe />, { wrapper: Wrapper });
}

/** Click a Probe control. */
function click(label: string) {
  fireEvent.click(screen.getByText(label));
}

const text = (id: string) => screen.getByTestId(id).textContent;

describe("AudioPlayerProvider", () => {
  it("starts with nothing loaded", () => {
    setup();
    expect(text("current")).toBe("none");
    expect(text("playing")).toBe("false");
    expect(text("duration")).toBe("null");
  });

  it("loads its element with CORS, so the spectrum analyser can read it", () => {
    // Without this the media server's response is opaque to Web Audio and
    // the analyser hears silence (see analyser.ts). Set before any src.
    setup();
    click("play");
    expect(el.crossOrigin).toBe("anonymous");
  });

  it("play() loads the track and starts it", () => {
    setup();
    click("play");
    expect(text("current")).toBe("music/track.mp3");
    expect(playSpy).toHaveBeenCalled();
    expect(el.src).toContain(`/ws/${WS_ID}/media/${sampleAudioRow.id}`);
    emit("play");
    expect(text("playing")).toBe("true");
  });

  it("derives duration and position from element events", () => {
    setup();
    click("play");
    setDuration(240);
    expect(text("duration")).toBe("240");
    setCurrentTime(12.5);
    expect(text("position")).toBe("12.5");
  });

  it("reports an indeterminate duration as null rather than a fabricated value", () => {
    setup();
    click("play");
    setDuration(NaN);
    expect(text("duration")).toBe("null");
  });

  it("toggle() pauses and resumes", () => {
    setup();
    click("play");
    emit("play");

    // Paused state is reported by the element, so mirror what the real one does.
    Object.defineProperty(el, "paused", { value: false, configurable: true });
    click("toggle");
    expect(pauseSpy).toHaveBeenCalled();
    emit("pause");
    expect(text("playing")).toBe("false");

    Object.defineProperty(el, "paused", { value: true, configurable: true });
    playSpy.mockClear();
    click("toggle");
    expect(playSpy).toHaveBeenCalled();
  });

  it("seek() clamps into [0, duration] and assigns currentTime", () => {
    setup();
    click("play");
    setDuration(100);

    click("seek-30");
    expect(el.currentTime).toBe(30);
    expect(text("position")).toBe("30");

    click("seek-negative");
    expect(el.currentTime).toBe(0);

    click("seek-past-end");
    expect(el.currentTime).toBe(100);
  });

  it("plays the loaded track at the speed set, and the next one at normal speed", () => {
    setup();
    click("play");
    click("rate-150");
    click("rate-up");
    expect(el.playbackRate).toBe(1.75);
    expect(text("rate")).toBe("1.75");
    // A reload of the source starts the element at normal speed again.
    el.playbackRate = 1;
    setDuration(100);
    expect(el.playbackRate).toBe(1.75);

    click("play-other");
    expect(text("rate")).toBe("1");
    setDuration(100);
    expect(el.playbackRate).toBe(1);
  });

  it("a second play() replaces the first track", () => {
    setup();
    click("play");
    expect(text("current")).toBe("music/track.mp3");
    click("play-other");
    expect(text("current")).toBe("b.mp3");
    expect(el.src).toContain("/media/9");
  });

  it("leaves exactly one track playing after rapid successive activation", () => {
    setup();
    click("play");
    click("play-other");
    click("play");
    // A single element makes overlap unrepresentable; the last request wins.
    expect(text("current")).toBe("music/track.mp3");
    expect(el.src).toContain(`/media/${sampleAudioRow.id}`);
  });

  it("stops at the end and stays loaded so the track can be replayed", () => {
    setup();
    click("play");
    setDuration(240);
    emit("play");
    emit("ended");
    expect(text("playing")).toBe("false");
    expect(text("position")).toBe("240");
    // Kept as state for anyone who was not listening when it happened.
    expect(text("ended")).toBe("true");
    // Still loaded: the bar stays visible.
    expect(text("current")).toBe("music/track.mp3");

    // Replay rewinds rather than no-opping at the end.
    Object.defineProperty(el, "paused", { value: true, configurable: true });
    Object.defineProperty(el, "currentTime", {
      value: 240,
      writable: true,
      configurable: true,
    });
    playSpy.mockClear();
    click("toggle");
    expect(el.currentTime).toBe(0);
    expect(playSpy).toHaveBeenCalled();
    emit("play");
    expect(text("ended")).toBe("false");
  });

  it("surfaces a dismissible error when playback fails", () => {
    setup();
    click("play");
    emit("error");
    expect(text("error")).toBe("player.audio.error");
    expect(text("playing")).toBe("false");
    // The track stays loaded and the rest of the app is unaffected.
    expect(text("current")).toBe("music/track.mp3");
    click("dismiss");
    expect(text("error")).toBe("none");
  });

  it("reloads the source when retrying after a failure", () => {
    setup();
    click("play");
    emit("error");
    expect(text("error")).toBe("player.audio.error");

    const loadSpy = vi.spyOn(el, "load");
    Object.defineProperty(el, "paused", { value: true, configurable: true });
    playSpy.mockClear();
    click("toggle");
    // play() alone cannot clear the element's error state, so the retry has to
    // reload the source to stand a chance.
    expect(loadSpy).toHaveBeenCalled();
    expect(playSpy).toHaveBeenCalled();
    expect(text("error")).toBe("none");
  });

  it("still reloads on retry after the error message was dismissed", () => {
    setup();
    click("play");
    emit("error");
    // Dismissing only hides the message; the element is still on a dead source.
    click("dismiss");
    expect(text("error")).toBe("none");

    const loadSpy = vi.spyOn(el, "load");
    Object.defineProperty(el, "paused", { value: true, configurable: true });
    click("toggle");
    expect(loadSpy).toHaveBeenCalled();
  });

  it("does not surface a stale failure from a track that was already replaced", async () => {
    setup();
    // The first request rejects the way an interrupted load does, but only
    // after a second track has taken over the element.
    let rejectFirst!: (e: Error) => void;
    playSpy.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectFirst = reject;
      }),
    );
    click("play");
    click("play-other");
    rejectFirst(new Error("AbortError"));
    await Promise.resolve();
    await Promise.resolve();

    expect(text("error")).toBe("none");
    expect(text("current")).toBe("b.mp3");
  });

  it("does not report an AbortError caused by an intentional pause", async () => {
    setup();
    // Pausing while play() is still pending rejects that promise with
    // AbortError in real engines. That is the user stopping the track (or a
    // video / the playlist claiming the sound), not a playback failure.
    let rejectPlay!: (e: Error) => void;
    playSpy.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectPlay = reject;
      }),
    );
    click("play");
    click("pause");
    rejectPlay(new Error("AbortError"));
    await Promise.resolve();
    await Promise.resolve();

    expect(text("error")).toBe("none");
    expect(text("current")).toBe("music/track.mp3");
  });

  it("unmutes when the volume slider is moved", () => {
    setup();
    click("play");
    click("toggle-muted");
    expect(text("muted")).toBe("true");

    click("vol-25");
    expect(text("muted")).toBe("false");
    expect(localStorage.getItem("meguri.player.muted")).toBe("0");
  });

  it("close() stops playback and unloads the track", () => {
    setup();
    click("play");
    click("close");
    expect(pauseSpy).toHaveBeenCalled();
    expect(text("current")).toBe("none");
    expect(text("playing")).toBe("false");
    expect(text("position")).toBe("0");
  });

  it("pause() keeps the track loaded (used for video exclusivity)", () => {
    setup();
    click("play");
    click("pause");
    expect(pauseSpy).toHaveBeenCalled();
    // Not closed: the bar stays visible so the user can resume.
    expect(text("current")).toBe("music/track.mp3");
  });

  it("round-trips volume and mute through localStorage", () => {
    setup();
    click("vol-25");
    expect(text("volume")).toBe("0.25");
    expect(localStorage.getItem("meguri.player.volume")).toBe("0.25");

    click("toggle-muted");
    expect(text("muted")).toBe("true");
    expect(localStorage.getItem("meguri.player.muted")).toBe("1");
    expect(el.muted).toBe(true);
  });

  it("records a play-history entry once each activation actually starts", () => {
    setup();
    click("play");
    // The activation alone is not a play: nothing is written until the element
    // reports that playback is under way.
    expect(mocks.fileRecordPlay).not.toHaveBeenCalled();
    emit("playing");
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(1);
    expect(mocks.fileRecordPlay).toHaveBeenCalledWith(
      sampleAudioRow.id,
      WS_ID,
      "browser",
    );
    // A later `playing` (after buffering, after a seek) is the same listen.
    emit("playing");
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(1);

    // Re-activating the same track restarts it from the top, so it is a genuine
    // second play and belongs in the history.
    click("play");
    emit("playing");
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(2);

    click("play-other");
    emit("playing");
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(3);
  });

  it("does not record a play that never starts", () => {
    setup();
    click("play");
    // A missing file or an unsupported codec: the element errors instead of
    // ever reaching `playing`.
    emit("error");
    expect(mocks.fileRecordPlay).not.toHaveBeenCalled();

    // Neither does a track replaced before it got going: only the one that
    // actually plays is written.
    click("play");
    click("play-other");
    emit("playing");
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(1);
    expect(mocks.fileRecordPlay).toHaveBeenCalledWith(9, WS_ID, "browser");

    // And close() before the start drops the pending record for good.
    click("play");
    click("close");
    emit("playing");
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(1);
  });

  it("does not record a history entry when merely resuming from pause", () => {
    setup();
    click("play");
    emit("playing");
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(1);

    // Pause, then resume through toggle(): one continuous listen, one entry.
    Object.defineProperty(el, "paused", { value: false, configurable: true });
    click("toggle");
    Object.defineProperty(el, "paused", { value: true, configurable: true });
    click("toggle");
    emit("playing");
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(1);
  });

  describe("hand-over position", () => {
    function HandOver() {
      const { play } = useAudioActions();
      return (
        <button onClick={() => play(sampleAudioRow, WS_ID, { startAt: 83.5 })}>
          play-at
        </button>
      );
    }

    it("play() can begin partway through, before any data has loaded", () => {
      render(
        <>
          <Probe />
          <HandOver />
        </>,
        { wrapper: Wrapper },
      );
      click("play-at");
      expect(el.currentTime).toBe(83.5);
      // Reported straight away, so the seek bar does not flash 0:00 first.
      expect(text("position")).toBe("83.5");
      expect(playSpy).toHaveBeenCalled();
      // A plain play() still starts from the top.
      click("play");
      expect(el.currentTime).toBe(0);
    });
  });

  describe("recording where playback stopped", () => {
    /** The element has data and stands at `at`, playing or paused. */
    function standAt(at: number, paused: boolean) {
      Object.defineProperty(el, "readyState", {
        value: 1,
        configurable: true,
      });
      Object.defineProperty(el, "paused", {
        value: paused,
        configurable: true,
      });
      Object.defineProperty(el, "currentTime", {
        value: at,
        writable: true,
        configurable: true,
      });
    }

    /** Start the track and let it report that playback is under way. */
    function startPlaying() {
      click("play");
      setDuration(240);
      standAt(0, false);
      emit("playing");
    }

    const lastReport = () => mocks.fileSavePosition.mock.lastCall as unknown[];

    it("reports the position on pause, urgently", () => {
      setup();
      startPlaying();
      standAt(90, true);
      emit("pause");
      expect(lastReport()).toEqual([
        sampleAudioRow.id,
        WS_ID,
        { position: 90, duration: 240, urgent: true },
      ]);
    });

    it("reports the end as finished", () => {
      setup();
      startPlaying();
      standAt(240, true);
      Object.defineProperty(el, "ended", { value: true, configurable: true });
      emit("ended");
      expect(lastReport()).toEqual([
        sampleAudioRow.id,
        WS_ID,
        { position: 240, duration: 240, ended: true, urgent: true },
      ]);
    });

    it("reports nothing for a track that never played", () => {
      setup();
      click("play");
      setDuration(240);
      standAt(30, true);
      emit("pause");
      click("close");
      expect(mocks.fileSavePosition).not.toHaveBeenCalled();
    });

    it("books the outgoing track's position against it when another replaces it", () => {
      setup();
      startPlaying();
      standAt(75, false);
      click("play-other");
      expect(lastReport()).toEqual([
        sampleAudioRow.id,
        WS_ID,
        { position: 75, duration: 240, urgent: true },
      ]);
      // Events of the new source, before it plays, are nobody's to report.
      standAt(0, true);
      emit("pause");
      expect(mocks.fileSavePosition).toHaveBeenCalledTimes(1);
    });

    it("reports where the track was left when the bar closes", () => {
      setup();
      startPlaying();
      standAt(120, false);
      click("close");
      expect(lastReport()).toEqual([
        sampleAudioRow.id,
        WS_ID,
        { position: 120, duration: 240, urgent: true },
      ]);
    });
  });

  describe("resuming", () => {
    function Starter() {
      const { play } = useAudioActions();
      const inProgress = { ...sampleAudioRow, resumePosition: 90 };
      return (
        <>
          <button onClick={() => play(inProgress, WS_ID)}>play-resume</button>
          <button onClick={() => play(inProgress, WS_ID, { startAt: 12 })}>
            play-explicit
          </button>
          <button onClick={() => play(inProgress, WS_ID, { startAt: 0 })}>
            play-top
          </button>
        </>
      );
    }

    // Preferences sit outside the audio provider, as in the app (main.tsx).
    function WithPrefs({ children }: { children: ReactNode }) {
      return (
        <PreferencesProvider>
          <Wrapper>{children}</Wrapper>
        </PreferencesProvider>
      );
    }

    function renderStarter() {
      render(<Starter />, { wrapper: WithPrefs });
    }

    it("starts a list play where the track was left", () => {
      renderStarter();
      click("play-resume");
      expect(el.currentTime).toBe(90);
    });

    it("lets a caller's start win over the stored position", () => {
      renderStarter();
      click("play-explicit");
      expect(el.currentTime).toBe(12);
      click("play-top");
      expect(el.currentTime).toBe(0);
    });

    it("starts from the top when resuming is turned off", () => {
      localStorage.setItem(
        "meguri.prefs",
        JSON.stringify({ resumePlayback: false }),
      );
      renderStarter();
      click("play-resume");
      expect(el.currentTime).toBe(0);
    });
  });

  describe("useExclusivePlayback", () => {
    function Peer({ onPause }: { onPause: () => void }) {
      const { claim } = useExclusivePlayback(onPause);
      return <button onClick={claim}>peer-claim</button>;
    }

    it("pauses the registered source whenever audio starts", () => {
      const pauseVideo = vi.fn();
      render(
        <>
          <Probe />
          <Peer onPause={pauseVideo} />
        </>,
        { wrapper: Wrapper },
      );
      click("play");
      expect(pauseVideo).not.toHaveBeenCalled();
      // The element's `play` event is the start; it fires once per edge, so a
      // track that keeps playing never pauses the other source again.
      emit("play");
      expect(pauseVideo).toHaveBeenCalledTimes(1);
      emit("timeupdate");
      expect(pauseVideo).toHaveBeenCalledTimes(1);
      emit("pause");
      emit("play");
      expect(pauseVideo).toHaveBeenCalledTimes(2);
    });

    it("pauses the audio when the registered source claims playback", () => {
      render(
        <>
          <Probe />
          <Peer onPause={() => {}} />
        </>,
        { wrapper: Wrapper },
      );
      click("play");
      emit("play");
      click("peer-claim");
      expect(pauseSpy).toHaveBeenCalledTimes(1);
      // Paused, not closed: the bar stays up for the user to resume later.
      expect(text("current")).toBe("music/track.mp3");
    });

    it("stops pausing a source once it unmounts", () => {
      const pauseVideo = vi.fn();
      const { rerender } = render(
        <>
          <Probe />
          <Peer onPause={pauseVideo} />
        </>,
        { wrapper: Wrapper },
      );
      rerender(<Probe />);
      click("play");
      emit("play");
      expect(pauseVideo).not.toHaveBeenCalled();
    });
  });
});

describe("media session", () => {
  let session: {
    metadata: { title: string; artist: string } | null;
    playbackState: string;
    setActionHandler: (
      action: string,
      handler: ((d: object) => void) | null,
    ) => void;
    setPositionState: () => void;
  };
  const handlers = new Map<string, (d: object) => void>();
  const handler = (action: string) => handlers.get(action);

  beforeEach(() => {
    handlers.clear();
    session = {
      metadata: null,
      playbackState: "none",
      setActionHandler: (action, h) => {
        if (h) handlers.set(action, h);
        else handlers.delete(action);
      },
      setPositionState: () => {},
    };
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
    Reflect.deleteProperty(navigator, "mediaSession");
  });

  it("shows the bar's track and lets the OS pause and seek it", () => {
    setup();
    click("play");
    emit("play");
    expect(session.metadata).toMatchObject({
      title: "track.mp3",
      artist: "music",
    });
    expect(session.playbackState).toBe("playing");

    setDuration(240);
    act(() => handler("seekto")?.({ seekTime: 60 }));
    expect(el.currentTime).toBe(60);
    act(() => handler("pause")?.({}));
    expect(pauseSpy).toHaveBeenCalled();
  });

  it("leaves the session to the playlist player while it is held", () => {
    setup();
    click("play");
    emit("play");
    let release = () => {};
    act(() => {
      release = holdBarSession();
    });
    expect(session.metadata).toBeNull();
    act(() => release());
    expect(session.metadata).toMatchObject({ title: "track.mp3" });
  });

  it("clears the session when the bar is closed", () => {
    setup();
    click("play");
    emit("play");
    click("close");
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
  });
});
