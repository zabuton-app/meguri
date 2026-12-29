# Tags, ratings, and favorites

- **Tags** — add free-form tags in the detail view; the input autocompletes from tags already used in that file's workspace.
- **Ratings** — rate files from ★ to ★★★★★.
- **Favorites** — a one-click heart for the files you come back to.

All of these stick to the file's _content_, not its location: if you later rename a file or move it to another folder, even in another workspace, your tags, rating, favorite mark, and history follow it automatically after the next scan.

Tags are shared across workspaces by name. Letter case, extra spaces and invisible characters do not matter when you search or tag, so `Trip` and `trip` are one tag. Typing a word in the search lists the tags from every workspace whose names contain it, the ones in the current view first, below a first row that searches for what you typed. That row is highlighted to begin with, so Enter searches as usual; pick a tag with the arrow keys and Enter, or click it, and the word becomes that tag's condition, with the menu still open to type more. Typing `tag:` lists the tags directly. Backspace at the start of the field steps back onto the conditions; press it again to remove one.

The **Tags** screen (the tag button in the header) lists every tag with how many files carry it. Rename, merge, or delete tags there. The change applies to the workspaces in view — every workspace in the **All** view and in collections, only the current one otherwise. A tag that a keyword or folder rule of [auto tagging](./auto-tag) names is changed in every workspace, wherever you are. Each spelling (`Trip`, `trip`) is listed on its own row, and renaming or merging either changes both. Switch to **Cloud** to see the tags sized by how many files carry them, and click one to search for it.

![The Tags screen as a cloud, each tag sized by how many files carry it](../docs/assets/tags-cloud.png)
