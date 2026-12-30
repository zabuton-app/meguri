"""The edit: which part of which capture plays when, the camera, the captions.

Times inside a capture are absolute (its log.json); the cuts are placed around
the marks the record-*.mjs scripts leave. Changing a caption or a speed only
needs render.py to run again.
"""

from dataclasses import dataclass
from functools import lru_cache
from typing import Callable

from PIL import Image

from drawing import (
    ACCENT,
    INK,
    MUTED,
    REPO,
    WHITE,
    end,
    font,
    log,
    mark,
    paste_card,
    pill,
    pointer_at,
    screen,
    start,
    text,
)

WINDOW = (160, 34, 1600, 900)


@dataclass
class Clip:
    name: str
    start: float  # in the video
    end: float
    source: float  # where it starts in the capture
    speed: float
    fade: float  # cross-fade from the clip before
    draw: Callable  # draw(canvas, time in the capture)


@dataclass
class Caption:
    start: float
    end: float
    head: str
    sub: str


class Timeline:
    def __init__(self):
        self.now = 0.0
        self.clips = []
        self.captions = []

    def add(self, name, duration, draw, source=0, speed=1, fade=0):
        clip_end = self.now + duration
        self.clips.append(Clip(name, self.now, clip_end, source, speed, fade, draw))
        self.now = clip_end

    def window(self, name, capture, first, last, speed=1, zoom=(), fade=0):
        """Plays a capture of the main window from first to last."""

        def draw(canvas, time):
            screen(canvas, capture, time, WINDOW, zoom)

        self.add(name, (last - first) / speed, draw, first, speed, fade)

    def caption(self, first, last, head, sub=""):
        self.captions.append(Caption(first, last, head, sub))


@lru_cache(None)
def logo(size):
    image = Image.open(REPO / "logo/app-512.png").convert("RGBA")
    return image.resize((size, size), Image.LANCZOS)


def title(t):
    def draw(canvas, _):
        canvas.paste(logo(200), (860, 270), logo(200))
        text(canvas, (960, 560), "Meguri", font("Bold", 120), INK)
        line = "Your own videos, photos and music, in one library"
        text(canvas, (960, 680), line, font("Medium", 46), MUTED)
        line = "Local files. Nothing to upload."
        text(canvas, (960, 760), line, font("Medium", 34), MUTED)

    t.add("title", 3.2, draw)


def library(t):
    def at(label):
        return mark("library", label)

    # Browsing
    s = t.now
    t.window(
        "browse",
        "library",
        start("library") + 0.6,
        at("hover") - 0.9,
        speed=1.35,
        fade=0.4,
    )
    t.caption(
        s + 0.2,
        t.now,
        "Point Meguri at a folder. Everything is there.",
        "Browse videos, photos and music as thumbnails",
    )
    s = t.now
    x, y = pointer_at("library", at("hover") + 1)
    t.window(
        "hover",
        "library",
        at("hover") - 0.9,
        at("tag") - 0.1,
        zoom=[(at("hover") - 0.9, 1.7, x, y)],
    )
    t.caption(s, t.now, "Hover to look inside a video", "No need to open it")

    # Tagging and searching
    s = t.now
    t.window(
        "tag",
        "library",
        at("tag") - 0.1,
        at("search") - 0.7,
        speed=1.28,
        zoom=[(at("tag-zoom") + 0.3, 1.55, 960, 430)],
    )
    t.caption(s, s + 2.9, "Open a file beside your library")
    t.caption(s + 2.9, t.now, "Add a tag", "Type a word and press Enter")
    s = t.now
    t.window(
        "search",
        "library",
        at("search") - 0.7,
        at("results") + 0.1,
        speed=1.15,
        zoom=[
            (at("search") + 0.6, 1.45, 440, 240),
            (at("results") - 0.6, 1, 640, 360),
        ],
    )
    t.caption(s, t.now, "Search by name or tag", "Suggestions appear as you type")
    s = t.now
    t.window("results", "library", at("results") + 0.1, at("play") + 0.2)
    t.caption(
        s, t.now + 0.3, "Everything tagged “cozy”", "Videos and photos together"
    )

    # Playing
    s = t.now + 0.3
    t.window("play", "library", at("play") + 0.2, at("scenes"), speed=1.2)
    t.caption(s, t.now, "Click to play", "Right inside the app")
    s = t.now
    t.window(
        "scenes",
        "library",
        at("scenes"),
        at("modal") + 0.2,
        speed=1.12,
        zoom=[
            (at("scenes") - 0.6, 1.5, 1000, 440),
            (at("modal") - 0.4, 1, 640, 360),
        ],
    )
    t.caption(
        s,
        t.now,
        "Every video has a scene list",
        "Click a scene to jump straight to it",
    )
    s = t.now
    t.window("seek", "library", at("modal") + 0.2, at("filmstrip"), speed=1.35)
    t.caption(
        s,
        t.now,
        "Preview frames along the seek bar",
        "Find the moment before you jump",
    )
    s = t.now
    shown = at("filmstrip-shown") + 0.2
    t.window("to-filmstrip", "library", at("filmstrip"), shown, speed=1.9)
    t.window("filmstrip", "library", shown, end("library") - 0.6)
    t.caption(
        s + 0.6,
        t.now,
        "Filmstrip view",
        "Compare the scenes of many videos at a glance",
    )


