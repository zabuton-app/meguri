// Reports the desktop's resolved theme colors, in both appearances, to the main
// process, which serves them to paired phones; each phone shows the one its own
// light or dark setting asks for (#816). The colors are read back from the
// computed style, so the CSS theme and custom.css are already applied. The
// appearance the desktop is not showing is resolved in a hidden iframe that
// copies the page's styles, so the window itself never changes.
import { useEffect } from "react";
import { api } from "@/ipc/client";
import {
  RemoteThemeSchema,
  type RemoteTheme,
  type RemoteThemeReport,
} from "../../shared/ipc/schema";
import { SCHEMES } from "./schemes";
import { REMOTE_THEME_TOKENS, isThemeColor } from "../../shared/remoteTheme";

const DEBOUNCE_MS = 200;

// The probe's parent color. A token whose value is not a color is invalid at
// computed-value time, so the probe inherits; reading this back means "not a
// color" rather than whatever the page's text color happens to be.
const SENTINEL = "rgb(1, 2, 3)";

// The report is re-read on every theme mutation; say the same thing once.
let lastWarning = "";

/** The resolved colors, or null when any token does not resolve to a color. */
export function readResolvedTheme(doc: Document): RemoteTheme | null {
  const wrapper = doc.createElement("span");
  wrapper.style.display = "none";
  wrapper.style.color = SENTINEL;
  const probe = doc.createElement("span");
  wrapper.appendChild(probe);
  doc.body.appendChild(wrapper);
  try {
    const vars: Record<string, string> = {};
    for (const token of REMOTE_THEME_TOKENS) {
      // Themes may leave --c-chrome unset; --color-chrome always resolves.
      const name = token === "chrome" ? "--color-chrome" : `--c-${token}`;
      probe.style.color = `var(${name})`;
      const value = getComputedStyle(probe).color;
      if (value === SENTINEL || !isThemeColor(value)) {
        const declared = getComputedStyle(doc.documentElement)
          .getPropertyValue(name)
          .trim();
        const warning = `Theme not sent to phones: ${name} is "${value === SENTINEL ? declared : value}", which is not a supported color`;
        if (warning !== lastWarning) console.warn(warning);
        lastWarning = warning;
        return null;
      }
      vars[token] = value;
    }
    const appearance = doc.documentElement.dataset.appearance;
    const parsed = RemoteThemeSchema.safeParse({
      appearance:
        appearance === "light" || appearance === "dark" ? appearance : null,
      vars,
    });
    return parsed.success ? parsed.data : null;
  } finally {
    wrapper.remove();
  }
}

type Appearance = "light" | "dark";
type SchemeRef = { id: string; family: string; appearance: Appearance };

/** The light and dark ids of a theme's family; one id for both when it has only one. */
export function variantIds(
  schemeId: string,
  schemes: readonly SchemeRef[] = SCHEMES,
): Record<Appearance, string> | null {
  const shown = schemes.find((s) => s.id === schemeId);
  if (!shown) return null;
  const pick = (a: Appearance) =>
    schemes.find((s) => s.family === shown.family && s.appearance === a)?.id ??
    shown.id;
  return { light: pick("light"), dark: pick("dark") };
}

let frame: HTMLIFrameElement | null = null;

/** The page's styles, applied in a hidden iframe whose <html> is the asked variant. */
export function readInVariant(
  doc: Document,
  schemeId: string,
  appearance: Appearance,
): RemoteTheme | null {
  if (!frame || frame.ownerDocument !== doc || !frame.isConnected) {
    frame = doc.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // Laid out (not display:none) so styles compute, but never seen.
    frame.style.cssText =
      "position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;visibility:hidden;pointer-events:none";
    doc.body.appendChild(frame);
  }
  const inner = frame.contentDocument;
  if (!inner?.body) return null;
  // CSS text, not cloned <link>s: those would load after this read.
  const css: string[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) css.push(rule.cssText);
    } catch {
      // A sheet from another origin cannot be read; the app has none.
    }
  }
  let style = inner.getElementById("meguri-variant-css");
  if (!style) {
    style = inner.createElement("style");
    style.id = "meguri-variant-css";
    inner.head.appendChild(style);
  }
  style.textContent = css.join("\n");
  inner.documentElement.className = doc.documentElement.className;
  inner.documentElement.dataset.theme = schemeId;
  inner.documentElement.dataset.appearance = appearance;
  return readResolvedTheme(inner);
}

/** Both appearances of the shown theme, or null when either cannot be read. */
export function readResolvedThemes(
  doc: Document,
  readIn: typeof readInVariant = readInVariant,
  schemes: readonly SchemeRef[] = SCHEMES,
): RemoteThemeReport | null {
  const shownId = doc.documentElement.dataset.theme ?? "";
  const ids = variantIds(shownId, schemes);
  if (!ids) return null;
  let light: RemoteTheme | null;
  let dark: RemoteTheme | null;
  let only: Appearance | null = null;
  if (ids.light === ids.dark) {
    // One appearance only: read it as itself (a CSS theme's rules for the
    // other appearance must not apply), and send it under both names.
    only = schemes.find((s) => s.id === ids.light)!.appearance;
    light = dark = readIn(doc, ids.light, only);
  } else {
    light = readIn(doc, ids.light, "light");
    dark = readIn(doc, ids.dark, "dark");
  }
  if (!light || !dark) return null;
  return {
    light: { ...light, appearance: "light" },
    dark: { ...dark, appearance: "dark" },
    only,
  };
}

export function useRemoteThemeReport(
  read: (doc: Document) => RemoteThemeReport | null = readResolvedThemes,
  send: (theme: RemoteThemeReport) => Promise<unknown> = api.remoteThemeReport,
): void {
  useEffect(() => {
    let last = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const report = () => {
      const theme = read(document);
      if (!theme) return;
      const json = JSON.stringify(theme);
      if (json === last) return;
      last = json;
      send(theme).catch(() => {});
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(report, DEBOUNCE_MS);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-appearance", "class", "style"],
    });
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    schedule();
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [read, send]);
}
