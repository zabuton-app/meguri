const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Avatar initials for a rail tile: two alphanumerics, upper-cased, or the
 *  first two characters of a label without them (Japanese and the like).
 *  Shared by the desktop rail and the phone's tablet rail. */
export function initials(label: string): string {
  const s = label.trim();
  if (!s) return "?";
  const ascii = s.replace(/[^A-Za-z0-9]/g, "");
  if (ascii.length >= 2) return ascii.slice(0, 2).toUpperCase();
  return Array.from(segmenter.segment(s), ({ segment }) => segment)
    .slice(0, 2)
    .join("");
}
