import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { REMOTE_THEME_TOKENS } from "@shared/remoteTheme";
import type { RemoteCss, RemoteTheme, RemoteThemes } from "@shared/ipc/schema";
import {
  applyRemoteTheme,
  applyCachedTheme,
  applyRemoteThemes,
  cacheCss,
  cacheTheme,
  loadCachedCss,
  loadCachedTheme,
  setAppearance,
  useHostTheme,
} from "../theme";

const invoke = vi.fn();

function theme(appearance: "light" | "dark", color = "#112233"): RemoteTheme {
  return {
    appearance,
    vars: Object.fromEntries(REMOTE_THEME_TOKENS.map((t) => [t, color])),
  } as RemoteTheme;
}

function themes(light = "#eeeeee", dark = "#111111"): RemoteThemes {
  return { light: theme("light", light), dark: theme("dark", dark) };
}

// The phone's own light or dark setting, with a way to flip it while open.
let darkPhone = false;
const schemeListeners = new Set<() => void>();
function setPhoneDark(dark: boolean) {
  darkPhone = dark;
  for (const l of schemeListeners) l();
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return createElement(QueryClientProvider, { client }, children);
}

beforeEach(() => {
  (window as unknown as { api: unknown }).api = { invoke };
  localStorage.clear();
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset.appearance;
  document.head.innerHTML = '<meta name="theme-color" content="#282828">';
  invoke.mockReset();
  darkPhone = false;
  schemeListeners.clear();
  setAppearance("system");
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        get matches() {
          return query === "(prefers-color-scheme: dark)" && darkPhone;
        },
        media: query,
        addEventListener: (_: string, l: () => void) => schemeListeners.add(l),
        removeEventListener: (_: string, l: () => void) =>
          schemeListeners.delete(l),
      }) as unknown as MediaQueryList,
  );
});
afterEach(cleanup);

