# Theming Meguri with CSS

Meguri can layer stylesheets over its built-in themes: a **CSS theme**
picked from a folder of theme files, and your own **`custom.css`** on top of
that. This page is the reference for writing either, whether for yourself or
to share.

The layers, from bottom to top:

1. The built-in theme last picked under **Settings → General → Theme**
2. The CSS theme picked in the same list, where theme files appear after the
   built-in themes. Picking a built-in theme again turns the CSS theme off
3. `custom.css`, when **Settings → General → Custom CSS** is on

At equal specificity a higher layer wins, so `custom.css` can adjust a CSS
theme.

**Random theme on startup** in the Theme section picks a different built-in
theme with the current light or dark appearance on each start. Like picking a
built-in theme by hand, it turns off the selected CSS theme; `custom.css` is
unaffected. A manual pick lasts until the next start. While it is on, the
window opens on a neutral gray and the picked theme fades in.

Switching built-in themes, or light and dark, cross-fades the window over half
a second with a View Transition, unless the system asks for reduced motion. A
`custom.css` can turn this switch fade off with
`::view-transition-old(root), ::view-transition-new(root) { animation: none; }`.

![The three layers: built-in theme, CSS theme, custom.css](assets/css-layers.png)

`<userData>` below is, for example, `~/.config/meguri` on Linux.

## Installing a CSS theme

1. Open **Settings → General → CSS theme** and press **Open themes folder**.
   This opens `<userData>/themes/`.
2. Put the theme's `.css` file there (the extension in lower case). It appears
   in the **Theme** list right away.
3. Pick it. Saving the file applies the change right away.

The list shows the name from an `@name` line in the comment at the very top
of the file, or the file name if there is none:

```css
/*
 * @name Cyberpunk
 */
```

## Using custom.css

1. Open **Settings → General → Custom CSS** and turn the switch on.
2. Press **Open file**. Meguri creates `<userData>/custom.css` from a commented
   template (an existing file is never overwritten) and opens it in your
   default app.
3. Save the file. Every save applies right away.

## Trust and recovery

A stylesheet can change or hide anything shown in the window, including the
labels of buttons. Read a shared theme before applying it, and use themes
from sources you trust.

If a stylesheet makes the window unusable, move the theme file out of
`<userData>/themes/`, or delete or rename `custom.css`, and the app returns
to normal.

## Public API

A stylesheet can rely on the following. Anything else — Tailwind class names,
the DOM structure, attributes of the UI library, a `data-slot` that is not
listed here — may change in any release without notice.

- The `--c-*` color variables
- The `data-slot` values listed below
- `data-appearance` on `<html>`
- `aria-current="true"` on the focused item of the grid and the list, and
  `data-selected` on a selected one

A change to any of these is called out in the release notes.

## Color variables

Every color in the UI comes from these variables. Override them to recolor
the whole app.

| Variable               | Used for                                     |
| ---------------------- | -------------------------------------------- |
| `--c-bg`               | Window background                            |
| `--c-surface`          | Raised panels, cards, menus                  |
| `--c-overlay`          | Raised fills: placeholders, chips, row hover |
| `--c-hover`            | Highlighted item in menus and lists          |
| `--c-border`           | Hairline separators                          |
| `--c-border-strong`    | Form control outlines, meaningful borders    |
| `--c-muted`            | Secondary text and idle icons                |
| `--c-secondary-fg`     | Tertiary text                                |
| `--c-fg`               | Body text                                    |
| `--c-bright-fg`        | Headings and the strongest text              |
| `--c-highlight`        | Highlights                                   |
| `--c-primary`          | Main accent: buttons, switches, focus rings  |
| `--c-accent2`          | Second accent                                |
| `--c-secondary-accent` | Third accent                                 |
| `--c-info`             | Informational accents                        |
| `--c-success`          | Success                                      |
| `--c-warn`             | Warnings                                     |
| `--c-error`            | Errors and destructive actions               |
| `--c-special`          | Rarely used accent                           |
| `--c-chrome`           | The frame: the title bar and the rail        |

Text drawn on a `--c-primary` fill uses `--c-bg`, so keep the two readable
against each other.

