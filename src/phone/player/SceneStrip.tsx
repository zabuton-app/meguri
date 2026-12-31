import { useEffect, useRef } from "react";
import { Bookmark } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { frameTimes } from "@/filmstrip/frames";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { THIN_SCROLL } from "../Frame";
import { clock } from "./time";

const EVEN_SCENES = 12;
/** How long after the user touches the strip playback leaves its scroll alone. */
const USER_SCROLL_HOLD_MS = 2000;

export interface Scene {
  sec: number;
  bookmark: boolean;
}

/** frameTimes(duration, 12) plus the bookmarks, by time; a bookmark at the same second as an even scene replaces it. */
export function sceneTimes(duration: number, bookmarks: number[]): Scene[] {
  // A bookmark can outlive the file it was set on (replaced by a shorter one).
  const marks = new Set(bookmarks.filter((s) => s >= 0 && s <= duration));
  // frameTimes floors, so a short clip repeats seconds.
  const even = [...new Set(frameTimes(duration, EVEN_SCENES))].filter(
    (s) => !marks.has(s),
  );
  return [
    ...even.map((sec) => ({ sec, bookmark: false })),
    ...[...marks].map((sec) => ({ sec, bookmark: true })),
  ].sort((a, b) => a.sec - b.sec);
}

export function SceneStrip({
  scenes,
  position,
  onSeek,
  frameAt,
}: {
  scenes: Scene[];
  position: number;
  onSeek: (sec: number) => void;
  frameAt: (sec: number) => string;
}) {
  const { t } = useI18n();
  const reducedMotion = usePrefersReducedMotion();
  const withHours = (scenes.at(-1)?.sec ?? 0) >= 3600;
  const after = scenes.findIndex((s) => s.sec > position);
  const current = Math.max(0, (after === -1 ? scenes.length : after) - 1);
  const list = useRef<HTMLUListElement>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const scrolledFor = useRef(current);
  // Playback follows the current tile, but not while a finger is browsing the strip.
  const heldUntil = useRef(0);
  const hold = () => {
    heldUntil.current = Date.now() + USER_SCROLL_HOLD_MS;
  };

  useEffect(() => {
    // Not on mount, and never scrollIntoView: it would also scroll the page to the strip.
    if (scrolledFor.current === current) return;
    scrolledFor.current = current;
    if (Date.now() < heldUntil.current) return;
    const ul = list.current;
    const tile = tiles.current[current];
    if (!ul || !tile) return;
    ul.scrollTo({
      left: tile.offsetLeft + tile.offsetWidth / 2 - ul.clientWidth / 2,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [current, reducedMotion]);

  return (
    <ul
      ref={list}
      role="list"
      aria-label={t("phone.scenes")}
      data-no-swipe
      onPointerDown={hold}
      onTouchStart={hold}
      onWheel={hold}
      className={`flex gap-2 overflow-x-auto pt-2 pb-1 ${THIN_SCROLL}`}
    >
      {scenes.map((s, i) => {
        const time = clock(s.sec, withHours);
        return (
          <li key={s.sec} className="shrink-0">
            <button
              type="button"
              ref={(el) => {
                tiles.current[i] = el;
              }}
              onClick={() => onSeek(s.sec)}
              aria-label={t("phone.sceneAt", { time })}
              aria-current={i === current ? "true" : undefined}
              className={`relative flex flex-col items-center gap-0.5 rounded ${
                i === current ? "outline-2 outline-primary" : ""
              }`}
            >
              <img
                src={frameAt(s.sec)}
                alt=""
                loading="lazy"
                className="h-[58px] w-[104px] rounded bg-black object-contain"
              />
              {s.bookmark && (
                <Bookmark
                  className="absolute top-1 right-1 h-4 w-4 text-warn"
                  fill="currentColor"
                  role="img"
                  aria-label={t("phone.bookmarkAt", { time })}
                />
              )}
              <span className="text-xs text-muted" aria-hidden>
                {time}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
