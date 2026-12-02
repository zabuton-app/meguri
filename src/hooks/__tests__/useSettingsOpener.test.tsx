import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const listeners: ((tab: string) => void)[] = [];
vi.mock("@/ipc/client", () => ({
  events: {
    onSettingsOpen: (cb: (tab: string) => void) => {
      listeners.push(cb);
      return () => listeners.splice(listeners.indexOf(cb), 1);
    },
  },
}));

const { useSettingsOpener } = await import("../useSettingsOpener");

describe("useSettingsOpener", () => {
  it("opens Settings on the tab the tray asks for", () => {
    const navigate = vi.fn();
    const { unmount } = renderHook(() => useSettingsOpener(navigate));
    listeners[0]("remote");
    expect(navigate).toHaveBeenCalledWith("/settings?tab=remote");
    unmount();
    expect(listeners).toHaveLength(0);
  });
});
