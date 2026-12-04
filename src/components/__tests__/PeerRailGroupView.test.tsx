import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { PeerRailGroupView } from "@/components/PeerRailGroupView";
import { renderWithProviders } from "@/test/renderWithProviders";

const PEER = {
  id: "study-pc",
  name: "study-pc",
  status: "online" as const,
  collapsed: false,
  allId: "remote:study:__all__",
  collections: [],
  workspaces: [{ id: "remote:study:movies", name: "Movies", emoji: "🎬" }],
};

describe("PeerRailGroupView", () => {
  it("renders without a pill wrapper and reports opens and toggles", () => {
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    const { container } = renderWithProviders(
      <PeerRailGroupView
        peer={PEER}
        activeId={null}
        onOpen={onOpen}
        onToggle={onToggle}
      />,
    );
    expect(
      container.querySelector("[data-peer-group='study-pc']"),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Movies" }));
    expect(onOpen).toHaveBeenCalledWith("remote:study:movies");
    fireEvent.click(screen.getByRole("button", { name: "study-pc" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("hands the pill to pillWrapper", () => {
    renderWithProviders(
      <PeerRailGroupView
        peer={PEER}
        activeId={null}
        onOpen={() => {}}
        onToggle={() => {}}
        pillWrapper={(pill) => <div data-testid="wrap">{pill}</div>}
      />,
    );
    expect(
      screen
        .getByTestId("wrap")
        .contains(screen.getByRole("button", { name: "study-pc" })),
    ).toBe(true);
  });
});
