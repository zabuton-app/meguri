"""Reading the captures, and drawing one frame of the overview video."""

import bisect
import json
import os
import subprocess
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
WORK = Path(os.environ.get("OVERVIEW_WORK") or HERE / ".work").resolve()
CAPTURES = WORK / "captures"

FPS = 30
WIDTH, HEIGHT = 1920, 1080
CAPTION_HEIGHT = 140
INK = (28, 38, 58)
MUTED = (92, 102, 122)
ACCENT = (176, 58, 38)
WHITE = (255, 255, 255)


# --- captures ---------------------------------------------------------------


@lru_cache(None)
def log(name):
    """log.json of a capture, as written by session.mjs#record."""
    return json.loads((CAPTURES / name / "log.json").read_text())


@lru_cache(None)
def frame_times(name):
    return [time for time, _ in log(name)["frames"]]


@lru_cache(None)
def pointer_times(name):
    return [sample[0] for sample in log(name)["pointer"]]


@lru_cache(None)
def presses(name):
    return [time for time, _, _, pressed in log(name)["pointer"] if pressed]


def start(name):
    return frame_times(name)[0]


def end(name):
    return log(name)["end"]


def mark(name, label, index=0, detail=None):
    """Time of the index-th mark with this label (and detail, if given)."""
    times = [
        time
        for time, mark_label, mark_detail in log(name)["marks"]
        if mark_label == label and detail in (None, mark_detail)
    ]
    return times[index]


@lru_cache(6)
def _load(name, index):
    file = log(name)["frames"][index][1]
    return Image.open(CAPTURES / name / file).convert("RGB")


def frame_at(name, time):
    return _load(name, max(0, bisect.bisect_right(frame_times(name), time) - 1))


def pointer_at(name, time):
    samples = log(name)["pointer"]
    i = max(0, bisect.bisect_right(pointer_times(name), time) - 1)
    t0, x0, y0, _ = samples[i]
    t1, x1, y1, _ = samples[min(i + 1, len(samples) - 1)]
    # Samples further apart than this are a pause, not a movement.
    k = (time - t0) / (t1 - t0) if 0 < t1 - t0 <= 0.2 else 0
    return x0 + (x1 - x0) * k, y0 + (y1 - y0) * k


# --- shapes and text --------------------------------------------------------


@lru_cache(None)
def font(weight, size):
    pattern = f"Noto Sans:style={weight}"
    match = subprocess.run(
        ["fc-match", "-f", "%{family}|%{style}|%{file}", pattern],
        capture_output=True,
        check=True,
        text=True,
    ).stdout
    family, style, file = match.split("|")
    # fc-match always answers with something; a fallback would break the layout.
    if "Noto Sans" not in family.split(",") or weight not in style.split(","):
        raise SystemExit(f"Noto Sans {weight} is not installed")
    return ImageFont.truetype(file, size)


def ease(k):
    k = max(0, min(1, k))
    return k * k * (3 - 2 * k)


@lru_cache(None)
def background():
    corners = Image.new("RGB", (2, 2))
    corners.putpixel((0, 0), (253, 249, 241))
    corners.putpixel((1, 0), (246, 244, 240))
    corners.putpixel((0, 1), (243, 240, 234))
    corners.putpixel((1, 1), (232, 238, 247))
    return corners.resize((WIDTH, HEIGHT), Image.BICUBIC)


@lru_cache(None)
def rounded_mask(width, height, radius):
    mask = Image.new("L", (width * 2, height * 2), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, width * 2 - 1, height * 2 - 1), radius * 2, fill=255
    )
    return mask.resize((width, height), Image.LANCZOS)


SHADOW_MARGIN = 60


