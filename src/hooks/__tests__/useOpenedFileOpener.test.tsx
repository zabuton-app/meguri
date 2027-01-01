import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { OpenedFileTarget } from "@shared/ipc/channels";

const listeners: (() => void)[] = [];
const take = vi.fn<() => Promise<OpenedFileTarget | null>>();
vi.mock("@/ipc/client", () => ({
  api: { openedFileTake: () => take() },
  events: {
    onFileOpened: (cb: () => void) => {
      listeners.push(cb);
      return () => listeners.splice(listeners.indexOf(cb), 1);
    },
  },
}));

const { useOpenedFileOpener } = await import("../useOpenedFileOpener");

describe("useOpenedFileOpener", () => {
  it("opens the file main kept from a cold start", async () => {
    take.mockResolvedValueOnce({ workspaceId: "ws1", fileId: 7 });
    const navigate = vi.fn();
    const { unmount } = renderHook(() => useOpenedFileOpener(navigate));
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith("/file/7?ws=ws1"),
    );
    unmount();
    expect(listeners).toHaveLength(0);
  });

  it("opens a file opened while running, and nothing when none is routed", async () => {
    take.mockResolvedValueOnce(null);
    const navigate = vi.fn();
    const { unmount } = renderHook(() => useOpenedFileOpener(navigate));
    await waitFor(() => expect(take).toHaveBeenCalled());
    take.mockResolvedValueOnce({ workspaceId: "ws2", fileId: 3 });
    listeners[0]();
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith("/file/3?ws=ws2"),
    );
    expect(navigate).toHaveBeenCalledTimes(1);
    unmount();
  });
});
