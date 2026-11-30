import { defineConfig, type Plugin } from "vite";
import { renameSync } from "node:fs";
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

// The phone web app: a separate bundle the remote-access host serves to
// browsers. It shares the renderer's sources and styles but none of its entry.
export default defineConfig({
  root: repoRoot,
  base: "./",
  // The desktop renderer's boot scripts in public/ do not belong in the phone.
  publicDir: false,
  plugins: [...uiPlugins(), emitAsIndex()],
  resolve: { alias: rendererAlias },
  build: {
    outDir: resolve(repoRoot, "out/phone"),
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: { input: resolve(repoRoot, "phone.html") },
  },
});
