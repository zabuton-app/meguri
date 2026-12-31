import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { PlaybackCommand, PlaybackState } from "@shared/ipc/schema";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { dirOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { Thumb } from "../Thumb";
import { useWide } from "../useWide";
import { frameUrl } from "../player/framePreview";
import { SceneStrip, sceneTimes } from "../player/SceneStrip";
import { PressHint } from "../player/PressHint";
import { SeekBar } from "../player/SeekBar";
import { usePressHint, type Hint } from "../player/usePressHint";
import { positionAt } from "./hostRemote";
import { useRemote, type PlaybackView } from "./remoteContext";
import { usePlaybackView } from "./usePlaybackView";

/** Seconds the skip buttons move. */
const SKIP_SEC = 10;
/** The volume is sent at most this often while the slider is dragged. */
const VOLUME_SEND_MS = 200;
const POLL_MS = 1000;

const ROUND =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-surface disabled:opacity-40";

/** The remote: the host's playback, asked for every second while open. */
export function RemoteScreen({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { hostName } = useRemote();
  const wide = useWide();
  const view = usePlaybackView(POLL_MS);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className={cn(
          "flex flex-col gap-3 overflow-y-auto bg-bg p-3",
          wide
            ? // A phone on its side is this wide and low: it scrolls. In the
              // very middle, as the phone has no title bar to clear.
              "top-1/2 max-h-[calc(100svh/var(--phone-scale,1)-1rem)]"
            : "inset-0 top-0 left-0 h-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 pb-[max(--spacing(3),calc(env(safe-area-inset-bottom)/var(--phone-scale,1)))]",
        )}
      >
        <div className="flex min-h-11 items-center gap-1">
          <button
            type="button"
            onClick={onClose}
            aria-label={t("phone.remote.close")}
            className="flex h-11 w-11 items-center justify-center rounded-[10px]"
          >
            <ChevronDown className="h-6 w-6" aria-hidden />
          </button>
          <DialogTitle className="min-w-0 truncate text-[15px] font-normal">
            {t("phone.remote.controlling", { name: hostName })}
          </DialogTitle>
        </div>
        <RemoteBody view={view} />
      </DialogContent>
    </Dialog>
  );
}

function RemoteBody({ view }: { view: PlaybackView }) {
  const { t } = useI18n();
  const { hostName } = useRemote();
  const { state, problem } = view;
  if (problem === "notAllowed")
    return (
      <Notice
        title={t("phone.remote.notAllowed", { name: hostName })}
        hint={t("phone.remote.notAllowedHint")}
      />
    );
  const banner = problem && (
    <div
      role="alert"
      className="flex items-center gap-2 rounded-[10px] bg-surface px-3 py-2 text-sm"
    >
      <span className="min-w-0 flex-1">
        {problem === "notReady"
          ? t("phone.remote.notReady", { name: hostName })
          : t("phone.remote.offline", { name: hostName })}
      </span>
      <button
        type="button"
        onClick={view.retry}
        className="min-h-11 rounded-[10px] px-3 text-primary"
      >
        {t("phone.retry")}
      </button>
    </div>
  );
  if (!state)
    return banner || <p className="p-4 text-muted">{t("phone.loading")}</p>;
  if (!state.file && !state.hidden)
    return (
      <>
        {banner}
        <Notice
          title={t("phone.remote.nothing", { name: hostName })}
          hint={t("phone.remote.nothingHint")}
        />
      </>
    );
  return (
    <>
      {banner}
      {/* The last state stays, faded, and takes no commands until the host
          answers again. */}
      <div
        className={cn("flex flex-col gap-3", problem && "opacity-50")}
        inert={!!problem}
      >
        <Controls state={state} view={view} />
      </div>
    </>
  );
}

function Notice({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col gap-1 p-4 text-center">
      <p className="text-[15px]">{title}</p>
      <p className="text-sm text-muted">{hint}</p>
    </div>
  );
}

/** The playing file's details; none for a file the host does not share. */
function usePlayingFile(ref: PlaybackState["file"]) {
  return useQuery({
    queryKey: ["file_get", ref?.workspaceId, ref?.fileId],
    queryFn: () => api.fileGet(ref!.fileId, ref!.workspaceId),
    enabled: !!ref,
  }).data;
}

/** The phone's clock, moving on while `running`. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);
  return now;
}

function Controls({
  state,
  view,
}: {
  state: PlaybackState;
  view: PlaybackView;
}) {
  const { t } = useI18n();
  const now = useNow(state.playing);
  const position = positionAt(state, view.receivedAt, now) ?? 0;
  const { send } = view;
  const { hint, showSkip, showToggle } = usePressHint();
  const skip = (delta: number) => {
    showSkip(delta);
    send({
      type: "seek",
      position: Math.min(
        state.duration ?? Infinity,
        Math.max(0, position + delta),
      ),
    });
  };
  const toggle = () => {
    const type = state.playing ? "pause" : "play";
    showToggle(type);
    send({ type });
  };
  return (
    <>
      <Art state={state} hint={hint} onSkip={skip} onToggle={toggle} />
      <SeekBar
        position={position}
        duration={state.duration}
        disabled={!state.canSeek}
        bookmarks={[]}
        onSeek={(sec) => send({ type: "seek", position: sec })}
      />
      {/* Spread over the width: a thumb must not hit the button beside. */}
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <button
          type="button"
          aria-label={t("phone.remote.previous")}
          disabled={!state.hasPrevious}
          onClick={() => send({ type: "previous" })}
          className={ROUND}
        >
          <SkipBack className="h-5 w-5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={t("phone.remote.back10")}
          disabled={!state.canSeek}
          onClick={() => skip(-SKIP_SEC)}
          className={ROUND}
        >
          <RotateCcw className="h-5 w-5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={state.playing ? t("phone.pause") : t("phone.play")}
          onClick={toggle}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-bg"
        >
          {state.playing ? (
            <Pause className="h-6 w-6" fill="currentColor" aria-hidden />
          ) : (
            <Play className="h-6 w-6" fill="currentColor" aria-hidden />
          )}
        </button>
        <button
          type="button"
          aria-label={t("phone.remote.forward10")}
          disabled={!state.canSeek}
          onClick={() => skip(SKIP_SEC)}
          className={ROUND}
        >
          <RotateCw className="h-5 w-5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={t("phone.remote.next")}
          disabled={!state.hasNext}
          onClick={() => send({ type: "next" })}
          className={ROUND}
        >
          <SkipForward className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <Volume volume={state.volume} muted={state.muted} send={send} />
      <Scenes
        state={state}
        position={position}
        onSeek={(sec) => send({ type: "seek", position: sec })}
      />
    </>
  );
}

