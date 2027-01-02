import type { DefaultTheme } from "vitepress";

export type SectionKey =
  "gettingStarted" | "wander" | "playing" | "remember" | "anywhere" | "more";

/**
 * The order of the guide, shared by every language. A page's slug is its file
 * name and, for the pages that came from the one-page guide, the id its
 * section had there, so docs/guide.html can send old links to it.
 */
export const SECTIONS: { key: SectionKey; pages: string[] }[] = [
  {
    key: "gettingStarted",
    pages: ["getting-started", "workspaces", "scan-exclusions"],
  },
  {
    key: "wander",
    pages: [
      "home",
      "discovery",
      "playlist",
      "browsing",
      "folders",
      "timeline",
      "filmstrip",
      "graph",
    ],
  },
  { key: "playing", pages: ["playing", "photo-details", "audio", "compare"] },
  {
    key: "remember",
    pages: [
      "tags",
      "notes",
      "bookmarks",
      "collections",
      "search",
      "auto-tag",
      "bulk-edit",
    ],
  },
  { key: "anywhere", pages: ["remote", "other-pcs"] },
  {
    key: "more",
    pages: ["appearance", "commands", "tray", "data", "pet", "faq"],
  },
];

/** What one language translates: the sidebar's words and the theme's own. */
export interface Labels {
  sections: Record<SectionKey, string>;
  pages: Record<string, string>;
  theme: DefaultTheme.Config;
  search: { translations: object };
}

/**
 * The sidebar of one language. A missing label fails the build rather than
 * show an empty entry in that language's sidebar.
 */
export function sidebar(
  prefix: string,
  labels: Labels,
): DefaultTheme.SidebarItem[] {
  const label = (table: Record<string, string>, key: string): string => {
    const text = table[key];
    if (!text) throw new Error(`Missing label "${key}" for ${prefix}`);
    return text;
  };
  return SECTIONS.map(({ key, pages }) => ({
    text: label(labels.sections, key),
    items: pages.map((slug) => ({
      text: label(labels.pages, slug),
      link: `${prefix}${slug}`,
    })),
  }));
}
