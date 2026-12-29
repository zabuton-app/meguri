# FAQ

## A video won't play — what do I do?

Most formats play in-app, but a few codecs aren't supported by the built-in player. Use **Open externally** in the detail view to play the file with your system's default player.

## I added files to my folder but they don't show up.

Click **Scan** in the header to re-scan the workspace. New files are also picked up automatically the next time the app starts.

## I moved/renamed files — did I lose my tags?

No. Meguri identifies files by their content, so tags, ratings, favorites, and history follow a file across renames and moves, even from one workspace to another. Just run a scan after reorganizing.

## Does Meguri change my files in any way?

No. Meguri only reads the folders you add. Thumbnails and metadata are stored in its own app-data folder, never next to your media. The exception is a command you run on a file, such as **Convert audio to PCM (MOV)**: it writes a new file next to the original (or in the folder the command names), leaves the original as it was, and never overwrites an existing file. A command you add yourself runs the program you name, which can do whatever that program does.

## How do I try a version before it is released?

Some releases are preceded by a release candidate, a test version published on the [releases page](https://github.com/zabuton-app/meguri/releases). The app never offers it as an update. To hear about new ones, subscribe to the [releases feed](https://github.com/zabuton-app/meguri/releases.atom), or on GitHub choose **Watch → Custom → Releases** on the repository. A release candidate uses the same data as your installed app, so to keep your library out of it, start it with `--user-data-dir=<an empty folder>` and add a copy of your media. The app won't tell you when the stable release follows either: install it from the releases page.

## How do I uninstall cleanly?

Uninstall the app as usual for your OS, then delete Meguri's app-data folder (see [Where your data lives](./data)) if you also want to remove thumbnails, tags, and settings. Your media files are unaffected.