/** A playing video's scenes, as in its file view; a tap moves the host there. */
function Scenes({
  state,
  position,
  onSeek,
}: {
  state: PlaybackState;
  position: number;
  onSeek: (sec: number) => void;
}) {
  const { file, duration, canSeek } = state;
  const detail = usePlayingFile(file);
  if (!file || file.kind !== "video" || !detail || !duration || !canSeek)
    return null;
  return (
    <SceneStrip
      // Another file starts from its own first scene.
      key={`${file.workspaceId}:${file.fileId}`}
      scenes={sceneTimes(
        duration,
        detail.bookmarks.map((b) => b.sec),
      )}
      position={position}
      onSeek={onSeek}
      frameAt={(sec) =>
        frameUrl(location.origin, file.workspaceId, file.fileId, sec)
      }
    />
  );
}

/** The playing file's picture and name; neither for a file the host does not
 *  share. A tap on its left, middle or right skips back, plays or pauses, or
 *  skips forward. */
function Art({
  state,
  hint,
  onSkip,
  onToggle,
}: {
  state: PlaybackState;
  hint: Hint | null;
  onSkip: (delta: number) => void;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const ref = state.file;
  const detail = usePlayingFile(ref);
  const folder = detail ? dirOf(detail.relPath) : "";
  return (
    <div className="flex flex-col gap-2">
      <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-card bg-surface">
        {state.hidden ? (
          <EyeOff className="h-10 w-10 text-muted" aria-hidden />
        ) : (
          detail && (
            <Thumb
              file={{ ...detail, workspaceId: ref!.workspaceId }}
              contain
              className="h-full w-full bg-transparent"
              iconClassName="h-12 w-12"
            />
          )
        )}
        <PressHint hint={hint} />
        {/* Large targets for the buttons below, which are what a keyboard and
            a screen reader use. */}
        <div
          aria-hidden
          data-testid="remote-tap-areas"
          className={cn(
            "absolute inset-0 grid touch-manipulation",
            // While a skip shows, the sides hold all of PressHint: a
            // tap there in a quick run must not pause.
            typeof hint === "number"
              ? "grid-cols-[2fr_1fr_2fr]"
              : "grid-cols-3",
          )}
        >
          <button
            type="button"
            tabIndex={-1}
            disabled={!state.canSeek}
            onClick={() => onSkip(-SKIP_SEC)}
          />
          <button type="button" tabIndex={-1} onClick={onToggle} />
          <button
            type="button"
            tabIndex={-1}
            disabled={!state.canSeek}
            onClick={() => onSkip(SKIP_SEC)}
          />
        </div>
      </div>
      <p className="text-[17px] font-semibold break-words">
        {state.hidden ? t("phone.remote.hidden") : state.title}
      </p>
      {folder && <p className="text-[13px] break-words text-muted">{folder}</p>}
    </div>
  );
}

function Volume({
  volume,
  muted,
  send,
}: {
  volume: number;
  muted: boolean;
  send: (command: PlaybackCommand) => void;
}) {
  const { t } = useI18n();
  // The finger's value while it drags; sent now and then, and on release.
  const [drag, setDrag] = useState<number | null>(null);
  const lastSent = useRef(0);
  const shown = drag ?? volume;
  const release = () => {
    if (drag === null) return;
    send({ type: "volume", volume: drag });
    setDrag(null);
  };
  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        aria-label={muted ? t("phone.remote.unmute") : t("phone.remote.mute")}
        aria-pressed={muted}
        onClick={() => send({ type: "muted", muted: !muted })}
        className={ROUND}
      >
        {muted ? (
          <VolumeX className="h-5 w-5" aria-hidden />
        ) : (
          <Volume2 className="h-5 w-5" aria-hidden />
        )}
      </button>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        aria-label={t("phone.remote.volume")}
        value={Math.round(shown * 100)}
        onChange={(e) => {
          const v = Number(e.currentTarget.value) / 100;
          setDrag(v);
          const now = Date.now();
          if (now - lastSent.current < VOLUME_SEND_MS) return;
          lastSent.current = now;
          send({ type: "volume", volume: v });
        }}
        onPointerUp={release}
        onKeyUp={release}
        onBlur={release}
        className="h-11 min-w-0 flex-1 accent-primary"
      />
      <span className="w-9 text-right text-sm tabular-nums text-muted">
        {Math.round(shown * 100)}
      </span>
    </div>
  );
}
