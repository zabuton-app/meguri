import { defineConfig, type Plugin } from "vite";
import { copyFileSync, mkdirSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rendererAlias, uiPlugins } from "./electron.vite.shared";

const repoRoot = fileURLToPath(new URL(".", import.meta.url));

// The host serves the build's index.html at "/", so the entry file phone.html
// is renamed after the build (assigning to the bundle is not supported by
// Rolldown).
function emitAsIndex(): Plugin {
  return {
    name: "phone-emit-as-index",
    writeBundle(options) {
      renameSync(
        resolve(options.dir!, "phone.html"),
        resolve(options.dir!, "index.html"),
      );
    },
  };
}

// The home-screen icons for each logo variant. The host's manifest points at
// the variant picked on the desktop, so all of them ship.
const ICONS: Record<string, string> = {
  "dark-512.png": "logo/app-512.png",
  "dark-maskable-512.png": "logo/maskable-512.png",
  "light-512.png": "logo/light/app-512.png",
  "light-maskable-512.png": "logo/light/maskable-512.png",
  "enso-512.png": "logo/enso/app-512.png",
  "enso-maskable-512.png": "logo/enso/maskable-512.png",
};

function emitIcons(): Plugin {
  return {
    name: "phone-emit-icons",
    writeBundle(options) {
      const out = resolve(options.dir!, "icons");
      mkdirSync(out, { recursive: true });
      for (const [name, source] of Object.entries(ICONS))
        copyFileSync(resolve(repoRoot, source), resolve(out, name));
    },
  };
}

// The phone web app: a separate bundle the remote-access host serves to
// browsers. It shares the renderer's sources and styles but none of its entry.
export default defineConfig({
  root: repoRoot,
  base: "./",
  // The desktop renderer's boot scripts in public/ do not belong in the phone.
  publicDir: false,
  plugins: [...uiPlugins(), emitAsIndex(), emitIcons()],
  resolve: { alias: rendererAlias },
  build: {
    outDir: resolve(repoRoot, "out/phone"),
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: { input: resolve(repoRoot, "phone.html") },
  },
});
