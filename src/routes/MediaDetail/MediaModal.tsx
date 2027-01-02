import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type Ref,
} from "react";
import {
  AppWindow,
  ChevronLeft,
  ChevronRight,
  EllipsisVertical,
  Maximize2,
  Minimize2,
  PanelRight,
  PlayCircle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useModalFocus } from "@/hooks/useModalFocus";
import type { TFunc } from "@/i18n/I18nProvider";
import { useImmersiveBackdrop } from "@/components/immersiveView";
import { holdPeekDocked } from "./peekDocked";
import { LIST_MIN_WIDTH, PEEK_MIN_WIDTH, usePeekResize } from "./usePeekResize";

export type ModalSize = "large" | "small";

// How the detail view is presented: a modal over the whole window, or a side
// peek — a sheet docked to the right edge of the list area that leaves the
// list, the toolbar and the bottom player bar visible and usable.
export type Presentation = "modal" | "peek";

// Shared localStorage key: MediaDetail, Discover and the playlist player
// persist one common size.
export const MODAL_SIZE_KEY = "meguri.media.modalSize";
// Remembered separately from the size, so switching to the peek and back lands
// on the modal size that was last chosen.
// Detail-only (unlike MODAL_SIZE_KEY above), hence the `detail` segment.
export const PRESENTATION_KEY = "meguri.media.detail.presentation";

