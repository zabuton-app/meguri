import { describe, expect, it } from "vitest";
import {
  isRemoteId,
  peerInitials,
  peerStatusTone,
  remoteCollectionId,
  remoteWorkspaceName,
  visibleWorkspaceLabels,
} from "@/lib/remote";

const PEER = "123e4567-e89b-12d3-a456-426614174000";

describe("isRemoteId", () => {
  it("is true only for remote IDs that parse", () => {
    expect(isRemoteId(`remote:${PEER}:abc123`)).toBe(true);
    expect(isRemoteId(`remote:${PEER}:__all__`)).toBe(true);
    expect(isRemoteId("remote:nope")).toBe(false);
    expect(isRemoteId("0123456789abcdef")).toBe(false);
    expect(isRemoteId("__all__")).toBe(false);
    expect(isRemoteId(null)).toBe(false);
    expect(isRemoteId(undefined)).toBe(false);
  });
});

describe("peerInitials", () => {
  it.each([
    ["study-pc", "SP"],
    ["Living room", "LR"],
    ["書斎", "書斎"],
    ["🎬 media", "🎬M"],
    ["🎬🎞️x", "🎬🎞️"],
    ["", "?"],
    ["   ", "?"],
  ])("%j -> %j", (name, expected) => {
    expect(peerInitials(name)).toBe(expected);
  });
});

describe("peerStatusTone", () => {
  it("maps every status to one tone", () => {
    expect(peerStatusTone("online")).toBe("ok");
    expect(peerStatusTone("offline")).toBe("offline");
    expect(peerStatusTone("unauthorized")).toBe("error");
    expect(peerStatusTone("cert_changed")).toBe("error");
    expect(peerStatusTone("host_old")).toBe("old");
    expect(peerStatusTone("client_old")).toBe("old");
    expect(peerStatusTone("checking")).toBe("checking");
  });
});

describe("visibleWorkspaceLabels", () => {
  const remote = `remote:${PEER}:abc123`;

  it("labels no local row when one local root has a paired PC", () => {
    const labels = new Map([
      ["__all__", "All"],
      ["local1", "Videos"],
      [remote, "study-pc › Movies"],
    ]);
    const visible = visibleWorkspaceLabels(labels);
    expect(visible.get("local1")).toBeUndefined();
    expect(visible.get(remote)).toBe("study-pc › Movies");
  });

  it("keeps every label when there are several local roots", () => {
    const labels = new Map([
      ["__all__", "All"],
      ["a", "A"],
      ["b", "B"],
      [remote, "study-pc › Movies"],
    ]);
    expect(visibleWorkspaceLabels(labels)).toBe(labels);
  });
});

describe("remoteWorkspaceName", () => {
  const remote = {
    peerId: PEER,
    host: "study-pc",
    workspace: "All",
    status: "online" as const,
    shared: true,
  };
  const t = (key: string) => `<${key}>`;

  it("translates a host's All, which the router names in English", () => {
    expect(remoteWorkspaceName(remote, `remote:${PEER}:__all__`, t)).toBe(
      "<workspace.all>",
    );
  });

  it("translates a host's Watch Later, which it stores in English", () => {
    expect(
      remoteWorkspaceName(
        { ...remote, workspace: "Watch Later" },
        `remote:${PEER}:collection:watch-later`,
        t,
      ),
    ).toBe("<watchLater.name>");
  });

  it("keeps a collection's own name", () => {
    expect(
      remoteWorkspaceName(
        { ...remote, workspace: "Trips" },
        `remote:${PEER}:collection:${PEER}`,
        t,
      ),
    ).toBe("Trips");
  });

  it("keeps a workspace's own name", () => {
    expect(
      remoteWorkspaceName(
        { ...remote, workspace: "Movies" },
        `remote:${PEER}:abc123`,
        t,
      ),
    ).toBe("Movies");
  });
});

describe("remoteCollectionId", () => {
  it("is the host's collection ID for a remote collection", () => {
    expect(remoteCollectionId(`remote:${PEER}:collection:watch-later`)).toBe(
      "watch-later",
    );
    expect(remoteCollectionId(`remote:${PEER}:collection:${PEER}`)).toBe(PEER);
  });

  it("is null for a remote workspace or All", () => {
    expect(remoteCollectionId(`remote:${PEER}:abc123`)).toBeNull();
    expect(remoteCollectionId(`remote:${PEER}:__all__`)).toBeNull();
  });

  it("is null for a local ID, a local collection or nothing", () => {
    expect(remoteCollectionId("abc123")).toBeNull();
    expect(remoteCollectionId("collection:watch-later")).toBeNull();
    expect(remoteCollectionId(null)).toBeNull();
    expect(remoteCollectionId(undefined)).toBeNull();
  });
});
