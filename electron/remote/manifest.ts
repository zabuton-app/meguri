// The phone app's web app manifest, so Android Chrome can install it. Built
// per request for the logo picked on the desktop; the icons themselves ship in
// the phone build under /icons/.
import type { LogoId } from "../../shared/ipc/schema.js";

// Read once at install, so it cannot follow the theme: the default dark one.
const COLOR = "#282828";

export function phoneManifest(logo: LogoId): Record<string, unknown> {
  return {
    name: "巡",
    short_name: "巡",
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: COLOR,
    background_color: COLOR,
    icons: [
      {
        src: `/icons/${logo}-512.png`,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `/icons/${logo}-maskable-512.png`,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
