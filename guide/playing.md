# Playing videos and viewing photos

![The detail view docked beside the library as a side peek, with a video playing](../docs/assets/side-peek.png)

Click any thumbnail to open the **detail view**. It opens over the library, so closing it (or pressing <kbd>Esc</kbd>) drops you right back where you were.

Prefer to keep the library in reach? The button in the detail view's header opens it as a **side peek** instead: a sheet docked to the right edge, with the grid, search, and player bar still usable beside it. Drag the sheet's left edge (or focus the grip and use the arrow keys) to change its width. Meguri remembers whether you last used the modal or the side peek, along with the size of each, and opens the next file the same way; the peek's header has a button back to the modal.

- **Videos** play immediately with full seeking. Hovering the seek bar shows frame previews so you can find a scene before jumping to it. Common formats (mp4, webm, mkv, avi, and more) play in-app.
- A video or track you stopped partway **resumes where you left off**, and its thumbnail carries a progress bar until you finish it. To always start from the beginning, turn off **Settings → Resume where you left off**.
- **Photos** are shown full size. A **Copy image** button puts the picture on your clipboard, ready to paste into a chat or document.
- To look at a photo's details, **zoom** into it: <kbd>Ctrl</kbd> + mouse wheel over the photo zooms toward the pointer, and the buttons at its lower right zoom in, zoom out, and fit it back to the view. Double-click to switch between fit and actual size. Zoomed in, the photo fills its whole area, the bars beside it included; drag it to move around. The next file opens at fit.
- **Videos** zoom the same way with <kbd>Ctrl</kbd> + mouse wheel, or with the zoom buttons in the playback bar. Zoomed in, drag the picture to move around; a click without dragging still plays or pauses. Entering or leaving fullscreen, or opening the next file, goes back to fit.
- If a file uses a codec the built-in player can't handle, use **Open externally** to hand it to your system's default player.

The detail view is also where you edit a file's tags and rating, mark it as a favorite, and add scene bookmarks.

For SDR video, open **Video adjustments** at the upper right of the detail player. During playback, move the pointer over the player to show the button and playback bar. Both are visible while paused. Exposure is measured in stops and rolls highlights toward white. Contrast shapes a smooth curve around the adjustable pivot. The graph shows the combined exposure and contrast response. Use subtractive saturation, temperature, and tint to adjust the color.

Video adjustments opens a panel beside the player. In its **Color** section, use **On / Off** to compare the whole adjustment. Hold an individual control name to preview its neutral value, or focus the name and hold Space or Enter. Double-click a slider to reset just that control. **Reset all** returns the settings to neutral. Adjustments affect only this visit to the detail player. Source files, exported stills, and saved thumbnails are unaffected.

## Culling from the keyboard

To sort a batch of photos, videos or tracks into keepers and rejects, open the first one and press <kbd>C</kbd> to start **culling**. Each key below marks the file and moves on to the next:

- <kbd>P</kbd> keeps it: toggles the favorite.
- <kbd>X</kbd> rejects it: adds the tag `rejected`. Nothing is deleted; search for `tag:rejected` afterwards to act on those files.
- <kbd>1</kbd>–<kbd>5</kbd> rate it, and <kbd>0</kbd> clears the rating.

The marks work on every kind of file. While culling is on, the player's other keys still work, so you can play a video or a track before marking it. The one exception is <kbd>0</kbd>: it clears the rating instead of jumping to the start of a video; use <kbd>Home</kbd> for that.

Press <kbd>C</kbd> again to stop. Stopping, marking the last file, or closing the detail view shows how many files were kept, rejected and rated.
