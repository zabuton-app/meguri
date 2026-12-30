// @vitest-environment jsdom
// jsdom, as the other preference tests: happy-dom binds Storage methods per
// instance, so reading back what the provider stored is unreliable there.
import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  PreferencesProvider,
  usePreferences,
} from "@/settings/PreferencesProvider";

const LS_KEY = "meguri.prefs";
const renderPrefs = () =>
  renderHook(() => usePreferences(), { wrapper: PreferencesProvider });
const stored = (value: unknown) =>
  localStorage.setItem(LS_KEY, JSON.stringify({ petCharacter: value }));

afterEach(() => localStorage.clear());

describe("petCharacter preference", () => {
  it("defaults to the zabuton", () => {
    expect(renderPrefs().result.current.petCharacter).toBe("zabuton");
  });

  it("loads a stored pet", () => {
    stored("codex:cat");
    expect(renderPrefs().result.current.petCharacter).toBe("codex:cat");
  });

  it.each([42, "", null])("reads %j as the zabuton", (value) => {
    stored(value);
    expect(renderPrefs().result.current.petCharacter).toBe("zabuton");
  });

  it("persists what the setter is given", () => {
    const { result } = renderPrefs();
    act(() => result.current.setPetCharacter("meguri:robot"));
    expect(result.current.petCharacter).toBe("meguri:robot");
    expect(localStorage.getItem(LS_KEY)).toContain(
      '"petCharacter":"meguri:robot"',
    );
  });
});
