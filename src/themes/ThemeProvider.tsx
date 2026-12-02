// Theme application and context. Injects the CSS-variable blocks for all schemes into a single <style>,
// and changes the whole UI consistently by switching <html data-theme> (runtime application approach).
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { deriveTokens, schemeToCssVars } from "./derive";
import { DEFAULT_THEME, SCHEMES } from "./schemes";

const LS_KEY = "meguri.theme";
const LS_BG_KEY = "meguri.theme.bg";
// public/theme-boot.js reads these two as well; keep the keys in sync.
const LS_APPEARANCE_KEY = "meguri.appearance";
const LS_PAIR_KEY = "meguri.theme.pair";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export type Appearance = "light" | "dark";
/** What the user picked: an appearance, or "system" to follow the computer's setting. */
export type AppearancePreference = "system" | Appearance;

export interface ThemeFamily {
  id: string;
  name: string;
  dark?: (typeof SCHEMES)[number];
  light?: (typeof SCHEMES)[number];
}

/** Group by family (preserving definition order). */
function buildFamilies(): ThemeFamily[] {
  const map = new Map<string, ThemeFamily>();
  for (const s of SCHEMES) {
    let fam = map.get(s.family);
    if (!fam) {
      fam = { id: s.family, name: s.familyName };
      map.set(s.family, fam);
    }
    fam[s.appearance] = s;
  }
  return [...map.values()];
}

const FAMILIES = buildFamilies();

interface ThemeCtx {
  /** Currently applied variant id. */
  theme: string;
  setTheme: (id: string) => void;
  schemes: typeof SCHEMES;
  families: ThemeFamily[];
  /** Current appearance. */
  mode: Appearance;
  /** Current family id. */
  familyId: string;
  /** Switch appearance (applies the same family's counterpart if available). Leaves System. */
  setMode: (mode: Appearance) => void;
  /** Light, Dark, or follow the system. */
  preference: AppearancePreference;
  setPreference: (p: AppearancePreference) => void;
  /** Select a family (applies the variant for the current appearance, or the paired variant if absent). */
  setFamily: (familyId: string) => void;
}

const Ctx = createContext<ThemeCtx | null>(null);

// Longer than --meguri-theme-fade in styles.css, so the startup fade is not cut short.
const BOOT_FADE_MS = 700;

const defaultScheme = SCHEMES.find((s) => s.id === DEFAULT_THEME) ?? SCHEMES[0];

function storedScheme() {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(LS_KEY);
  } catch {
    // ignore
  }
  return SCHEMES.find((s) => s.id === stored) ?? defaultScheme;
}

function systemAppearance(): Appearance {
  return typeof window !== "undefined" &&
    window.matchMedia?.(DARK_QUERY)?.matches
    ? "dark"
    : "light";
}

function storedPreference(): AppearancePreference {
  let raw: string | null = null;
  let hasTheme = false;
  try {
    raw = localStorage.getItem(LS_APPEARANCE_KEY);
    hasTheme = localStorage.getItem(LS_KEY) !== null;
  } catch {
    // ignore
  }
  if (raw === "system" || raw === "light" || raw === "dark") return raw;
  // A new install follows the system; an existing user keeps what they see.
  return hasTheme ? storedScheme().appearance : "system";
}

function resolveAppearance(p: AppearancePreference): Appearance {
  return p === "system" ? systemAppearance() : p;
}

/** The same family's variant for `mode`, or the theme itself when it has none. */
function counterpart(id: string, mode: Appearance): string {
  const scheme = SCHEMES.find((s) => s.id === id);
  if (!scheme) return id;
  return FAMILIES.find((f) => f.id === scheme.family)?.[mode]?.id ?? id;
}

export function randomStartupTheme(): string {
  const current = storedScheme();
  const appearance = resolveAppearance(storedPreference());
  const sameAppearance = SCHEMES.filter((s) => s.appearance === appearance);
  const alternatives = sameAppearance.filter((s) => s.id !== current.id);
  const candidates = alternatives.length ? alternatives : sameAppearance;
  return candidates[Math.floor(Math.random() * candidates.length)].id;
}

export function applyTheme(theme: string): void {
  document.documentElement.setAttribute("data-theme", theme);
  const scheme = SCHEMES.find((s) => s.id === theme);
  const bg = scheme && deriveTokens(scheme).bg;
  if (bg) document.documentElement.style.backgroundColor = bg;
  try {
    localStorage.setItem(LS_KEY, theme);
    if (bg) localStorage.setItem(LS_BG_KEY, bg);
    // Both variants of the family, so the boot script can open on the system's
    // one under System without the bundle.
    if (scheme) {
      const member = (mode: Appearance) => {
        const s = SCHEMES.find((x) => x.id === counterpart(theme, mode))!;
        return { id: s.id, bg: deriveTokens(s).bg };
      };
      localStorage.setItem(
        LS_PAIR_KEY,
        JSON.stringify({ light: member("light"), dark: member("dark") }),
      );
    }
  } catch {
    // ignore
  }
}

