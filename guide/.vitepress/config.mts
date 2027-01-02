import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vitepress";
import { en } from "./labels/en.mts";
import { es } from "./labels/es.mts";
import { fr } from "./labels/fr.mts";
import { ja } from "./labels/ja.mts";
import { ko } from "./labels/ko.mts";
import { zhCN } from "./labels/zh-CN.mts";
import { sidebar } from "./sidebar.mts";
import { restoreWidthScript } from "./sidebarWidth.mts";

export default defineConfig({
  title: "Meguri",
  description:
    "How to use Meguri: add folders, browse, search, tag, and play your local videos, photos, and audio. No cloud, no account.",
  // Published under the project site, next to the download page (docs/).
  base: "/meguri/guide/",
  cleanUrls: true,
  head: [
    ["link", { rel: "icon", href: "/meguri/guide/icon.png" }],
    ["script", {}, restoreWidthScript],
  ],
  vite: { plugins: [docsAssetsInDev()] },
  themeConfig: {
    logo: "/icon.png",
    nav: [{ text: "Home", link: "https://zabuton-app.github.io/meguri/" }],
    socialLinks: [
      { icon: "github", link: "https://github.com/zabuton-app/meguri" },
    ],
    search: {
      provider: "local",
      options: {
        locales: {
          ja: { translations: ja.search.translations },
          "zh-CN": { translations: zhCN.search.translations },
          ko: { translations: ko.search.translations },
          fr: { translations: fr.search.translations },
          es: { translations: es.search.translations },
        },
      },
    },
  },
  locales: {
    root: {
      label: "English",
      lang: "en",
      themeConfig: { ...en.theme, sidebar: sidebar("/", en) },
    },
    ja: {
      label: "日本語",
      lang: "ja",
      description:
        "Meguriの使い方: フォルダーを追加して、手元の動画・写真・音声を閲覧、検索、タグ付け、再生する。クラウドもアカウントも不要。",
      themeConfig: { ...ja.theme, sidebar: sidebar("/ja/", ja) },
    },
    "zh-CN": {
      label: "简体中文",
      lang: "zh-CN",
      description:
        "Meguri 使用指南：添加文件夹，浏览、搜索、标记并播放本地的视频、照片和音频。无需云端，无需账号。",
      themeConfig: { ...zhCN.theme, sidebar: sidebar("/zh-CN/", zhCN) },
    },
    ko: {
      label: "한국어",
      lang: "ko",
      description:
        "Meguri 사용법: 폴더를 추가하고, 내 컴퓨터의 동영상·사진·오디오를 탐색하고 검색하고 태그를 달고 재생합니다. 클라우드도 계정도 필요 없습니다.",
      themeConfig: { ...ko.theme, sidebar: sidebar("/ko/", ko) },
    },
    fr: {
      label: "Français",
      lang: "fr",
      description:
        "Utiliser Meguri : ajoutez des dossiers, parcourez, cherchez, taguez et lisez vos vidéos, photos et fichiers audio locaux. Sans cloud, sans compte.",
      themeConfig: { ...fr.theme, sidebar: sidebar("/fr/", fr) },
    },
    es: {
      label: "Español",
      lang: "es",
      description:
        "Cómo usar Meguri: añade carpetas y explora, busca, etiqueta y reproduce tus vídeos, fotos y audio locales. Sin nube ni cuenta.",
      themeConfig: { ...es.theme, sidebar: sidebar("/es/", es) },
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
