import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { REMOTE_THEME_TOKENS } from "@shared/remoteTheme";
import {
  RemoteThemesSchema,
  type RemoteTheme,
  type RemoteThemes,
} from "@shared/ipc/schema";

const CACHE_KEY = "meguri-phone-theme";

/** Inline properties on <html> win over the theme stylesheet's variables. */
export function applyRemoteTheme(
  t: RemoteTheme,
  root: HTMLElement = document.documentElement,
): void {
  for (const token of REMOTE_THEME_TOKENS)
    root.style.setProperty(`--c-${token}`, t.vars[token]);
  // ThemeProvider paints <html> with its scheme's bg; the host's wins here.
  root.style.backgroundColor = t.vars.bg;
  root.dataset.appearance = t.appearance;
  // The phone's status bar sits right above the frame: same color, so a light
  // theme does not get a dark bar (phone.html's value is only the default).
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", t.vars.chrome);
}

const DARK = "(prefers-color-scheme: dark)";

/** The host's theme in the appearance the phone itself is set to (#816). */
export function applyRemoteThemes(t: RemoteThemes): void {
  applyRemoteTheme(window.matchMedia?.(DARK).matches ? t.dark : t.light);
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

/** Fetches the host's colors and applies them; a bad or missing report changes nothing. */
export function useHostTheme(enabled: boolean): void {
  const q = useQuery({
    queryKey: ["theme_get"],
    // theme_get is a remote-only channel, so it is not in the typed client.
    queryFn: () => window.api.invoke("theme_get"),
    enabled,
    staleTime: Infinity,
  });
  // The host's answer, else the cached one: what a change of the phone's
  // setting re-applies.
  const latest = useRef<RemoteThemes | null>(null);
  useEffect(() => {
    if (q.data == null) return;
    const parsed = RemoteThemesSchema.safeParse(q.data);
    if (!parsed.success) return;
    latest.current = parsed.data;
    applyRemoteThemes(parsed.data);
    cacheTheme(parsed.data);
  }, [q.data]);
  useEffect(() => {
    const media = window.matchMedia?.(DARK);
    if (!media) return;
    const onChange = () => {
      const t = latest.current ?? loadCachedTheme();
      if (t) applyRemoteThemes(t);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
}
