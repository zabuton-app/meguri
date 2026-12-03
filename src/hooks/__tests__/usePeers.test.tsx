import { describe, expect, it, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { usePeers } from "@/hooks/usePeers";

const mocks = vi.hoisted(() => ({
  peersGet: vi.fn(),
  listener: null as null | (() => void),
}));

vi.mock("@/ipc/client", () => ({
  api: { peersGet: () => mocks.peersGet() },
  events: {
    onPeersChanged: (cb: () => void) => {
      mocks.listener = cb;
      return () => {
        mocks.listener = null;
      };
    },
  },
}));

const state = (thisName: string) => ({
  enabled: true,
  encrypted: true,
  thisName,
  peers: [],
});

describe("usePeers", () => {
  beforeEach(() => {
    mocks.listener = null;
    mocks.peersGet.mockReset();
  });

  it("refetches on peers:changed and invalidates app_status", async () => {
    mocks.peersGet
      .mockResolvedValueOnce(state("one"))
      .mockResolvedValueOnce(state("two"));
    const qc = new QueryClient();
    qc.setQueryData(["app_status"], { ready: true });
    const { result, unmount } = renderHook(() => usePeers(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.data?.thisName).toBe("one"));

    act(() => mocks.listener?.());

    await waitFor(() => expect(result.current.data?.thisName).toBe("two"));
    expect(qc.getQueryState(["app_status"])?.isInvalidated).toBe(true);
    unmount();
    expect(mocks.listener).toBeNull();
  });
});
