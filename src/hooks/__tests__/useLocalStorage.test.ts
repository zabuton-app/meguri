// @vitest-environment jsdom
// happy-dom binds Storage methods to each instance on first use, so a later spy on
// Storage.prototype never runs and the failure paths go untested (see useVolume.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useLocalStorage } from "@/hooks/useLocalStorage";

const KEY = "meguri.test.flag";

/** "true" is on, anything else (nothing stored included) is off. */
const parseFlag = (raw: string | null): boolean => raw === "true";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useLocalStorage", () => {
  it("starts with what parse returns for the stored text", () => {
    localStorage.setItem(KEY, "true");
    const parse = vi.fn(parseFlag);
    const { result } = renderHook(() => useLocalStorage(KEY, false, parse));
    expect(result.current[0]).toBe(true);
    expect(parse).toHaveBeenCalledWith("true");
  });

  it("gives parse null when nothing is stored", () => {
    const parse = vi.fn((raw: string | null) =>
      raw === null ? 7 : Number(raw),
    );
    const { result } = renderHook(() => useLocalStorage<number>(KEY, 0, parse));
    expect(parse).toHaveBeenCalledWith(null);
    // The result of parse wins over `initial`, which is only the fallback for a failed read.
    expect(result.current[0]).toBe(7);
  });

  it("updates the state and stores the value as text", () => {
    const { result } = renderHook(() => useLocalStorage(KEY, false, parseFlag));
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    expect(localStorage.getItem(KEY)).toBe("true");
  });

  it("takes a function of the previous value", () => {
    localStorage.setItem(KEY, "2");
    const { result } = renderHook(() =>
      useLocalStorage<number>(KEY, 0, (raw) => Number(raw ?? 0)),
    );
    act(() => result.current[1]((prev) => prev + 1));
    expect(result.current[0]).toBe(3);
    expect(localStorage.getItem(KEY)).toBe("3");
    // Two updates in one batch each see the result of the one before.
    act(() => {
      result.current[1]((prev) => prev + 1);
      result.current[1]((prev) => prev * 10);
    });
    expect(result.current[0]).toBe(40);
    expect(localStorage.getItem(KEY)).toBe("40");
  });

  it("starts with initial when reading from storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    const parse = vi.fn(parseFlag);
    const { result } = renderHook(() => useLocalStorage(KEY, true, parse));
    expect(result.current[0]).toBe(true);
    expect(parse).not.toHaveBeenCalled();
  });

  it("starts with initial when parse throws", () => {
    localStorage.setItem(KEY, "not a flag");
    const { result } = renderHook(() =>
      useLocalStorage<boolean>(KEY, true, () => {
        throw new Error("cannot parse");
      }),
    );
    expect(result.current[0]).toBe(true);
  });

  it("still changes the state when writing to storage throws", () => {
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("quota exceeded");
      });
    const { result } = renderHook(() => useLocalStorage(KEY, false, parseFlag));
    act(() => result.current[1](true));
    expect(setItem).toHaveBeenCalledWith(KEY, "true");
    expect(result.current[0]).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("keeps the same setter between renders while the key is the same", () => {
    const { result, rerender } = renderHook(
      ({ storageKey }) => useLocalStorage(storageKey, false, parseFlag),
      { initialProps: { storageKey: KEY } },
    );
    const first = result.current[1];
    rerender({ storageKey: KEY });
    expect(result.current[1]).toBe(first);
    act(() => result.current[1](true));
    expect(result.current[1]).toBe(first);
  });

  it("gives a new setter for a new key, which writes under that key", () => {
    const other = "meguri.test.other";
    const { result, rerender } = renderHook(
      ({ storageKey }) => useLocalStorage(storageKey, false, parseFlag),
      { initialProps: { storageKey: KEY } },
    );
    const first = result.current[1];
    rerender({ storageKey: other });
    expect(result.current[1]).not.toBe(first);
    act(() => result.current[1](true));
    expect(localStorage.getItem(other)).toBe("true");
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
