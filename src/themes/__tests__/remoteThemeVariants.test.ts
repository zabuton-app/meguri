import { afterEach, describe, expect, it } from "vitest";
import { readResolvedThemes, variantIds } from "../remoteThemeReport";
import { REMOTE_THEME_TOKENS } from "../../../shared/remoteTheme";
import type { RemoteTheme } from "../../../shared/ipc/schema";

function theme(appearance: "light" | "dark", color: string): RemoteTheme {
  return {
    appearance,
    vars: Object.fromEntries(REMOTE_THEME_TOKENS.map((t) => [t, color])),
  } as RemoteTheme;
}

const schemes = [
  { id: "a-dark", family: "a", appearance: "dark" },
  { id: "a-light", family: "a", appearance: "light" },
  { id: "solo", family: "solo", appearance: "dark" },
] as const;

describe("variantIds", () => {
  it("finds both appearances of the shown theme's family", () => {
    expect(variantIds("a-dark", schemes)).toEqual({
      light: "a-light",
      dark: "a-dark",
    });
  });

  it("uses the one there is for both when the family has only one", () => {
    expect(variantIds("solo", schemes)).toEqual({
      light: "solo",
      dark: "solo",
    });
  });

  it("knows nothing of an unknown theme", () => {
    expect(variantIds("nope", schemes)).toBeNull();
  });
});

describe("readResolvedThemes", () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
  });

  it("reads each appearance in its own variant", () => {
    document.documentElement.dataset.theme = "gruvbox-dark";
    const asked: string[] = [];
    const out = readResolvedThemes(document, (_doc, id, appearance) => {
      asked.push(`${id}/${appearance}`);
      return theme(appearance, appearance === "light" ? "#eeeeee" : "#111111");
    });
    expect(asked).toEqual(["gruvbox-light/light", "gruvbox-dark/dark"]);
    expect(out?.light.vars.bg).toBe("#eeeeee");
    expect(out?.dark.vars.bg).toBe("#111111");
    expect(out?.only).toBeNull();
  });

  it("reads a one-appearance theme once, in its own appearance, for both", () => {
    document.documentElement.dataset.theme = "solo";
    const asked: string[] = [];
    const out = readResolvedThemes(
      document,
      (_doc, id, appearance) => {
        asked.push(`${id}/${appearance}`);
        return theme(appearance, "#111111");
      },
      schemes,
    );
    expect(asked).toEqual(["solo/dark"]);
    expect(out?.light).toEqual(theme("light", "#111111"));
    expect(out?.dark).toEqual(theme("dark", "#111111"));
    expect(out?.only).toBe("dark");
  });

  it("reports nothing for an unknown theme", () => {
    document.documentElement.dataset.theme = "nope";
    expect(
      readResolvedThemes(document, () => theme("dark", "#111111")),
    ).toBeNull();
  });

  it("reports nothing when either appearance cannot be read", () => {
    document.documentElement.dataset.theme = "gruvbox-dark";
    expect(
      readResolvedThemes(document, (_d, _id, a) =>
        a === "light" ? null : theme("dark", "#111111"),
      ),
    ).toBeNull();
  });
});
