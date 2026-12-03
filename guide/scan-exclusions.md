# Keeping files and folders out of scans

Some folders are not worth listing: thumbnail caches a NAS writes, proxies, private folders. Excluding them hides their files from the library at once and leaves them out of every later scan. Nothing is deleted from your disk, and if you take an exclusion away, the files come back at the next scan with their tags, ratings and history.

There are two ways to exclude something.

## A folder, in one workspace

![The confirmation for excluding the cache folder, showing where it is on disk and that its three files will be hidden](../docs/assets/scan-exclusions-confirm.png)

- In the folder view, right-click a folder and choose **Exclude from scans**. Meguri shows where the folder is on disk and how many files it will hide before it asks you to confirm.
- Or click the pencil beside the workspace's folder in the header (**Edit workspace**) and use **Add folder** under **Excluded from scans**, which opens your system's folder picker.
- Only that folder is excluded. A folder with the same name somewhere else is still scanned.
- To include it again, open **Edit workspace** and click **Include** next to it. The change, like an added folder, takes effect when you click **Save**; until then **Undo** takes it back.

![The Edit workspace dialog listing two excluded folders, one marked to be included again on save](../docs/assets/scan-exclusions-workspace.png)

## A pattern, in every workspace

Patterns live in **Settings → Scan**, under **Exclude by pattern** (marked **Global**), and apply to every workspace. Pick how a pattern is written, then type it:

![Settings, Scan tab: the name pattern private being typed, with the two files it would hide listed below](../docs/assets/scan-exclusions-patterns.png)

| Kind                   | Example                         | What it excludes                                                                                                                                                                     |
| ---------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Name** (the default) | `private`, `*.tmp`, `Thumbs.db` | Files and folders with that name, at any depth. A folder takes everything inside it. `*` stands for any text within a name; every other character, such as `.` or `(`, means itself. |
| Name with a `/`        | `work/private`, `/private`      | That path, counted from the workspace folder. `/private` is only the `private` folder at the top, not one deeper down.                                                               |
| Name ending in `/`     | `private/`                      | Folders with that name only, not files.                                                                                                                                              |
| **Contains**           | `temp`                          | Anything whose path contains the text, even in the middle of a name: `temp` also excludes `attempt.mp4`.                                                                             |
| **Regex**              | `(^\|/)private/`                | A regular expression, for when the others are not enough. It is matched against the path from the workspace folder, where a folder's path ends with `/`.                             |

- Letter case does not matter: `private` also excludes `Private`.
- While you type, Meguri lists the files the pattern would hide, so you can check it before you click **Add**. Nothing changes until you click **Save**. A pattern that takes too long to run cannot be added, since it would stop every scan.
- The buttons under the field fill in common exclusions: **Synology @eaDir** (the thumbnail folders a Synology NAS writes everywhere), **#recycle** (the recycle bin folder on some NAS shares), **.DS\_Store** (the files macOS leaves in every folder it opens) and **Thumbs.db** (the thumbnail caches Windows writes).
- To stop excluding something, delete its pattern and save.

Below the patterns, **Exclude by folder** lists each workspace with how many folders it excludes; **Manage** opens that workspace's list.
