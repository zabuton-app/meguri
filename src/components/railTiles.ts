/**
 * The rail's buttons sit on the frame with no fill of their own, as the title
 * bar's do (#585): a tint on hover, and the selected one tinted with a bar at
 * the rail's edge, as VS Code's activity bar. Shared by the local tiles
 * (WorkspaceRail) and a paired PC's (PeerRailGroup).
 */
export const TILE =
  "flex size-11 shrink-0 items-center justify-center rounded-card transition";
export const TILE_IDLE = "text-muted hover:bg-fg/10 hover:text-fg";
export const TILE_SELECTED =
  "relative bg-primary/15 text-fg before:absolute before:inset-y-3 before:-left-2.5 before:w-0.75 before:rounded-full before:bg-primary";

// The rails' scrollbar: narrower than the app's other scroll areas, for a
// rail only 64px wide.
export const RAIL_SCROLLBAR = "w-1.5";
