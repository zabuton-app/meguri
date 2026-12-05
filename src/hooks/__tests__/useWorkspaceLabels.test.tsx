import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useWorkspaceLabels } from "@/hooks/useWorkspaceLabels";

const PEER = "123e4567-e89b-12d3-a456-426614174000";
const ALL = `remote:${PEER}:__all__`;

vi.mock("@/i18n/I18nProvider", () => ({
  useI18n: () => ({ t: (k: string) => (k === "workspace.all" ? "All" : k) }),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    workspacesList: async () => ({
      workspaces: [{ id: "local1", label: "Videos" }],
    }),
    peersGet: async () => ({
      enabled: true,
      encrypted: true,
      thisName: "me",
      peers: [
        {
          id: PEER,
          name: "study-pc",
          status: "online",
          lastConnectedAt: null,
          collapsed: false,
          allId: ALL,
          collections: [],
          workspaces: [{ id: `remote:${PEER}:abc123`, name: "Movies" }],
        },
      ],
    }),
  },
  events: { onPeersChanged: () => () => {} },
}));

describe("useWorkspaceLabels", () => {
  it("labels local workspaces, peer workspaces and a peer's All", async () => {
    const { result } = renderHook(() => useWorkspaceLabels(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={new QueryClient()}>
          {children}
        </QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.size).toBe(3));
    expect(result.current.get("local1")).toBe("Videos");
    expect(result.current.get(`remote:${PEER}:abc123`)).toBe(
      "study-pc › Movies",
    );
    expect(result.current.get(ALL)).toBe("study-pc › All");
  });
});
