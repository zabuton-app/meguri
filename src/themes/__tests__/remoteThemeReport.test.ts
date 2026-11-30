import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useRemoteThemeReport } from "../remoteThemeReport";
import { REMOTE_THEME_TOKENS } from "../../../shared/remoteTheme";
import type { RemoteTheme } from "../../../shared/ipc/schema";

function theme(color: string): RemoteTheme {
  return {
    appearance: "dark",
    vars: Object.fromEntries(REMOTE_THEME_TOKENS.map((t) => [t, color])),
  } as RemoteTheme;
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
