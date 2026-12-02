// Reports the desktop's resolved theme colors to the main process, which
// serves them to paired phones. The colors are read back from the computed
// style, so the CSS theme and custom.css are already applied.
import { useEffect } from "react";
import { api } from "@/ipc/client";
import { RemoteThemeSchema, type RemoteTheme } from "../../shared/ipc/schema";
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

export function useRemoteThemeReport(
  read: (doc: Document) => RemoteTheme | null = readResolvedTheme,
  send: (theme: RemoteTheme) => Promise<unknown> = api.remoteThemeReport,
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
