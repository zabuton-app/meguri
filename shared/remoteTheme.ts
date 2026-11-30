// The desktop's resolved theme colors, as the phone receives them. Only plain
// color values may travel: the phone writes them into CSS, so anything else
// would be a CSS injection from the host (and from whatever reports to it).

/** CSS custom properties (without the `--c-` prefix) the phone mirrors. */
export const REMOTE_THEME_TOKENS = [
  "bg",
  "surface",
  "overlay",
  "hover",
  "border",
  "border-strong",
  "muted",
  "secondary-fg",
  "fg",
  "bright-fg",
  "highlight",
  "primary",
  "accent2",
  "secondary-accent",
  "info",
  "success",
  "warn",
  "error",
  "special",
  "chrome",
] as const;

export type RemoteThemeToken = (typeof REMOTE_THEME_TOKENS)[number];

const MAX_COLOR_LENGTH = 64;

// What getComputedStyle returns for a color: hex, rgb()/hsl() and the modern
// functional forms. No names, var(), url() or anything with a semicolon.
const COLOR =
  /^(#[0-9a-f]{3,8}|(rgba?|hsla?|oklch|oklab)\([0-9.,%\s/+-]+\)|color\(srgb[0-9.,%\s/+-]+\))$/i;

export function isThemeColor(v: string): boolean {
  return v.length >= 1 && v.length <= MAX_COLOR_LENGTH && COLOR.test(v);
}
