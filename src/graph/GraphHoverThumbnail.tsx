// The thumbnail that follows the pointer while it rests on a file node (a
// video's poster frame, an image, an audio track's cover art). It sits over
// either canvas, so it tracks the pointer on the box around them rather than
// asking the canvas where the node is drawn.
//
// Video scenes follow the `hoverPreview` preference; the poster stays put
// when reduced motion is requested.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  fitThumbnail,
  thumbnailPosition,
} from "./model/hoverThumbnail";
import { frameTimes } from "@/filmstrip/frames";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  usePreferences,
  type FrameQuality,
} from "@/settings/PreferencesProvider";
import type { FileNodeAttrs } from "./model/types";
import { useThumbVersions } from "./useThumbVersions";

const SCENE_COUNT = 8;
const START_DELAY_MS = 300;
const FRAME_HOLD_MS = 700;
/** Load failures in a row before giving up until the next hover. */
const MAX_FAILURES = 5;

function moveCard(
  box: HTMLElement | null,
  card: HTMLElement | null,
  pointer: { x: number; y: number } | null,
): void {
  if (!box || !card || !pointer) return;
  const { left, top } = thumbnailPosition(
    pointer.x,
    pointer.y,
    box.clientWidth,
    box.clientHeight,
    // The card's own size: it takes the thumbnail's shape once that is in.
    card.offsetWidth || THUMBNAIL_WIDTH,
    card.offsetHeight || THUMBNAIL_HEIGHT,
  );
  card.style.transform = `translate(${left}px, ${top}px)`;
}

interface Props {
  /** The file node under the pointer (one without a thumbnail shows
   *  nothing, until one is made for it); null hides the card. */
  node: FileNodeAttrs | null;
  /** The positioned box around the canvas, which the card is placed in. */
  box: RefObject<HTMLElement | null>;
}

export function GraphHoverThumbnail({ node, box }: Props) {
  const card = useRef<HTMLDivElement>(null);
  // Where the pointer last was in the box: known before a hover begins, so
  // the card appears in place rather than jumping there on the next move.
  const pointer = useRef<{ x: number; y: number } | null>(null);

  const { thumbOf, mediaBase } = useThumbVersions();
  const { hoverPreview, frameQuality } = usePreferences();
  const prefersReducedMotion = usePrefersReducedMotion();
  // Should the thumbnail be gone again by the hover, the picture fails to
  // load and nothing shows.
  const src = (node && thumbOf(node)?.url) ?? null;
  const frameBase =
    node?.type === "file" && node.fileKind === "video" && mediaBase
      ? `${mediaBase}/ws/${node.workspaceId}/frame/${node.fileId}`
      : null;
  const animate = Boolean(
    hoverPreview &&
    !prefersReducedMotion &&
    frameBase &&
    node?.duration != null &&
    Number.isFinite(node.duration) &&
    node.duration > 0,
  );

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const track = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      pointer.current = { x: e.clientX - r.left, y: e.clientY - r.top };
      moveCard(el, card.current, pointer.current);
    };
    // Capture phase, so it holds whatever a canvas does with the event on
    // its way up. A press too: a tap hovers a node without a move before it.
    el.addEventListener("pointermove", track, true);
    el.addEventListener("pointerdown", track, true);
    // The box changed size under a pointer at rest (the window, the side
    // peek): the card may no longer fit where it is.
    const resize = new ResizeObserver(() =>
      moveCard(el, card.current, pointer.current),
    );
    resize.observe(el);
    return () => {
      el.removeEventListener("pointermove", track, true);
      el.removeEventListener("pointerdown", track, true);
      resize.disconnect();
    };
  }, [box]);

  // The card mounts with the hover, after the move that led to it.
  useLayoutEffect(() => {
    if (src) moveCard(box.current, card.current, pointer.current);
  }, [src, box]);

  // Keyed by URL: each hover starts over, so one node's outcome (loaded, or
  // failed) is not taken for the next's, and a failure gets another try.
  return src ? (
    <Card
      key={`${node?.workspaceId}:${node?.fileId}:${src}`}
      ref={card}
      src={src}
      frameBase={frameBase}
      duration={node?.duration ?? null}
      animate={animate}
      frameQuality={frameQuality}
      onResize={() => moveCard(box.current, card.current, pointer.current)}
    />
  ) : null;
}

