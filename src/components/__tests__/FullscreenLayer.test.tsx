import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FullscreenLayer } from "../FullscreenLayer";

function setFullscreen(el: Element | null) {
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    value: el,
  });
  fireEvent(document, new Event("fullscreenchange"));
}

afterEach(() => {
  cleanup();
  setFullscreen(null);
  vi.restoreAllMocks();
});

describe("FullscreenLayer", () => {
  it("joins the top layer only while something is fullscreen", () => {
    const showPopover = vi.fn();
    HTMLElement.prototype.showPopover = showPopover;
    render(
      <FullscreenLayer>
        <p>toast</p>
      </FullscreenLayer>,
    );
    const child = screen.getByText("toast");
    const layer = child.parentElement!;
    expect(layer.hasAttribute("popover")).toBe(false);

    setFullscreen(document.body);
    expect(layer.getAttribute("popover")).toBe("manual");
    expect(showPopover).toHaveBeenCalledOnce();

    setFullscreen(null);
    expect(layer.hasAttribute("popover")).toBe(false);
    // The same element throughout: a toast on screen survives the change.
    expect(screen.getByText("toast")).toBe(child);
  });
});
