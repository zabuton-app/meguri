# Architecture

Meguri is an Electron app with a Node main process and a React renderer. This
document describes the boundary between them, the typed IPC that crosses it, the
tray-resident lifecycle, and the workspace and collection models layered on top.

See the [README architecture sketch](../README.md#architecture) for the
top-level directory map.

## Process model

The main process (Node, `electron/`) owns the database, scanning, media
indexing, and playback support. The renderer (React, `src/`) holds no native
dependencies and reaches the main process **only** through `preload`
(`window.api`). Videos, images, and thumbnails are served from a local HTTP
server that lives inside the main process (see [Media Pipeline](media-pipeline.md)).

This separation is strict: the renderer never touches the filesystem, the
database, or ffmpeg directly. Everything goes over IPC or the media server.
ESLint enforces the folder boundaries with `no-restricted-imports` in
`eslint.config.mjs`: `src/` imports nothing from `electron/`, Electron, Node
built-ins or main-only packages (renderer tests may use Node built-ins),
`shared/` follows the same rule and also imports nothing from `src/`, and
`electron/` imports nothing from `src/`. Only static imports are checked, not
`import()`.

Web permissions are denied unless listed in `ALLOWED` in
`electron/core/permissions.ts` (clipboard write and fullscreen today), and so
are device requests (HID, serial, USB). A feature that needs another permission
adds it there with the reason; a denial is logged under the `permissions`
scope.

The main process starts in `startApp()` (`electron/app.ts`); nothing in it runs
on import. `electron/main.ts` is only the entry point that calls it with
Meguri's identity: the app name, its one-character mark, the URL scheme, the
GitHub repository the update check looks at, the Microsoft Store product ID
(optional: an app that is not on the Store leaves it out), the prefix of the
environment variables it reads (`MEGURI`, for `MEGURI_ROOT`,
`MEGURI_DISABLE_TRAY` and `MEGURI_UPDATE_REPO`) and the logo bitmaps. Another
app built on this code can call `startApp()` from its own entry point with its own values.
Its renderer is started the same way, by `renderApp()` (see
[Starting the renderer](renderer.md#starting-the-renderer)).
It can also pass `setup`, which runs once right after `registerIpc()` and
before the tray and window appear, with the same `IpcContext` the handler
groups get (both `IpcContext` and `handle()` are exported from
`electron/app.ts`). That is where such an app registers its own IPC handlers
and reaches the workspaces, the query worker and the media server: `mediaBase()`
gives its base URL and `mediaToken()` the `X-Api-Token` its requests need.
`handle()` only knows the channels in `shared/ipc/`, which follow steps 1 to 3 of
[Adding a new IPC channel](#adding-a-new-ipc-channel). The preload whitelist
knows those too, plus the app's `extraChannels` (`invoke` and `events` lists),
which main passes to the preload as process arguments
(`EXTRA_INVOKE_CHANNELS_ARG` and `EXTRA_EVENT_CHANNELS_ARG` in
`shared/ipc/channelNames.ts`), so the renderer still cannot add a channel. A
name that is empty, holds a comma or is a preload-only channel fails startup.
`setup` registers the handlers for its `extraChannels.invoke` with
`ctx.handleExtra(channel, fn)` (`SetupContext` in `electron/app.ts`), which
checks the caller is the app's own page just as `handle()` does and then calls
`fn(raw, event)` with the payload as is: those channels have no schema in
`shared/ipc/`, so the app validates its own input. A channel that is not in
`extraChannels.invoke` throws.
Nothing is on
screen until `setup` settles, so long work belongs in the background. There is
no quit hook: work that writes to the workspaces runs through `ctx.passes` (or
`ctx.scans`), which every quit path stops before the databases close, while a
`before-quit` listener runs after Meguri's teardown on macOS and on an OS
shutdown, and not at all on a Windows log-off.
The `userData` directory is not part of these options: it is `<appData>/` plus the top-level `productName`, or
else `name`, of the package.json Electron loads. Meguri has no top-level
`productName` (`build.productName` does not count), so its data is in
`<appData>/meguri`; an app with its own package.json gets its own directory.

The renderer gets the app name synchronously, not over an IPC channel, so it is
there before the first render: the window passes it to the preload as a process argument
(`webPreferences.additionalArguments`, `APP_NAME_ARG` in
`shared/ipc/channelNames.ts`), and the preload exposes it as
`window.api.appName`. The app's one-character mark (`glyph`, Meguri's 巡)
travels the same way, as `window.api.appGlyph`. The renderer's text uses it through `{app}` in the
locale strings (see [Renderer](renderer.md#internationalization)). The media
server's origin travels the same way too, as `window.api.mediaOrigin`, for the
Content Security Policy below.

Each launch writes how long its startup steps took to `main.log`, as two
`[startup]` lines. Main's (the main script, `ready`, opening the workspaces,
the media server, IPC, the app's `setup`, the window, the library merge when
one runs) is written however startup ends, and says whether it was `ok`,
`failed` or ended by a `quit`. The renderer's (its script, the first render,
the first list) is written when the first list settles, and says how: `list
shown`, `list failed`, `no workspace` or `workspace error`. Each line lists
only the steps reached. Both count milliseconds from main's process start:
main passes its `performance.timeOrigin` the same way, as
`window.api.startupOrigin` (`STARTUP_ORIGIN_ARG`), to the window startup makes
only, and the renderer keeps a flag in session storage so a reload of that
page writes nothing. The steps are marked with `performance.mark()` and
formatted by `shared/startupTiming.ts`.

The renderer's Content Security Policy is in three places:

- `index.html` holds the packaged app's policy.
- `devServerCsp()` in `electron.vite.shared.ts` adds the dev server's own
  sources (`localhost`, its HMR socket) while serving.
- `public/media-csp.js` appends a second policy in the packaged app that allows
  only the media server's port on `127.0.0.1`, which is picked at startup. A
  request must pass both policies, so the second can only narrow the first.

A new source goes into `index.html`, and also into `media-csp.js` when it is
for `img-src`, `media-src` or `connect-src`. A change to `connect-src` also
needs the string `devServerCsp()` looks for, or `npm run dev` stops with an
error saying so.

## IPC type system

The schemas in `shared/ipc/` are the single source of truth for IPC, imported by
both processes so there is nothing to hand-sync.

### Schema and channels

- `shared/ipc/schema.ts` defines the DTO schemas as Zod values. `FileRow`,
  `FileDetail`, `SearchQuery`, and friends each have a `*Schema` Zod value plus
  a same-named `type` inferred from it.
- `shared/ipc/channels.ts` declares the per-channel contract:
  - `ChannelInputs` — a Zod schema per channel, validated at runtime by the main
    process.
  - `ChannelOutputs` — a TypeScript interface giving each channel's return type.
    Outputs are plain types, not Zod schemas, because the renderer trusts data
    coming from main and needs no runtime check.

There are over eighty invoke channels, covering app status, workspace and
collection management, scanning, file search and mutation, folders, the graph,
heatmap and timeline views, play history, duplicates, tags and auto tagging,
scene bookmarks, thumbnail offsets, the update check, logos, custom CSS and CSS
themes, and shell operations (open externally, open folder, copy path, open
URL, toggle DevTools).

`electron/core/types.ts` and `src/ipc/types.ts` are thin re-export shims over the
shared schemas, kept for import-path compatibility; they hold no definitions of
their own.

### Validation

`electron/core/ipcHandler.ts` exposes a `handle(channel, fn)` helper. It first
rejects a call whose sending frame is not the app's own page (`isAppUrl()` in
`electron/core/appUrl.ts`: the bundled `index.html`, or the dev server's origin
when unpackaged; the same check keeps the window from navigating away). It then
looks up `ChannelInputs[channel]`, runs `safeParse()` on the incoming payload,
and only then calls `fn` with the parsed data. Malformed payloads are rejected
here, which makes this a real defense layer even though calls already pass
through the preload whitelist.

### Events

Main-to-renderer messages are sent with `webContents.send(channel, payload)`.
The event channels are listed in `EVENT_CHANNELS` in `shared/ipc/channelNames.ts`
(re-exported from `shared/ipc/channels.ts`):

- `scan:progress` — scan progress updates.
- `thumb:done` — a thumbnail finished generating.
- `scan:done` — a scan job completed (with stats, or an abort/error flag),
  with the `workspaceId` scanned. `stats.skipped` counts the folders and files
  it could not read; when its folder could not be read, it carries
  `errorReason: "root-unreadable"`. Since the startup scan can finish before a
  view listens, `scan_unreadable_workspaces` returns the workspaces whose last
  scan failed that way.
- `workspace:changed` — the workspaces or collections changed: the active one,
  the list (added, removed, reordered, renamed, or given an emoji), or which
  files a collection holds. Not sent when a collection's files are reordered
  (a refetch would undo the order the renderer already shows) or a played file
  leaves Watch Later (it would drop the open file from prev/next); the renderer
  updates its own view for those.
- `update:available` — the update check found a newer release.
- `library:merge` — progress of merging workspaces' metadata into the shared
  library, at startup or when retried (`library_merge_retry`), then its end
  with the workspaces that failed (see
  [The shared library](data-model.md#the-shared-library)).
- `custom-css:changed` — `custom.css` was saved or deleted (see
  [Custom CSS](#custom-css)).
- `css-themes:changed` — a `.css` file in the CSS themes folder was added,
  changed or removed (see [CSS theme files](#css-theme-files)).
- `command:jobs` — command jobs were queued, started, made progress, or ended;
  the ones that changed in one turn come together (see
  [Commands](#commands)).
- `commands:changed` — `commands.json` was saved, deleted, or had a built-in
  command copied into it (see [Commands](#commands)).

### Adding a new IPC channel

1. If the DTO is new, add its Zod schema to `shared/ipc/schema.ts`.
2. Add the channel name to `INVOKE_CHANNELS` (or `EVENT_CHANNELS` for events) in
   `shared/ipc/channelNames.ts`.
3. Add `ChannelInputs.<channel>` and `ChannelOutputs[<channel>]` to
   `shared/ipc/channels.ts`. A compile-time check ensures these match
   `INVOKE_CHANNELS`.
4. Add `handle("<channel>", (input) => ...)` inside the relevant
   `register*Handlers()` under `electron/ipc/`. Handlers are grouped by domain,
   one module each (`status.ts`, `workspaces.ts`, `scan.ts`, `files.ts`,
   `folders.ts`, `graph.ts`, `activity.ts`, `timeline.ts`, `tags.ts`,
   `autoTag.ts`, `bookmarks.ts`, `thumbs.ts`, `shell.ts`, `window.ts`, `updates.ts`,
   `logo.ts`, `customCss.ts`, `cssThemes.ts`); `electron/ipc/index.ts` wires
   them up in `registerIpc()`. Each group but `updates.ts` receives an
   `IpcContext` (`electron/ipc/context.ts`) with what it needs from the main
   process — the `Workspaces`, the query worker client, `emit()`, the
   `ScanManager`, and live getters for the window and media server (its base
   URL and token).
   Shared helpers (`coreById`, `queryTargets`, `scopedCores`,
   `ensureFileInsideRoot`) are in `electron/ipc/helpers.ts`; a handler that
   hands a file path to the OS must resolve it through `ensureFileInsideRoot`
   so the path is checked against the workspace root, and hand on the
   canonical path it returns rather than the stored one, which the OS would
   resolve again. The output type is
   checked against the channel definition automatically.
5. Add `api.<method>` to `src/ipc/client.ts`. Its input and output types are
   inferred from the channel name.
6. Classify the channel in `PEER_ROUTES` (`electron/peers/router.ts`): what it
   does while another PC's workspace is open. Typecheck fails until it is
   there; see [Adding a channel](peers.md#adding-a-channel).

The preload whitelist is built from `shared/ipc/channelNames.ts` at bundle time,
so it stays in sync without a separate manual list.

A channel whose input the renderer must not be able to forge goes in
`PRELOAD_INVOKE_CHANNELS` instead. Those channels are validated and handled like
any other, but they are left off the whitelist: only a dedicated preload function
calls them. `workspace_add_path` is the one such channel. A folder dropped from
the OS reaches the renderer as a `File`; `window.api.addDroppedWorkspace(file)`
resolves its path in the preload with `webUtils.getPathForFile()` and sends it to
main. The renderer never sees the path. Main still re-checks that it is an
existing directory (`droppedDirectory()` in `electron/core/paths.ts`) before
registering it.

## Tray-resident lifecycle

The app lives in the system tray and **does not quit when its window is closed**.
This is an invariant in `electron/app.ts`; preserve it when changing window or
lifecycle behavior:

- The window's `close` event calls `preventDefault()` and hides the window to the
  tray unless the app is quitting (`isQuitting()`, derived from `quitPhase`).
- `window-all-closed` does **not** call `app.quit()` (unless tray support is
  disabled, e.g. in Docker — then closing the last window quits).
- While remote access is listening (`RemoteServer`'s `onListeningChange`), the
  tray icon gets a green dot drawn over the picked logo (`electron/trayBadge.ts`),
  the tooltip says so, and the menu starts with "Remote access is on", which
  sends `settings:open` so the renderer opens `/settings?tab=remote`.
- The app quits via the tray "Quit" menu item, macOS Cmd+Q, or the last window
  closing when tray support is disabled; all go through `app.quit()` and
  therefore `before-quit`, which advances `quitPhase`.
- `before-quit` is a two-pass gate (Linux / Windows): the first pass calls
  `preventDefault()`, runs the async `shutdown()` (hide the window, stop the
  local servers, abort scans, workspace passes and command jobs, dispose the
  query and auto-tagging workers), then closes every
  workspace DB handle and re-enters `app.quit()`; the second pass lets the quit
  proceed. Repeated quit requests during the wait are absorbed, and the wait is
  bounded so a stuck teardown cannot keep the app alive. Once quitting, no scan
  starts and no workspace DB is reopened.
- On macOS `before-quit` tears down synchronously instead (`teardownSync()`):
  cancelling the quit there would also cancel an OS log-out. The same
  synchronous path handles `powerMonitor` "shutdown" (macOS / Linux) and the
  window's `session-end` (Windows shutdown / log-off, which never reaches
  `before-quit`).
- If the renderer process crashes, the main window is reloaded with a growing
  delay, bounded per minute; past that (or on a launch / integrity failure) the
  user is asked to reload or quit instead of being left with a blank window.
- A single-instance lock prevents a second copy from launching.
- Crash reports (`electron/core/crashReports.ts`, packaged builds only, or
  `<PREFIX>_CRASH_REPORTS=1` in development): `crashReporter` writes minidumps
  of every process under `app.getPath("crashDumps")` and uploads nothing. Each
  run writes `<userData>/session.json`, records child process crashes in it,
  and removes it on a clean exit (`will-quit` and `teardownSync()`). The next
  launch turns a marker left behind into a report in
  `<userData>/crash-reports/`: crashed (a dump after the last recorded crash
  is the main process's), or did not exit normally. The window announces it
  once, and Settings → About lists the kept reports. The newest five reports
  and dumps are kept. "Report on GitHub" opens the app's crash report issue
  form (`crashReportForm` in `startApp()`'s options; without one, a report
  can only be copied). The report summarizes each of the run's dumps as text
  (`electron/core/minidump.ts`): the process type, the exception and its
  thread, the module and offset it crashed at, and the `globalExtra`
  annotations (the newest 20 dumps); the newest
  readable dump's module list (file names, versions, build or debug IDs; on macOS
  without the system libraries) closes the report. No memory contents or
  directories go in, and a dump it cannot read gets a one-line note. A dump
  whose process type is `browser` is the main process's crash; one that
  cannot be read is taken for it only if it is more than 10 s after the last
  recorded child crash. The test fixtures are made with
  `scripts/dev/crash-fixture.mjs`.
- The tray and window icons are base64 images the entry point passes to
  `startApp()` (`logos`; Meguri's are in `electron/core/logoAssets.ts`),
  embedded to avoid bundle path-resolution issues.
  Three logo variants exist (`dark` = vermilion kanji, `light` = inverted,
  `enso` = pictorial brush circle with a media card, raster-sourced — no SVG
  master); the choice is persisted as `logo` in
  main's settings (`appConfig.ts`) and switched from Settings via the `logo_get` /
  `logo_set` IPC channels. The renderer mirrors the same choice through
  `useLogo()` (react-query cache), which drives the Settings picker and the
  in-app logo (in the title bar, or atop the workspace rail). The renderer does not bundle the
  bitmaps: it gets them from main as data URLs (`logo_images`,
  `useLogoImages()`).

## Workspace model

Each scan root is a workspace with its own database (the file index and its
keyword index) and thumbnails. The metadata the user curates — favorites,
ratings, tags, bookmarks, play history — lives in one library,
`<userData>/library.sqlite`, that every workspace's connection attaches as
`lib`, so the same content shows the same metadata in every workspace (see
[Data Model](data-model.md#the-shared-library)). The root path is hashed
(SHA1, first 16 hex characters) into a stable ID via
`Workspaces.idFor()` / `pathHash()`; that ID is also the name of the directory
holding the workspace's generated files.

- `electron/core/appConfig.ts` is the lone layer that persists the app's
  settings: `roots`, `activePath` and `workspaceEmojis` (owned by
  `Workspaces`), plus `update`, `logo`, `autoTag`, `customCss`,
  `cssTheme`, `scanExclusions`, `noteTemplate` (the Markdown a new note
  starts from, #345), `home` and `homeLayout` (the two settings of Home, and
  its modules). They live in the library's `app_settings` table (see
  [Data Model](data-model.md#app-settings)), one row per field, so they share
  its daily backup, check and restore. Each owner writes only its own fields
  through `updateConfig()`, which reads the stored settings, applies the change
  and writes the fields that changed in one transaction; writing a snapshot
  back wholesale would revert the fields another owner changed since.
  - Startup runs `maintainLibrary()` before `Workspaces` reads the settings, and
    after the single-instance lock, so a second instance never touches the
    library.
  - On a launch that finds no import record in `app_settings`,
    `<userData>/config.json` (where the settings used to live) is imported once and recorded as
    imported; it is then left in place and never read again, for an older
    version of the app to start from. A `config.json` that cannot be parsed is
    renamed to `config.json.corrupt-<time>` and the app starts from defaults;
    one that cannot be read (locked, no permission), or a library that cannot
    be opened, leaves the app on defaults without writing any setting until
    the next launch. Either way the user is told (`app_status.configProblem`).
    A read that fails later serves the last settings read or saved.
- `electron/core/workspaces.ts` reads the config and caches a `Core` per ID. It
  distinguishes `active()` (the active workspace) from `byId()` (any workspace by
  ID). Code that opens files should be deliberate about which it needs — the
  media server, for instance, resolves by ID so it does not depend on the active
  selection.
- `electron/core/index.ts` defines `Core`, which holds one workspace's `db`
  (with the library attached), `root`, and `dataDir`. `Core.init` moves a
  workspace's own metadata into the library on the first open after the
  upgrade, and catches its keyword index up with tag changes made elsewhere.
  On the first launch after the upgrade, `app.ts` opens every workspace that
  still has to move before scans start, while a modal shows the progress.
- `electron/core/paths.ts` resolves the storage layout; see
  [Data Model](data-model.md#storage-layout).

### The virtual "All" workspace

`All` (`ALL_ID`) is a logical view that searches across every registered
workspace. It has no database of its own;
`electron/core/crossWorkspace.ts` merges, sorts, and paginates the per-database
query results from each `Core` in memory (a single-workspace set takes a fast
path that skips merging). Scanning never targets `All`. Each workspace's results
come from its own file index, joined with the shared library. The play history
is the one list where two workspaces return the same row (an event for content
both hold); the merge keeps it once.

Both the file search and the play history are paged with a keyset cursor:
the next page's cursor is the last row's sort key and workspace, and every
workspace seeks straight past it instead of skipping the rows before it, so a
deep page reads about as much as the first one. For the play history the key is `(playedAt, historyId,
workspaceId)`; a page seeks from the event before the key in each workspace,
so a run of plays collapsed into the previous page's last row stays
collapsed.

A collection in its own order pages by `position` instead: the cursor holds the
place of the first file not read yet. Removing files does not change the place
of the others, so files that leave between two pages (playing one takes it off
Watch Later) make the next page skip nothing.

### Home

Home (`HOME_ID`) is a second virtual workspace: main answers for it exactly as
for `All`, and the renderer shows modules in place of the list (see
[Renderer](renderer.md#home)). Code that asks "is this every workspace?" uses
`spansEveryWorkspace()` (`shared/workspaceIds.ts`), which is true for both;
comparing with `ALL_ID` is right only where the list of `All` is meant. Home is
offered while `home.show` is on and a workspace is registered. Turning it off
while it is active moves to `All`. It is this window's own: `workspaces_list`
leaves it out for phones and other PCs.

`Workspaces.bootstrap()` settles what is active at startup, in this order: the
folder given on the command line or in `MEGURI_ROOT`, Home if `home.startOnHome`
is on, then whatever was active last.

### Folders

A workspace's subfolders are never stored. The "show by folder" option
derives them from `files.rel_path` on every request
(`electron/core/queries/folders.ts`), so moves, renames, exclusions and rebuilds
need no bookkeeping.

- **Path form.** Over IPC and in the renderer a folder is a `/`-separated path
  relative to the workspace, with the root as `""` (`shared/folderPath.ts`,
  validated by `FolderPathSchema`). `rel_path` itself comes from
  `path.relative()` and uses the OS separator, so the main process converts at
  the SQL boundary and nothing else splits on `\`.
- **Range, not LIKE.** "Under `Movie`" is the half-open range
  `["Movie/", "Movie0")` — `0` being the code point after `/`
  (`electron/core/queries/folderRange.ts`). Ending the prefix at the separator
  keeps a sibling such as `Movies` out, needs no escaping of `%` and `_`, and
  stays on `idx_files_alive_rel_path`. Direct children add
  `instr(substr(rel_path, start), sep) = 0`; `start` is counted in code points,
  as SQLite's `substr()` counts characters.
- **Pinned index.** Workspace databases are never `ANALYZE`d, and without
  statistics SQLite prefers `idx_files_alive` (`deleted_at IS NULL`) over the
  range — a walk over every live file, per child folder for the mosaic. The
  folder queries therefore name `INDEXED BY idx_files_alive_rel_path`.
- **Channels.** `folders_list` returns a folder's child folders (with recursive
  counts and up to four preview files each) and its direct file count; a folder
  with no live files left resolves to its nearest ancestor that has some.
  `folder_files` expands selected folders into their files for a bulk edit,
  spending one `MAX_BULK_FILES + 1` row budget across the call. The file list
  itself is the ordinary `files_search` with `SearchQuery.folder`
  (`{ path, recursive }`). All three run on the query worker. So does
  `files_by_ids`, which the selection reads itself again through after a bulk
  edit: it takes the edit's per-workspace targets and returns the list rows of
  those that still exist. A file that is gone is left out, while a workspace
  that cannot be read fails the call, so "not read" is never taken for "gone".
- **Scope.** Folders exist inside one real workspace only. The renderer does not
  offer the "show by folder" option over `All` or a collection; showing a
  folder from elsewhere (a file's detail, a saved search) switches to its
  workspace first.

### Graph view

The graph view draws the current list — any workspace, `All` or a
collection, with the search and filters applied — as a network of files and
the tags they carry. It is built in one call and cached per scope.

- **One payload.** `graph_build` runs on the query worker
  (`electron/core/graph/buildGraph.ts`). Per database it reads the matching
  files in the list's order (`queries/graph.ts`, which reuses files_search's
  `appendSearchConditions`) up to a cap (`GRAPH_MAX_FILES`, 5,000; the payload
  says when it cut), then asks each edge source for relationships among them.
  Several databases merge with the same comparator as the `All` list
  (`comparatorFor`), and a collection sorted by hand keeps its stored order.
  Identical copies are collapsed before the cap, so they do not take places
  meant for other files. Each file also carries its play count (its
  `play_history` rows, all time, one grouped query per database), which the
  renderer can size nodes by.
  The result is column-oriented (`shared/ipc/graph.ts`): a handful of arrays
  rather than one object per node, so thousands of files cross IPC cheaply.
- **Bipartite.** Files link to tags, not to each other, so the edge count grows
  with the number of (file, tag) pairs rather than the square of the files.
  Same-named tags of different workspaces are one node, which is what links
  files across roots in `All`. Identical copies inside one workspace (one
  `meta_key`) are one node. Generated tags (`namespace <> ''`) are included and
  flagged; the renderer hides them by default.
- **Edge sources.** Relationships come from `EDGE_SOURCES`
  (`electron/core/graph/edgeSources.ts`); tags are the only one today. A new
  kind of relationship — AI similarity as weighted file-to-file kNN edges, say
  — is one more `EdgeSource` (its `build()` returns `kind: "file-file"` with a
  `weight` per edge), a wider `EdgeSourceId`, a row in the renderer's
  `EDGE_SOURCE_INFO` for its label, toggle and legend line, and its own look in
  `GraphCanvas`'s edge reducer (which today draws every kind alike). The
  payload and the toggles already carry kinds and weights (the simulation
  uses the links, not their weights, as Obsidian's does). A source
  sees one workspace at a time, so it can link files within a workspace; links
  across workspaces would need the builder to hand it every workspace at once.
- **Layout cache.** Node positions are derived data, kept as JSON beside the
  data rather than in the database (`electron/core/graph/layoutCache.ts`,
  channels `graph_layout_get` / `graph_layout_set`). A real workspace's file is
  `<userData>/roots/<hash>/graph-layout.json`, deleted with the workspace;
  `All` and collections use `<userData>/graph-layouts/<sha1(scope)[:16]>.json`,
  and a collection's goes with it. Node keys are `f:<workspaceId>:<meta_key>`
  and `t:<namespace>:<name>`, so a position survives moves, renames and
  rescans. A save merges into the file (a filtered graph saves only what it
  shows), is atomic, and runs off the main thread's event loop (async file
  I/O, saves to one file queued so none loses the other's keys); a malformed
  file reads as none. The 3D view keeps its own file per scope
  (`graph-layout-3d.json`, or the hash of `<scope>#3d`), with three numbers
  per key; a file of the other dimension reads as none.

### Heatmap

The heatmap ("Contribution graph" in the UI) is a panel over the list that
counts it — any workspace, `All` or a collection, with the search and filters
applied, within the folder shown under the folder view — per calendar day.

- **One query per database.** `activity_days` runs on the query worker
  (`electron/core/activityDays.ts`) with files_search's target resolution, and
  sums the per-database counts (`queries/activity.ts`, which reuses
  `appendSearchConditions`). A request names a metric and a range of days
  (at most `ACTIVITY_MAX_DAYS`); only days with something on them come back.
- **Metrics.** `played` counts the files with a `play_history` row that day,
  `captured` dates a file by `captured_at`, `created` by `btime`, and `added`
  by `created_at`. A file whose column is NULL is on no day, and a file counts
  once per day however often it was played.
- **A day is a date range.** Each metric has a pair of `SearchQuery` range
  fields (`ACTIVITY_RANGE_FIELDS`: `playedFrom`/`playedTo`, `capturedFrom`/
  `capturedTo`, `btimeFrom`/`btimeTo`, `addedFrom`/`addedTo`) testing the same
  column the counts read. Picking a day, or dragging across several, sets that pair, so a cell's number is
  the length of the list the range gives (identical copies included, as the
  list shows them), which `activityDays.test.ts` pins per metric. The counts
  drop the shown metric's own pair from the query; other metrics' ranges
  narrow them like any condition. A folder scope in the query is kept (a
  collection, which has no folder view, drops it as `files_search` does).
- **Local days, one calendar.** Days cross IPC as `YYYY-MM-DD` strings
  (`shared/day.ts`) and are resolved in the main process's time zone, so the
  renderer never sends timestamps. The SQL only selects timestamps in the
  range; they are put into days in JavaScript, against the same local
  midnights a picked day's range is built from. SQLite's `'localtime'` is
  deliberately not used: it does not agree with `Date` for every year or on
  every platform, and a file would land in a cell whose list leaves it out.

### Timeline

The timeline is the list cut into calendar days. The files come from
`files_search` sorted by the axis (`captured`, `btime` or `addedAt` for the
"added" axis, newest first; NULLs last make the "No date" tail); only the
counts are its own.

- **One query per database.** `timeline_counts` runs on the query worker
  (`electron/core/timelineCounts.ts`) with files_search's target resolution
  and sums the per-database counts (`queries/timeline.ts`, which reuses
  `appendSearchConditions`). A request names an axis; back come the days
  holding at least one file, newest first, as `YYYY-MM-DD`, and the number
  of files with no date on the axis. The counts and `undated` add up to the length of the list the same
  query gives, which `timelineCounts.test.ts` pins.
- **The axis's own range stays.** Unlike the heatmap's counts, the axis's
  date range in the query narrows the days: the timeline is the list that
  range gives, cut up. Paging and the sort are ignored.
- **Local days, one calendar.** Days cross IPC as `YYYY-MM-DD` strings
  (`shared/day.ts`) in the main process's time zone. As for the heatmap, the
  SQL only selects timestamps and they are put into days in JavaScript
  against local midnights worked out by `Date`, not SQLite's `'localtime'`,
  so a file is on the day whose date range lists it.
- **Jumping to a day.** The renderer reads the list from a day's head with
  an ordinary keyed cursor: the day's last second as the sort value,
  and the empty string as the workspace id, which sorts before every real one
  so the seek keeps every file on that second (`tie: "all"`). The tail of
  undated files is reached with a null value. Nothing in the search changed
  for this; the test above checks the cursor over one and several workspaces.

## Collections

Two unrelated mechanisms group files. They differ in where they persist and who
owns them, so keep them distinct.

### User collections

Manually curated virtual folders that span workspaces. They are stored in the
library's `collections` and `collection_items` tables (see
`electron/core/collectionStore.ts` and
[Data Model](data-model.md#app-settings)), and each item references a file by
`workspaceId + fileId`. A file keeps its id across moves, renames and index
rebuilds (a rebuild soft-deletes the rows and the rescan revives them in place),
so these references stay valid. The exception is identical copies moved at
once: which is which cannot be told, so they are inserted with new ids (see
[the media pipeline](media-pipeline.md#walk-and-incremental-sync)). The main
process is the source of truth, manipulated through the `collection_create` /
`collection_remove` / `collection_reorder` / `collection_reorder_items` /
`collection_set_emoji` / `collection_rename` / `collection_add_file` /
`collection_remove_file` IPC channels. Note the two distinct reorderings:
`collection_reorder` orders the collections themselves, while
`collection_reorder_items` orders the files inside one — that item order is
what the `manual` sort reads. The UI lives in
`src/components/WorkspaceRail.tsx` and related components.

### Smart collections

Saved searches: a named `SearchQuery`. They are stored in the library's
`smart_collections` table (`electron/core/smartCollectionStore.ts`; see
[Data Model](data-model.md#app-settings)) and changed through the
`smart_collections_list` / `smart_collections_import` / `smart_collection_add` /
`smart_collection_remove` / `smart_collection_set_default` IPC channels, each
of which answers with what is stored. The schema is `SmartCollectionSchema` in
`shared/ipc/schema.ts`, the normalization in `src/lib/smartCollections.ts`, the
hook in `src/hooks/useSmartCollections.ts` (one React Query cache entry, so
every user of the hook reads the same state), and the UI in
`src/components/SmartCollectionsMenu.tsx`. `renderApp()` loads them before the
first render, so the list opens on the default one and the menu never shows
empty while they load. A query is passed through
`cleanSearchQuery()` to drop empty fields before it is stored. A folder below
the root is kept as `folder: { path, recursive: true }` and saved together with
the collection's `workspaceId`, since a folder path means nothing outside its
own workspace; a folder with no workspace to place it in is dropped. Opening
such a search switches to that workspace and browses the folder by folder.

One saved search can be marked as the default (the star in the menu; stored as
`is_default` on its row). Its conditions and sort become Home's initial filter
at launch (`initialFilter()`), and "Clear all" returns to them — or empties the
filter once it already shows exactly them (`clearAllTarget()` in
`src/lib/searchConditions.ts`); removing the sort chip restores its sort. The
default applies in every workspace, so its folder and a manual sort, both
bound to one place, are left out (`defaultQueryOf()`). The hook is owned by
`FilterBar`, which passes it to the menu, so the menu and "Clear all" read the
same state.

## Custom CSS

The user stylesheet lives at `<userData>/custom.css` and is layered over the
theme. Main owns the file, its watcher, and the on/off switch; the renderer only
injects what it is given.

- `electron/core/customCss.ts` reads the file, writes the template (never over
  an existing file), and watches it. The watcher is on the directory, not the
  file, because editors that save by renaming a new file over the old one would
  end a watch on the file after the first save. Events are debounced so one save
  is read once. Because macOS can drop events made just after a watch starts,
  the directory is also compared once with a snapshot taken at registration.
  A watch that is already running is not checked again, though macOS rebuilds
  its event stream whenever any watch starts or stops (such as when custom CSS
  is switched): a save at that moment shows only after the next save.
- The switch is persisted as the `customCss.enabled` setting (off by
  default) and works whether or not the file exists. The watcher runs only while
  it is on.
- `electron/ipc/customCss.ts` handles `custom_css_get`,
  `custom_css_set_enabled`, and `custom_css_open`, and emits
  `custom-css:changed` with the new contents on every save or deletion.
- `useCustomCssStyle()` (mounted once in `App`) writes the contents into a
  `<style id="meguri-custom-css">` appended to `<head>` after the theme
  variables, via `textContent`. `useCustomCss()` shares the state through the
  react-query cache with the Settings section.
- The themes declare `--c-*` on `html[data-theme="<id>"]`, so overrides must
  match at least that specificity; the template documents this.
- `useAppearanceAttribute()` sets `<html data-appearance="light|dark">` so a
  stylesheet can write light and dark variants. What a stylesheet may rely on
  is listed in [Theming Meguri with CSS](theming.md#public-api).
- The CSS is loaded asynchronously, so on startup the plain theme can show for
  a moment before the stylesheet applies.

### CSS theme files

A second, optional layer sits between the base16 scheme and `custom.css`: one
theme file picked from `<userData>/themes/*.css`.

- `electron/core/cssThemes.ts` lists the folder (plain `.css` names only, so a
  pick can never resolve outside it), names each file from an `@name` line in
  its leading comment, and reads the picked one. The folder watch shares
  `electron/core/watchDirectory.ts` with `custom.css`; it runs for the whole
  session, since a file added while nothing is picked must still reach the
  list.
- The pick is the `cssTheme` setting (null for none). A picked file that
  disappears reads as none without clearing the stored pick, so it comes back
  with the file.
- `electron/ipc/cssThemes.ts` handles `css_themes_get`, `css_theme_select`
  (validated as a plain `.css` name, then checked against the listing) and
  `css_themes_open_folder`, and emits `css-themes:changed` with the whole state
  (list, pick, contents) on any change in the folder.
- `useCssThemeStyle()` writes the picked theme into
  `<style id="meguri-css-theme">`, inserted before `custom.css`'s element so
  that `custom.css` wins at equal specificity.

### Pets

The pet can be a character in the Codex pet format: a folder with a `pet.json`
and a spritesheet.

- `electron/core/codexPets.ts` looks in `<userData>/pets` and in Codex's own
  folder (`$CODEX_HOME/pets`, else `~/.codex/pets`), which is only read and
  never created. An id is `<source>:<folder>`; the manifest's `id` is not used.
- A folder is skipped, with a line in the log, unless its manifest is a JSON
  object of at most 64 KB naming a `.webp` or `.png` of at most 20 MB. Both files
  have to be inside the folder: as written, before the disk is touched (on
  Windows, looking at a UNC path connects to its host), and once links are
  resolved. The renderer checks the image's size before it decodes it.
- `electron/ipc/pets.ts` handles `pets_list` and `pets_open_folder`. The list
  carries no paths. Nothing is watched: the renderer lists again when the window
  gets the focus. Paired devices reach neither the channels nor the sheets.
- The media server serves the sheets
  ([media-pipeline.md](media-pipeline.md#media-server)). An id from a URL
  is only used once it is found in the folder's listing.

## Commands

A command runs a program on the selected files (#713). It is data, not code:
`CommandSchema` in `shared/commands.ts` defines a name, a program (an absolute
path, or `{ffmpeg}` / `{ffprobe}` for the bundled ones), an argument list with
placeholders, whether it runs once per file (`each`) or once for all of them
(`all`), and the kinds of file it applies to. The schema checks the
placeholders when a command is loaded, so a typo fails there rather than
reaching the program.

- **Trust boundary.** The renderer names a command and the files
  (`command_run` takes a command id and the files, one entry each in the
  order they were picked); what runs is the main
  process's own definition, and each path is resolved by `byId()` and checked
  to be inside its root. Nothing the renderer sends becomes a program or an
  argument.
- **No shell.** `electron/core/commands/process.ts` starts the program with an
  argument array, nothing on stdin (a prompt ends the run instead of hanging
  it) and its own process group on POSIX. Cancelling stops the whole tree: the
  group on POSIX, `taskkill /T` on Windows. The end of stdout and stderr is kept
  for showing why a run failed.
- **Output files.** `{output:.ext}` is a hidden temporary name in the output
  folder (next to the original unless the command has an `outputDir`),
  `.meguri-part-<random>.mov`, which scans skip like any name starting with
  `.`. It leaves out the original's name, which with the marker could pass the
  255-byte limit of a file name where the final name fits. A run that
  succeeds moves it to the first free name
  (`clip.mov`, `clip (1).mov`, …) through a hard link, which never replaces an
  existing file; where hard links are not supported, a check and a rename. A
  failed or cancelled run removes it. New files are not added to the library
  until the next scan.
- **Jobs.** `CommandJobs` (`electron/core/commands/jobs.ts`) runs one job at a
  time across every workspace: one per file for `each`, one for the whole
  selection for `all`. `command_run` and `command_preview` take the files one
  entry each, in the order picked, rather than grouped by workspace like the
  bulk edits, so `{paths}` keeps that order across workspaces. A request is
  refused as a whole when the command or a
  file is unknown or a file is of a kind the command does not apply to; a file
  that cannot be resolved when its turn comes fails on its own. Quitting and
  removing a workspace cancel the jobs they touch and wait for the running one.
  A workspace being removed takes no new job until its removal is over
  (`cancelWorkspace` … `releaseWorkspace`), since its files stay reachable
  while the rest of the removal runs. The jobs that change in one turn of the
  event loop reach the renderer together, so queuing or cancelling thousands
  is one `command:jobs` event.
  Jobs live in memory only; the last 100 finished ones are kept for
  `command_jobs`.
- **Progress.** A job running the bundled ffmpeg on one file whose duration
  the library knows reports how far it has got (`CommandJob.progress`, 0 to
  1): Meguri puts `-progress pipe:1 -nostats` before the command's arguments,
  unless they ask for `-progress` themselves, and divides `out_time_us` by the
  duration (`electron/core/commands/progress.ts`). Stdout then carries only
  those reports, so it is read for them instead of being kept for a failed
  run's output. Reports reach the renderer at most every 500 ms. Another
  program, an `all` command or an unknown duration shows only "running".
  While jobs are left, the status bar and one toast follow them (a loading
  toast, which cannot be closed or time out); when the queue runs dry, the
  same toast says how it went and closes as any other.
- **Built-in commands.** `electron/core/commands/builtins.ts` holds the
  commands Meguri ships, in the same format: audio to PCM with the video
  copied, DNxHR HQ and ProRes 422, each with PCM audio in MOV. The renderer
  shows their names translated by id (`src/lib/commands.ts`).
- **In the renderer.** `commands_list` gives what each command is called and
  which kinds of file it applies to, never what it runs, with the state of
  commands.json. The file menu and the
  selection bar offer the commands every target is a kind of. The status bar
  (`CommandJobsStatus`) follows the `command:jobs` events into the
  `command_jobs` cache, lists the jobs, stops one (`command_cancel`) and shows
  a done job's new file in the file manager (`command_job_reveal`, which takes
  a job id: the path is the one the job wrote).
- **The user's commands.** `<userData>/commands.json` holds
  `{ "commands": [...] }`, edited in the user's own editor
  (`electron/core/commands/userCommands.ts`). `CommandRegistry`
  (`registry.ts`) holds the built-in commands and the user's, and reads the
  file again whenever it changes (`commands:changed` carries the new
  `CommandsState`). A leading byte order mark, which some Windows editors
  write, is ignored. A file that is not JSON gives no commands; a command that
  fails a check, repeats an id or takes a `builtin.` one is skipped on its own,
  with the reason shown in Settings → Commands. The schema is strict, so a
  misspelled field is an error rather than left out. The renderer cannot write
  the file: `command_copy_builtin` takes a built-in's id and a name, and main
  appends that built-in's own definition. A queued job keeps the definition it
  was queued with.
- **Output folder.** A command's `outputDir` is where `{output:…}` writes:
  absolute, or relative to the file's folder (no `~`, no placeholders, so a
  file name never decides where a file goes). A missing folder inside the
  file's own is created at the run, since what it is made under exists. Any
  other missing one refuses the run, absolute or relative with `..` climbing
  out: it may be on a drive that is not mounted, and creating it would write
  onto the mount point. The temporary file is made in that folder, so the move
  to the final name stays on one file system.
- **Confirmation.** Every run is confirmed first (`useRunCommand`).
  `command_preview` works out each output folder, its state and the names
  planned in it with the functions the run uses (`output.ts`), counting the
  files there and the earlier files of the same run; a missing folder disables
  **Run**. The names are a plan: the final one is picked when the file is
  done. A command without `{output:…}` shows its program instead. The preview
  carries the reading of `commands.json` it was worked out from (`revision`),
  and `command_run` is refused for another, so an edit while the dialog is
  open cannot run something other than what it showed. The revision goes up
  only when a reading finds other commands, so the watcher reading the same
  file again (after a copy, or an editor's save firing twice) refuses nothing.
- **Programs outside the app.** `externalCommandPrograms: false` in
  `startApp()`'s options limits commands to the bundled programs, for a build
  that cannot start others.

## Remote access

An opt-in HTTPS server lets paired devices read the library of shared
workspaces from another machine. It is **off by default**, and read-only except
for the few edits a phone can make (below). This
section covers the host; the phone page is a separate client. It lives in
`electron/remote/`, started from `electron/app.ts`, with its settings handlers
in `electron/ipc/remoteAccess.ts` and the Settings tab in
`src/routes/Settings/RemoteAccessSection.tsx`. Settings are the `remoteAccess`
part of the app config (`enabled`, `port`, `sharedWorkspaceIds`, `shareAll`,
`playbackControl`, `devices`), written only through `electron/remote/config.ts`.

- **Listening.** `RemoteServer` ([server.ts](../electron/remote/server.ts))
  binds one server per private or Tailscale address the host has, never a
  wildcard ([ranges.ts](../electron/remote/ranges.ts)). Addresses of virtual
  interfaces (by name: `docker`, `br-`, `veth`, `virbr`, VMware and VirtualBox
  host adapters, Hyper-V's own switches) and link-local ones are skipped, and
  counted for the settings; each address carries its interface name. A phone
  is told an interface's IPv6 address only when it has no IPv4 one. Each
  device records the host it paired through (the TLS server name, else the
  local IP). One address failing
  to bind leaves the others up. A timer re-reads the interface list, so a new
  address is picked up without a restart. The certificate is self-signed,
  created on first use and kept ([cert.ts](../electron/remote/cert.ts)); its
  fingerprint is shown at pairing so a device can pin it.
- **Tailscale certificate.** Opt-in (`remoteAccess.tailscaleCert`, default
  false). [tailscale.ts](../electron/remote/tailscale.ts) runs the Tailscale CLI
  with `execFile` (no shell, 60 s timeout): it finds the binary (`PATH`, then
  the standard install locations per platform), reads `tailscale status --json`
  for the machine's `ts.net` name and `CertDomains` (HTTPS is on when the name
  is listed), and runs `tailscale cert` to write `remote-ts-cert.pem` and
  `remote-ts-key.pem` into the config directory. Failures are sorted into
  `not-found`, `not-connected`, `https-disabled`, `not-permitted` and `error`.
  [tailscaleCert.ts](../electron/remote/tailscaleCert.ts) is the holder: it
  reads the files into a secure context, keeps the last result as the status
  Settings shows (no subprocess when Settings opens; "Check again" runs a
  refresh), and `drop()` forgets the certificate and deletes both files. A
  failed refresh keeps an already loaded certificate until it expires.
  Each listener keeps the self-signed certificate as its default; on a Tailscale
  address an `SNICallback` asks the holder per handshake and returns the
  Tailscale context only when the requested name equals the certificate's name.
  A connection by IP sends no SNI and gets the self-signed one, and LAN
  listeners never use the holder. Because it is asked per handshake, a renewed
  certificate applies without rebinding. `RemoteServer` refreshes when it
  starts, when the switch turns on and then once a day (on its resync timer),
  and only while remote access is on; turning the switch off drops the copy
  even when remote access is off. The certificate is "in use" when it is loaded,
  not expired, and a Tailscale address is bound; only then do the pairing link,
  QR code and phone-app link for Tailscale addresses use
  `https://<name>:<port>/` (the IPv4 and IPv6 entries collapse into one)
  in `electron/ipc/remoteAccess.ts`. Otherwise they use the Tailscale IP as
  before, and the pinned self-signed fingerprint is unchanged.
- **Request flow.** Each request goes through the same steps in order: the
  peer address must be in an allowed range (`403`); while the feature is off
  every other request is `503`. `GET /api/hello` and `POST /api/pair` need no token.
  Every other route needs a valid device token (`401`). `POST /api/call/<channel>`
  also needs the `X-Meguri: 1` header (`403`) and a JSON body. A channel not in
  `REMOTE_CHANNELS`, or a workspace that is not shared, is `404`. Settings are
  read on every request (a call reads them again once its body has arrived), so
  a revoke, an unshare or turning the feature off takes effect at once;
  revoking also destroys the device's open sockets. A library put back from a
  copy, which may predate a revoke, comes with remote access off and no
  paired devices (`libraryBackup.ts`). Each accepted request records the
  client address and time on the device (`lastAddress`, `lastSeenAt`),
  written at once when the address changes and otherwise at most once a
  minute per device, so the settings can show where each device last
  connected from.
- **Pairing and tokens.** `POST /api/pair` redeems the one-time secret from
  the QR code ([pairing.ts](../electron/remote/pairing.ts): one live secret,
  five minutes, no cap on wrong secrets) and answers with a device token in an
  `HttpOnly` cookie. Another Meguri redeems a secret of its own
  (`peerPairing`, a second `PairingCodes`), and which one matched sets the
  device's `kind` (`phone` or `pc`). Only the token's hash is stored
  ([tokens.ts](../electron/remote/tokens.ts)). The renderer never sees it
  (`remote_access_get` leaves it out).
- **Channels.** `POST /api/call/<channel>` takes
  `{ workspaceId, input }` and runs the entry of that name in
  `REMOTE_CHANNELS` ([channels.ts](../electron/remote/channels.ts)). The
  workspace is the target: the handler opens it by ID, and an input that names
  a different `workspaceId` is refused. `workspaces_list`, `theme_get`, `theme_css_get`, `home_get` and `logo_image` are the
  global channels: they take no workspace (a phone cannot know an ID before
  listing them), open none, and `workspaces_list` returns the shared ones.
  The shared set comes from one function, `sharedIds`
  ([shared.ts](../electron/remote/shared.ts)), which also covers "share all".
  With two or more shared workspaces `workspaces_list` leads with an `ALL_ID`
  entry, and `files_search` with that `workspaceId` merges the shared ones, each
  row carrying its own `workspaceId`. The `all` channels also accept
  `collection:<id>`, resolved on each call to the collection's items in shared
  workspaces (404 when it is not listed).
  `workspaces_list` also returns the host's collections (`collections`),
  built by `sharedCollections` ([shared.ts](../electron/remote/shared.ts)) from
  `RemoteDeps.collections` on each call: a collection is listed when it has a
  file in a shared workspace, Watch Later even when empty, and none when
  nothing is shared. Each listed one carries only its items in shared
  workspaces, in the host's order, with `active: false`; nothing is cached.
  `logo_image` returns the app logo picked in Settings as a PNG data URL, read
  on each call from the config and the bundled logo images (nothing is stored
  for it).
  `theme_get` returns the desktop's last reported theme, or `null` before the
  first report. The desktop renderer sends that report over the
  `remote_theme_report` IPC channel ([remoteThemeReport.ts](../src/themes/remoteThemeReport.ts)):
  the resolved `--c-*` colors of both appearances of the shown theme family,
  re-sent when the theme changes. The appearance the window is not showing is
  read in a hidden iframe that copies the page's CSS text and carries that
  variant's `data-theme` / `data-appearance`, so the window never changes. The
  phone shows the set matching its own `prefers-color-scheme`, or the appearance
  picked in its "Aa" panel. The main process only keeps the
  latest one ([theme.ts](../electron/remote/theme.ts)).
  `theme_css_get` returns the picked CSS theme and `custom.css` as text, read
  from disk on each call, for the phone to apply over those colors. It is
  `phoneOnly`: a paired PC gets `404`, and it is left out of the protocol hash.
  `home_get`, `phoneOnly` too, returns what the phone's Home follows: "Show
  Home", "Start on Home", "Resume where you left off" and the shared workspaces whose
  folder the last scan could not read. "Resume where you left off" is kept by the window,
  which reports it over `remote_resume_report`, as it does the theme. For a
  tablet it also has the layout of the desktop's Home and the smart collections
  that layout uses, with their conditions. One limited to a folder is left out,
  and so is one that holds a workspace path, which would fail the whole answer.
  `theme_css_get` is apart from `theme_get` so that a stylesheet the path scan below refuses
  does not cost the phone its colors. The output is parsed through the
  entry's output schema, which drops fields by omission, and then scanned for
  any workspace root path. A response that still holds one fails closed with
  `500` and is not sent. A channel not in the table is `404`.
- **Media.** `GET /ws/<workspaceId>/<thumb|media|frame|waveform|download>/<fileId>` (the same path the
  local media server uses, so the desktop URL helpers work with the host's
  origin) is relayed to the local media server ([relay.ts](../electron/remote/relay.ts)),
  which stays on loopback. The relay adds the media token itself, forwards the
  query string (so `/media` takes what the media server takes) and the
  `Range` and revalidation headers, and drops hop-by-hop and CORS headers.
  It adds `Content-Security-Policy: sandbox; default-src 'none'`, so media
  opened as a page runs nothing on this origin. It ends the upstream request when the phone goes away. The route serves only
  the workspaces in the shared set from `sharedIds`
  ([shared.ts](../electron/remote/shared.ts)) and answers `404` for any other
  ID, including `ALL_ID`; a peer's workspace for a phone is the exception
  below.
- **Other PCs for a phone.** A phone also sees, read-only, the PCs this host is
  connected to ([Other PCs](#other-pcs-peers)), through the host. Only a device
  of kind `phone` is relayed; a `pc` caller gets an empty `peers` list and `404`
  for a peer's workspace. What a phone may see is its own share set
  ([peerShare.ts](../electron/remote/peerShare.ts)), separate from `sharedIds`.
  The checks, their order and the status codes are in
  [The phone relay](peers.md#the-phone-relay).
- **A phone's edits.** A phone can set Watch Later, favorites and ratings, with
  no setting: pairing grants it. The channels are the desktop's
  (`file_set_favorite`, `file_set_rating`, `collection_add_file`,
  `collection_remove_file`), marked `write` in `REMOTE_CHANNELS`. A `write`
  channel answers `404` to a `pc` caller, for another PC's workspace, and for
  `ALL_ID` or a collection as the target; its input is narrower than the
  desktop's (a whole rating from 0 to 5, Watch Later only) and names a file that
  exists. `RemoteDeps.edits` then tells the window: `workspace:changed` for
  Watch Later, `file:meta-changed` for a favorite or rating
  ([useFileMetaSync.ts](../src/hooks/useFileMetaSync.ts)).
- **What a phone opens and plays** (#1156) is recorded as if it had been on the
  desktop, with no setting, through three more `write` channels:
  `file_record_open`, `file_record_play` (which takes the file off Watch Later)
  and `file_save_position` (through the desktop's own `PositionWriter`, so that
  clearing the history leaves nothing held). `file_get` records nothing, since a
  paired PC reads it too. The window hears of each over `file:meta-changed`, but
  of a position only when it settles (a pause, the end, closing).
- **A phone's control of playback** (#851). `playback_get` and
  `playback_command` are global channels marked `control` (and `phoneOnly`):
  a `pc` caller gets `404`, and so does every phone while the
  `remoteAccess.playbackControl` setting (Settings → Remote access → "Let
  phones control playback") is off (the default), read on each
  call. What they drive is the owner of the OS media session
  ([useMediaSession.ts](../src/hooks/useMediaSession.ts)), the player the
  media keys reach, and the app's volume
  ([useVolume.ts](../src/hooks/useVolume.ts)). The desktop renderer reports
  that state over `remote_playback_report` whenever it changes, leaving out a
  position that runs on as expected
  ([playbackReport.ts](../src/remote/playbackReport.ts)); main keeps the last
  report ([playback.ts](../electron/remote/playback.ts)), runs its position on
  for `playback_get`, and forgets it when the page navigates anew, so both
  channels are `503` until the new page reports. A playing file outside the
  shared workspaces comes back with no name or file and `hidden: true`.
  `playback_command` checks the command (a `play_file` names a file of a shared
  workspace of this host, a video or audio; `404` otherwise) and hands it to
  the window as the `remote:playback-command` event with the device's name,
  which the window shows in a toast
  ([playbackCommand.ts](../src/remote/playbackCommand.ts)). A video opens in
  the file's detail view at the time asked for, and main shows and focuses the
  window first; audio plays in the bar and leaves the window as it is. The
  other commands run on the session's owner. `host_get` (`phoneOnly`, not
  `control`) names the PC (its host name) and says whether the setting is on,
  so a phone offers control only where it may.
- **Web app manifest.** `GET /manifest.webmanifest` answers
  ([manifest.ts](../electron/remote/manifest.ts)) with the manifest for the
  logo picked on the desktop, so Android Chrome can install the phone app. It
  needs no token (the install check sends none) but an allowed address, and is
  `no-cache` so a new pick shows on the next check. The icons it names ship in
  the phone build under `/icons/`.
- **Phone app.** `GET` of any other path is looked up in the phone build,
  which [static.ts](../electron/remote/static.ts) reads into memory once
  (`/` and `/pair` are `index.html`). It needs no token but still an allowed
  address. Lookups are exact keys of that map, never a path joined onto a
  directory. HTML carries a strict CSP; `/assets/*` is cached for a year.
  Unknown paths are `404`.
- **Protocol version.** `GET /api/hello` answers `REMOTE_PROTOCOL`
  ([protocol.ts](../electron/remote/protocol.ts)). A test hashes the JSON
  Schema of every remote channel's input and output, except the phone-only
  ones (`write` and `phoneOnly`), and compares it with
  `REMOTE_SCHEMA_HASH`, so the wire contract cannot change by accident.

### Allowing a channel remotely

A channel is unreachable from a device until it has an entry in
`REMOTE_CHANNELS`. To add one:

1. Add the entry with `input` and `output` schemas and `run`. Reuse the
   channel's schema from `shared/ipc/` for the input. For the output, derive
   from the shared schema and `omit()` every host-only field (a path, a
   setting, anything the phone has no use for) rather than returning the
   renderer's DTO as it is.
2. If a field can hold a host path in a nested value (`meta.format.filename`
   from ffprobe is one), copy it without that value in `run`. The path scan is
   a last guard, not the way to clean a response.
3. Run the tests. `protocol.test.ts` fails with the new hash. Set
   `REMOTE_SCHEMA_HASH` to the hash it prints, raise `REMOTE_PROTOCOL` if a
   release has already shipped the old one, and say so in the pull request.

What a remote channel must never do:

- open a workspace other than its target (`byId()` for another ID, or
  `list()` followed by opening each);
- write to a workspace DB, including bookkeeping such as `recordAccess`, unless
  it is marked `write`. Such a channel is an edit or a record the privacy
  policy and Settings name, takes only the values it needs, and checks that the file
  exists before it stores anything;
- return a host path, a file system listing, or anything that lets a device
  name a path (it names a file by ID only).

The Settings handlers (`remote_access_*`, `remote_pairing_start`,
`remote_open_codes` (the app's address per reachable address, without a secret),
`remote_device_revoke`) are ordinary IPC channels for the renderer, not
remote channels.

## Other PCs (peers)

Meguri can open, read-only, the shared workspaces of another PC's Meguri: the
same host that serves phones (see [Remote access](#remote-access)) answers a
paired PC as a device of kind `pc`. The feature is off by default
(`peers.enabled`) and lives in `electron/peers/`. A peer's workspace is
`remote:<peerId>:<hostId>` ([workspaceIds.ts](../shared/workspaceIds.ts)); the
renderer calls the same IPC channels for it as for a local one, and the peer
router decides per channel (`PEER_ROUTES`) whether a call is forwarded to the
host, answered with "nothing", refused, or run locally. Media goes through the
local media server, which relays it to the host. A host also relays its peers
to its phones, one hop at most.

[Other PCs (peers)](peers.md) is the full reference: pairing and the pinned
certificate, the client and its statuses, workspace IDs, routing, media, the
phone relay, Settings, and what a new channel needs.