def discovery(t):
    def at(label, index=0):
        return mark("discovery", label, index)

    # One pick may be passed over before the first one worth showing, as a user
    # would do; any more are cut out.
    s = t.now
    opened = min(at("discovery") + 5.7, at("pick"))
    t.window(
        "open-discovery",
        "discovery",
        at("discovery") - 0.5,
        opened,
        speed=1.3,
        fade=0.35,
    )
    t.window("discovery", "discovery", at("pick"), at("pick") + 5.4, speed=1.3)
    t.caption(
        s + 0.1, s + 4.2, "Discovery", "Forgotten files come back, one at a time"
    )
    t.caption(s + 4.2, t.now, "Peek at the scenes, or jump right in")
    s = t.now
    t.window(
        "next-pick", "discovery", at("pick", 1) - 0.4, at("pick", 1) + 2.2, fade=0.2
    )
    t.window(
        "reshuffle",
        "discovery",
        at("reshuffle") - 0.1,
        at("reshuffle") + 2.6,
        fade=0.2,
    )
    t.caption(s, t.now, "Not today? Reshuffle for a new hand")

    s = t.now
    skips = [at("playlist-next", i) for i in range(3)]
    t.window("playlist", "discovery", at("playlist") - 0.2, skips[0], speed=1.15)
    # Each stretch drops the seconds before the next skip.
    for i, (a, b) in enumerate(zip(skips, [*skips[1:], end("discovery") - 0.2])):
        t.window(f"playlist-{i + 1}", "discovery", a, b - 1.6, speed=1.2)
    t.caption(
        s,
        s + 3.0,
        "Play any list as a playlist",
        "A search, a folder or a collection",
    )
    t.caption(
        s + 3.0,
        t.now,
        "Sit back and watch",
        "Videos and photos play one after another, full screen",
    )