function Card({
  src,
  frameBase,
  duration,
  animate,
  frameQuality,
  ref,
  onResize,
}: {
  src: string;
  frameBase: string | null;
  duration: number | null;
  animate: boolean;
  frameQuality: FrameQuality;
  ref: RefObject<HTMLDivElement | null>;
  /** The card took the thumbnail's shape, so where it goes changed. */
  onResize: () => void;
}) {
  const [failed, setFailed] = useState(false);
  // The card's size once the picture is in: the picture's own shape, so no
  // margin shows around it.
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const resized = useRef(onResize);
  useEffect(() => {
    resized.current = onResize;
  });
  useLayoutEffect(() => {
    if (size) resized.current();
  }, [size]);

  if (failed) return null;
  return (
    <div
      ref={ref}
      data-slot="graph-hover-thumbnail"
      // Out of sight until the image is in: no empty frame for a thumbnail
      // that is slow, or gone. content-box, so the border goes around the
      // picture rather than into it.
      className="pointer-events-none absolute left-0 top-0 z-10 box-content overflow-hidden rounded-lg border border-border bg-surface shadow-lg transition-opacity"
      style={{
        width: size?.width ?? THUMBNAIL_WIDTH,
        height: size?.height ?? THUMBNAIL_HEIGHT,
        opacity: size ? 1 : 0,
      }}
    >
      {/* Decorative: the canvas already labels the node with the file name. */}
      <img
        src={src}
        alt=""
        draggable={false}
        onLoad={(e) =>
          setSize(
            fitThumbnail(
              e.currentTarget.naturalWidth,
              e.currentTarget.naturalHeight,
            ),
          )
        }
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
      {animate &&
        size &&
        frameBase &&
        duration != null &&
        Number.isFinite(duration) &&
        duration > 0 && (
          <SceneSequence
            key={`${frameBase}:${duration}:${frameQuality}`}
            frameBase={frameBase}
            duration={duration}
            frameQuality={frameQuality}
          />
        )}
    </div>
  );
}

function SceneSequence({
  frameBase,
  duration,
  frameQuality,
}: {
  frameBase: string;
  duration: number;
  frameQuality: FrameQuality;
}) {
  const [frameSrc, setFrameSrc] = useState<string | null>(null);

  useEffect(() => {
    // Whole seconds, so a short video repeats some.
    const times = [...new Set(frameTimes(duration, SCENE_COUNT))];
    if (times.length < 2) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let loading: HTMLImageElement | null = null;
    let index = 0;
    let failures = 0;

    const schedule = (delay: number) => {
      timer = setTimeout(request, delay);
    };
    const request = () => {
      const image = new Image();
      loading = image;
      image.onload = () => {
        if (stopped || loading !== image) return;
        loading = null;
        failures = 0;
        setFrameSrc(image.src);
        index = (index + 1) % times.length;
        schedule(FRAME_HOLD_MS);
      };
      image.onerror = () => {
        if (stopped || loading !== image) return;
        loading = null;
        failures += 1;
        if (failures >= MAX_FAILURES) return;
        index = (index + 1) % times.length;
        schedule(FRAME_HOLD_MS);
      };
      image.src = `${frameBase}?t=${times[index]}&q=${frameQuality}`;
    };

    schedule(START_DELAY_MS);
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      if (loading) {
        loading.onload = null;
        loading.onerror = null;
        loading.src = "data:,";
      }
    };
  }, [duration, frameBase, frameQuality]);

  return frameSrc ? (
    <img
      data-slot="graph-hover-scene-frame"
      src={frameSrc}
      alt=""
      draggable={false}
      className="absolute inset-0 h-full w-full object-cover"
    />
  ) : null;
}
