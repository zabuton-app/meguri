import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  ThemeProvider,
  randomStartupTheme,
  useTheme,
} from "@/themes/ThemeProvider";
import { SCHEMES } from "@/themes/schemes";

// The computer's light or dark setting, with a way to flip it while open.
let systemDark = false;
const listeners = new Set<() => void>();
function setSystemDark(dark: boolean) {
  systemDark = dark;
  for (const l of listeners) l();
}

beforeEach(() => {
  localStorage.clear();
  systemDark = false;
  listeners.clear();
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        get matches() {
          return query === "(prefers-color-scheme: dark)" && systemDark;
        },
        media: query,
        addEventListener: (_: string, l: () => void) => listeners.add(l),
        removeEventListener: (_: string, l: () => void) => listeners.delete(l),
      }) as unknown as MediaQueryList,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-theme");
});

function renderTheme() {
  return renderHook(() => useTheme(), {
    wrapper: ({ children }) => <ThemeProvider>{children}</ThemeProvider>,
  });
}

describe("appearance preference", () => {
  it("a new install follows the system from the first render", () => {
    systemDark = false;
    const { result } = renderTheme();
    expect(result.current.preference).toBe("system");
    expect(result.current.theme).toBe("gruvbox-light");
  });

  it("an existing user keeps the appearance they picked", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    systemDark = true;
    const { result } = renderTheme();
    expect(result.current.preference).toBe("light");
    expect(result.current.theme).toBe("nord-light");
  });

  it("under System, follows a change of the system's setting", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    localStorage.setItem("meguri.appearance", "system");
    const { result } = renderTheme();
    expect(result.current.theme).toBe("nord-light");
    act(() => setSystemDark(true));
    expect(result.current.theme).toBe("nord-dark");
    expect(document.documentElement.dataset.theme).toBe("nord-dark");
  });

  it("picking Light or Dark leaves System", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    localStorage.setItem("meguri.appearance", "system");
    const { result } = renderTheme();
    act(() => result.current.setMode("dark"));
    expect(result.current.preference).toBe("dark");
    expect(localStorage.getItem("meguri.appearance")).toBe("dark");
    act(() => setSystemDark(false));
    expect(result.current.theme).toBe("nord-dark");
  });

  it("picking System moves to the system's appearance and remembers it", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    systemDark = true;
    const { result } = renderTheme();
    act(() => result.current.setPreference("system"));
    expect(result.current.preference).toBe("system");
    expect(result.current.theme).toBe("nord-dark");
    expect(localStorage.getItem("meguri.appearance")).toBe("system");
  });

  it("mirrors the family's pair for the boot script", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    renderTheme();
    type Member = { id: string; bg: string };
    const pair = JSON.parse(
      localStorage.getItem("meguri.theme.pair") ?? "{}",
    ) as { light: Member; dark: Member };
    expect(pair.light.id).toBe("nord-light");
    expect(pair.dark.id).toBe("nord-dark");
    expect(pair.dark.bg).toMatch(/^#/);
  });
});

describe("randomStartupTheme", () => {
  it("picks a theme of the system's appearance under System", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    localStorage.setItem("meguri.appearance", "system");
    systemDark = true;
    for (let i = 0; i < 10; i++) {
      const id = randomStartupTheme();
      expect(SCHEMES.find((s) => s.id === id)?.appearance).toBe("dark");
    }
  });
});
