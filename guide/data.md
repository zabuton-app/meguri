# Where your data lives

Everything Meguri creates is kept in one place, separate from your media (locations shown for Linux; on Windows it's under `%APPDATA%`, on macOS under `~/Library/Application Support`):

- `~/.config/Meguri/library.sqlite` — your registered workspaces and settings, and the metadata every workspace shares.
- `~/.config/Meguri/roots/<id>/db.sqlite` — the library database for one workspace (tags, ratings, history, metadata).
- `~/.config/Meguri/roots/<id>/thumbs/` — generated thumbnails.

**Privacy:** Meguri works offline, and your media and library data stay on your device. There is no telemetry, no analytics, and no account. The only request to the internet is the update check, which asks GitHub for the latest release; to turn off automatic checks, open **Settings → App → Updates** and turn off **Check automatically**. Your files are streamed to the app window by a local server on your own machine. If you turn on [remote access](./remote), your paired phones can also reach the workspaces you share; nothing goes to the Meguri project or anyone else.

::: info Note
Tags, ratings, and history stored in the database may be lost when Meguri's internal data format changes between versions. Your media files themselves are never at risk.
:::
