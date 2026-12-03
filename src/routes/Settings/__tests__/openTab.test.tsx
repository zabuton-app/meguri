import { describe, expect, it } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import Settings from "@/routes/Settings";
import { renderWithProviders } from "@/test/renderWithProviders";

const selected = () =>
  screen
    .getAllByRole("tab")
    .find((t) => t.getAttribute("aria-selected") === "true")?.textContent;

describe("Settings' first tab", () => {
  it("opens on the tab the link names", () => {
    renderWithProviders(<Settings />, { route: "/settings?tab=remote" });
    expect(selected()).toBe("Remote access");
  });

  it("starts on General otherwise", () => {
    renderWithProviders(<Settings />, { route: "/settings" });
    expect(selected()).toBe("General");
  });

  it("starts on General for a tab it does not know", () => {
    renderWithProviders(<Settings />, { route: "/settings?tab=nope" });
    expect(selected()).toBe("General");
  });
});

describe("Settings already open", () => {
  it("moves to the tab a new link names", async () => {
    renderWithProviders(<Settings />, { route: "/settings" });
    expect(selected()).toBe("General");
    await act(async () => {
      window.location.hash = "#/settings?tab=remote";
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(selected()).toBe("Remote access");
  });
});

describe("Settings opened from the same link twice", () => {
  it("moves to the tab again after the user left it", async () => {
    renderWithProviders(<Settings />, { route: "/settings?tab=remote" });
    expect(selected()).toBe("Remote access");
    fireEvent.click(screen.getByRole("tab", { name: "General" }));
    expect(selected()).toBe("General");
    await act(async () => {
      window.location.hash = "#/settings?tab=remote";
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(selected()).toBe("Remote access");
  });
});

describe("Settings' tabs", () => {
  it("puts Other PCs between Remote access and App", () => {
    renderWithProviders(<Settings />, { route: "/settings" });
    const labels = screen.getAllByRole("tab").map((t) => t.textContent);
    const remote = labels.indexOf("Remote access");
    expect(labels.slice(remote, remote + 3)).toEqual([
      "Remote access",
      "Other PCs",
      "App",
    ]);
  });
});
