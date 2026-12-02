import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import Settings from "@/routes/Settings";
import { renderWithProviders } from "@/test/renderWithProviders";

afterEach(() => localStorage.clear());

// The appearance toggle's segments (a theme card may share a name).
const segment = (name: string) =>
  screen
    .getAllByRole("button", { name })
    .find((b) => b.hasAttribute("aria-pressed"))!;

describe("Settings → Appearance", () => {
  it("offers Light, Dark and System, and marks the one in effect", () => {
    localStorage.setItem("meguri.theme", "nord-dark");
    renderWithProviders(<Settings />, { route: "/settings" });
    expect(segment("Dark").getAttribute("aria-pressed")).toBe("true");
    expect(segment("Light").getAttribute("aria-pressed")).toBe("false");
    expect(segment("System").getAttribute("aria-pressed")).toBe("false");
  });

  it("picking System remembers it", () => {
    localStorage.setItem("meguri.theme", "nord-dark");
    renderWithProviders(<Settings />, { route: "/settings" });
    fireEvent.click(segment("System"));
    expect(segment("System").getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem("meguri.appearance")).toBe("system");
  });
});
