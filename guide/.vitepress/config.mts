import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vitepress";
import { en } from "./labels/en.mts";
import { sidebar } from "./sidebar.mts";

export default defineConfig({
  title: "Meguri",
  description:
    "How to use Meguri: add folders, browse, search, tag, and play your local videos, photos, and audio. No cloud, no account.",
  // Published under the project site, next to the download page (docs/).
  base: "/meguri/guide/",
  cleanUrls: true,
  head: [["link", { rel: "icon", href: "/meguri/guide/icon.png" }]],
  vite: { plugins: [docsAssetsInDev()] },
  themeConfig: {
    logo: "/icon.png",
    nav: [{ text: "Home", link: "https://zabuton-app.github.io/meguri/" }],
    socialLinks: [
      { icon: "github", link: "https://github.com/zabuton-app/meguri" },
    ],
    search: { provider: "local" },
  },
  locales: {
    root: {
      label: "English",
      lang: "en",
      themeConfig: { ...en.theme, sidebar: sidebar("/", en) },
    },
  },
});

/**
 * The pages show the screenshots in docs/assets, which the README and the
 * download page use too, so they stay there rather than being copied here, and
 * a page links them relatively (../docs/assets/x.png). The build bundles them.
 * The dev server instead turns that link into a URL from the page's own
 * (/meguri/docs/assets/x.png), outside the guide, so serve that URL in dev.
 */
function docsAssetsInDev(): Plugin {
  const dir = fileURLToPath(new URL("../../docs/assets/", import.meta.url));
  const types: Record<string, string> = {
    ".png": "image/png",
    ".gif": "image/gif",
  };
  return {
    name: "meguri-docs-assets-in-dev",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/meguri/docs/assets/", (req, res, next) => {
        // Only a file name: nothing outside docs/assets is reachable.
        const name = path.basename(decodeURIComponent(req.url ?? ""));
        const file = path.join(dir, name.split("?")[0]);
        const type = types[path.extname(file)];
        if (!type || !fs.existsSync(file)) return next();
        res.setHeader("Content-Type", type);
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}
