import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { clock } from "./time";
import { quantizeFrameTime, useFramePreview } from "./framePreview";

const KEY_STEP = 5;

export interface SeekBarProps {
  position: number;
  duration: number | null;
  /** `!player.canSeek` */
  disabled: boolean;
  /** Bookmark times in seconds. */
  bookmarks: number[];
  onSeek: (sec: number) => void;
  /** Video only: the frame URL for a time; audio passes nothing and gets a time-only bubble. */
  frameAt?: (sec: number) => string;
  /** The times at the bar's ends instead of under it. */
  inline?: boolean;
}

export function SeekBar({
  position,
  duration,
  disabled,
  bookmarks,
  onSeek,
  frameAt,
  inline = false,
}: SeekBarProps) {
  const { t } = useI18n();
  const barRef = useRef<HTMLDivElement>(null);
  // The finger's time while it is down; the seek happens on release.
  const [drag, setDrag] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null);

  const inactive = disabled || duration === null || duration <= 0;
  const hours = (duration ?? 0) >= 3600;
  const total = inactive ? 0 : duration;
  const shown = drag ?? position;
  const pct = total > 0 ? Math.min(100, Math.max(0, (shown / total) * 100)) : 0;

  const wanted =
    drag !== null && frameAt && total > 0
      ? frameAt(quantizeFrameTime(drag, total))
      : null;
  const frame = useFramePreview(wanted);

  function secAt(clientX: number): number {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = (clientX - rect.left) / rect.width;
    return Math.min(1, Math.max(0, ratio)) * total;
  }

  function setBoth(sec: number | null) {
    dragRef.current = sec;
    setDrag(sec);
  }

  function onDown(e: PointerEvent) {
    // A second finger must not move the drag of the first.
    if (inactive || !e.isPrimary) return;
    // Missing in some test DOMs; real browsers have it.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setBoth(secAt(e.clientX));
  }

  function onMove(e: PointerEvent) {
    if (dragRef.current === null || !e.isPrimary) return;
    setBoth(secAt(e.clientX));
  }

  function onUp(e: PointerEvent) {
    if (!e.isPrimary) return;
    const sec = dragRef.current;
    if (sec === null) return;
    setBoth(null);
    onSeek(sec);
  }

  function onKey(e: KeyboardEvent) {
    if (inactive) return;
    const target =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? position + KEY_STEP
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? position - KEY_STEP
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? total
              : null;
    if (target === null) return;
    e.preventDefault();
    onSeek(Math.min(total, Math.max(0, target)));
  }

  // Half the bubble: the 128 px frame plus 4 px padding on each side.
  const half = frameAt ? 68 : 28;

  const elapsed = <span>{clock(position, hours)}</span>;
  const length = <span>{inactive ? "" : clock(total, hours)}</span>;
  const times = "text-[12px] tabular-nums text-muted";

  return (
    <div
      data-no-swipe
      className={`w-full select-none ${inline ? `flex items-center gap-4 ${times}` : ""}`}
    >
      {inline && elapsed}
      <div
        ref={barRef}
        role="slider"
        tabIndex={inactive ? -1 : 0}
        aria-label={t("phone.seek")}
        aria-valuemin={0}
        aria-valuemax={inactive ? undefined : total}
        aria-valuenow={Math.round(position)}
        aria-valuetext={
          inactive
            ? undefined
            : `${clock(position, hours)} / ${clock(total, hours)}`
        }
        aria-disabled={inactive}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => setBoth(null)}
        onKeyDown={onKey}
        className={`relative flex h-11 touch-none items-center focus-visible:outline-2 focus-visible:outline-primary ${inline ? "flex-1" : ""}`}
      >
        <div className="relative h-1.5 w-full rounded-full bg-border">
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${pct}%` }}
          />
          {total > 0 &&
            bookmarks.map((sec, i) => (
              <span
                key={`${sec}-${i}`}
                data-testid="seek-mark"
                className="absolute top-0 h-full w-[3px] -translate-x-1/2 bg-warn"
                style={{ left: `${Math.min(100, (sec / total) * 100)}%` }}
              />
            ))}
          <span
            className={`absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ${inactive ? "opacity-40" : ""}`}
            style={{ left: `${pct}%` }}
          />
        </div>
        {drag !== null && (
          <div
            data-testid="seek-bubble"
            className="pointer-events-none absolute bottom-full flex -translate-x-1/2 flex-col items-center gap-1 rounded bg-black/80 p-1 text-[12px] tabular-nums text-white"
            // Clamped with CSS so the bubble stays inside the bar without measuring it.
            style={{
              left: `clamp(${half}px, ${pct}%, calc(100% - ${half}px))`,
            }}
          >
            {frameAt && (
              <div className="h-[72px] w-32 overflow-hidden rounded-sm bg-black">
                {frame && (
                  <img
                    src={frame}
                    alt=""
                    className="h-full w-full object-contain"
                  />
                )}
              </div>
            )}
            <span>{clock(drag, hours)}</span>
          </div>
        )}
      </div>
      {inline ? (
        length
      ) : (
        <div className={`flex justify-between ${times}`}>
          {elapsed}
          {length}
        </div>
      )}
    </div>
  );
}
