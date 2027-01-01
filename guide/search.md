# Search and filters

The search bar in the middle of the title bar filters your whole library. Click it, or press <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>F</kbd>, and the command menu opens over it with the current search in its field; edit it there and press Enter. You can combine:

- **Text search** — matches file names, paths, and tags (full-text search, so partial words work). Words separated by spaces must all match; write alternatives with `|` between them, as in `yoga|stretch`, to match any of them. An alternative with a space in it needs quotes around the whole group: `"morning yoga|harbor walk"`. To search for a `|` that is part of a file name, write `\|`.
- **Kind** — only videos, only images, or only audio.
- **Tags** — one or more tags.
- **Rating** — minimum ★ rating.
- **Favorites** — only files you've marked.
- **Capture date/time** — when the media was recorded.

Every active condition appears as a **badge** under the search bar. Click a badge's × to remove just that condition. Sort order (name, date, size, rating, …) is chosen next to the search bar.

::: tip
Clicking a tag anywhere — on a thumbnail or in the detail view — instantly searches for that tag. A search you like can be saved as a [smart collection](./collections).
:::

## Search directives {#search-directives}

![Typing ext:mp4 and picking it from the extensions the library has, then picking rating: from the word ra and the condition 4 stars and up, which leaves two videos](../docs/assets/search-directives.gif)

Besides words, the search box takes **directives**: a name, a colon and a value, which narrow the list by something other than the file name. Each one becomes a badge like the filters do, and every condition must match.

| Directive                                                          | Finds                                                                                                                                                                     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tag:beach`                                                        | Files with that tag, whether you added it or the scan did (`tag:4k`). Quote a value with spaces: `tag:"beach house"`.                                                     |
| `ext:mp4`                                                          | Files with that extension, with or without the dot.                                                                                                                       |
| `rating:>=4`                                                       | Files by rating: `>=`, `>`, `<=`, `<`, or a number alone for exactly that rating. A file without a rating counts as 0, so `rating:0` finds the unrated ones.              |
| `is:fav`                                                           | Favorites.                                                                                                                                                                |
| `size:>1gb`                                                        | Files by size, in `b`, `kb`, `mb`, `gb` or `tb`.                                                                                                                          |
| `duration:<30s`                                                    | Videos and audio by length, in `s`, `m` or `h`, or as a time (`duration:>1:30`).                                                                                          |
| `width:>=1920`, `height:>=1080`                                    | Files by their width or height in pixels.                                                                                                                                 |
| `samplerate:>=96khz`, `bitdepth:24`, `channels:2`, `bitrate:>=320` | Audio files by sample rate (`hz` or `khz`), bit depth, channels or bitrate (kbps). A file that does not give the value, such as a lossy file's bit depth, does not match. |
| `note:pexels`                                                      | Files whose [note](./notes) contains the text. Quote it when it has spaces: `note:"cc0 licence"`.                                                                         |
| `has:note`                                                         | Files that have a note.                                                                                                                                                   |
| `has:bookmark`                                                     | Files with at least one scene bookmark.                                                                                                                                   |
| `hash:3fa9c1d2`                                                    | Files whose content hash starts with those characters (at least four), such as the copies of a duplicate.                                                                 |

`size:`, `duration:`, `width:`, `height:` and the four audio directives compare with `>`, `>=`, `<` and `<=` as `rating:` does, and two of them make a range: `size:>100mb size:<1gb`. Put a `-` in front of a directive or a word to leave out what it matches: `-tag:screenshot`, `-ext:gif`, `-has:note`, `-draft`.

You do not have to remember them: the command menu offers them as you type.

- Type the start of one, such as `ra`, and `rating:` is offered under **Search conditions**. It sits below the row that searches for what you typed, so <kbd>Enter</kbd> still searches; pick it with the arrow keys and <kbd>Enter</kbd>, or click it, and type its value.
- After the colon, the menu offers values, first so that <kbd>Enter</kbd> takes the top one: `ext:` lists the extensions in your library with how many files have each; `rating:` offers conditions in words, such as _4 stars and up_ or _No rating_; `size:`, `duration:`, `width:` and `height:` offer a few common conditions, and once you type a number, `size:` and `duration:` offer it with each unit; `is:` offers `fav`, and `has:` offers `note` and `bookmark`.
- `ws:` and `col:`, typed alone, switch to a workspace or open a collection.
