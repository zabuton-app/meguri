// The header's chip for a remote workspace: whose PC, which workspace, and
// that it is read-only (#845).
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { RemoteChip } from "@/components/RemoteChip";
import { I18nProvider } from "@/i18n/I18nProvider";

describe("RemoteChip", () => {
  it("shows the host's initials, host › workspace and Read-only", () => {
    const { container } = render(
      <I18nProvider>
        <RemoteChip
          remote={{
            peerId: "study",
            host: "study-pc",
            workspace: "Movies",
            status: "online",
          }}
        />
      </I18nProvider>,
    );
    screen.getByText("SP");
    screen.getByText("study-pc");
    screen.getByText("Movies");
    screen.getByText("Read-only");
    expect(container.querySelector(".bg-success")).not.toBeNull();
  });
});
