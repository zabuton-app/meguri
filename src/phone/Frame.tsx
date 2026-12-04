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
      className={`flex h-[calc(100dvh/var(--phone-scale,1))] gap-2 overflow-hidden bg-chrome p-2 text-fg ${row ? "flex-row pl-0" : "flex-col"}`}
    >
      {children}
    </div>
  );
}

/** A panel's own look, for an element that cannot be a Panel. */
export const PANEL_SURFACE = "rounded-panel border border-border bg-bg";

export function Panel({
  children,
  className = "",
  as: Tag = "section",
  ref,
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "main" | "div";
  /** A callback, so one panel prop fits every tag it can render as. */
  ref?: (el: HTMLElement | null) => void;
}) {
  return (
    <Tag
      ref={ref}
      data-panel
      className={`${PANEL_SURFACE} ${className}`.trim()}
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