@lru_cache(None)
def _shadow(width, height, radius):
    size = (width + 2 * SHADOW_MARGIN, height + 2 * SHADOW_MARGIN)
    shadow = Image.new("L", size, 0)
    shape = rounded_mask(width, height, radius).point(lambda v: v * 70 // 255)
    shadow.paste(shape, (SHADOW_MARGIN, SHADOW_MARGIN + 14))
    return shadow.filter(ImageFilter.GaussianBlur(22))


def paste_card(canvas, image, x, y, radius=14):
    """Pastes an image with rounded corners and a shadow."""
    width, height = image.size
    corner = (x - SHADOW_MARGIN, y - SHADOW_MARGIN)
    canvas.paste((30, 36, 60), corner, _shadow(width, height, radius))
    canvas.paste(image, (x, y), rounded_mask(width, height, radius))


@lru_cache(None)
def _arrow():
    scale, size = 4, 1.15
    points = [(4, 3), (4, 33), (11, 27), (16, 39), (22, 36.5), (17, 25), (27, 25)]
    points = [(x * scale, y * scale) for x, y in points]
    arrow = Image.new("RGBA", (40 * scale, 48 * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(arrow)
    draw.polygon(points, fill=(20, 24, 34, 255))
    draw.line(points + points[:2], fill=WHITE, width=2 * scale + 2, joint="curve")
    return arrow.resize((int(40 * size), int(48 * size)), Image.LANCZOS)


def _dot(canvas, x, y, radius, color, alpha):
    radius, scale = int(radius), 3
    side = radius * 2 * scale
    mask = Image.new("L", (side + scale, side + scale), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, side, side), fill=int(alpha * 255))
    mask = mask.resize((radius * 2 + 1, radius * 2 + 1), Image.LANCZOS)
    canvas.paste(color, (int(x - radius), int(y - radius)), mask)


def text(canvas, xy, string, text_font, fill):
    ImageDraw.Draw(canvas).text(xy, string, font=text_font, fill=fill, anchor="mm")


def pill(canvas, x, y, string, bg=WHITE, fg=INK):
    """A label, centered on x with its top at y."""
    label_font = font("Bold", 28)
    width = int(label_font.getlength(string)) + 44
    label = Image.new("RGB", (width, 50), bg)
    text(label, (width // 2, 24), string, label_font, fg)
    canvas.paste(label, (x - width // 2, y), rounded_mask(width, 50, 25))


def caption(canvas, head, sub, opacity):
    """The caption band at the bottom, which no window reaches into."""
    layer = Image.new("RGBA", (WIDTH, CAPTION_HEIGHT), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    x, dy = WIDTH // 2, int((1 - opacity) * 10)
    draw.text((x, 38 + dy), head, font=font("Bold", 46), fill=INK, anchor="mm")
    if sub:
        draw.text((x, 92 + dy), sub, font=font("Medium", 30), fill=MUTED, anchor="mm")
    alpha = layer.getchannel("A").point(lambda v: int(v * opacity))
    canvas.paste(layer.convert("RGB"), (0, HEIGHT - CAPTION_HEIGHT), alpha)


# --- a captured window ------------------------------------------------------


def _camera(keys, time):
    """Zoom and center at a time. Each key (time, zoom, x, y) eases in."""
    current = (1, 640, 360)
    for key_time, *target in keys:
        k = ease((time - key_time) / 0.8)
        current = tuple(a + (b - a) * k for a, b in zip(current, target))
    return current


def screen(canvas, name, time, box, zoom=(), touch=False, cursor=True, radius=14):
    """Draws a capture at a time into box, with the pointer or the taps on top."""
    width, height = log(name)["width"], log(name)["height"]
    x0, y0, box_width, box_height = box
    frame = frame_at(name, time)
    scale = frame.width / width
    factor, center_x, center_y = (
        _camera(zoom, time) if zoom else (1, width / 2, height / 2)
    )
    view_width, view_height = width / factor, height / factor
    left = max(0, min(width - view_width, center_x - view_width / 2))
    top = max(0, min(height - view_height, center_y - view_height / 2))
    view = (left, top, left + view_width, top + view_height)
    image = frame.resize(
        (box_width, box_height),
        Image.LANCZOS if factor < 1.3 else Image.BICUBIC,
        box=tuple(v * scale for v in view),
        reducing_gap=2,
    )
    if cursor:
        x, y = pointer_at(name, time)
        x = (x - left) * box_width / view_width
        y = (y - top) * box_height / view_height
        recent = [p for p in presses(name) if 0 <= time - p < 0.45]
        if recent:
            k = (time - recent[-1]) / 0.45
            if touch:
                _dot(image, x, y, 14 + 26 * k, ACCENT, 0.55 * (1 - k))
            else:
                _dot(image, x, y, 12 + 34 * k, (230, 110, 60), 0.5 * (1 - k))
        if not touch:
            image.paste(_arrow(), (int(x - 4), int(y - 3)), _arrow())
    paste_card(canvas, image, x0, y0, radius)
