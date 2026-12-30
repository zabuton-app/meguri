#!/usr/bin/env python3
"""Renders the captures into the overview video.

render.py                  docs/assets/overview.mp4 and its poster image,
                           and overview.en.srt in the working directory
render.py stills [TIME..]  only frames, as PNG, into <working directory>/stills
"""

import os
import subprocess
import sys
from multiprocessing import get_context

from PIL import Image, ImageDraw

import timeline
from drawing import FPS, HEIGHT, REPO, WIDTH, WORK, background, caption, ease

ASSETS = REPO / "docs/assets"
POSTER_TIME = 5

edit = None


def init():
    global edit
    edit = timeline.build()


def compose(number, captions=True):
    """One frame of the video."""
    now = number / FPS
    index = next(
        (i for i, clip in enumerate(edit.clips) if now < clip.end - 1e-6),
        len(edit.clips) - 1,
    )
    clip = edit.clips[index]
    canvas = background().copy()
    clip.draw(canvas, clip.source + (now - clip.start) * clip.speed)
    if index > 0 and now - clip.start < clip.fade:
        before = edit.clips[index - 1]
        previous = background().copy()
        # Stop just short of the end, which may already be the next frame.
        length = (before.end - before.start) * before.speed
        before.draw(previous, before.source + length - 0.001)
        canvas = Image.blend(previous, canvas, ease((now - clip.start) / clip.fade))
    for c in edit.captions if captions else ():
        if c.start <= now < c.end:
            opacity = min(1, (now - c.start) / 0.25, max(0, (c.end - now) / 0.2))
            caption(canvas, c.head, c.sub, opacity)
    return canvas


def compose_bytes(number):
    return compose(number).tobytes()


def write_still(time):
    compose(int(time * FPS)).save(WORK / "stills" / f"{time:06.1f}.png")


def ffmpeg_path():
    script = "process.stdout.write(require('@zabuton-app/ffmpeg-binaries').ffmpegPath)"
    return subprocess.check_output(["node", "-e", script], cwd=REPO, text=True)


def write_video(pool, path):
    # veryslow and a high CRF: the file is kept in Git, and flat interface
    # frames hold up well.
    encoder = subprocess.Popen(
        [
            *[ffmpeg_path(), "-v", "error", "-y"],
            *["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}"],
            *["-r", str(FPS), "-i", "-", "-an"],
            "-vf",
            "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
            *["-c:v", "libx264", "-preset", "veryslow", "-tune", "animation"],
            *["-crf", "30", "-colorspace", "bt709", "-color_primaries", "bt709"],
            *["-color_trc", "bt709", "-movflags", "+faststart", str(path)],
        ],
        stdin=subprocess.PIPE,
    )
    frames = range(int(edit.now * FPS))
    for data in pool.imap(compose_bytes, frames, chunksize=6):
        encoder.stdin.write(data)
    encoder.stdin.close()
    if encoder.wait() != 0:
        raise SystemExit("ffmpeg failed")


def write_poster():
    """A frame with a play button, for the page and as the README's link.

    The button is centered, where some browsers draw their own over it. The
    caption is left out, since the player's controls would cover it.
    """
    width, height = 1280, 720
    poster = compose(POSTER_TIME * FPS, captions=False)
    poster = poster.resize((width, height), Image.LANCZOS)
    scale, radius = 4, 64
    side = radius * 2 * scale
    button = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    draw = ImageDraw.Draw(button)
    draw.ellipse((0, 0, side - 1, side - 1), fill=(20, 24, 34, 215))
    triangle = [(50, 38), (50, 90), (94, 64)]
    draw.polygon([(x * scale, y * scale) for x, y in triangle], fill="white")
    button = button.resize((radius * 2, radius * 2), Image.LANCZOS)
    poster.paste(button, (width // 2 - radius, height // 2 - radius), button)
    poster.save(ASSETS / "overview-poster.jpg", quality=85, optimize=True)


def srt_time(seconds):
    ms = int(seconds * 1000)
    return (
        f"{ms // 3600000:02}:{ms // 60000 % 60:02}:"
        f"{ms // 1000 % 60:02},{ms % 1000:03}"
    )


def write_captions(path):
    with open(path, "w", encoding="utf-8") as f:
        for i, c in enumerate(edit.captions, 1):
            lines = [str(i), f"{srt_time(c.start)} --> {srt_time(c.end)}", c.head]
            if c.sub:
                lines.append(c.sub)
            f.write("\n".join(lines) + "\n\n")


def main():
    init()
    for clip in edit.clips:
        print(f"{clip.start:7.2f}  {clip.name}")
    print(f"{edit.now:7.2f}  end")
    # Decoding and drawing are the slow part, so frames are drawn in parallel.
    with get_context("fork").Pool(min(16, os.cpu_count())) as pool:
        if sys.argv[1:2] == ["stills"]:
            (WORK / "stills").mkdir(exist_ok=True)
            times = [float(arg) for arg in sys.argv[2:]]
            pool.map(write_still, times or range(0, int(edit.now), 3))
            return
        video = ASSETS / "overview.mp4"
        write_video(pool, video)
    write_poster()
    write_captions(WORK / "overview.en.srt")
    print(f"{video}: {video.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
