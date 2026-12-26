// The last theme the desktop renderer reported (both appearances), served to
// phones as theme_get, and the stylesheets that go over it (theme_css_get).
import path from "node:path";
import type { RemoteCss, RemoteThemeReport } from "../../shared/ipc/schema.js";
import type { AppConfig } from "../core/appConfig.js";
import { CSS_THEMES_DIR, readCssTheme } from "../core/cssThemes.js";
import { CUSTOM_CSS_FILE, readCustomCss } from "../core/customCss.js";

export function createRemoteThemeStore(): {
  set(t: RemoteThemeReport): void;
  get(): RemoteThemeReport | null;
} {
  let theme: RemoteThemeReport | null = null;
  return {
    set: (t) => {
      theme = t;
    },
    get: () => theme,
  };
}

/** The stylesheets the desktop shows now, read on each call so that a phone
 *  gets the last save. Null before the first report: without the colors the
 *  rules have nothing to go over. */
export function readRemoteCss(
  dataDir: string,
  config: Pick<AppConfig, "cssTheme" | "customCss">,
  report: RemoteThemeReport | null,
): RemoteCss | null {
  if (!report) return null;
  const theme = config.cssTheme
    ? readCssTheme(path.join(dataDir, CSS_THEMES_DIR), config.cssTheme)
    : null;
  const custom = config.customCss.enabled
    ? readCustomCss(path.join(dataDir, CUSTOM_CSS_FILE))
    : null;
  return {
    appearance: report.only,
    theme: theme ?? "",
    custom: custom ?? "",
  };
}
