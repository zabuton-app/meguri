# Listening to audio

![A track playing in the bottom player bar while the library is browsed above it](../docs/assets/audio.png)

Music and other audio files (mp3, m4a, flac, ogg, opus, wav) sit in the library next to your videos and photos, with any embedded cover art as their thumbnail. A file without one takes the cover stored next to it: an image with the same name in the same folder (`Track.mp3` and `Track.jpg`), or else the folder's `cover`, `folder` or `front` image. Adding, changing or removing that image shows on the next scan. Clicking one starts it in a **player bar** along the bottom of the window rather than opening it: the bar shows the cover, the title, a seek bar and the volume, and it keeps playing while you scroll, search, or open other files. Close it with the × at its right end.

To edit a track's tags and rating, open its detail view from the name on its card, or from the title in the player bar. The detail view shows the cover art large with the same transport underneath, and closing it hands playback straight back to the bar without a gap.

Starting a video pauses the track, and the other way round, so the two never play over each other.

What is playing also shows in your OS media controls (the media widget or `playerctl` on Linux, the media flyout on Windows, Now Playing on macOS) with its name, folder and cover. From there, or with the media keys on your keyboard, you can play, pause and seek even while the window is hidden in the tray; in the playlist player, next and previous step through the queue.

![The detail view of a track with a live spectrum of bars filling the stage](../docs/assets/spectrum.png)

While a track plays, the detail view, the side peek and the playlist player show a **live spectrum** of it: over the cover art, or filling the stage when the track has none. There are twelve patterns to choose from — bars, a ring, an LED meter, mirrored bars, an oscilloscope, a filled area, particles, strings, a ridgeline, ripples, orbs and a barcode — picked in Settings under **Spectrum pattern**, or stepped through with <kbd>V</kbd> (and <kbd>Shift</kbd>+<kbd>V</kbd> for the one before) while audio is on screen. The **Audio spectrum** switch in Settings, and the button on the detail view, turn the display off altogether; it also stays off while your OS is set to reduce motion.

![A contact sheet of the twelve spectrum patterns](../docs/assets/spectrum-patterns.png)
