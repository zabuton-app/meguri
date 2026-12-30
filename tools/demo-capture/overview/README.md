# Overview video

Makes [`docs/assets/overview.mp4`](../../../docs/assets/overview.mp4), the
two-minute tour on the download page, and its poster. The scripts fetch a
sample library, record the built app scene by scene with Playwright, and edit the
recordings into one video. What is staged, and who made the sample media, is in
[docs/overview-video.md](../../../docs/overview-video.md).

## Prerequisites

Linux, with:

- `npm install` and `npm run build` (the scripts launch `out/main/main.js`)
- `npx playwright install chromium`, for the phone
- `xvfb-run`, `ip` (iproute2) and unprivileged user namespaces (no `sudo`)
- Python 3.10 or later with [Pillow](https://python-pillow.org/), `fc-match`
  (fontconfig) and Noto Sans as static fonts, in Medium and Bold (a variable font
  would draw every weight as Regular)
- About 5 GB of free disk space

ffmpeg is the one bundled with the app.

## Usage

From the repository root:

```bash
# 1. Download and cut the sample media (about 1 GB; Wikimedia may make it wait)
node tools/demo-capture/overview/fetch-media.mjs

# 2. Prepare a profile and record every scene (a few minutes)
tools/demo-capture/overview/record-all.sh

# 3. Edit and encode, straight into docs/assets/
python3 tools/demo-capture/overview/render.py
```

The captions are drawn into the video. `render.py` also writes them to
`.work/overview.en.srt`, for places that take a caption file.

Everything in between goes to `tools/demo-capture/overview/.work/`, which Git
ignores. Set `OVERVIEW_WORK` to another directory to keep it elsewhere. Delete the
directory to start over.

To record one scene again, run its script through `isolate.sh`:

```bash
tools/demo-capture/overview/isolate.sh \
  node tools/demo-capture/overview/record-themes.mjs
```

To check the edit without encoding it, draw single frames (seconds into the
video) into `.work/stills/`:

```bash
python3 tools/demo-capture/overview/render.py stills 5 27.5 90
```

## The scripts

| Script                 | What it does                                                                     |
| ---------------------- | -------------------------------------------------------------------------------- |
| `fetch-media.mjs`      | Downloads the sources, cuts the clips, synthesises the audio, fetches the themes |
| `isolate.sh`           | Runs a command away from this machine's network, name, home and display          |
| `record-all.sh`        | Runs the next five in order                                                      |
| `prepare-profile.mjs`  | Scans the library and adds its tags, ratings and favorites                       |
| `record-library.mjs`   | Browsing, tagging, search, playback, scenes, filmstrip                           |
| `record-discovery.mjs` | Discovery and the playlist                                                       |
| `record-devices.mjs`   | The other PC and the phone                                                       |
| `record-themes.mjs`    | Built-in and CSS themes                                                          |
| `session.mjs`          | Shared by the recorders: launching the app, the pointer, the recording           |
| `paths.mjs`            | Where the working files go                                                       |
| `timeline.py`          | The edit: cuts, speeds, camera and captions                                      |
| `drawing.py`           | Draws the windows, the pointer, the phone and the text                           |
| `render.py`            | Encodes the video and writes the poster                                          |

## Your own Meguri is not touched

`isolate.sh` gives the app an empty home and hides your real profile behind an
empty directory. `session.mjs` refuses to launch outside it, and stops before
recording if the app reports any other data directory than the throwaway one.
Remote access is on only while `record-devices.mjs` runs, and listens on the
made-up network of [`fake-network.sh`](../fake-network.sh).

## Before publishing a new recording

- Watch it through. Discovery picks at random.
- Look at the frames of the other PC and the phone one by one: no real address,
  host name, user name or pairing code may be readable.
- Keep the file under 10 MB (`-crf` in `render.py`), the most GitHub takes for
  the README's copy (below). It also stays in the Git history, so replace it only
  when the video has fallen behind the app.
- When the sample media changes, update
  [docs/overview-video.md](../../../docs/overview-video.md) and the credits at the
  end of the video (`CREDITS` in `timeline.py`).

## The README's copy

GitHub does not play an MP4 kept in the repository inside a README, only one
attached to an issue or a pull request. So the README and its translations play
an attached copy of the video:

1. Drag `docs/assets/overview.mp4` into a comment on the issue for the new video,
   and post the comment. Until it is posted, only you can see the file.
2. Put the `https://github.com/user-attachments/assets/…` address it gives in
   place of the old one in `README.md` and `docs/readme/README.*.md`, on a line of
   its own.
3. Open the README on GitHub signed out, and play it.

Do not delete the comment that holds the video in use. The first copy, on
[#995](https://github.com/zabuton-app/meguri/issues/995), is the same edit as the
file in `docs/assets/`, encoded at CRF 31 instead of 30 to fit the limit.
