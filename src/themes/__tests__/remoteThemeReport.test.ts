import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { readResolvedTheme, useRemoteThemeReport } from "../remoteThemeReport";
import { REMOTE_THEME_TOKENS } from "../../../shared/remoteTheme";
import type {
  RemoteTheme,
  RemoteThemeReport,
} from "../../../shared/ipc/schema";

function theme(color: string): RemoteThemeReport {
  const vars = Object.fromEntries(
    REMOTE_THEME_TOKENS.map((t) => [t, color]),
  ) as RemoteTheme["vars"];
  return {
    light: { appearance: "light", vars },
    dark: { appearance: "dark", vars },
    only: null,
  };
}

// MutationObserver callbacks are microtasks; the debounce is a timer.
async function settle() {
  await vi.advanceTimersByTimeAsync(250);
}

describe("useRemoteThemeReport", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.head.innerHTML = "";
  });

  it("sends once on mount", async () => {
    const value = theme("#111111");
    const send = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useRemoteThemeReport(() => value, send));
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(value);
  });

  it("sends again after a <style> in head changes", async () => {
    let current = theme("#111111");
    const send = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useRemoteThemeReport(() => current, send));
    await settle();
    current = theme("#222222");
    document.head.appendChild(document.createElement("style"));
    await settle();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(current);
  });

  it("does not resend an unchanged theme", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useRemoteThemeReport(() => theme("#111111"), send));
    await settle();
    document.head.appendChild(document.createElement("style"));
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not send when read returns null", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useRemoteThemeReport(() => null, send));
    await settle();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("readResolvedTheme", () => {
  const root = document.documentElement;
  const names = REMOTE_THEME_TOKENS.map((t) =>
    t === "chrome" ? "--color-chrome" : `--c-${t}`,
  );
  beforeEach(() => {
    for (const n of names) root.style.setProperty(n, "#101010");
    root.dataset.appearance = "dark";
    document.body.style.color = "#eeeeee";
  });
  afterEach(() => {
    root.removeAttribute("style");
    delete root.dataset.appearance;
    document.body.removeAttribute("style");
    vi.restoreAllMocks();
  });

  it("reads every token", () => {
    expect(readResolvedTheme(document)?.vars.bg).toBe("#101010");
  });

  it("rejects a token that is not a color instead of reading the inherited one", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    root.style.setProperty("--c-bg", "10px");
    expect(readResolvedTheme(document)).toBeNull();
    expect(String(warn.mock.calls[0])).toContain('--c-bg is "10px"');
  });

  it("names the failing token and value once when it rejects", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    root.style.setProperty("--c-primary", "red");
    expect(readResolvedTheme(document)).toBeNull();
    expect(readResolvedTheme(document)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0])).toContain("primary");
    expect(String(warn.mock.calls[0])).toContain("red");
  });
});
