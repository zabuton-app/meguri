// Reports the desktop's resolved theme colors to the main process, which
// serves them to paired phones. The colors are read back from the computed
// style, so the CSS theme and custom.css are already applied.
import { useEffect } from "react";
import { api } from "@/ipc/client";
import { RemoteThemeSchema, type RemoteTheme } from "../../shared/ipc/schema";
import { REMOTE_THEME_TOKENS } from "../../shared/remoteTheme";

const DEBOUNCE_MS = 200;

/** The resolved colors, or null when any token does not resolve to a color. */
export function readResolvedTheme(doc: Document): RemoteTheme | null {
  const probe = doc.createElement("span");
  probe.style.display = "none";
  doc.body.appendChild(probe);
  try {
    const vars: Record<string, string> = {};
    for (const token of REMOTE_THEME_TOKENS) {
      // Themes may leave --c-chrome unset; --color-chrome always resolves.
      probe.style.color = `var(${token === "chrome" ? "--color-chrome" : `--c-${token}`})`;
      vars[token] = getComputedStyle(probe).color;
    }
    const appearance = doc.documentElement.dataset.appearance;
    const parsed = RemoteThemeSchema.safeParse({
      appearance:
        appearance === "light" || appearance === "dark" ? appearance : null,
      vars,
    });
    return parsed.success ? parsed.data : null;
  } finally {
    probe.remove();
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
