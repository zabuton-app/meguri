import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider } from "@/i18n/I18nProvider";
import { applyStoredScale, SCALES } from "../scale";
import { ScaleMenu } from "../ScaleMenu";

const KEY = "meguri-phone-scale";
const zoom = () => document.documentElement.style.zoom;

beforeEach(() => {
  localStorage.clear();
  document.documentElement.style.zoom = "";
  document.documentElement.style.removeProperty("--phone-scale");
});
afterEach(cleanup);

function renderMenu() {
  render(
    <I18nProvider>
      <ScaleMenu />
    </I18nProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Text size" }));
}

describe("phone scale", () => {
  it("offers 80% to 160% in 10% steps", () => {
    expect(SCALES).toEqual([0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6]);
  });

  it("applies the stored scale before the first render", () => {
    localStorage.setItem(KEY, "1.3");
    applyStoredScale();
    expect(zoom()).toBe("1.3");
    // Heights taken from the screen divide by it, so the frame still fills it.
    expect(
      document.documentElement.style.getPropertyValue("--phone-scale"),
    ).toBe("1.3");
  });

  it("closes on a tap outside, or Escape", () => {
    renderMenu();
    expect(screen.getByText("100%")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByText("100%")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Text size" }));
    expect(screen.getByText("100%")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("100%")).toBeNull();
  });

  it("a tap inside the panel keeps it open", () => {
    renderMenu();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Larger" }));
    fireEvent.click(screen.getByRole("button", { name: "Larger" }));
    expect(screen.getByText("110%")).toBeTruthy();
  });

  it("ignores a stored value that is not one of the steps", () => {
    localStorage.setItem(KEY, "7");
    applyStoredScale();
    expect(zoom()).toBe("");
  });

  it("larger and smaller step the page's zoom and remember it", () => {
    renderMenu();
    expect(screen.getByText("100%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Larger" }));
    fireEvent.click(screen.getByRole("button", { name: "Larger" }));
    expect(zoom()).toBe("1.2");
    expect(localStorage.getItem(KEY)).toBe("1.2");
    expect(screen.getByText("120%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Smaller" }));
    expect(zoom()).toBe("1.1");
  });

  it("stops at the ends", () => {
    localStorage.setItem(KEY, "1.6");
    renderMenu();
    const larger = screen.getByRole<HTMLButtonElement>("button", {
      name: "Larger",
    });
    expect(larger.disabled).toBe(true);
  });

  it("reset goes back to 100%", () => {
    localStorage.setItem(KEY, "1.4");
    applyStoredScale();
    renderMenu();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(zoom()).toBe("");
    expect(screen.getByText("100%")).toBeTruthy();
  });
});
