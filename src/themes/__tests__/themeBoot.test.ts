import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInThisContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

// public/theme-boot.js runs before the bundle, so it is tested by running its source.
const source = readFileSync(
  resolve(__dirname, "../../../public/theme-boot.js"),
  "utf8",
);
const runBoot = () => runInThisContext(source);

const html = document.documentElement;

afterEach(() => {
  localStorage.clear();
  html.removeAttribute("data-theme");
  html.removeAttribute("data-boot-fade");
  html.style.backgroundColor = "";
});

function prefs(value: string) {
  localStorage.setItem("meguri.prefs", value);
}

describe("theme-boot.js", () => {
  it("paints the stored theme when the random theme is off", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    localStorage.setItem("meguri.theme.bg", "#eceff4");
    prefs(JSON.stringify({ randomThemeOnStartup: false }));
    runBoot();
    expect(html.dataset.theme).toBe("nord-light");
    expect(html.style.backgroundColor).toBe("#eceff4");
    expect(html.hasAttribute("data-boot-fade")).toBe(false);
  });

  it.each([
    ["#eceff4", "#f4f4f4"],
    ["#2e3440", "#1c1c1c"],
  ])(
    "paints a neutral gray for a previous %s and starts the fade when it is on",
    (previous, gray) => {
      localStorage.setItem("meguri.theme.bg", previous);
      prefs(JSON.stringify({ randomThemeOnStartup: true }));
      runBoot();
      expect(html.style.backgroundColor).toBe(gray);
      expect(html.hasAttribute("data-boot-fade")).toBe(true);
    },
  );

  it("paints the system's member of the pair under System", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    localStorage.setItem("meguri.theme.bg", "#eceff4");
    localStorage.setItem("meguri.appearance", "system");
    localStorage.setItem(
      "meguri.theme.pair",
      JSON.stringify({
        light: { id: "nord-light", bg: "#eceff4" },
        dark: { id: "nord-dark", bg: "#2e3440" },
      }),
    );
    const spy = vi
      .spyOn(window, "matchMedia")
      .mockReturnValue({ matches: true } as MediaQueryList);
    runBoot();
    spy.mockRestore();
    expect(html.dataset.theme).toBe("nord-dark");
    expect(html.style.backgroundColor).toBe("#2e3440");
  });

  it("keeps the stored theme under System when the pair is broken", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    localStorage.setItem("meguri.theme.bg", "#eceff4");
    localStorage.setItem("meguri.appearance", "system");
    localStorage.setItem("meguri.theme.pair", "{broken");
    runBoot();
    expect(html.dataset.theme).toBe("nord-light");
    expect(html.style.backgroundColor).toBe("#eceff4");
  });

  it("keeps the stored theme when the preferences are broken", () => {
    localStorage.setItem("meguri.theme", "nord-light");
    localStorage.setItem("meguri.theme.bg", "#eceff4");
    prefs("{broken");
    runBoot();
    expect(html.dataset.theme).toBe("nord-light");
    expect(html.style.backgroundColor).toBe("#eceff4");
    expect(html.hasAttribute("data-boot-fade")).toBe(false);
  });
});