// Frame around the detail view. Close on Esc, and on backdrop click when there
// is a backdrop (the modal). `size` toggles the modal between a
// near-fullscreen layout ("large") and a centered compact panel ("small");
// `presentation: "peek"` renders the side sheet instead: an in-flow sibling
// of Home's list that takes its width from the row, so the list narrows and
// every part of it stays reachable. `containerRef` exposes the inner panel so
// the player can request fullscreen on the whole frame (YouTube-style);
// `fullscreen` drops the frame decorations while that element is the
// fullscreen element.
export function MediaModal({
  onClose,
  size = "large",
  presentation = "modal",
  fullscreen = false,
  containerRef,
  titleId,
  t,
  children,
}: {
  onClose: () => void;
  size?: ModalSize;
  presentation?: Presentation;
  fullscreen?: boolean;
  containerRef?: Ref<HTMLDivElement>;
  /** The id TopBar puts on the title, for aria-labelledby. */
  titleId?: string;
  t: TFunc;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // A popup on top (a Radix dropdown or popover, the confirm dialog)
        // takes the key for itself and marks it so; only an Esc nobody
        // claimed closes this view. Matters most in the peek, where the
        // list's own popups are in reach.
        if (e.defaultPrevented) return;
        // While in fullscreen, Esc exits fullscreen (browser default) — keep the modal open.
        if (document.fullscreenElement) return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isPeek = presentation === "peek";
  const docked = isPeek && !fullscreen;

  // The panel element, for measuring and for live-resizing during a drag
  // without a render per pointer move (the parent's ref is served too).
  const panelRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(containerRef, () => panelRef.current as HTMLDivElement);
  const peek = usePeekResize(docked, panelRef);
  // The peek leaves the list beside it usable, so only the modal holds focus.
  useModalFocus(panelRef, { active: !isPeek });
  // Tell Home the list is in use beside the sheet (see peekDocked.ts).
  useLayoutEffect(() => {
    if (!docked) return;
    return holdPeekDocked();
  }, [docked]);
  // The modal covers the whole window, title bar included, as Discover and
  // the player do: the bar's window buttons step aside meanwhile. The peek
  // sits beside the list, below the bar.
  const backdrop = useImmersiveBackdrop(!isPeek);

  // One tree shape for both presentations: only classes and ARIA change, so
  // switching modal ↔ peek re-styles the frame without remounting what is
  // inside it (a playing <video> keeps its position; a half-typed tag stays).
  // In the peek the outer div is `display: contents`, so the sheet is laid
  // out as a flex item of Home's list row. Position and width are set per
  // variant rather than in a shared base, so no utility of the base can
  // outrank a variant's (Tailwind orders the generated rules, not the class
  // string).
  // The modal clips its content to its rounded corners; the peek must not
  // clip, or the grip that straddles its left edge loses its outer half.
  const innerBase = "flex min-h-0 flex-col bg-bg outline-none";
  let outerClass: string;
  let innerClass: string;
  if (isPeek) {
    outerClass = "contents";
    // No backdrop: the list stays interactive beside the sheet, which takes
    // its share of the row so the list narrows rather than being covered. A
    // plain rule marks the edge (a shadow would be re-rasterised on every
    // frame of a resize drag). While fullscreen only the decorations go: the
    // UA stylesheet sizes the fullscreen element itself.
    // Over Home, which does not narrow for it, it keeps to the right.
    innerClass = `${innerBase} relative ml-auto shrink-0${
      fullscreen ? "" : " border-l border-border"
    }`;
  } else {
    const outerBase = `${backdrop} z-50 flex bg-black/70 backdrop-blur-sm`;
    outerClass =
      size === "small"
        ? `${outerBase} justify-center p-4 sm:p-6 md:p-10`
        : `${outerBase} p-2 sm:p-4 md:p-6`;
    innerClass = fullscreen
      ? `${innerBase} relative w-full overflow-hidden`
      : `${innerBase} relative w-full overflow-hidden rounded-window border border-border shadow-2xl${
          size === "small" ? " max-w-4xl" : ""
        }`;
  }

  return (
    <div
      className={outerClass}
      onClick={isPeek ? undefined : onClose}
      role={isPeek ? undefined : "dialog"}
      aria-modal={isPeek ? undefined : "true"}
      aria-labelledby={isPeek ? undefined : titleId}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        data-slot="modal-panel"
        className={innerClass}
        // Inline rather than a Tailwind class: the ceiling is derived from
        // LIST_MIN_WIDTH, and a class built from it would not be scanned.
        style={
          docked
            ? {
                width: peek.width,
                maxWidth: `calc(100% - ${LIST_MIN_WIDTH}px)`,
              }
            : undefined
        }
        onClick={(e) => e.stopPropagation()}
        role={isPeek ? "dialog" : undefined}
        aria-labelledby={isPeek ? titleId : undefined}
        data-presentation={presentation}
      >
        {docked && (
          // Grab strip along the sheet's left edge. Wider than its 1px look
          // (the hit area extends past the border) so it is easy to catch,
          // with a grip glyph at mid-height to say it can be dragged.
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t("media.peekResize")}
            aria-valuenow={peek.width}
            aria-valuemin={PEEK_MIN_WIDTH}
            aria-valuemax={Number.isFinite(peek.max) ? peek.max : undefined}
            tabIndex={0}
            title={t("media.peekResize")}
            onPointerDown={peek.onPointerDown}
            onKeyDown={peek.onKeyDown}
            className="group/handle absolute inset-y-0 -left-1 z-10 flex w-2 cursor-col-resize items-center justify-center touch-none hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none"
          >
            <span
              aria-hidden
              className="flex h-6 w-4 shrink-0 items-center justify-center rounded-control border border-border bg-bg text-muted group-hover/handle:border-primary group-hover/handle:text-fg group-focus-visible/handle:border-primary group-focus-visible/handle:text-fg"
            >
              <EllipsisVertical className="size-3.5" />
            </span>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function TopBar({
  onClose,
  title,
  titleId,
  onPrev,
  onNext,
  canPrev,
  canNext,
  prevHint,
  nextHint,
  onOpenPlaylist,
  canOpenPlaylist = true,
  size,
  onToggleSize,
  presentation = "modal",
  onSetPresentation,
  t,
}: {
  onClose: () => void;
  title?: string;
  /** Put on the title so the frame can name itself by it (see MediaModal). */
  titleId?: string;
  onPrev?: () => void;
  onNext?: () => void;
  canPrev?: boolean;
  canNext?: boolean;
  prevHint?: string;
  nextHint?: string;
  /** Play the list from this file in the playlist player. Absent when there
   *  is no list to play. */
  onOpenPlaylist?: () => void;
  /** False while the list does not hold this file. */
  canOpenPlaylist?: boolean;
  size?: ModalSize;
  onToggleSize?: () => void;
  presentation?: Presentation;
  onSetPresentation?: (next: Presentation) => void;
  t: TFunc;
}) {
  const isPeek = presentation === "peek";
  const isSmall = size === "small";
  const toggleLabel = isSmall
    ? t("media.modalMaximize")
    : t("media.modalMinimize");
  return (
    <header className="flex items-center gap-2 border-b border-border bg-bg px-3 py-2.5">
      {(onPrev || onNext) && (
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="compact"
            onClick={onPrev}
            disabled={!canPrev}
            aria-label={t("media.prev")}
            title={
              prevHint ? `${t("media.prev")} (${prevHint})` : t("media.prev")
            }
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="compact"
            onClick={onNext}
            disabled={!canNext}
            aria-label={t("media.next")}
            title={
              nextHint ? `${t("media.next")} (${nextHint})` : t("media.next")
            }
          >
            <ChevronRight />
          </Button>
        </div>
      )}
      {title && (
        <span
          id={titleId}
          className="select-text truncate text-sm font-medium text-fg"
          title={title}
        >
          {title}
        </span>
      )}
      <div className="ml-auto flex items-center gap-0.5">
        {/* Not a toggle: this one leaves the detail view for the playlist,
            the way the player's own detail button leaves the playlist. */}
        {onOpenPlaylist && (
          <Button
            variant="ghost"
            size="compact"
            onClick={onOpenPlaylist}
            disabled={!canOpenPlaylist}
            aria-label={t("media.playAsPlaylist")}
            title={t("media.playAsPlaylist")}
          >
            <PlayCircle />
          </Button>
        )}
        {/* Peek: one button back to the modal (at its remembered size).
            Modal: the size toggle, then the button over to the peek. */}
        {isPeek ? (
          onSetPresentation && (
            <Button
              variant="ghost"
              size="compact"
              onClick={() => onSetPresentation("modal")}
              aria-label={t("media.openAsModal")}
              title={t("media.openAsModal")}
            >
              <AppWindow />
            </Button>
          )
        ) : (
          <>
            {onToggleSize && (
              <Button
                variant="ghost"
                size="compact"
                onClick={onToggleSize}
                aria-label={toggleLabel}
                aria-pressed={isSmall}
                title={toggleLabel}
              >
                {isSmall ? <Maximize2 /> : <Minimize2 />}
              </Button>
            )}
            {onSetPresentation && (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => onSetPresentation("peek")}
                aria-label={t("media.openAsPeek")}
                title={t("media.openAsPeek")}
              >
                <PanelRight />
              </Button>
            )}
          </>
        )}
        <Button
          variant="ghost"
          size="compact"
          onClick={onClose}
          title={`${t("common.close")} (Esc)`}
        >
          <X />
        </Button>
      </div>
    </header>
  );
}
