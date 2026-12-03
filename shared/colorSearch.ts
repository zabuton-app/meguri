// The search-box directive for a picture's colors (#697): `color:blue` finds
// the images and videos whose thumbnail is mostly blue, and `color:gray` the
// monochrome ones. Shared by the query layer, which turns it into a condition
// on `files.colors`, the scan, which writes that column (electron/core/
// colors.ts), and the command menu, which offers the names.

export const COLOR_SEARCH_PREFIX = "color";

/** The colors a picture's main colors are named with. */
export const NAMED_COLORS = [
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "purple",
  "pink",
  "brown",
  "white",
  "black",
] as const;
export type NamedColor = (typeof NAMED_COLORS)[number];

/** Not a main color: `color:gray` finds a picture with (almost) no color. */
export const MONOCHROME_COLOR = "gray";

/** Every value `color:` takes. */
export const SEARCH_COLORS: readonly string[] = [
  ...NAMED_COLORS,
  MONOCHROME_COLOR,
];

/** The color of a `color:` token, lower-cased, or null when the token is
 *  ordinary text (a name not in SEARCH_COLORS). */
export function parseColorSearchToken(token: string): string | null {
  const head = `${COLOR_SEARCH_PREFIX}:`;
  if (!token.toLowerCase().startsWith(head)) return null;
  const value = token.slice(head.length).trim().toLowerCase();
  return SEARCH_COLORS.includes(value) ? value : null;
}
