# demo-capture

Scripts that (re)generate the README demo GIFs and gallery screenshots in
`docs/assets/`. They drive the built app with Playwright, capture frames via
CDP screencast, and encode with the bundled ffmpeg — no system ffmpeg
or extra npm install required.

## Prerequisites

- `npm install` and `npm run build` (the scripts launch `out/main/main.js`)
- Linux only: `xvfb-run` is recommended (see below)

## Usage

```bash
# 1. Fetch a small copyright-free sample library (Lorem Picsum + Blender
#    open movies). Skip this if you want to shoot your own media instead.
node tools/demo-capture/fetch-media.mjs

# 2. Capture (each writes straight into docs/assets/)
node tools/demo-capture/record-demo.mjs      # demo.gif — overview tour
node tools/demo-capture/record-discover.mjs  # discover.gif — Discovery showcase
node tools/demo-capture/record-playlist.mjs  # playlist.gif — playlist player
node tools/demo-capture/record-graph.mjs     # graph.gif, graph-2d.png / graph-3d.png — graph view
node tools/demo-capture/record-folders.mjs   # folders.gif, view-folders.png — folder view
node tools/demo-capture/record-bulk-edit.mjs # bulk-edit.gif, bulk-edit.png — multi-select and bulk edit
node tools/demo-capture/record-pet.mjs       # pet.gif — the pet
node tools/demo-capture/record-filmstrip.mjs # filmstrip.gif, filmstrip.png — filmstrip view
node tools/demo-capture/record-notes.mjs     # notes.gif, note.png — a file note started from the template
node tools/demo-capture/record-search-directives.mjs # search-directives.gif / .png — directive completion
node tools/demo-capture/shoot-store.mjs     # store/microsoft/ screenshots and hero art, six languages
node tools/demo-capture/shoot-gallery.mjs    # theme-*.png / view-list.png
node tools/demo-capture/shoot-history.mjs    # history.png — play-history view
node tools/demo-capture/shoot-home.mjs       # home.png, home-edit.png, home-view-*.png — Home, edit mode and the views of a module
node tools/demo-capture/shoot-peek.mjs       # side-peek.png — side peek
node tools/demo-capture/shoot-audio.mjs      # audio.png — player bar
node tools/demo-capture/shoot-spectrum.mjs   # spectrum*.png — audio spectrum
node tools/demo-capture/shoot-auto-tag.mjs   # auto-tag*.png, tags-cloud.png — auto tagging and the tag cloud
node tools/demo-capture/shoot-css-themes.mjs # css-theme-*.png — the sample CSS themes, dark and light
node tools/demo-capture/shoot-tour.mjs        # tour.png — the first-launch tour
node tools/demo-capture/shoot-scan-exclusions.mjs # scan-exclusions-*.png — scan exclusions
node tools/demo-capture/shoot-photo-details.mjs # photo-details.png — a photo's EXIF in the detail view
node tools/demo-capture/shoot-social-preview.mjs # social-preview.png — the repository's social preview
```

