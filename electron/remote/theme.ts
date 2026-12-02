// The last theme the desktop renderer reported, served to phones as theme_get.
import type { RemoteTheme } from "../../shared/ipc/schema.js";

export function createRemoteThemeStore(): {
  set(t: RemoteTheme): void;
  get(): RemoteTheme | null;
} {
  let theme: RemoteTheme | null = null;
  return {
    set: (t) => {
      theme = t;
    },
    get: () => theme,
  };
}
