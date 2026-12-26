import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { renderWithProviders } from "@/test/renderWithProviders";
import { Panel, PhoneFrame, ScreenPanel } from "../Frame";
import { useWide } from "../useWide";
import { NotPaired } from "../NotPaired";
import { PairPage } from "../PairPage";
import { LoadFailed, Loading } from "../WorkspacePicker";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Panel", () => {
  it("renders the panel classes", () => {
    render(<Panel>x</Panel>);
    const el = screen.getByText("x");
    expect(el.hasAttribute("data-panel")).toBe(true);
    expect(el.className).toContain("rounded-panel");
    expect(el.className).toContain("bg-bg");
  });

  it("renders as the requested element", () => {
    render(<Panel as="main">x</Panel>);
    expect(screen.getByText("x").tagName).toBe("MAIN");
  });
});

describe("the content panel", () => {
  it("is see-through, for a theme to show the page behind it", () => {
    render(
      <Panel as="main" slot="content-panel">
        x
      </Panel>,
    );
    const el = screen.getByText("x");
    expect(el.dataset.slot).toBe("content-panel");
    expect(el.className.split(" ")).not.toContain("bg-bg");
  });
});

describe("PhoneFrame", () => {
  // Android Chrome can report a 100dvh taller than the screen (after a pull to
  // refresh in the installed app), and the whole page then scrolls.
  it("takes the page's height, not the viewport's", () => {
    render(<PhoneFrame>x</PhoneFrame>);
    const frame = screen.getByText("x");
    expect(frame.className).toContain("h-full");
    expect(frame.className).not.toContain("dvh");
  });
});

describe("useWide", () => {
  it("follows the media query", () => {
    let listener: (() => void) | undefined;
    const mql = {
      matches: false,
      addEventListener: (_: string, l: () => void) => (listener = l),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal("matchMedia", () => mql);
    const { result } = renderHook(() => useWide());
    expect(result.current).toBe(false);
    act(() => {
      mql.matches = true;
      listener?.();
    });
    expect(result.current).toBe(true);
  });

  it("is false without matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(renderHook(() => useWide()).result.current).toBe(false);
  });
});

describe("simple screens", () => {
  it("render inside a panel", () => {
    renderWithProviders(<NotPaired />);
    expect(screen.getByRole("alert").closest("[data-panel]")).toBeTruthy();
    cleanup();
    renderWithProviders(<PairPage onPaired={vi.fn()} />, { route: "abc" });
    expect(
      screen.getByRole("textbox").closest("[data-panel]")?.className,
    ).toContain("overflow-y-auto");
    cleanup();
    renderWithProviders(
      <ScreenPanel>
        <Loading />
      </ScreenPanel>,
    );
    const panel = screen.getByText("Loading…").closest("[data-panel]");
    expect(panel).toBeTruthy();
    // A large font on a short landscape screen must not clip the content.
    expect(panel?.className).toContain("overflow-y-auto");
    cleanup();
    renderWithProviders(
      <ScreenPanel>
        <LoadFailed onRetry={vi.fn()} />
      </ScreenPanel>,
    );
    expect(screen.getByRole("alert").closest("[data-panel]")).toBeTruthy();
  });

  it("Loading and LoadFailed alone have no frame or panel", () => {
    const { container } = renderWithProviders(
      <>
        <Loading />
        <LoadFailed onRetry={vi.fn()} />
      </>,
    );
    expect(container.querySelector("[data-panel]")).toBeNull();
    expect(container.querySelector('[class*="100dvh"]')).toBeNull();
  });
});
