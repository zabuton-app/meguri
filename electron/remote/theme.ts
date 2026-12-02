// The last theme the desktop renderer reported (both appearances), served to
// phones as theme_get.
import type { RemoteThemes } from "../../shared/ipc/schema.js";

export function createRemoteThemeStore(): {
  set(t: RemoteThemes): void;
  get(): RemoteThemes | null;
} {
  let theme: RemoteThemes | null = null;
  return {
    set: (t) => {
      theme = t;
    },
    get: () => theme,
  };
}