def devices(t):
    speed = 1.25

    def draw_laptop(canvas, time):
        # The main PC stands behind the laptop as a still.
        behind = (70, 250, 720, 405)
        screen(canvas, "host", start("host"), behind, cursor=False, radius=10)
        pill(canvas, 320, 180, "studio-pc")
        screen(canvas, "laptop", time, (570, 104, 1280, 720))
        pill(canvas, 1210, 38, "On your laptop", bg=INK, fg=WHITE)

    s = t.now
    first, last = start("laptop") + 0.3, end("laptop") - 0.3
    t.add("laptop", (last - first) / speed, draw_laptop, first, speed, fade=0.35)
    t.caption(
        s,
        s + 3.4,
        "Open a library on another PC",
        "Pair once with a code. Off until you turn it on",
    )
    t.caption(
        s + 3.4,
        t.now,
        "Browse and play it from here",
        "Read-only, over your home network",
    )

    favorite = mark("phone", "favorite")

    def draw_phone(canvas, time):
        # The camera goes to the card that is about to get its heart.
        zoom = [(favorite - 1.0, 2.0, 850, 280)]
        screen(canvas, "host", time, (110, 130, 1280, 720), zoom, cursor=False)
        pill(canvas, 750, 58, "Your PC")
        x, y, width, height = 1434, 48, 390, 844
        body = Image.new("RGB", (width + 24, height + 28), (26, 30, 40))
        paste_card(canvas, body, x - 12, y - 14, 46)
        screen(canvas, "phone", time, (x, y, width, height), touch=True, radius=36)

    s = t.now
    first, last = start("phone") + 0.4, end("phone") - 0.3
    t.add("phone", (last - first) / speed, draw_phone, first, speed, fade=0.35)
    opened = s + (mark("phone", "open") - first) / speed
    favorited = s + (favorite - first) / speed - 0.4
    t.caption(
        s, opened, "Your library on your phone", "In the browser. Nothing to install"
    )
    t.caption(
        opened,
        favorited,
        "Watch and jump between scenes",
        "Straight from your PC",
    )
    t.caption(
        favorited,
        t.now,
        "Mark a favorite on the phone",
        "It shows up on your PC at once",
    )


def themes(t):
    names = [detail for _, label, detail in log("themes")["marks"] if label == "open"]
    built_in, css = names[:3], names[3:]

    def play(name, hold, first=False, last=False):
        opened, picked, closed = (
            mark("themes", label, detail=name) for label in ("open", "picked", "closed")
        )

        def draw(canvas, time):
            screen(canvas, "themes", time, WINDOW, cursor=time < picked + 0.8)
            if time > picked:
                pill(canvas, 1640, 966, name, bg=INK, fg=WHITE)

        # Only the first theme of each kind shows the way to the setting.
        cut = picked - 0.55
        if first:
            source = opened - 0.2
            t.add(f"open-{name}", (cut - source) / 1.7, draw, source, 1.7, fade=0.35)
        if last:
            cut = picked + 0.25
        shown = closed + 0.05
        t.add(f"pick-{name}", (shown - cut) / 1.4, draw, cut, 1.4, fade=0.12)
        t.add(f"theme-{name}", closed + hold - shown, draw, shown, fade=0.12)

    s = t.now
    for name in built_in:
        play(name, hold=1.35, first=name == built_in[0])
    t.caption(s, t.now, "Make it yours", "12 built-in themes, light and dark")
    s = t.now
    for name in css:
        last = name == css[-1]
        play(name, hold=2.0 if last else 1.65, first=name == css[0], last=last)
    t.caption(
        s,
        t.now,
        "Or add a theme from meguri-themes",
        "Free CSS themes: drop one into the themes folder",
    )


# docs/overview-video.md has the full credits.
CREDITS = [
    "Sample media (excerpts, trimmed and resized)",
    "Big Buck Bunny, Caminandes 3: Llamigos  © Blender Foundation, "
    "CC BY 3.0 (creativecommons.org/licenses/by/3.0)",
    "Coffee Run, HERO  © Blender Foundation; Singularity  © Blender Studio, "
    "CC BY 4.0 (creativecommons.org/licenses/by/4.0)",
    "Photos: Unsplash via Lorem Picsum   ·   CC0 clips: Sebastian Wallroth, "
    "Shiftchange, BuhaM, Peter Cooper Jr. (Wikimedia Commons)",
    "Themes: zabuton-app/meguri-themes (MIT)",
]


def closing(t):
    def draw(canvas, _):
        canvas.paste(logo(150), (885, 130), logo(150))
        text(canvas, (960, 350), "Meguri", font("Bold", 92), INK)
        line = "Free and open source for Windows, macOS and Linux"
        text(canvas, (960, 450), line, font("Medium", 42), INK)
        pill(canvas, 960, 520, "github.com/zabuton-app/meguri", bg=ACCENT, fg=WHITE)
        for i, credit in enumerate(CREDITS):
            text(canvas, (960, 760 + i * 44), credit, font("Medium", 23), MUTED)

    t.add("closing", 5.5, draw, fade=0.4)


def build():
    t = Timeline()
    for part in (title, library, discovery, devices, themes, closing):
        part(t)
    return t
