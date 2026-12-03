<div align="center">

<img src="./logo/app-512.png" width="160" alt="Meguri logo">

# Meguri

**Redefining what a media manager is supposed to be.**

A local-first media library for your videos, photos, and audio — scan,
browse, search, and play. No cloud, no account.

[![Test](https://github.com/zabuton-app/meguri/actions/workflows/test.yml/badge.svg)](https://github.com/zabuton-app/meguri/actions/workflows/test.yml)
[![Build](https://github.com/zabuton-app/meguri/actions/workflows/build.yml/badge.svg)](https://github.com/zabuton-app/meguri/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/zabuton-app/meguri?include_prereleases)](https://github.com/zabuton-app/meguri/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-8a9a7b)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/amgsk)

</div>

Meguri is a personal desktop app for browsing, searching, and playing local
videos, images, and audio with thumbnails. It recursively scans any folder you
point it at, generates thumbnails, tags, and metadata, and lets you browse the
collection in a native window.

The name **Meguri** comes from the Japanese word _巡り_ — "going around,
coming back around" — with the sentiment of wandering back through your
memories and rediscovering them.

Built with **Electron + Node/TypeScript + React**. Chromium is bundled, so video
playback and rendering are largely insulated from the host environment. The only
native dependency is SQLite (better-sqlite3); ffmpeg/ffprobe ship as static
binaries, so no system-side ffmpeg is required.

![Meguri demo — browsing, search, playback, and Discovery](./docs/assets/demo.gif)

## Philosophy

Meguri exists to redefine what a media manager is supposed to be. The
category has settled into a set of assumptions — an account to sign up for, a
cloud your files are uploaded to, a subscription to keep paying, a catalog
that quietly reports what you watch. Meguri starts from the opposite premise: your library lives on
your disk, it stays there, and the tool that browses it owes you nothing but a
good time. Everything works offline, nothing phones home, the whole thing is
[free forever](#free-forever), and the source is yours to read. What is left
once those assumptions are gone is the part that actually matters — finding,
rediscovering, and enjoying what you already have.

## 🔭 Discovery — find something new

**Stumble upon what you forgot you had.** The bigger a library grows, the more
of it sinks out of sight. Discovery deals you a random hand from your library
and shows each pick full-screen — the video front and center over a blurred
backdrop, with a rail of scene previews to jump from — so every visit surfaces
something worth rediscovering. Play or pause the clip in Discovery, or click a
scene thumbnail to jump to that moment while keeping the current view and
playback state. **Open** takes you to the file details.

![Discovery demo — immersive random picks with a scene-preview rail and reshuffle](./docs/assets/discover.gif)

## 📺 Playlist — press play and let it run

**Any list can play itself.** A collection, Watch Later, a workspace listing or
a search result — hit play and a full-screen player takes the list exactly as it
is on screen and runs it hands-off: videos play to the end, images hold for a
few seconds with a slow pan and zoom, and the player moves on by itself. Shuffle
and repeat are one click away, collections can be dragged into the order you
want, and pressing `I` steps out to the current file's detail view —
coming back resumes right where it left off. It works the other way round
too: any file's detail view can start the playlist from that file, and
whatever is playing there carries straight on. Browsing by folder, it plays the
whole folder — every subfolder included, by name unless you chose a sort — so a
music folder of albums plays through album by album.

![Playlist demo — a full-screen player running a list hands-off, with shuffle and auto-advance](./docs/assets/playlist.gif)

## 📱 Remote access — your library on your phone

**Browse from the couch, or from anywhere.** Turn on remote access, scan a QR
code with your phone, and the workspaces you share open in your phone's
browser: the same theme as the desktop, a list or a grid, a touch player that
previews frames as you seek, and a swipe to the next file. It is off by
default, it only listens on your private network and Tailscale, and nothing
goes anywhere but the devices you pair.

<p align="center">
  <img src="./docs/assets/phone.gif" alt="Remote access on a phone — opening a video, seeking with a frame preview, and swiping to the next file" width="260">
  &nbsp;&nbsp;
  <img src="./docs/assets/remote-phone.png" alt="The phone app — the library as a list, a video with its player and scenes, and the library as a grid" width="540">
</p>

**What you need**

- A phone on the **same Wi-Fi** as the computer, or
- **[Tailscale](https://tailscale.com/download)** on both the computer and the
  phone, signed in to the same tailnet, to use it away from home. Enabling
  [HTTPS certificates](https://tailscale.com/kb/1153/enabling-https) for the
  tailnet lets Meguri use Tailscale's certificate, so the phone shows no
  warning (optional; it publishes the names of your computer and tailnet in
  public certificate logs).

**How to connect**

1. Open **Settings → Remote access** and turn it on. Windows may ask whether
   to let Meguri through the firewall.
2. Check the workspaces the phone may see, or share all of them.
3. Under **Connect a phone**, pick the address (Tailscale, or your home
   network), choose **Show QR code**, and scan it with the phone. Name the
   device, and the library opens. The phone warns about the certificate once
   unless you use Tailscale's.
4. Later, **Open on a paired phone** shows the app's address as a QR code.
   On Android, Chrome can install it to the home screen.

![Settings → Remote access — the networks it listens on, the address cards and the QR code, shared workspaces, and the paired phone](./docs/assets/remote-settings.png)

A tablet gets a wider layout with a workspace rail. The
[guide](https://zabuton-app.github.io/meguri/guide.html#remote) has the
details, and [Privacy](#privacy) says exactly what a paired device receives.

### Browse another PC's libraries

Remote access also lets Meguri on one PC open the shared workspaces of Meguri on
another. Each paired PC becomes a group in the workspace rail, with the
workspaces it shares and its own **All**. Search, the grid, the timeline, the
graph and the player work as on your own library, but files are read-only:
you can play them and **Download** one to this PC, not change them.

1. On the PC that holds the library, turn on **Settings → Remote access**,
   share the workspaces, and choose **Pair another Meguri** to get a code.
2. On the other PC, open **Settings → Remote access**, turn on **Connect to
   other PCs**, choose **Add a PC** and paste the code. It is valid for five minutes
   and works once.

Meguri connects only to the PCs you paired, and remembers each one's
certificate, so a different machine answering at the same address is refused.

## Download

Windows users can install Meguri from the
[Microsoft Store](https://apps.microsoft.com/detail/9NRSM11RRH8Z).

[![Get it from Microsoft](https://get.microsoft.com/images/en-us%20dark.svg)](https://apps.microsoft.com/detail/9NRSM11RRH8Z)

Prebuilt packages for all platforms are also available on
[GitHub Releases](https://github.com/zabuton-app/meguri/releases).

| Platform | Packages                                      |
| -------- | --------------------------------------------- |
| Linux    | AppImage / deb (glibc 2.28 or later)          |
| Windows  | Microsoft Store / Installer (NSIS) / portable |
| macOS    | dmg / zip (Apple silicon, macOS 13 or later)  |

### macOS: first launch

Meguri is not yet notarized by Apple (that requires a paid developer account;
proper code signing and notarization are planned), so the first launch is
blocked with an "Apple could not verify…" dialog. To allow it:

1. Open the app once and dismiss the dialog.
2. Open **System Settings → Privacy & Security**, scroll down, and click
   **Open Anyway** next to the Meguri entry.

Alternatively, clear the quarantine flag from the terminal:

```bash
xattr -d com.apple.quarantine /Applications/Meguri.app
```

If macOS instead says the app **"is damaged and can't be opened"**, you are
running a build from v0.1.0 or earlier that shipped with a broken code
signature — download the latest release, which is ad-hoc signed and only
needs the one-time approval above.

### Arch Linux (AUR)

[meguri-bin](https://aur.archlinux.org/packages/meguri-bin) is the package
maintained by this project. It installs the prebuilt release binaries, so it
is the recommended way to install Meguri on Arch. Install it with your favorite
AUR helper:

```bash
yay -S meguri-bin
# or: paru -S meguri-bin
```

Or build it manually:

```bash
git clone https://aur.archlinux.org/meguri-bin.git
cd meguri-bin
makepkg -si
```

A third-party [meguri](https://aur.archlinux.org/packages/meguri) package, which
builds from source against the distribution's Electron, is also available:

```bash
yay -S meguri
```

That one is maintained by a community packager, not by this project: it is
unofficial, its build is not verified here, and it may lag behind the latest
release. Check its version before installing if you want the newest features.

Or run from source — see [Setup and Launch](#setup-and-launch).

## Features

- 🗂️ **Workspaces** — manage multiple media directories with a Slack-style
  sidebar to add, switch, and remove them; each root gets its own database and
  thumbnails
- ⚡ **Fast, incremental scanning** — recursive walks with mtime/size checks
  and move/rename tracking via content hashes
- 🚫 **Scan exclusions** — keep folders and files out of the library, by
  folder in one workspace or by name, text, or regular expression in every
  workspace, with the files a pattern would hide listed before you add it
  ([guide](https://zabuton-app.github.io/meguri/guide/scan-exclusions))
- 🖼️ **Automatic thumbnails** — WebP thumbnails for both images and videos,
  generated by the bundled ffmpeg; hovering a video thumbnail scrubs through
  its scenes like a seek bar (toggleable in Settings)
- 🎵 **Audio** — music and other audio files are scanned alongside video and
  images, with embedded cover art as their thumbnails; a click plays them in a
  bottom player bar that keeps going while you browse, the detail view holds
  their tags, rating, and history like any other file, and a live spectrum
  plays over the cover art while a track plays — twelve patterns from bars
  and an LED meter to particles and ripples, chosen in Settings or stepped
  through with V
- 🎬 **Smooth playback** — Range-enabled streaming from a local HTTP server;
  non-faststart containers are remuxed to fragmented MP4 on the fly (time seek
  via `?t`), and unplayable codecs are handed off to the OS default player
- 🔍 **Powerful search** — filter and sort by full text (FTS5), tags, kind,
  rating, and captured, created, added, and played date ranges, with
  conditions shown as removable badges
- 🏷️ **Tags, ratings & history** — manual tags with autocomplete, shared
  across workspaces by name (letter case and stray spacing aside, one tag is
  one tag), ★ ratings, and playback history that survive file moves and
  renames, plus a day-grouped history timeline across all workspaces
- 🤖 **Auto tagging** — tag files from their names and folders: regex rules,
  keywords, and folder rules, with suggestions of words no rule covers yet;
  applied to new and changed files on every scan, or to the whole library at
  once
- 🗃️ **Tags screen** — rename, merge, and delete tags (across every
  workspace from the All view or a collection), as a list or as a cloud sized
  by how many files carry each tag
- 📅 **Timeline view** — the library in date order, a section per day, with a
  rail of every month and day down the side to drag straight to any of them.
- 🕸️ **Graph view** — see the library as a network of files and their tags,
  in 2D or 3D, with nodes you can drag, search, and size by how often they
  were played
- 🟩 **Contribution graph** — a panel over any view showing a year of days
  as a heatmap, shaded by how many files you played, captured, created, or
  added on each; click a day or drag across several to narrow the list to them
- 📁 **Folder view** — browse the grid or the list by folder instead of as
  one flat library, with a breadcrumb, a subfolder menu, and folder cards
  that preview what is inside
- ☑️ **Multi-select & bulk edit** — select files across the list and tag,
  rate, favorite, or queue them for later in one go
- 🔭 **Discovery** — an immersive shuffle mode that resurfaces random picks
  from your library full-screen with a scene-preview rail
  ([see above](#-discovery--find-something-new))
- 📺 **Playlist playback** — play any list hands-off in a full-screen player,
  with shuffle, repeat, manual ordering, and timed images
  ([see above](#-playlist--press-play-and-let-it-run))
- ⚙️ **Run commands** — convert clips for editing software (audio to PCM,
  DNxHR HQ, ProRes 422) with the bundled ffmpeg, or run your own programs
  from `commands.json`, from the file menu or the selection bar; the result
  is a new file next to the original or in a folder you choose
- ↗️ **Drag to other apps** — drag files (or the whole selection) from the
  grid or the list into other desktop apps
- 📋 **Copy to clipboard** — copy any image to the clipboard from the detail
  view, ready to paste elsewhere
- 📑 **Side peek** — open any file's detail as a resizable sheet docked beside
  the library instead of a modal, keeping the grid, search, and player bar in
  use while you watch, tag, and rate; Meguri remembers which you prefer
- 🧭 **Guided tour** — on first launch the pet walks you through the main
  screen; replay it any time from Settings
- 🐾 **A pet** — a pixel-art zabuton that wanders along the bottom of the
  window: drop a file on it to queue it in Watch Later, double-click it for
  Discovery, or put it away from its menu
- 🎨 **Themes** — base16-based multi-theme switching (gruvbox / solarized /
  monokai / nord / catppuccin, etc.)
- 🖌️ **Custom CSS** — layer your own `custom.css` over the theme to recolor or
  restyle the UI, or keep several stylesheets as CSS themes and pick one next
  to the built-in themes; saved changes apply instantly
- 🔎 **Content zoom** — Ctrl + wheel (and Ctrl +/-/0)
- 📱 **Remote access** — optionally let a paired phone browse, search, and play
  (or download) your shared workspaces over your local network or Tailscale; off by default
  ([see above](#-remote-access--your-library-on-your-phone))
- 🖥️ **Other PCs** — optionally browse, play, and download the shared
  workspaces of Meguri on another PC you paired, read-only; off by default
  ([see above](#browse-another-pcs-libraries))
- 🔒 **Privacy-first** — no telemetry, no analytics, and your data goes nowhere
  but the devices you pair; the only external request is an optional update
  check ([see below](#privacy))

## Screenshots

The detail view docked beside the library as a side peek:

![Side peek](./docs/assets/side-peek.png)

A track playing in the bottom player bar while browsing:

![Audio player bar](./docs/assets/audio.png)

A live spectrum on the detail view while a track plays, in one of twelve
patterns:

![Audio spectrum](./docs/assets/spectrum.png)

![The twelve spectrum patterns](./docs/assets/spectrum-patterns.png)

Grid and list layouts for browsing:

![List view](./docs/assets/view-list.png)

The same library shown by folder, stepping in and out of folders:

![Folder view demo — the grid shown by folder, opening a folder and jumping to another from the breadcrumb](./docs/assets/folders.gif)

The phone app on a tablet, with the workspace rail:

![The phone app on a tablet — the library as a grid beside the workspace rail](./docs/assets/tablet.png)

The graph view: files and their tags as a network, in 2D or 3D:

![Graph view demo — picking a tag from the search to light up its files, then orbiting the same graph in 3D](./docs/assets/graph.gif)

Auto tagging from file names: a regex rule taking the code at the start of
each name, with the files it would tag:

![Auto tagging — the code-prefix rule and the files it would tag](./docs/assets/auto-tag.png)

Keywords add tags to every file whose name holds one of their terms, and the
suggestions list the words no condition covers yet:

![Auto tagging — a keyword and the files it finds](./docs/assets/auto-tag-keywords.png)

![Auto tagging — suggested words from the file names](./docs/assets/auto-tag-suggest.png)

The Tags screen as a cloud, each tag sized by how many files carry it:

![Tag cloud](./docs/assets/tags-cloud.png)

Selecting several files and rating, favoriting, and tagging them at once:

![Bulk edit demo — four files selected, then rated, favorited and tagged from the selection bar](./docs/assets/bulk-edit.gif)

The pet being picked up, fed a file for Watch Later, and asked to bring
something back:

![Pet demo — the pixel-art zabuton dragged and dropped, fed a file, and bringing one back](./docs/assets/pet.gif)

Every corner of the UI follows your base16 theme:

| gruvbox dark                                          | nord dark                                       | solarized light                                             |
| ----------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------- |
| ![gruvbox dark](./docs/assets/theme-gruvbox-dark.png) | ![nord dark](./docs/assets/theme-nord-dark.png) | ![solarized light](./docs/assets/theme-solarized-light.png) |

## Requirements

- Node.js 22.22+ / npm
- Build time only: a C/C++ toolchain (for the native build of better-sqlite3)

No runtime system dependencies are required (Chromium, ffmpeg, and SQLite are
bundled).

## Setup and Launch

### Install dependencies

```bash
npm install
```

`postinstall` rebuilds better-sqlite3 for Electron.

### Development mode

```bash
npm run dev
```

Directories can be added from within the app (the "+" in the left sidebar). If
you launch without any directory added, a screen prompting you to add one is
shown. To provide an initial directory at startup, specify it via an environment
variable (once added, it is persisted to settings thereafter).

```bash
MEGURI_ROOT=/path/to/media npm run dev
```

#### Trying changes without touching your own library

Development mode uses the same data directory as the installed app (see
[Where Data Is Stored](#where-data-is-stored)), so a branch that changes the
database writes to your real library, tags, notes and settings. To try such a
branch safely, give Electron a throwaway profile with `--user-data-dir`:

```bash
npm run dev -- -- --user-data-dir=/tmp/meguri-dev
```

The first `--` passes the rest to `electron-vite`, and the second passes
`--user-data-dir` on to Electron. The app starts with an empty library and no
workspaces; add a folder to try it on. Delete the directory to start over.

### Docker development mode

```bash
docker compose up --build dev
```

The Docker dev container seeds its initial workspace list from
`samples/config.json` into the persisted app data volume on first run. To reset a
local Docker workspace back to the sample state, remove the Docker volume or run
the seed step with `MEGURI_SEED_SAMPLE_CONFIG=force`.

To try the subtitle features, generate sample videos with embedded subtitle
tracks into `samples/subtitles/` (with the bundled ffmpeg; Git ignores the
videos):

```bash
node scripts/dev/make-subtitle-samples.mjs [output-dir]
```

The seeded workspaces do not include that folder: in the container, add
`/media/library/subtitles` as a workspace, or open it with
`MEGURI_ROOT=samples/subtitles npm run dev`.

### Build / distribution packages

```bash
npm run build      # build main / preload / renderer
npm run dist       # this platform's packages (electron-builder; see Download)
```

### Type checking

```bash
npm run typecheck
```

### Testing

Unit tests (Vitest: main/core + renderer):

```bash
npm test
```

E2E tests (Playwright + Electron). Builds the app first, then launches the
packaged main process against fixture media in `e2e/fixtures/media/`. Run them
under virtual framebuffers (Linux, needs `Xvfb`; each Playwright worker gets its
own display) so no windows appear on your desktop; CI runs the same script:

```bash
npm run test:e2e:headless
```

To watch the app while debugging, run on the current display instead:

```bash
npm run test:e2e
```

The tests launch the Electron app, not Playwright's browsers, so CI installs no
Playwright browsers. On a fresh Ubuntu/Debian machine that lacks the libraries
Electron needs, `npm run test:e2e:install` pulls them in.

## Basic Usage

| Action     | How                                                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------- |
| Scan       | Runs automatically at startup. Re-scan via the header "Scan" (incremental, move tracking)                            |
| Exclude    | Right-click a folder in the folder view to exclude it, or add patterns in Settings → Scan                            |
| Play       | Click a thumbnail → play in the detail view (audio plays in the bottom bar). When unsupported, use "Open externally" |
| Tag / Rate | Assign in the detail view (tags have autocomplete). Click a tag in the grid to search                                |
| Note       | Write a Markdown note in the detail view (source URL, licence, where it was used). It saves as you type              |
| Find notes | Search `note:pexels` for files whose note contains the text, or `has:note` for files that have a note                |
| Search     | Filter and sort by full text, kind, and rating in the top bar (conditions shown as badges, individually removable)   |
| Theme      | Switch from Theme at the top-right of the header                                                                     |
| Zoom       | Ctrl + wheel, Ctrl +/-, Ctrl + 0 to reset. Over an image or a video in the detail view, Ctrl + wheel zooms it        |

To drag a file to another app, hover over it in grid or list view and drag
the arrow beside its selection checkbox. Drag from a selected file's arrow
to carry the whole selection.

Clips whose video the built-in player cannot decode, such as ProRes, MPEG-4
Part 2, Motion JPEG, WMV or MPEG-2, play in Meguri through a local H.264 preview
at up to 1920 × 1080. H.264, HEVC, VP8, VP9 and AV1 play as they are. For
clips tagged as PQ or HLG HDR, the preview uses the available FFmpeg color
filters to fit the highlights and colors into SDR. SDR clips use the regular
preview. Dragging a clip into an editor or opening it externally uses the
original file. HEVC plays only where the system has a decoder for it; on Linux
the player says the picture could not be decoded, and **Open in external
player** plays the clip.

The built-in player converts audio it cannot decode, such as Dolby Digital
(AC-3), Dolby Digital Plus (E-AC-3), DTS, TrueHD, ALAC or MP2, to AAC. This
includes MP4, M4V, and MOV clips with such a default audio track, as well as
repackaged containers such as MKV. The conversion copies the original picture
stream when the player can decode it and preserves the surround channel count.
The original file stays untouched.

For previewed clips and MKV, AVI, WMV, FLV, or TS clips with multiple audio
tracks, open **Audio and subtitles** beside the volume control in the full
player and choose under **Audio track**.
**Default** uses the usual playback selection when you open a clip. Switching
tracks keeps the playhead and play or pause state.

### Download origin on macOS

Open a file’s details and look for **Where from**. When macOS has a download
record, Meguri shows the website and lets you expand **Recorded URLs** to copy
or open the recorded download link or referrer. These links can expire. If the
browser or filesystem did not preserve the record, the section is hidden.
Meguri reads this metadata when you open the details and keeps it out of the
catalogue. A link opens in your browser only when you choose **Open**.

### Embedded subtitles

Open **Audio and subtitles** in the clip player or fullscreen and choose an
embedded text track under **Subtitle track**, or turn captions off. The button
is underlined while subtitles are on. Meguri remembers the choice per clip.
When the audio language is known, **Match audio language** chooses the
corresponding subtitle and shows which one it picks for the current audio.
Meguri loads text near the playhead as you watch or seek; a mark on the button
shows loading or a track that could not be loaded.

Supported tracks include SRT, ASS/SSA as plain text, WebVTT, and MP4 timed text.

## Custom CSS

Meguri's look can be changed with plain CSS in two ways, and both can be used
together:

- **CSS themes** — whole stylesheets kept in a themes folder and picked from
  the **Theme** list, next to the built-in themes
- **`custom.css`** — one stylesheet always layered on top of whichever theme
  is active, for small tweaks

Every save applies right away, with no restart.

### Applying a CSS theme

1. Open **Settings → General → CSS theme** and press **Open themes folder**.
   This opens `<userData>/themes/`.
2. Put the theme's `.css` file there (the extension in lower case). It appears
   in the **Theme** list right away, under the name from the `@name` line at
   the top of the file (or the file name if there is none).
3. Pick it in the **Theme** list.

To try one, download a sample theme from [`docs/themes/`](docs/themes/):

| File                                               | Look                  |
| -------------------------------------------------- | --------------------- |
| [cyberpunk.css](docs/themes/cyberpunk.css)         | Neon on black         |
| [oled.css](docs/themes/oled.css)                   | True black            |
| [matrix.css](docs/themes/matrix.css)               | Green terminal rain   |
| [sky.css](docs/themes/sky.css)                     | Sky, clouds and trees |
| [high-contrast.css](docs/themes/high-contrast.css) | 7:1 text, bold lines  |

Each has a dark and a light variant, picked by the app's light / dark switch.
The sample themes Cyberpunk (dark) and Sky (light); see
[the sample themes](docs/theming.md#sample-themes) for every one in both
variants:

![Cyberpunk sample theme, dark](./docs/assets/css-theme-cyberpunk-dark.png)

![Sky sample theme, light](./docs/assets/css-theme-sky-light.png)

### Applying custom.css

1. Open **Settings → General → Custom CSS** and turn the switch on.
2. Press **Open file**. Meguri creates `<userData>/custom.css` from a
   commented template (an existing file is never overwritten) and opens it in
   your default app.
3. Edit and save the file. `custom.css` applies on top of the active theme,
   including a CSS theme. Pasting a sample theme into it works too.

Theme colors are the `--c-*` CSS variables. The themes declare them on
`html[data-theme="<id>"]`, so a plain `:root` rule loses to them; target
`html[data-theme]` instead, or `html[data-appearance="dark"]` /
`html[data-appearance="light"]` for one appearance:

```css
/* Every theme */
html[data-theme] {
  --c-primary: #e06c75;
}

/* Dark themes only */
html[data-appearance="dark"] {
  --c-bg: #101014;
}
```

Parts of the UI carry a `data-slot` attribute, such as `workspace-rail` for
the side rail. See [Theming Meguri with CSS](docs/theming.md) for every
variable and slot, what is safe to rely on across updates, and contrast
guidance.

### Safety and recovery

External resources (`@import` or `url()` pointing at the network) are blocked by
the app's Content Security Policy, so a stylesheet cannot make Meguri go
online. If a stylesheet makes the UI unusable, delete or rename `custom.css`
(or the theme file in `<userData>/themes/`) and the app returns to normal.

## Where Data Is Stored

Scan root paths are hashed for identification and managed centrally under
Electron's userData.

```text
<userData>/                 # e.g. ~/.config/Meguri
├─ library.sqlite           # settings, workspaces and shared metadata (WAL)
├─ config.json              # older versions' settings, imported once
├─ library-backups/         # daily copies of library.sqlite (the 5 newest)
├─ custom.css               # optional user stylesheet (see "Custom CSS")
├─ themes/                  # optional CSS theme files (see "Custom CSS")
└─ roots/<hash of root>/
   ├─ db.sqlite             # the file index (WAL)
   └─ thumbs/               # generated thumbnails (webp)
```

Removing a workspace deletes its `roots/<hash>/` directory. The library keeps
the metadata of its files, which comes back when the same files are added
again.

> [!WARNING]
> Data stored here (tags, ratings, playback history, and other metadata) may
> be lost when Meguri's internal data structures change between versions.
>
> Your media files themselves are never changed: Meguri only **reads** the
> directories you register, and all of its own data stays under `userData`
> above. The one time it writes a file is when you run a command on a file
> (such as converting a clip for editing software): the result is a new file
> next to the original or in the folder the command names, the original is
> left as it was, and an existing file is never overwritten. A command you
> add yourself runs the program you name in it, which can do whatever that
> program does.

## Free, forever

Meguri is **free software and always will be**. There is no paid tier, no
subscription, no in-app purchase, no license key, and no ads — and none will
ever be added. Every feature, present and future, is available to everyone
under the [MIT License](./LICENSE).

The Buy Me a Coffee link above is purely optional. Supporting the project
unlocks nothing and changes nothing about the app; it just helps keep it going.

## Privacy

Meguri is **privacy-first**: everything stays on your machine unless you pair
a device of your own.

- **No telemetry, no analytics.** Meguri contains no usage-tracking mechanism
  such as Google Analytics, crash reporting services, or any other
  third-party measurement SDK.
- **Your data is never sent to the Meguri project or any third party.** The
  app never sends file names, paths, tags, search queries, playback history,
  or anything else about your library to any external server. Your files are
  streamed to the app window by a local HTTP media server bound to `127.0.0.1`.
- **One external request: the update check.** To tell you about new
  versions, Meguri asks GitHub's API for the latest release
  (`api.github.com/repos/zabuton-app/meguri/releases/latest`). The request
  carries nothing but the app name and version in its `User-Agent`, though
  GitHub sees your IP address, as with any request. It runs shortly after
  startup and then while the app keeps running, every six hours (hourly
  while GitHub cannot be reached), and when you click **Check now** in the settings or **Check for
  Updates…** in the tray menu. To turn the automatic check off, open
  **Settings → App → Updates** and turn off **Check automatically**.
- **Crash reports stay local.** When Meguri crashes or does not exit
  normally, the next launch offers a plain-text report you can read, copy and,
  if you want, paste into a GitHub issue. Nothing is sent automatically, and
  the crash dumps are never part of the report: it only summarizes them
  (where the crash happened and the names and versions of the loaded
  libraries), without their memory contents.
- **Remote access is opt-in.** Meguri can accept connections from your own
  phone, and does so only after you turn on **Settings → Remote access**. It
  is off by default and turning it off stops it at once. While on, it listens
  only on private addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`
  and `fc00::/7`) and Tailscale addresses (`100.64.0.0/10`,
  `fd7a:115c:a1e0::/48`) of real network interfaces, on port 47823 unless you
  change it, never on a public address, a link-local one or a virtual network
  such as Docker's. A phone pairs by scanning a QR code (valid for five
  minutes, single use). It then sees everything about the files in the
  workspaces you chose to share, including notes, play history, tags,
  ratings, and photo locations (EXIF), and nothing else: no absolute paths,
  no settings, nothing from other workspaces. It cannot change anything.
  Connections are HTTPS with a certificate Meguri made itself, so the phone
  warns once; if your phone's warning shows a fingerprint, compare it with the one in
  the settings. The settings list each device with when it last connected,
  and you can revoke it. Nothing goes through a server of ours.
- **Connecting to other PCs is opt-in too.** The switch **Settings → Remote
  access → Connect to other PCs** is off by default, and while it is off Meguri
  contacts no PC. Once on, it connects only to the PCs you paired by pasting
  their code, and nowhere else. Pairing sends that PC the one-time secret from
  the code and this PC's name, and receives a token in return; after that
  every request carries the token. What you search for and open in a PC's
  workspace is sent to that PC, and what it shares comes back (see above for
  what that includes), read-only; files you download are saved where you
  choose. Meguri keeps, per PC, its name, addresses, port, certificate
  fingerprint, list of shared workspaces and the token. The token is
  encrypted with the operating system's keychain where one is available;
  where it is not (for example Linux without a keyring), it is stored as
  plain text in Meguri's settings, and Settings says so. Nothing goes through
  a server of ours.
- **Works offline.** All features work without an internet connection. The
  network is used in three cases only: the optional update check, remote
  access once you turn it on, and connecting to other PCs once you turn that
  on.

New features are held to the same standard. The criteria a feature that
needs the network has to meet are in
[CONTRIBUTING.md](CONTRIBUTING.md#network-access).

## Architecture

```text
Meguri/
├─ electron/                # main process (Node/TypeScript)
│  ├─ main.ts               # entry point: calls startApp() with Meguri's identity
│  ├─ app.ts                # startup, windows, tray
│  ├─ scanManager.ts        # scan orchestration (start / abort, renderer events)
│  ├─ ipc/                  # IPC handlers, one module per domain
│  ├─ preload.ts            # contextBridge (window.api)
│  └─ core/                 # backend
│     ├─ db.ts              # better-sqlite3 + FTS5
│     ├─ scan.ts            # walk / content_hash / incremental & move tracking
│     ├─ media.ts           # ffprobe metadata + ffmpeg thumbnails
│     ├─ queries.ts         # cross-cutting search, file operations
│     ├─ tags.ts workspaces.ts
│     ├─ jobs.ts            # scan pipeline
│     └─ server.ts          # local HTTP media server (Range)
├─ src/                     # renderer (React + TypeScript)
│  ├─ main.tsx              # entry point: calls renderApp()
│  ├─ renderApp.tsx         # startup: providers, router
│  ├─ ipc/                  # typed client for window.api
│  ├─ components/  routes/  themes/  hooks/
├─ electron.vite.config.ts  # unified build of main/preload/renderer
├─ electron.vite.shared.ts  # the build settings it uses
└─ index.html
```

The main process (Node) handles the DB, scanning, media indexing, and playback
support, while the renderer (React) talks IPC over `window.api` via `preload`.
Videos, images, and thumbnails are served from a local HTTP server inside the
main process.

## Contributors

**Meguri is actively looking for contributors — all contributions are
welcome!** 🎉

You don't need to write code to help. Ideas, feature requests, bug reports,
UI/UX feedback, translations, and documentation improvements are all just as
appreciated — if Meguri could do something better for your library, please
tell us about it: share ideas and feedback in
[Discussions](https://github.com/zabuton-app/meguri/discussions), and report
bugs as [issues](https://github.com/zabuton-app/meguri/issues).

## Contributing

Issues and pull requests are welcome. Before opening a larger change, please
start a conversation — an idea in
[Discussions](https://github.com/zabuton-app/meguri/discussions/categories/ideas)
or an issue — so the scope and direction can be agreed first. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the full workflow.

For development:

```bash
npm install
npm run dev
```

Before submitting a pull request, run:

```bash
npm run typecheck
npm test
npm run test:e2e:headless
npm run lint
npm run format:check
```

Keep changes focused, avoid unrelated refactors, and include tests when a change
touches core behavior, persistence, media scanning, or user-facing workflows.

A few conventions to follow:

- **Write commit messages in English**, using the format
  `#<issue> <type>: <summary>` when the change is tied to an issue, or
  `<type>: <summary>` otherwise (types in use: `feat`, `fix`, `docs`, `chore`,
  `ci`, `build`).
- **Branch names** follow `feat/#<issue>-<short-description>`
  (e.g. `feat/#9-hover-preview`), branched from `main`.
- **Keep all locales in sync**: when adding or changing UI strings, update every
  locale in [src/i18n/locales/](src/i18n/locales/) (ja / en / es / fr / ko /
  zh-CN). `ja.ts` is the source of truth for translation keys. Write `{app}`
  for the app's name instead of "Meguri"; it is filled in at run time.
- **Read the developer docs first**: [docs/README.md](docs/README.md) is the
  index of the architecture reference — worth a look before touching scanning,
  the database, IPC, or the media server.

## Disclaimer

Meguri is a personal-scale project provided **as is**, without warranty of any
kind. Use it at your own risk.

- **No liability for data loss.** Although Meguri is designed to leave your
  original media files untouched and only manages its own metadata and
  thumbnails under `userData`, the authors accept no responsibility for any loss,
  corruption, or deletion of files or data that may occur while using it. Keep
  your own backups of anything important.
- **Operations are your responsibility.** Actions taken through the app — such as
  opening files in external applications, removing items from the index, or
  pointing it at a directory — are performed at your discretion and risk.
- **No guarantee of correctness or availability.** Scan results, metadata,
  thumbnails, and search output may be inaccurate or incomplete, and the app may
  stop working after OS or dependency updates.

See the [License](#license) section for the full legal terms.

## License

MIT

The app bundles OpenCV.js for the image comparison. Its license and those of
the libraries built into it are in
[THIRD_PARTY_NOTICES.txt](./THIRD_PARTY_NOTICES.txt), which also ships in the
app's resources folder.
