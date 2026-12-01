import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderHook, act } from "@testing-library/react";
import { I18nProvider } from "@/i18n/I18nProvider";
import { FilterBar, ViewToggle } from "../FilterBar";
import { NO_FILTERS, toSearchQuery, type LibraryFilters } from "../filters";
import { useViewMode } from "../viewMode";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const none: LibraryFilters = NO_FILTERS;

describe("toSearchQuery", () => {
  it("maps only what is set", () => {
    expect(toSearchQuery("", none)).toEqual({});
    expect(
      toSearchQuery("cat", { kind: "video", favorite: true, ratingMin: 3 }),
    ).toEqual({ q: "cat", kinds: ["video"], favorite: true, ratingMin: 3 });
  });
});

describe("FilterBar", () => {
  it("tapping star 3 then star 3 sets then clears ratingMin", () => {
    let value = none;
    const onChange = vi.fn((f: LibraryFilters) => {
      value = f;
    });
    const { rerender } = render(
      <I18nProvider>
        <FilterBar value={value} onChange={onChange} />
      </I18nProvider>,
    );
    const star = () => screen.getByRole("button", { name: "3 stars or more" });
    fireEvent.click(star());
    expect(value.ratingMin).toBe(3);
    rerender(
      <I18nProvider>
        <FilterBar value={value} onChange={onChange} />
      </I18nProvider>,
    );
    expect(star().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(star());
    expect(value.ratingMin).toBe(0);
  });

  it("the heart toggles favorite", () => {
    const onChange = vi.fn();
    render(
      <I18nProvider>
        <FilterBar value={none} onChange={onChange} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Favorites" }));
    expect(onChange).toHaveBeenCalledWith({ ...none, favorite: true });
  });
});

describe("view mode", () => {
  it("defaults to list and persists", () => {
    const { result } = renderHook(() => useViewMode());
    expect(result.current[0]).toBe("list");
    act(() => result.current[1]("grid"));
    expect(result.current[0]).toBe("grid");
    expect(localStorage.getItem("meguri-phone-view")).toBe("grid");
    expect(renderHook(() => useViewMode()).result.current[0]).toBe("grid");
  });

  it("tolerates a throwing localStorage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { result } = renderHook(() => useViewMode());
    expect(result.current[0]).toBe("list");
    act(() => result.current[1]("grid"));
    expect(result.current[0]).toBe("grid");
  });

  it("the toggle marks the current view", () => {
    const onChange = vi.fn();
    render(
      <I18nProvider>
        <ViewToggle value="list" onChange={onChange} />
      </I18nProvider>,
    );
    expect(
      screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(onChange).toHaveBeenCalledWith("grid");
  });

  it("says one star in the singular", () => {
    render(
      <I18nProvider>
        <FilterBar value={none} onChange={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByRole("button", { name: "1 star or more" })).toBeTruthy();
  });
});
