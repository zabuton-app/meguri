import { defineConfig } from "vitepress";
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
  // The pages show the screenshots in docs/assets, which the README and the
  // download page use too, so they stay there rather than being copied here.
  vite: { server: { fs: { allow: [".."] } } },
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
