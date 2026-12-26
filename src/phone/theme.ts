import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { REMOTE_THEME_TOKENS } from "@shared/remoteTheme";
import {
  RemoteCssSchema,
  RemoteThemesSchema,
  type RemoteCss,
  type RemoteTheme,
  type RemoteThemes,
} from "@shared/ipc/schema";

const CACHE_KEY = "meguri-phone-theme";
const CSS_CACHE_KEY = "meguri-phone-css";

/** Bottom to top, as on the desktop: custom.css wins over the CSS theme. */
const STYLE_IDS = {
  theme: "meguri-css-theme",
  custom: "meguri-custom-css",
} as const;

// `?plain` leaves the desktop's stylesheets out, the way back from one that
// makes this page unusable. Read once: opening a file rewrites the query.
const PLAIN = new URLSearchParams(location.search).has("plain");

/** Inline properties on <html> win over the theme stylesheet's variables. */
export function applyRemoteTheme(
  t: RemoteTheme,
  root: HTMLElement = document.documentElement,
): void {
  for (const token of REMOTE_THEME_TOKENS)
    root.style.setProperty(`--c-${token}`, t.vars[token]);
  // ThemeProvider paints <html> with its scheme's bg; the host's wins here.
  root.style.backgroundColor = t.vars.bg;
  // The page's color for what must stay opaque inside a part, where a theme
  // may redefine --c-bg.
  root.style.setProperty("--phone-page-bg", t.vars.bg);
  root.dataset.appearance = t.appearance;
  // The phone's status bar sits right above the frame: same color, so a light
  // theme does not get a dark bar (phone.html's value is only the default).
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", t.vars.chrome);
}

const DARK = "(prefers-color-scheme: dark)";

/** The host's theme in the appearance the phone itself is set to (#816), and
 *  its stylesheets over it. */
export function applyRemoteThemes(
  t: RemoteThemes,
  css: RemoteCss | null = null,
  plain = PLAIN,
): void {
  applyRemoteTheme(window.matchMedia?.(DARK).matches ? t.dark : t.light);
  // A built-in theme with one appearance sends the same colors for both; the
  // rules that go with them are that appearance's.
  if (css?.appearance)
    document.documentElement.dataset.appearance = css.appearance;
  for (const layer of ["theme", "custom"] as const)
    setStyle(STYLE_IDS[layer], plain ? "" : (css?.[layer] ?? ""));
}

function setStyle(id: string, css: string): void {
  let el = document.getElementById(id);
  if (!el) {
    if (!css) return;
    el = document.createElement("style");
    el.id = id;
    const custom = document.getElementById(STYLE_IDS.custom);
    if (custom) custom.before(el);
    else document.head.appendChild(el);
  }
  // Compared first: setting the same text restarts the theme's animations.
  // textContent: only ever parsed as CSS, never as markup.
  if (el.textContent !== css) el.textContent = css;
}

/** What the last visit showed, before the host has answered. */
export function applyCachedTheme(): void {
  const cached = loadCachedTheme();
  if (cached) applyRemoteThemes(cached, loadCachedCss());
}

export function loadCachedCss(): RemoteCss | null {
  try {
    const parsed = RemoteCssSchema.safeParse(
      JSON.parse(localStorage.getItem(CSS_CACHE_KEY) ?? "null"),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function cacheCss(css: RemoteCss): void {
  try {
    // Removed first: one too large to store must not leave the last theme's.
    localStorage.removeItem(CSS_CACHE_KEY);
    localStorage.setItem(CSS_CACHE_KEY, JSON.stringify(css));
  } catch {
    // Blocked or full: the stylesheets just come with the host's answer.
  }
}

export function loadCachedTheme(): RemoteThemes | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    // A cache from before both appearances were sent fails here and is ignored.
    const parsed = RemoteThemesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function cacheTheme(t: RemoteThemes): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(t));
  } catch {
    // Private mode or blocked storage: the colors just are not remembered.
  }
}

/** Fetches the host's look and applies it; a bad or missing report changes nothing. */
export function useHostTheme(enabled: boolean): void {
  // Remote-only channels, so they are not in the typed client.
  const colors = useQuery({
    queryKey: ["theme_get"],
    queryFn: () => window.api.invoke("theme_get"),
    enabled,
    staleTime: Infinity,
  });
  const sheets = useQuery({
    queryKey: ["theme_css_get"],
    queryFn: () => window.api.invoke("theme_css_get"),
    enabled,
    staleTime: Infinity,
  });
  // The host's answers, else the cached ones: what a change of the phone's
  // setting re-applies.
  const latest = useRef<{ themes?: RemoteThemes; css?: RemoteCss }>({});
  const apply = useCallback(() => {
    const themes = latest.current.themes ?? loadCachedTheme();
    if (themes)
      applyRemoteThemes(themes, latest.current.css ?? loadCachedCss());
  }, []);
  useEffect(() => {
    const parsed = RemoteThemesSchema.safeParse(colors.data);
    if (!parsed.success) return;
    latest.current.themes = parsed.data;
    cacheTheme(parsed.data);
    apply();
  }, [colors.data, apply]);
  useEffect(() => {
    const parsed = RemoteCssSchema.safeParse(sheets.data);
    if (!parsed.success) return;
    latest.current.css = parsed.data;
    cacheCss(parsed.data);
    apply();
  }, [sheets.data, apply]);
  useEffect(() => {
    const media = window.matchMedia?.(DARK);
    if (!media) return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [apply]);
}