/**
 * Generate the CSS for all schemes once (only changes when a theme is added).
 *
 * `html[data-theme]` rather than `[data-theme]`: the extra specificity makes these blocks
 * independent of where this <style> lands relative to styles.css in the document. The `:root`
 * block is the safety net for a data-theme value that matches no scheme (a renamed id left in
 * localStorage), which would otherwise leave every --c-* undefined.
 */
function buildStyleSheet(): string {
  return [
    `:root {\n${schemeToCssVars(defaultScheme)}\n}`,
    ...SCHEMES.map(
      (s) => `html[data-theme="${s.id}"] {\n${schemeToCssVars(s)}\n}`,
    ),
  ].join("\n\n");
}

/**
 * Inject at import time, not from an effect: public/theme-boot.js sets data-theme before the
 * first paint, so the matching variables have to exist by then as well. main.tsx imports this
 * module before it calls createRoot().render().
 */
function injectStyleSheet(): void {
  if (typeof document === "undefined") return;
  const id = "meguri-theme-vars";
  let el = document.getElementById(id) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = id;
    document.head.appendChild(el);
  }
  el.textContent = buildStyleSheet();
}

injectStyleSheet();

export function ThemeProvider({
  children,
  initialTheme,
}: {
  children: ReactNode;
  initialTheme?: string;
}) {
  const [preference, setPreferenceState] =
    useState<AppearancePreference>(storedPreference);
  // Under System the first render already shows the system's variant: no fade at start.
  const [theme, setThemeState] = useState<string>(() => {
    const base =
      SCHEMES.find((s) => s.id === initialTheme)?.id ?? storedScheme().id;
    const p = storedPreference();
    return p === "system" ? counterpart(base, systemAppearance()) : base;
  });

  // Written on the first render too: a new install's "system" must survive the
  // next start, when a stored theme would otherwise read as an existing user.
  useEffect(() => {
    try {
      localStorage.setItem(LS_APPEARANCE_KEY, preference);
    } catch {
      // ignore
    }
  }, [preference]);

  // Apply data-theme + save the LS mirror.
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // End the startup fade that public/theme-boot.js began, once it has played: later remounts
  // of the top element would fade in again. Timed from the first commit, where the animation
  // starts, not from the render call, which React may commit much later.
  useEffect(() => {
    const root = document.documentElement;
    if (!root.hasAttribute("data-boot-fade")) return;
    const timer = setTimeout(
      () => root.removeAttribute("data-boot-fade"),
      BOOT_FADE_MS,
    );
    return () => clearTimeout(timer);
  }, []);

  // Cross-fade the whole window into the new theme. The View Transition snapshots the old
  // look, so the change must be applied synchronously inside the callback: flushSync for
  // React, and applyTheme directly because the effect above is not guaranteed to run there.
  const switchTheme = (id: string) => {
    if (id === theme) return;
    if (
      typeof document.startViewTransition !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setThemeState(id);
      return;
    }
    document.startViewTransition(() => {
      flushSync(() => setThemeState(id));
      applyTheme(id);
    });
  };

  const setTheme = (id: string) => {
    if (SCHEMES.some((s) => s.id === id)) switchTheme(id);
  };

  const current = SCHEMES.find((s) => s.id === theme) ?? SCHEMES[0];
  const mode: Appearance = current.appearance;
  const familyId = current.family;

  const applyMode = (m: Appearance) => {
    const fam = FAMILIES.find((f) => f.id === familyId);
    const next = fam?.[m] ?? fam?.dark ?? fam?.light;
    if (next) switchTheme(next.id);
  };

  const setMode = (m: Appearance) => {
    setPreferenceState(m);
    applyMode(m);
  };

  const setPreference = (p: AppearancePreference) => {
    setPreferenceState(p);
    applyMode(resolveAppearance(p));
  };

  // Under System, follow the computer's setting while the app is open.
  useEffect(() => {
    if (preference !== "system") return;
    const media = window.matchMedia?.(DARK_QUERY);
    if (!media?.addEventListener) return;
    const onChange = () => applyMode(media.matches ? "dark" : "light");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
    // applyMode closes over theme / familyId; re-subscribing on theme covers both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preference, theme]);

  const setFamily = (fid: string) => {
    const fam = FAMILIES.find((f) => f.id === fid);
    const next = fam?.[mode] ?? fam?.dark ?? fam?.light;
    if (next) switchTheme(next.id);
  };

  const value = useMemo<ThemeCtx>(
    () => ({
      theme,
      setTheme,
      schemes: SCHEMES,
      families: FAMILIES,
      mode,
      familyId,
      setMode,
      preference,
      setPreference,
      setFamily,
    }),
    // setMode/setFamily are re-created each render; listing them would defeat the
    // memo. They close over `mode`/`familyId`, which are in the deps, so the value
    // stays correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [theme, mode, familyId, preference],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
