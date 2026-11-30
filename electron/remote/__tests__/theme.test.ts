import { describe, expect, it } from "vitest";
import { RemoteThemeSchema } from "../../../shared/ipc/schema.js";
import {
  REMOTE_THEME_TOKENS,
  isThemeColor,
} from "../../../shared/remoteTheme.js";
import { createRemoteThemeStore } from "../theme.js";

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

  it("rejects anything that is not a plain color", () => {
    for (const v of [
      "red",
      "var(--c-bg)",
      "url(x)",
      "rgb(1,2,3);background:url(x)",
      "expression(1)",
      "",
      "x".repeat(65),
    ])
      expect(isThemeColor(v)).toBe(false);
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

describe("createRemoteThemeStore", () => {
  it("returns the last report", () => {
    const s = createRemoteThemeStore();
    expect(s.get()).toBeNull();
    s.set(theme);
    expect(s.get()).toEqual(theme);
  });
});