describe("phone theme", () => {
  it("sets every --c-* token and data-appearance", () => {
    applyRemoteTheme(theme("light", "#abcdef"));
    const root = document.documentElement;
    for (const t of REMOTE_THEME_TOKENS)
      expect(root.style.getPropertyValue(`--c-${t}`)).toBe("#abcdef");
    expect(root.dataset.appearance).toBe("light");
    expect(root.style.backgroundColor).toBe("#abcdef");
  });

  it("paints the phone's status bar in the frame's color", () => {
    const t = theme("light", "#abcdef");
    t.vars.chrome = "#fedcba";
    applyRemoteTheme(t);
    expect(
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content"),
    ).toBe("#fedcba");
  });

  it("ignores a cached value that fails validation", () => {
    cacheTheme(themes());
    expect(loadCachedTheme()).toEqual(themes());
    localStorage.setItem(
      "meguri-phone-theme",
      JSON.stringify(themes("var(--x)")),
    );
    expect(loadCachedTheme()).toBeNull();
  });

  it("ignores a cache from before both appearances were sent", () => {
    localStorage.setItem("meguri-phone-theme", JSON.stringify(theme("dark")));
    expect(loadCachedTheme()).toBeNull();
  });

  it("shows the appearance the phone is set to", () => {
    applyRemoteThemes(themes("#eeeeee", "#111111"));
    expect(document.documentElement.dataset.appearance).toBe("light");
    setPhoneDark(true);
    applyRemoteThemes(themes("#eeeeee", "#111111"));
    expect(document.documentElement.dataset.appearance).toBe("dark");
    expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
      "#111111",
    );
  });

  it("tolerates a throwing localStorage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(loadCachedTheme()).toBeNull();
    expect(() => cacheTheme(themes())).not.toThrow();
    vi.restoreAllMocks();
  });

  it("applies and caches the host theme", async () => {
    invoke.mockResolvedValue(themes("#010203", "#0a0b0c"));
    renderHook(() => useHostTheme(true), { wrapper });
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
        "#010203",
      ),
    );
    expect(invoke).toHaveBeenCalledWith("theme_get");
    expect(loadCachedTheme()).toEqual(themes("#010203", "#0a0b0c"));
  });

  it("switches when the phone's setting changes while open", async () => {
    invoke.mockResolvedValue(themes("#010203", "#0a0b0c"));
    renderHook(() => useHostTheme(true), { wrapper });
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
        "#010203",
      ),
    );
    setPhoneDark(true);
    expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
      "#0a0b0c",
    );
    expect(document.documentElement.dataset.appearance).toBe("dark");
  });

  it("switches from the cached colors before the host has answered", () => {
    cacheTheme(themes("#010203", "#0a0b0c"));
    renderHook(() => useHostTheme(false), { wrapper });
    setPhoneDark(true);
    expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
      "#0a0b0c",
    );
  });

  it("keeps to the appearance picked by hand, whatever the phone's setting", async () => {
    invoke.mockResolvedValue(themes("#010203", "#0a0b0c"));
    renderHook(() => useHostTheme(true), { wrapper });
    const bg = () => document.documentElement.style.getPropertyValue("--c-bg");
    await waitFor(() => expect(bg()).toBe("#010203"));
    setAppearance("dark");
    expect(bg()).toBe("#0a0b0c");
    expect(document.documentElement.dataset.appearance).toBe("dark");
    setAppearance("light");
    setPhoneDark(true);
    expect(bg()).toBe("#010203");
    setAppearance("system");
    expect(bg()).toBe("#0a0b0c");
  });

  it("keeps the page's own background through a change of the phone's setting", async () => {
    invoke.mockResolvedValue(themes("#010203", "#0a0b0c"));
    renderHook(() => useHostTheme(true), { wrapper });
    const root = document.documentElement;
    await waitFor(() => expect(root.style.backgroundColor).toBe("#010203"));
    setAppearance("light");
    setPhoneDark(true);
    expect(root.style.backgroundColor).toBe("#010203");
    expect(root.dataset.theme).toBe("gruvbox-light");
  });

  it("shows the pick in the default theme without the host's colors", () => {
    applyCachedTheme();
    renderHook(() => useHostTheme(false), { wrapper });
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("gruvbox-light");
    setAppearance("dark");
    expect(root.dataset.theme).toBe("gruvbox-dark");
  });

  it("starts in the appearance picked on the last visit", async () => {
    cacheTheme(themes("#010203", "#0a0b0c"));
    localStorage.setItem("meguri-phone-appearance", "dark");
    vi.resetModules();
    const fresh = await import("../theme");
    fresh.applyCachedTheme();
    expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
      "#0a0b0c",
    );
  });

  it("follows the phone when the stored appearance is not one", async () => {
    localStorage.setItem("meguri-phone-appearance", "sepia");
    vi.resetModules();
    const fresh = await import("../theme");
    expect(fresh.resolvedAppearance()).toBe("light");
    setPhoneDark(true);
    expect(fresh.resolvedAppearance()).toBe("dark");
  });

  it("keeps the previous colors when the host returns null or an invalid theme", async () => {
    applyRemoteTheme(theme("dark", "#0a0b0c"));
    for (const result of [null, themes("var(--x)"), theme("dark")]) {
      invoke.mockResolvedValue(result);
      renderHook(() => useHostTheme(true), { wrapper });
      await waitFor(() => expect(invoke).toHaveBeenCalled());
      await Promise.resolve();
      expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
        "#0a0b0c",
      );
      expect(loadCachedTheme()).toBeNull();
      invoke.mockClear();
    }
  });

  it("does not fetch when disabled", async () => {
    renderHook(() => useHostTheme(false), { wrapper });
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
  });

  const css = (over: Partial<RemoteCss> = {}): RemoteCss => ({
    appearance: null,
    theme: "a{}",
    custom: "b{}",
    ...over,
  });
  const styles = () =>
    [...document.head.querySelectorAll("style")].map((s) => [
      s.id,
      s.textContent,
    ]);

  it("layers custom.css over the CSS theme, whichever came first", () => {
    applyRemoteThemes(themes(), css({ theme: "" }));
    applyRemoteThemes(themes(), css());
    expect(styles()).toEqual([
      ["meguri-css-theme", "a{}"],
      ["meguri-custom-css", "b{}"],
    ]);
    applyRemoteThemes(themes(), css({ theme: "", custom: "" }));
    expect(styles().map(([, text]) => text)).toEqual(["", ""]);
  });

  it("leaves the stylesheets out in plain mode, but not the colors", () => {
    applyRemoteThemes(themes("#eeeeee"), css(), true);
    expect(styles()).toEqual([]);
    expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
      "#eeeeee",
    );
  });

  it("matches the rules of a one-appearance theme to its colors", () => {
    applyRemoteThemes(themes(), css({ appearance: "dark" }));
    expect(document.documentElement.dataset.appearance).toBe("dark");
  });

  it("starts with the cached stylesheets, never without colors", () => {
    cacheCss(css());
    applyCachedTheme();
    expect(styles()).toEqual([]);
    cacheTheme(themes());
    applyCachedTheme();
    expect(styles()).toHaveLength(2);
  });

  it("fetches, applies and caches the stylesheets", async () => {
    invoke.mockImplementation(async (channel: string) =>
      channel === "theme_css_get" ? css() : themes(),
    );
    renderHook(() => useHostTheme(true), { wrapper });
    await waitFor(() => expect(styles()).toHaveLength(2));
    expect(loadCachedCss()).toEqual(css());
  });

  it("keeps the colors when the host refuses the stylesheets", async () => {
    invoke.mockImplementation(async (channel: string) => {
      if (channel === "theme_css_get") throw new Error("HTTP 500");
      return themes("#010203");
    });
    renderHook(() => useHostTheme(true), { wrapper });
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
        "#010203",
      ),
    );
    expect(styles()).toEqual([]);
  });

  it("does not keep the last stylesheets when the new ones do not fit", () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => stored.get(k) ?? null,
      removeItem: (k: string) => stored.delete(k),
      setItem: (k: string, v: string) => {
        if (v.includes("big")) throw new Error("quota");
        stored.set(k, v);
      },
    });
    cacheCss(css());
    expect(loadCachedCss()).toEqual(css());
    cacheCss(css({ theme: "big{}" }));
    expect(loadCachedCss()).toBeNull();
    vi.unstubAllGlobals();
  });
});
