// Whether a file, or the open workspace, can be edited from this PC (#845).
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { AppStatus } from "@shared/ipc/schema";
import { defaultAppStatus, WS_ID } from "@/test/fixtures";
import { useReadOnly } from "@/hooks/useReadOnly";
import { remoteWorkspaceId } from "@shared/workspaceIds";

const PEER = "0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f";
const REMOTE_WS = remoteWorkspaceId(PEER, "a1b2c3d4");

function wrapperWith(status: AppStatus) {
  const qc = new QueryClient();
  // Seeded and never stale, so the hook reads it without a fetch.
  qc.setQueryDefaults(["app_status"], { staleTime: Infinity });
  qc.setQueryData(["app_status"], status);
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

const local = wrapperWith(defaultAppStatus);
const remote = wrapperWith({
  ...defaultAppStatus,
  workspaceId: REMOTE_WS,
  remote: {
    peerId: PEER,
    host: "study-pc",
    workspace: "Movies",
    status: "online",
    shared: true,
  },
});

describe("useReadOnly", () => {
  it("is true for a remote file's workspace ID", () => {
    const { result } = renderHook(() => useReadOnly(REMOTE_WS), {
      wrapper: local,
    });
    expect(result.current).toBe(true);
  });

  it("is false for a local file's workspace ID", () => {
    const { result } = renderHook(() => useReadOnly(WS_ID), {
      wrapper: local,
    });
    expect(result.current).toBe(false);
  });

  it("without a file, follows the open workspace", () => {
    expect(
      renderHook(() => useReadOnly(), { wrapper: remote }).result.current,
    ).toBe(true);
    expect(
      renderHook(() => useReadOnly(), { wrapper: local }).result.current,
    ).toBe(false);
  });
});
