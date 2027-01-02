# Build and CI

This document covers the npm scripts, the electron-vite build, the two-project
test setup, packaging, continuous integration, and Docker-based development.

## npm scripts

```bash
npm install        # postinstall runs electron-builder install-app-deps
npm run dev        # development mode (electron-vite dev, plus the phone build in watch mode)
npm run build      # build main / preload / renderer into out/, then the phone app
npm run build:phone # build only the phone web app into out/phone/
npm run preview    # launch the built app (= npm start)
npm run dist       # produce distributables (electron-builder)
npm run typecheck  # tsc --noEmit over src, electron and e2e
npm test           # regression tests (Vitest): core then renderer
npm run lint       # ESLint
npm run format:check  # Prettier (npm run format to fix)
npm run install:local  # install into the local environment
```

better-sqlite3 ships prebuilt Node-API binaries. npm 12 still reports a
`node-gyp rebuild` install script for it and warns that it was blocked, so
`allowScripts` in `package.json` denies it explicitly.

@zabuton-app/ffmpeg-binaries is installed from a tarball URL (see
[CI](#ci)). npm 12 refuses URL dependencies by default, so `.npmrc` sets
`allow-remote=root`, which allows only the URLs written in this `package.json`.
Its install script downloads the binaries, and `allowScripts` allows it under
the same URL, because npm matches a URL dependency by its URL, not its name.

`dev`, `preview`, and `start` go through `scripts/run-electron-vite.mjs` rather
than calling `electron-vite` directly. The wrapper strips
`ELECTRON_RUN_AS_NODE` (which the test runner sets) from the environment before
launching, so Electron does not accidentally start in node mode.

## electron-vite config

`electron.vite.config.ts` builds main, preload, and renderer from one config.
The settings are in `appBuildConfig()` (`electron.vite.shared.ts`);
`electron.vite.config.ts` only passes it Meguri's entry point.

- Preload is emitted as **CommonJS** (`.js`); ESM `.mjs` preload can fail to
  load, and `electron/app.ts` resolves the preload, the renderer entry and
  the worker threads (`queryWorker.js`, `autoTagWorker.js`) through
  `__dirname`, which assumes CJS output. Each worker is its own main-build
  entry in `electron.vite.shared.ts`.
- TypeScript uses separate tsconfigs for `src` and `electron`, both `strict` with
  `noUnusedLocals` / `noUnusedParameters`.

### Phone build

`vite.phone.config.ts` builds the phone web app that the remote-access host
serves (`phone.html` and `src/phone/`) into `out/phone/`, with `index.html` as
the entry. It is a separate Vite build that reuses the renderer's `@/` and
`@shared/` aliases and the React and Tailwind plugins, but not its entry, its
`public/` scripts or its CSP; it emits no source maps. `npm run build` and
`npm run dist` run it after electron-vite, and `electron/app.ts` loads
`out/phone` (next to `out/renderer`) when the first phone request arrives.
`npm run dev` also runs it in watch mode next to electron-vite
(`scripts/run-electron-vite.mjs`), and the unpackaged host reads `out/phone`
for every request, so a phone gets the current page on reload without a
restart.

### Building from another project

`electron/app.ts` finds the workers, the preload and the renderer relative to
its own output file, so it needs exactly this layout:

```text
out/main/main.js            the entry point that calls startApp()
out/main/queryWorker.js
out/main/autoTagWorker.js
out/preload/preload.js      CommonJS
out/renderer/index.html
out/phone/index.html        the phone web app (not needed by startApp() itself)
```

A project that keeps this repository in a subdirectory gets the same layout
from `appBuildConfig()`, without copying the config:

```ts
// electron.vite.config.ts of the other project
import { defineConfig } from "electron-vite";
import { resolve } from "node:path";
import { appBuildConfig } from "./vendor/meguri/electron.vite.shared";

export default defineConfig(
  appBuildConfig({
    mainEntry: resolve("app/main.ts"),
    rendererEntry: resolve("app/renderer/main.tsx"),
  }),
);
```

- `mainEntry` is that project's own entry point, which imports `startApp()`
  from this repository's `electron/app.ts`. Everything else (the workers, the
  preload, the renderer) is built from this repository's sources, wherever the
  build runs.
- `rendererEntry` (optional) is the project's own renderer entry point, which
  imports `renderApp()` from this repository's `src/renderApp.tsx` to add
  settings sections and routes (see
  [Starting the renderer](renderer.md#starting-the-renderer)). Without it the
  renderer starts from this repository's `src/main.tsx`. `index.html` loads
  the given file in place of `src/main.tsx`, in `dev` as well as in the build;
  the dev server may then serve files from the project's workspace root too.
  Tailwind also generates the classes used in the entry's directory and below,
  so keep the project's renderer files there.
- `out/` is created in the working directory, so the project's package.json
  uses `"main": "out/main/main.js"`.
- Import the shared file by a relative path. electron-vite bundles relative
  imports of the config file but leaves package imports to Node, which cannot
  load a `.ts` file from `node_modules`.
- The project installs this repository's `dependencies`, the packages the
  renderer imports (in `devDependencies`, since Vite bundles them; see
  [Packaging](#packaging)) and the build tools the shared file imports
  (`electron-vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`). The main
  and preload builds keep those `dependencies` external by name, whether or
  not the project's package.json lists them. Listing the renderer packages in
  the project's own `devDependencies` keeps them out of its `app.asar` too.
- For @zabuton-app/ffmpeg-binaries the project also needs `allow-remote=root`
  in its `.npmrc` and the tarball URL in its own `allowScripts` (see
  [npm scripts](#npm-scripts)).

## Testing

Tests run under Vitest (`vitest.config.ts`) as two projects.

### Core project

`npm run test:core` covers the main/core logic (`electron/**/*.test.ts`).
Because the tests exercise the same native dependencies as the app, this **runs
Electron as Node** (`ELECTRON_RUN_AS_NODE=1` plus `--experimental-require-module`
to allow `require()` of ESM). `scripts/test-core.mjs` sets these and starts
Electron, so the command does not depend on a POSIX shell; arguments after `--`
go to Vitest. It exercises real SQL against an in-memory SQLite database. The
config carries a plugin that resolves NodeNext-style `.js` import specifiers to
`.ts`.

### Renderer project

`npm run test:renderer` covers the renderer (`src/**/*.test.{ts,tsx}`). It runs
under happy-dom, which sets up much faster than jsdom; files that rely on jsdom's
behaviour opt back in with `// @vitest-environment jsdom` and a one-line reason.
With no native dependency it runs under plain Node; it is kept separate because
the jsdom worker does not start under Electron's experimental loader.

## Packaging

`npm run dist` runs `npm run build` (which includes the phone build) then `electron-builder`. The builder's
`asarUnpack` includes better-sqlite3 and @zabuton-app/ffmpeg-binaries; code
that uses ffmpeg paths must apply the
`app.asar` → `app.asar.unpacked` substitution (see
[ffmpeg/ffprobe path resolution](media-pipeline.md#ffmpegffprobe-path-resolution)).

electron-builder copies every package in `dependencies` (and what they
depend on) into `app.asar`, so `dependencies` lists only what the main
process, the workers and the preload load at runtime. Packages that only the
renderer or the phone app imports go in `devDependencies`: Vite bundles them
into `out/`, and a copy in `app.asar` would never be loaded. The main and
preload builds keep `dependencies` external by name
(`electron.vite.shared.ts`), so a package the main process imports has to be
in `dependencies`, or it is bundled into `out/main` instead.

`app.asar` gets `out/`, `package.json` and the production `node_modules`.
`out/**/*` is listed in each platform's `files` (`linux`, `win`, `mac`), next
to the exclusion of other platforms' better-sqlite3 prebuilds, not in a
top-level `files`. electron-builder keeps a top-level `files` apart from the
platform's, and adds its default `**/*` to a platform list that holds only
exclusions, which packaged the whole repository. A new platform section needs
`out/**/*` in its `files` for the same reason.

Distribution targets are Linux (AppImage / deb / rpm), Windows (nsis /
portable / appx), and macOS (dmg / zip).

Meguri is offered under "Open with" for the scan's video, image and audio
extensions except `.ts` (shared with TypeScript sources), and never becomes the
default app for them (#634). macOS gets `fileAssociations` under `mac`, with
`rank: Alternate` and `role: Viewer`. Linux lists the MIME types in
`linux.mimeTypes`, which only adds them to the `.desktop` file's `MimeType`: a
`fileAssociations` entry with a `mimeType` would also install a shared-mime-info
file that redefines the type (`video/mp4`, say) with a generic document icon.
The list holds the older names some distributions still use (`audio/x-wav`,
`video/x-msvideo`, ...) next to the current ones. Nothing goes at the top level
of `build` or under `win`: the NSIS installer would make Meguri the default
(Windows is #1084). A new scan extension belongs in both lists.

The rpm's `depends` repeats electron-builder's defaults (setting it replaces
them) and adds `libasound.so.2()(64bit)`. Electron needs ALSA, and without it
the package installed on openSUSE but did not start; Fedora pulls ALSA in
through other packages. A library name like this resolves on both, where a
package name would not (`alsa-lib` on Fedora, `libasound2` on openSUSE).

The two Windows `.exe` targets have their own `artifactName`
(`...-setup.exe` for nsis, `...-portable.exe` for portable). With the shared
name, the portable build overwrote the installer.

Electron 45 packages require macOS 13 (Ventura) or later. The existing
Windows x64 and Linux x64 release targets are supported by Electron 45.
On Linux the bundled ffmpeg and ffprobe need glibc 2.28 or later (Debian 10,
RHEL 8); on an older system they do not start, so files get no metadata or
thumbnails.
The Node.js version used to run npm and the build scripts is separate from
the Node.js version bundled with Electron.

### macOS code signing

The macOS job of `build.yml` signs the official build with a Developer ID
Application certificate and has Apple notarize it, so it opens without the
"Apple could not verify…" dialog. electron-builder does both, with its default
hardened runtime entitlements. The step runs only for a `v*` tag in
`zabuton-app/meguri` and fails if the signing or the notarization does. It reads
these secrets from the `macos-signing` environment, which only `v*` tags can use
and which waits for a maintainer's approval before the macOS job starts:

| Secret                 | Content                                              |
| ---------------------- | ---------------------------------------------------- |
| `MAC_CSC_LINK`         | The certificate and its private key, a base64 `.p12` |
| `MAC_CSC_KEY_PASSWORD` | The password of the `.p12`                           |
| `APPLE_API_KEY`        | The App Store Connect API key, a base64 `.p8`        |
| `APPLE_API_KEY_ID`     | The ID of that key                                   |
| `APPLE_API_ISSUER`     | The issuer ID of the App Store Connect team          |

`scripts/verify-mac-release.sh` then takes the app out of the dmg, checks that
Gatekeeper accepts it as notarized, and starts it to see that it makes a
thumbnail: the hardened runtime could stop the native module or the bundled
ffmpeg, which a successful build does not show.

Everywhere else (a fork, a manual run on a branch, a local build) there is no
certificate, and skipping the signing alone is not enough: electron-builder's
repackaging invalidates the Electron binaries' original signatures, and an app with an _invalid_ signature
is rejected by Gatekeeper on Apple silicon as "damaged" with no way to open it.
The `afterPack` hook (`scripts/after-pack.mjs`, which calls
`scripts/mac-adhoc-sign.mjs`) therefore ad-hoc signs the bundle, which restores
a valid signature; users then only need the one-time "Open Anyway" approval for
an un-notarized app. The hook steps aside when `CSC_LINK` or `CSC_NAME` is set.

### Electron fuses

The same `afterPack` hook turns off the fuses that let the shipped binary run
arbitrary Node code: `RunAsNode` (`ELECTRON_RUN_AS_NODE`),
`EnableNodeOptionsEnvironmentVariable` (`NODE_OPTIONS`) and
`EnableNodeCliInspectArguments` (`--inspect`). They are flipped in the hook,
not with electron-builder's `electronFuses` option, because that option flips
them after `afterPack` and would invalidate the macOS ad-hoc signature. The
fuses only change packaged builds: `npm run dev`, the core tests and the
scripts that set `ELECTRON_RUN_AS_NODE` run the unpackaged Electron. To see a
build's fuses, run `npx @electron/fuses read --app <path to the executable or
.app>`.

## CI

GitHub Actions workflows live in `.github/workflows/`:

- `test.yml` runs six parallel jobs: type check and `test:core`,
  `test:core` again on macOS and on Windows, `test:renderer`, the E2E tests
  (`test:e2e:headless`), and `lint` with `format:check`. Everything but the
  macOS and Windows jobs runs on Ubuntu; those two are there for the core tests
  that differ by platform. The macOS job runs only on a manual run, because
  GitHub is often short of macOS runners: a problem that only shows on macOS
  is found then or before a release, not on `main`. On a pull request that changes only
  documentation (`docs/`, `guide/` and Markdown files), the `Detect changes` job
  also skips the core suite on Ubuntu and Windows, and E2E; a skipped job
  satisfies a required check. `guide/commands.md` is read by the core tests, so
  a change to it does not count as documentation. A manual run runs
  everything, and a push to `main` everything but the macOS job. The
  hand-written Pages HTML (`docs/*.html`) is left out of Prettier. Another job, `Guide build`, builds the user guide
  (`guide/`, a package of its own) and runs its two checks: every language has
  the pages English has (`scripts/check-locales.mjs`), and every link that
  `docs/guide.html` forwards reaches a page and heading
  (`scripts/check-redirects.mjs`). It is not a required check. ESLint skips
  `guide/`, whose dependencies the lint job does not install; the build checks
  its config.
- `build.yml` triggers on `v*` tag pushes. It first runs `test.yml` (as a
  reusable workflow) without the Windows and macOS jobs, so a tag on a commit
  that fails it builds nothing; then it builds a three-way matrix (linux x64,
  win x64, mac arm64) and creates a draft release. The Windows and macOS builds
  run `test:core` before they package, so the Linux and Windows packages do
  not wait for a macOS runner, and a package is built only after its platform's
  tests pass. The draft release waits for every build, so it is made only from
  a commit that passes everything.
- `pages.yml` deploys the site to GitHub Pages: the download page, the privacy
  policy and their assets from `docs/` as-is (no Jekyll), and the user guide
  built from `guide/` under `/meguri/guide/`. `docs/guide.html`, the old
  one-page guide, only forwards old links to the matching page. The developer
  docs (`docs/*.md`) are read on GitHub and are not published. It runs only
  when `docs/`, `guide/` or the workflow itself changes on `main`, or on manual
  dispatch.
  The repository's Pages source must be set to "GitHub Actions"; after
  switching it, run the workflow once by hand so the site is redeployed.

Dependabot (`.github/dependabot.yml`) opens update PRs weekly for npm packages
(the app's, and the user guide's in `guide/`) and GitHub Actions. npm's minor and patch updates come grouped into one PR, and
a major update gets its own; the Actions' updates come as one PR. The
workflows pin every action to a full commit SHA with the version in a trailing
comment (`@<sha> # vX.Y.Z`), so a moved tag cannot change the action code that
runs; Dependabot updates the SHA and the comment together. A version update
must be a week old before it is proposed. Security updates are not held back or
grouped: they arrive as soon as an advisory is published.

Every workflow limits `GITHUB_TOKEN` with a `permissions` block, and checkout
steps set `persist-credentials: false`, so the install scripts that `npm ci`
runs find no token on disk. In `build.yml` only the `release` job can write to
the repository.

`@types/node` follows the major of the Node.js that Electron bundles (check it
with `ELECTRON_RUN_AS_NODE=1 npx electron -p process.versions.node`), since the
main process runs there. Dependabot ignores its major updates; when Electron
moves to a new Node.js major, raise `@types/node` in the same change.

`allowScripts` in `package.json` names exact versions. A PR that updates one of
those packages also needs its entry updated (`npm approve-scripts`), or npm 12
skips the package's install script. CI's npm (the one bundled with Node 22) does
not read `allowScripts`, so CI stays green either way.

@zabuton-app/ffmpeg-binaries fetches the ffmpeg and ffprobe executables of a
single architecture at install time (`npm_config_arch || process.arch`), so CI
pins `npm_config_arch` to the target arch to keep the bundled binaries
consistent. The package is
[zabuton-app/ffmpeg-binaries](https://github.com/zabuton-app/ffmpeg-binaries),
installed from the package tarball attached to one of its releases: the
releases mirror upstream FFmpeg builds, and the install checks each download
against a SHA-256 kept in the package. To move to a newer FFmpeg, publish a
release there, change the URL in both `dependencies` and `allowScripts` in
`package.json`, and run `npm install` to update the lockfile. With only one of
the two changed, npm blocks the install script and the binaries are missing.

A package that depends on the system FFmpeg instead (such as a distribution
package built from source) installs with `ZABUTON_FFMPEG_SKIP_DOWNLOAD=1`. The
install script then downloads nothing, and the package's launcher sets
`MEGURI_FFMPEG_DIR` to the directory of the system `ffmpeg` and `ffprobe` (see
[ffmpeg/ffprobe path resolution](media-pipeline.md#ffmpegffprobe-path-resolution)).
The release builds keep bundling FFmpeg. The system build needs:

| Feature                              | Needed for                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FFmpeg 8.1 or later                  | Tiled HEIF photos (what phone cameras write). 7.1 decodes one tile only, with no error; 6.1 and earlier cannot open them. 8.1 and 9.0 were tried; 8.0 was not. |
| libwebp encoder                      | Thumbnails                                                                                                                                                     |
| libx264 encoder                      | Previews of video the player cannot decode. macOS falls back to VideoToolbox; elsewhere they fail without it.                                                  |
| HEVC decoder                         | HEIC photos and HEVC video                                                                                                                                     |
| zscale and tonemap filters (libzimg) | Tone mapping HDR previews; without them an HDR preview skips tone mapping and looks washed out                                                                 |

Previews check for the H.264 encoder and the HDR filters at run time; the rest
is assumed. Fedora's `ffmpeg-free`, for example, has neither libx264 nor an
HEVC decoder. The other options Meguri passes (remuxing, previews, subtitles,
frame export) work with FFmpeg 4.4 and later.

## Docker development

Development can also run in Docker (Wayland assumed):

```bash
docker compose up
```

`HOST_MEDIA_DIR` selects the directory to scan, and `RENDER_GID` / `VIDEO_GID`
set the GPU groups via `.env` (`Dockerfile` / `docker-compose.yml`). The dev
container seeds its initial workspace list from `samples/config.json` via
`scripts/seed-sample-config.mjs`, which also drops the import record from the
library so the next launch imports it; set `MEGURI_SEED_SAMPLE_CONFIG=force` to
reset the settings to the sample state (the metadata in the library stays).