`--c-chrome` is optional, and the built-in themes do not set it: left unset,
it is `--c-surface` with 12% of `--c-fg`. See
[Parts of the UI](#parts-of-the-ui) for what it covers.

A paired phone uses the resolved `--c-*` colors of the desktop: the built-in
theme, a CSS theme and `custom.css` together. The phone shows the light or
dark variant its own setting asks for, or the one picked in its "Aa" panel,
whichever the desktop shows, so a theme meant for phones too should style both
`data-appearance` variants. A built-in theme with one appearance only is shown
in that one. The rest of the stylesheets is applied there too; see
[On a phone](#on-a-phone).
Every token must resolve to a color (hex, `rgb()`, `hsl()`, `lab()`,
`lch()`, `oklab()`, `oklch()`, `color()` or `color-mix()`); if one does not,
the phone keeps its previous colors and the desktop's developer console says
which token failed.

## Choosing what to override

The built-in themes declare the variables on `html[data-theme="<id>"]`.
`custom.css` is applied after them, so a selector of the same specificity
wins. A plain `:root` rule is weaker and loses.

```css
/* Every theme */
html[data-theme] {
  --c-primary: #e06c75;
}

/* Dark themes only, light themes only */
html[data-appearance="dark"] {
  --c-bg: #101014;
}
html[data-appearance="light"] {
  --c-bg: #fbfaf7;
}

/* One built-in theme only (ids look like "gruvbox-dark", "nord-light") */
html[data-theme="gruvbox-dark"] {
  --c-bg: #1d2021;
}
```

A theme meant for sharing should set both `data-appearance` variants, so the
light / dark switch in Settings keeps working. Overriding `html[data-theme]`
alone makes every theme look the same in both modes.

## Parts of the UI

These parts carry a `data-slot` attribute.

| `data-slot`        | Part                                            |
| ------------------ | ----------------------------------------------- |
| `title-bar`        | Title bar across the top                        |
| `workspace-rail`   | Side rail                                       |
| `content-panel`    | The panel the screens sit in, beside the rail   |
| `home-header`      | Path, search and toolbar, in the title bar      |
| `filter-bar`       | Filters (the search is in the title bar)        |
| `search-trigger`   | The search in the title bar                     |
| `status-bar`       | Footer                                          |
| `audio-player-bar` | Audio player at the bottom                      |
| `media-card`       | A file in the grid, and on Home                 |
| `media-row`        | A file in the list, and in a list on Home       |
| `folder-card`      | A folder in the grid                            |
| `folder-row`       | A folder in the list                            |
| `modal-panel`      | Full-size windows (settings, file details, ...) |

[Home](#home) has parts of its own.

The title bar and the rail are one frame, and the content panel is set into
it with rounded corners. To recolor the frame, set `--c-chrome` rather than
the background of the title bar or the rail: the frame also fills the corners
the panel's rounding leaves and the strips right of and below it, which those
backgrounds do not reach. Left unset, it is `--c-surface` with 12% of
`--c-fg`.

```css
html[data-appearance] {
  --c-chrome: var(--c-bg);
}
```

To draw a line between the frame and the content,
style the panel's border (`border-color`, `border-width`), not a border on the
title bar or the rail: those are straight, and run past the panel's rounded
corner as a square. Leave the panel's `background` and `box-shadow` alone: it
is unpainted so the page shows through, and its shadow paints the frame into
the corners its rounding leaves.

```css
[data-slot="content-panel"] {
  border-color: var(--c-primary);
}
```

The focused item in the grid or the list has `aria-current="true"`, and a
selected one has `data-selected`.

```css
[data-slot="media-card"] {
  border-radius: 14px;
}
[data-slot="media-card"][aria-current="true"] {
  outline: 2px solid var(--c-info);
  outline-offset: 2px;
}
```

Variables cascade, so redefining them on a part recolors everything inside
it — icons, hover states and the active item included:

```css
[data-slot="status-bar"] {
  --c-bg: #fcee0a;
  --c-surface: #e8da00;
  --c-fg: #0a0a14;
  --c-muted: #4d4800;
  background-color: var(--c-bg);
}
```

Leave the properties that show selection alone, or the selection can become
invisible:

- Every item draws its focus ring with `box-shadow`.
- `media-card` shows selection with its border color and its background.
- `folder-card` shows selection with its border color.
- `media-row` and `folder-row` show selection with their background.

To change one of them anyway, leave the selected items out with
`:not([data-selected])`.

Radius, spacing, `outline` and `filter` are free to change.

## Home

Home is made of modules, each with a heading and a few cards. A card is a
`media-card`, as in the grid, and in the list views a `media-row`, as in the
list, so what a theme does to those applies here too.

| `data-slot`          | Part                                  |
| -------------------- | ------------------------------------- |
| `home-view`          | Everything on Home                    |
| `home-module`        | A module, a panel with a background   |
| `home-module-header` | Its heading and the buttons beside it |
| `home-module-title`  | The heading                           |
| `home-module-body`   | The box its cards fill                |
| `home-card-picture`  | Its thumbnail                         |
| `home-card-caption`  | Its name and the line under it        |

A module also says what it shows and how:

- `data-query` is `suggestions`, `continue` (continue watching), `favorites`,
  `opened` (recently opened), `added` (recently added) or `music` (recently
  opened music), or `saved:` and an ID for a smart collection.
- `data-view` is `wall`, `carousel`, `grid`, `list`, `list-medium` or
  `list-large`. The files of the lists are `media-row`, as in the list, instead
  of `media-card`; `[data-view^="list"]` matches all three.

```css
/* Every card, in the grid and on Home: an outline and a hard shadow */
[data-slot="media-card"] {
  border-width: 2px;
  border-radius: 16px;
  filter: drop-shadow(4px 4px 0 #2b2622);
}
[data-slot="media-card"]:not([data-selected], [aria-current]) {
  border-color: #2b2622;
}
/* The panels of Home */
[data-slot="home-module"] {
  background-color: var(--c-surface);
}
/* Only the suggestions on Home */
[data-slot="home-module"][data-query="suggestions"] [data-slot="media-card"] {
  border-radius: 8px;
}
```

The places and sizes of the modules are set by arranging Home, and how many
cards fit is worked out from them. Leave the `width`, `height`, `margin` and
`padding` of the modules and their bodies alone, or the cards no longer fit.

## On a phone

A paired phone also applies the CSS theme and `custom.css` themselves, over the
colors above. It has fewer parts than the desktop:

| `data-slot`          | Part on the phone                                                        |
| -------------------- | ------------------------------------------------------------------------ |
| `title-bar`          | The panel at the top, and the bar above an open file                     |
| `workspace-rail`     | Side rail, on a tablet                                                   |
| `content-panel`      | The panel the files are listed in                                        |
| `filter-bar`         | Filters                                                                  |
| `search-trigger`     | The search field                                                         |
| `status-bar`         | The counts, at the bottom of the content panel                           |
| `audio-player-bar`   | Audio player                                                             |
| `media-card`         | A file's thumbnail in the grid, without its name; on Home the whole card |
| `media-row`          | A file in the list, and in a list on a tablet's Home                     |
| `modal-panel`        | The open file, on a tablet                                               |
| `home-view`          | Home, without the bar above it                                           |
| `home-module`        | One module, with `data-query` and `data-view` as on the desktop          |
| `home-module-header` | Its title and its button                                                 |
| `home-module-title`  | Its title                                                                |
| `home-module-body`   | The box its files are arranged in                                        |
| `home-card-caption`  | The lines under a picture on Home                                        |
| `discover-media`     | A file in Discovery, without what is written over it                     |

- On a tablet the top of the content panel holds the title and the search, and
  there is no `title-bar` but the rail.
- The content panel is filled with `--c-bg` at 80%, so a background on `body`
  shows through it faintly.
- `data-theme` on the phone is not the desktop's theme. Use `data-appearance`
  for rules the phone should follow.
- A change on the desktop reaches the phone when its page is opened again or
  returned to.
- A stylesheet that contains the path of one of your workspaces, in a comment
  for example, is not sent: the host never sends its own paths. The phone still
  gets the colors.

If a stylesheet makes the phone's page unusable, turn it off on the desktop and
return to the page, or open the phone's address with `?plain` at the end, which
leaves the stylesheets out until the page is loaded without it.

## Contrast

The built-in themes are corrected for contrast before they are applied. A
stylesheet is applied as written, so check it yourself. The built-in themes
aim for these minimum contrast ratios:

| Pair                                                      | Minimum     |
| --------------------------------------------------------- | ----------- |
| `--c-fg` against `--c-bg` and `--c-surface`               | 4.5         |
| `--c-bright-fg` against `--c-bg`                          | 4.5         |
| `--c-muted` against `--c-bg` / `--c-surface`              | 4.5 / 4     |
| `--c-fg` on `--c-overlay`, `--c-bright-fg` on `--c-hover` | 4.5         |
| `--c-primary`, `--c-error`, `--c-info` against `--c-bg`   | 4.5         |
| `--c-accent2` against `--c-bg` (used for icons)           | 3           |
| `--c-border-strong` against `--c-bg` and `--c-surface`    | 3           |
| `--c-border` against `--c-bg` and `--c-surface`           | 1.5         |
| `--c-overlay` against `--c-bg` / `--c-surface`            | 1.25 / 1.15 |
| `--c-hover` against `--c-surface`                         | 1.35        |

The other accents are not corrected; keep any you use as text at 4.5 or
more.

## Fonts and images

Meguri makes no network requests apart from the optional update check (remote
access, when you turn it on, only accepts connections from your own
devices). Its Content Security Policy blocks `@import` and `url()` pointing at
other hosts, and at other services on the local machine: of `127.0.0.1`, only
the port the app serves its own media from is allowed. A stylesheet can use:

- Fonts installed on the system, by name
- Fonts and images embedded as `data:` URIs

```css
@font-face {
  font-family: "My Font";
  src: url("data:font/woff2;base64,...") format("woff2");
}
html[data-theme] body {
  font-family: "My Font", sans-serif;
}
```

## Themes to try

Ready-made themes are collected in the
[theme gallery](https://zabuton-app.github.io/meguri-themes/): official ones
made with Meguri, and themes from the community, each with screenshots of
its dark and light variants. **Settings → General → CSS theme → Browse
themes** opens it in your browser. Download a theme's `.css` file there and
install it as above, or copy one as a starting point for your own. The
themes live in the
[meguri-themes](https://github.com/zabuton-app/meguri-themes) repository.

## Sharing a theme

A theme is a single `.css` file, named by its `@name` line. Share it any way
you like, for example as a gist or in a repository, or add it to the community
themes in [meguri-themes](https://github.com/zabuton-app/meguri-themes) by pull
request (see its contributing guide). Meguri does not download themes by
itself.
