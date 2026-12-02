import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { REMOTE_THEME_TOKENS } from "@shared/remoteTheme";
import { RemoteThemeSchema, type RemoteTheme } from "@shared/ipc/schema";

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

export function loadCachedTheme(): RemoteTheme | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = RemoteThemeSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function cacheTheme(t: RemoteTheme): void {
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
  useEffect(() => {
    if (q.data == null) return;
    const parsed = RemoteThemeSchema.safeParse(q.data);
    if (!parsed.success) return;
    applyRemoteTheme(parsed.data);
    cacheTheme(parsed.data);
  }, [q.data]);
}
