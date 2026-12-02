import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { REMOTE_THEME_TOKENS } from "@shared/remoteTheme";
import type { RemoteTheme } from "@shared/ipc/schema";
import {
  applyRemoteTheme,
  cacheTheme,
  loadCachedTheme,
  useHostTheme,
} from "../theme";

const invoke = vi.fn();

function theme(appearance: "light" | "dark", color = "#112233"): RemoteTheme {
  return {
    appearance,
    vars: Object.fromEntries(REMOTE_THEME_TOKENS.map((t) => [t, color])),
  } as RemoteTheme;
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
    cacheTheme(theme("dark"));
    expect(loadCachedTheme()).toEqual(theme("dark"));
    localStorage.setItem(
      "meguri-phone-theme",
      JSON.stringify(theme("dark", "var(--x)")),
    );
    expect(loadCachedTheme()).toBeNull();
  });

  it("tolerates a throwing localStorage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(loadCachedTheme()).toBeNull();
    expect(() => cacheTheme(theme("dark"))).not.toThrow();
    vi.restoreAllMocks();
  });

  it("applies and caches the host theme", async () => {
    invoke.mockResolvedValue(theme("light", "#010203"));
    renderHook(() => useHostTheme(true), { wrapper });
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--c-bg")).toBe(
        "#010203",
      ),
    );
    expect(invoke).toHaveBeenCalledWith("theme_get");
    expect(loadCachedTheme()).toEqual(theme("light", "#010203"));
  });

  it("keeps the previous colors when the host returns null or an invalid theme", async () => {
    applyRemoteTheme(theme("dark", "#0a0b0c"));
    for (const result of [null, theme("dark", "var(--x)")]) {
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
});
