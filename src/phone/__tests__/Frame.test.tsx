import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { renderWithProviders } from "@/test/renderWithProviders";
import { Panel } from "../Frame";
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
    expect(screen.getByRole("textbox").closest("[data-panel]")).toBeTruthy();
    cleanup();
    renderWithProviders(<Loading />);
    expect(screen.getByText("Loading…").closest("[data-panel]")).toBeTruthy();
    cleanup();
    renderWithProviders(<LoadFailed onRetry={vi.fn()} />);
    expect(screen.getByRole("alert").closest("[data-panel]")).toBeTruthy();
  });
});
