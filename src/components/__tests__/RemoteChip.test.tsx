// The header's chip for a remote workspace: whose PC, which workspace, and
// that it is read-only (#845).
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { RemoteChip } from "@/components/RemoteChip";
import { I18nProvider } from "@/i18n/I18nProvider";
import { ALL_ID, remoteWorkspaceId } from "@shared/workspaceIds";

const PEER = "0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f";
const remote = {
  peerId: PEER,
  host: "study-pc",
  workspace: "Movies",
  status: "online" as const,
  shared: true,
};

describe("RemoteChip", () => {
  it("shows the host's initials, host › workspace and Read-only", () => {
    const { container } = render(
      <I18nProvider>
        <RemoteChip
          remote={remote}
          workspaceId={remoteWorkspaceId(PEER, "a1b2c3d4")}
        />
      </I18nProvider>,
    );
    screen.getByText("SP");
    screen.getByText("study-pc");
    screen.getByText("Movies");
    screen.getByText("Read-only");
    expect(container.querySelector(".bg-success")).not.toBeNull();
  });

  it("names a host's All in the app's language, not the router's", () => {
    localStorage.setItem("meguri.lang", "ja");
    try {
      render(
        <I18nProvider>
          <RemoteChip
            remote={{ ...remote, workspace: "All" }}
            workspaceId={remoteWorkspaceId(PEER, ALL_ID)}
          />
        </I18nProvider>,
      );
      screen.getByText("すべて");
      expect(screen.queryByText("All")).toBeNull();
    } finally {
      localStorage.removeItem("meguri.lang");
    }
  });
});
