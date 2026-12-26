import type { ReactNode } from "react";

// The page is the chrome color and the content sits in rounded panels, like
// the desktop window.
export function PhoneFrame({
  children,
  row = false,
}: {
  children: ReactNode;
  /** Side by side, as on a tablet. */
  row?: boolean;
}) {
  return (
    <div
      // In a row the rail sits on the left edge, as the desktop's does, so
      // its selected tile's bar touches the edge of the screen.
      // The height is the page's (html, body and #root are 100%), not 100dvh:
      // Android Chrome can report a dvh taller than the screen, as after a
      // pull to refresh in the installed app, and the whole page then
      // scrolls. The bottom keeps clear of the gesture bar, whose inset is
      // scaled by the page's zoom like any length.
      // Around a content panel the frame is left unpainted, as the desktop's
      // is: the panel's shadow paints it, and a theme can show the page's
      // background (body's) through the panel. isolate keeps the panel, which
      // is behind its siblings, above the page.
      className={`isolate flex h-full gap-2 overflow-hidden bg-chrome p-2 has-data-[slot=content-panel]:bg-transparent pb-[max(--spacing(2),calc(env(safe-area-inset-bottom)/var(--phone-scale,1)))] text-fg ${row ? "flex-row pl-0" : "flex-col"}`}
    >
      {children}
    </div>
  );
}

/** A panel's own look, for an element that cannot be a Panel. */
export const PANEL_SURFACE = "rounded-panel border border-border bg-bg";

// The panel the results sit in, the desktop's content panel, with the frame
// drawn as its shadow, which PhoneFrame clips. Behind its siblings, so that the
// shadow does not cover them, and clipping its own bars to its corners. The
// desktop's is unpainted; here the rows' text
// lies right on it, so a theme's scenery only shows through faintly.
const CONTENT_SURFACE =
  "relative -z-10 overflow-hidden rounded-panel border border-border bg-bg/80 shadow-[0_0_0_100vmax_var(--color-chrome)]";

export function Panel({
  children,
  className = "",
  as: Tag = "section",
  slot,
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "main" | "div";
  /** The part of the desktop it stands for, which themes style (docs/theming.md). */
  slot?: "content-panel" | "title-bar";
}) {
  return (
    <Tag
      data-panel
      data-slot={slot}
      className={`${slot === "content-panel" ? CONTENT_SURFACE : PANEL_SURFACE} ${className}`.trim()}
    >
      {children}
    </Tag>
  );
}

export const THIN_SCROLL =
  "[scrollbar-width:thin] [scrollbar-color:var(--color-border-strong)_transparent]";

/** A panel that is the whole screen: the frame clips, so its content scrolls. */
export const SCREEN_SCROLL = `min-h-0 overflow-y-auto ${THIN_SCROLL}`;

// A whole screen that is one panel.
export function ScreenPanel({ children }: { children: ReactNode }) {
  return (
    <PhoneFrame>
      <Panel className={`flex flex-col items-start gap-4 p-4 ${SCREEN_SCROLL}`}>
        {children}
      </Panel>
    </PhoneFrame>
  );
}
