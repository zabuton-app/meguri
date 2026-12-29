# Where your data lives

Everything Meguri creates is kept in one place, separate from your media (locations shown for Linux; on Windows it's under `%APPDATA%`, on macOS under `~/Library/Application Support`):

- `~/.config/meguri/library.sqlite` — your registered workspaces and settings, and everything you add to your files: tags, ratings, favorites, notes, scene bookmarks, and history. Every workspace shares it.
- `~/.config/meguri/library-backups/` — dated copies of `library.sqlite`.
- `~/.config/meguri/roots/<id>/db.sqlite` — the list of one workspace's files, and what a scan read from them.
- `~/.config/meguri/roots/<id>/thumbs/` — generated thumbnails.

**Microsoft Store version:** Windows keeps the data of Store apps apart, so the `meguri` folder is usually `%LOCALAPPDATA%\Packages\amgsk.meguri_*\LocalCache\Roaming\meguri` instead (the part shown as `*` is a string of letters and digits). Uninstalling the Store version deletes this folder, so [back up your library](#backup) first.

**Privacy:** Meguri works offline, and your media and library data stay on your device. There is no telemetry, no analytics, and no account. The only request to the internet is the update check, which asks GitHub for the latest release; to turn off automatic checks, open **Settings → App → Updates** and turn off **Check automatically**. Your files are streamed to the app window by a local server on your own machine. If you turn on [remote access](./remote), your paired phones can also reach the workspaces you share; nothing goes to the Meguri project or anyone else.

## How your tags and ratings are kept {#metadata}

What you add to a file is tied to the file's content, not to its name or folder, so it follows the file when you move or rename it. When a new version of Meguri stores data differently, it converts your library the first time it starts.

Meguri also looks after the library itself. When it starts, it checks `library.sqlite` and, if the newest copy is a day old or more, puts a new one in `library-backups/`. It keeps the five newest. If the library turns out to be damaged, Meguri puts the newest sound copy in its place and tells you the date it is from. Anything you changed after that date is lost. Remote access is turned off too, and its phones and PCs have to be paired again.

These copies are on the same disk as the library, so they do not help if the disk fails. For that, keep a copy somewhere else.

## Back up your library {#backup}

1. Quit Meguri from the tray icon's menu. Closing the window is not enough: while Meguri runs, your latest changes may not be in the files yet.
2. Copy the whole `meguri` folder to another disk.

To go back to a copy, quit Meguri and put the copied folder in place of the `meguri` folder. Copy the whole folder rather than `library.sqlite` alone: the files in it belong together, and collections can show the wrong files without the rest.

A copy also brings back the settings it was made with, including the devices paired for remote access: check **Settings → Remote access** if you have removed one since.

This does not back up your media files. Copy those separately.

## Move to another PC {#move}

Install the same version of Meguri or a newer one on the new PC, and quit Meguri on both. Whatever Meguri on the new PC already holds is replaced.

1. Copy your media files to the new PC.
2. Put a copy of the whole `meguri` folder in place of the one on the new PC.
3. Start Meguri. If your media is at exactly the same path as before, you are done.
4. If it is somewhere else, add the folder it is in now. Once it is scanned, tags, ratings, favorites, notes, scene bookmarks, and history are back on your files.

If the old PC browsed other PCs' libraries, the new one may have to be paired with them again: the saved access can be locked to the old PC. Show a new code on the other PC and choose **Pair again**. See [Statuses](./other-pcs.md#other-pcs-statuses).

::: warning Collections
**Collections** and **Watch Later** remember files by workspace, so with media at a different path their files do not come along. Add the files again from the new workspace, then remove the old one.
:::