`docs/assets/themes/`, the themes in the READMEs, is not captured here: the
pictures are the ones in
[meguri-themes](https://github.com/zabuton-app/meguri-themes), copied from
`themes/official/<name>/dark.png` or `light.png`.

Remote access runs in a network of its own, with made-up interfaces, so the
captures show no real address, Docker bridge or tailnet name
(`fake-network.sh`; needs unprivileged user namespaces, no `sudo`):

```bash
tools/demo-capture/fake-network.sh xvfb-run -a -s "-screen 0 1920x1200x24" \
  env MEGURI_DEMO_MEDIA=/tmp/Videos node tools/demo-capture/record-remote.mjs
# remote-settings.png, phone-pair.png, phone-list.png, phone-grid.png,
# phone-player.png, phone.gif, remote-phone.png, tablet.png

tools/demo-capture/fake-network.sh xvfb-run -a -s "-screen 0 1920x1200x24" \
  node tools/demo-capture/record-other-pcs.mjs
# other-pcs-pair.png, other-pcs-add.png, other-pcs-browse.png,
# other-pcs-phone.png, other-pcs-tablet.png, other-pcs-offline.png
```

`record-other-pcs.mjs` opens two Meguri windows: one shares two workspaces
(videos and pictures from the sample library), puts a few of their files in a
collection and Watch Later, and shows a code under **Pair another Meguri**;
the other pastes it under **Add a PC** and opens the shared videos. The second
window then turns on remote access on a port of its own (47824) and pairs
Playwright's Chromium as a phone and a tablet, which see the first window's
library through it. It shoots the offline screen last, once the first window
has closed.
`fake-network.sh` also gives the namespace a made-up host name (`studio-pc`),
since the code and the rail show it.

From a Wayland session, start these with `env -u WAYLAND_DISPLAY -u
XDG_SESSION_TYPE`, or Electron opens its windows on the desktop instead of
in Xvfb.

`record-remote.mjs` turns remote access on, pairs a mobile-sized Chromium
(Playwright's; `npx playwright install chromium` once) through the made-up home
network address, and shoots both sides. It rates and favorites a few sample
files first, so the lists show stars and hearts. Tailscale's certificate stays
off: the Tailscale CLI talks to the real tailscaled and would report the real
machine's name.

`record-graph.mjs`, `record-folders.mjs`, `record-bulk-edit.mjs` and
`record-pet.mjs` tag the sample library first (`lib.mjs#seedTags`, by file
name), so the cards carry tag chips and the graph has hubs to draw. The first
three also cut their stills from the same run, at the frame worth keeping.

`shoot-auto-tag.mjs` needs no sample library: it generates a dozen images
under names with codes and brackets in a temporary directory, and shoots
those.
`shoot-scan-exclusions.mjs` builds its own library too, with the clutter
exclusions are for (`@eaDir` thumbnail folders, render caches, a private
folder), under `/tmp/Pictures` so the path in the captures stays plain.
`shoot-photo-details.mjs` copies three of the sample library's photos to
`/tmp/Photos` and writes EXIF into them (a made-up camera and lens), since
the sample's photos carry none.

`record-filmstrip.mjs` sorts the list by name (`lib.mjs#setSort`), because
the default order follows the scan and changes from run to run.
`record-filmstrip.mjs`, `record-search-directives.mjs` and
`record-notes.mjs` seed bookmarks, ratings and the note template through the
app's IPC, as `seedTags` does for tags. They record a 1440×900 window at its
own size rather than at the 800px default, so run them under a screen larger
than that (`-screen 0 1920x1200x24`).

To use your own media instead of the sample library (not for the graph,
folder, bulk-edit, note and photo-details captures, which act on the sample's
folders, file names and tags, nor for the auto-tagging one, which makes its
own):

```bash
MEGURI_DEMO_MEDIA=/path/to/media node tools/demo-capture/record-demo.mjs
```

Note that the media directory path is visible in the app header, so pick a
path you are happy to publish (the sample fetcher's default is
`tools/demo-capture/.media`, which shows your local repo path — pass a neutral
directory like `/tmp/Videos` to `fetch-media.mjs` if you prefer).

The overview video on the download page has its own sample library, recorders and
edit: see [overview/](overview/README.md).

## Linux: run under Xvfb

Tiling window managers resize the app window and fractional display scaling
skews the capture resolution. Running under a virtual framebuffer avoids both:

```bash
MEGURI_FORCE_X11=1 xvfb-run -a -s "-screen 0 1400x1000x24" \
  node tools/demo-capture/record-demo.mjs
```

`MEGURI_FORCE_X11=1` makes the shared launch helper
(`scripts/electron-launch.cjs`) pin Electron to X11; without it, a Wayland
session would bypass Xvfb.

`fetch-media.mjs` also synthesises a few audio tracks (tones and noise,
with a photo embedded as cover art) into `Music/`; `--audio-only` rewrites
just those.

Every script runs under Xvfb. `lib.mjs` launches the app with
`--enable-unsafe-swiftshader`, so the graph view gets software WebGL there,
and the player, the side peek and the spectrum draw there too (all checked
when the captures were retaken for the #579 redesign).

To shoot on a real display instead: on a tiling compositor the window has to
be floated so it keeps the requested 1280×800. On Hyprland, `hypr-float.sh`
waits for the app window, floats it and sizes it — run it in the background
right before the script:

```bash
tools/demo-capture/hypr-float.sh & node tools/demo-capture/shoot-peek.mjs
```

## Notes

- Captures use a throwaway `--user-data-dir`, so your real app settings are
  untouched. The startup update check is switched off there, so no capture
  depends on the network or picks up its toast. Language is forced to English and the theme to the default so
  output is reproducible across machines.
- The scripts locate UI elements by English aria-labels and testids
  (`media-card`, `Discovery`, `Reshuffle`, `Play as playlist`, …). If those
  change in the app, update the scenarios here.
- GIF encoding defaults (800px wide, 8 fps, 128 colors) live in
  `lib.mjs#startRecording` — tweak there if a capture comes out too large.
