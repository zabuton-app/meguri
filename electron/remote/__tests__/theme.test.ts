import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  RemoteThemeSchema,
  RemoteThemesSchema,
} from "../../../shared/ipc/schema.js";
import {
  REMOTE_THEME_TOKENS,
  isThemeColor,
} from "../../../shared/remoteTheme.js";
import { createRemoteThemeStore, readRemoteCss } from "../theme.js";

const full = Object.fromEntries(
  REMOTE_THEME_TOKENS.map((t) => [t, "rgb(1, 2, 3)"]),
) as Record<(typeof REMOTE_THEME_TOKENS)[number], string>;
const theme = { appearance: "dark" as const, vars: full };

describe("isThemeColor", () => {
  it("accepts the colors getComputedStyle returns", () => {
    for (const v of [
      "rgb(40, 40, 40)",
      "rgba(0, 0, 0, 0.5)",
      "oklch(0.5 0.1 200)",
      "oklab(0.62 0.01 0.02)",
      "color(srgb 0.1 0.2 0.3)",
      "#282828",
    ])
      expect(isThemeColor(v)).toBe(true);
  });

  // Strings Chromium 156 returned from getComputedStyle(probe).color.
  it("accepts what Chromium reports for modern colors", () => {
    for (const v of [
      "oklch(0.647882 0.0000322345 none)",
      "oklab(0.5 1.00000e-7 0)",
      "color(srgb-linear 0.5 -6.85395e-9 0.5)",
      "color(srgb 0.1 0.2 0.3 / 0.5)",
      "lab(50 20 -30)",
      "lch(60 50 250)",
      "lch(60 50 250 / 0.4)",
      "color(display-p3 1 0 0)",
      "color(a98-rgb 0.2 0.3 0.4)",
      "color(prophoto-rgb 0.2 0.3 0.4)",
      "color(rec2020 0.2 0.3 0.4)",
      "color(xyz 0.2 0.3 0.4)",
      "color(xyz-d50 0.2 0.3 0.4)",
      "color(xyz-d65 0.2 0.3 0.4 / 0.25)",
      "oklab(0.5 1.5E+2 -2e-3)",
      "#abc",
      "#abcd",
      "#aabbccdd",
    ])
      expect(isThemeColor(v), v).toBe(true);
  });

  it("rejects anything that is not a plain color", () => {
    for (const v of [
      "red",
      "var(--c-bg)",
      "url(x)",
      "rgb(1,2,3);background:url(x)",
      "expression(1)",
      "",
      "x".repeat(65),
      "#abcde",
      "#abcdeff",
      "color(foo 1 2 3)",
      "color(srgb, var(--x))",
      "lab(1 2 3);color:red",
      "lch(url(x))",
      "oklch(1 2 nonex)",
      "rgb(1 2 3) red",
    ])
      expect(isThemeColor(v), v).toBe(false);
  });
});

describe("RemoteThemeSchema", () => {
  it("accepts a full report", () => {
    expect(RemoteThemeSchema.safeParse(theme).success).toBe(true);
  });

  it("rejects a report with a missing or invalid token", () => {
    expect(
      RemoteThemeSchema.safeParse({
        appearance: "dark",
        vars: { ...full, bg: "var(--x)" },
      }).success,
    ).toBe(false);
    const missing: Partial<typeof full> = { ...full };
    delete missing.chrome;
    expect(
      RemoteThemeSchema.safeParse({ appearance: "dark", vars: missing })
        .success,
    ).toBe(false);
  });
});

const themes = {
  light: { ...theme, appearance: "light" as const },
  dark: theme,
};

describe("RemoteThemesSchema", () => {
  it("accepts both appearances", () => {
    expect(RemoteThemesSchema.safeParse(themes).success).toBe(true);
  });

  it("rejects a set filed under the other appearance", () => {
    expect(
      RemoteThemesSchema.safeParse({ light: theme, dark: theme }).success,
    ).toBe(false);
  });

  it("rejects a single set, the shape before both were sent", () => {
    expect(RemoteThemesSchema.safeParse(theme).success).toBe(false);
  });
});

describe("createRemoteThemeStore", () => {
  it("returns the last report", () => {
    const s = createRemoteThemeStore();
    expect(s.get()).toBeNull();
    s.set({ ...themes, only: null });
    expect(s.get()).toEqual({ ...themes, only: null });
  });
});

describe("readRemoteCss", () => {
  let dir: string;
  const report = { ...themes, only: null };
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-remote-css-"));
    fs.mkdirSync(path.join(dir, "themes"));
    fs.writeFileSync(path.join(dir, "themes", "a.css"), "theme{}");
    fs.writeFileSync(path.join(dir, "custom.css"), "custom{}");
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("reads the picked theme, and custom.css while it is on", () => {
    expect(
      readRemoteCss(
        dir,
        { cssTheme: "a.css", customCss: { enabled: true } },
        report,
      ),
    ).toEqual({ appearance: null, theme: "theme{}", custom: "custom{}" });
  });

  it("sends nothing of what is off, missing or outside the folder", () => {
    for (const cssTheme of [null, "gone.css", "../custom.css"])
      expect(
        readRemoteCss(dir, { cssTheme, customCss: { enabled: false } }, report),
      ).toEqual({ appearance: null, theme: "", custom: "" });
  });

  it("names the one appearance the colors were read in", () => {
    const off = { cssTheme: null, customCss: { enabled: false } };
    expect(readRemoteCss(dir, off, { ...report, only: "dark" })).toMatchObject({
      appearance: "dark",
    });
    expect(readRemoteCss(dir, off, null)).toBeNull();
  });
});
