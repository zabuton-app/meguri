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

// What getComputedStyle returns for a color: hex, and a closed set of color
// functions whose arguments are numbers (with exponents, as Chromium writes
// tiny values), percentages, `/ alpha` and the keyword `none` (a powerless
// hue). No names, var(), url(), nested parentheses or semicolons.
const ARGS = String.raw`(?:[0-9.,%\s/+eE-]|none)+`;
const COLOR_SPACES =
  "srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz|xyz-d50|xyz-d65";
const COLOR = new RegExp(
  "^(?:" +
    "#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})" +
    `|(?:rgba?|hsla?|lab|lch|oklab|oklch)\\(${ARGS}\\)` +
    `|color\\((?:${COLOR_SPACES})\\s${ARGS}\\)` +
    ")$",
  "i",
);

export function isThemeColor(v: string): boolean {
  return v.length >= 1 && v.length <= MAX_COLOR_LENGTH && COLOR.test(v);
}
