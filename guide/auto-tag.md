# Auto tagging

![The auto-tagging screen with the code-prefix rule open, listing the files it would tag](../docs/assets/auto-tag.png)

File names often already say what a file is. The **Auto tagging** button (the sparkles in the header) opens a screen of conditions that turn names and folders into tags. The conditions are shared by every workspace; a folder rule belongs to the workspace its folder is in. Each tab edits one kind of condition:

- **Regex** — pattern rules run on the file name. Built-in ones take a code's prefix (`ABCD` from `ABCD-123`) or what sits inside brackets; they ship turned off. Add your own with a regular expression, where `$1` is the first capture. Each rule lists values to leave out, sets the letter case, and tests itself against your file names as you type.
- **Keywords** — terms to find in a name, and the tags a file holding one of them gets. A term matches as a whole word or anywhere in the name.
- **Folders** — tags for everything under a folder, subfolders included.
- **Suggestions** — words that come up again and again in your file names and that no condition covers yet. Apply one to its files now, add it to the keywords so later scans apply it too, or ignore it.

![The Keywords tab with a keyword open, listing the files whose names hold its term](../docs/assets/auto-tag-keywords.png)

![The Suggestions tab listing words from the file names that no condition covers yet](../docs/assets/auto-tag-suggest.png)

With **Apply when scanning** on, the conditions run on the files each scan adds or changes. **Apply to existing files** runs them over the whole library once; that cannot be undone. Either way they only add ordinary tags, never take one away. Renaming, merging or deleting a tag in the Tags screen updates the keywords and folder rules that name it.

To tag a single file from its name, open it: under its tags, the detail view cuts the name into parts, and clicking one adds it as a tag.
