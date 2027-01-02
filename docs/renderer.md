# Renderer

The renderer is a React + TypeScript app under `src/`, talking to the main
process over `window.api`. This document covers its routing, provider stack, data
fetching, internationalization, the title bar, theming, and content zoom.

## Routing

Routing uses `createHashRouter` (`src/appRouter.tsx`); a hash router is the stable
choice inside a webview. `/` (`src/routes/Home/`) is the parent route, and
`file/:id` (`src/routes/MediaDetail/`), `discover` (`src/routes/Discover/`),
`play` (`src/routes/Player/`), `history` (`src/routes/History/`),
`duplicates` (`src/routes/Duplicates/`), `missing` (`src/routes/Missing/`),
`tags` (`src/routes/Tags/`),
`auto-tag` (`src/routes/AutoTag/`), and `settings` (`src/routes/Settings/`)
are its **children**. `auto-tag` and `settings` are rarely opened, so they use
the route's `lazy` and load on first visit; the router waits for the module
before it navigates, so they need no `Suspense`. Home renders an
`<Outlet />`, so these children mount as modals **on top of** the list, which
stays mounted underneath. The file detail can alternatively dock as a **side
peek** — a sheet docked beside the list as a flex sibling, so the list narrows
and stays fully usable along with the toolbar and the bottom player bar
(`MediaModal`'s `presentation` prop). Its left edge is a drag handle; the
choice, the modal size and the peek width are all remembered in
`localStorage`. While the peek is docked, the grid, the list, the timeline and
the filmstrip mark the file it shows (`aria-current="page"`, a primary border) and scroll
it into view once each time the file changes (`useScrollToPeek`), so
prev/next in the peek or a file opened from elsewhere does not leave the list
behind. A file outside the pages loaded at that moment is not scrolled to,
even once its page loads later; it is marked from then on.

A modal's frame closes itself on Esc (unless a layer on top already took the
key) and keeps keyboard focus inside with `useModalFocus`
(`src/hooks/useModalFocus.ts`): focus moves into the panel (`tabIndex={-1}`) on
open, Tab cycles inside it, and focus returns to the opener on close. The
dialog element is named with `aria-labelledby` pointing at the title the route
renders. The peek is not a modal, so it does neither.

Each route is a directory: `index.tsx` is the entry point and composes the
route, sitting alongside its companion components and hooks — for example
`src/routes/MediaDetail/MediaModal.tsx`,
`src/routes/MediaDetail/VideoPlayer.tsx`,
`src/routes/MediaDetail/useDetailMutations.ts` (every write to the file but
the note, which `useNoteWriter.ts` saves as the user types), and
`src/routes/Player/usePlayerKeys.ts` (the playlist's keyboard control). Keep
mechanics in such hooks and components; `index.tsx` should stay a composition.

One immersive view is not a route: the image comparison (`src/compare/`),
opened from the selection bar for exactly two images. It keeps the pair it
opened with and sits over the list as Discover does. Home reads
`useImmersiveViewOpen()` so the list's keys stand down while it is up. The
alignment runs in `align.worker.ts` with OpenCV.js (`@techstark/opencv-js`,
about 15 MB in its own chunk, so it loads only when a comparison opens):
`alignImages.ts` places B in A by a scale and an offset (no rotation),
correlating the images' edges rather than their shades (`edges.ts`; a dark
and a light theme of one screen invert most shades but keep every edge in
place). Three searches each guess the placement: `searchContained.ts` finds
one image inside the other at scale 1 (a crop of any size),
`searchCoarse.ts` tries B as a whole at quarter-octave scales from a quarter
to four times, in A padded with a margin of no edges, and
`searchFeatures.ts` pairs up ORB features (RANSAC over scale and offset).
`refine.ts` measures every guess the same way at full size, with a patch in
each half of the overlap whose distance apart gives the scale to a fraction
of a pixel, so the scores compare and the highest wins. A new search only
has to return guesses. On the view's side, `geometry.ts` holds the
placement's arithmetic (span, overlap, the inverse for a swap) and
`modes.ts` the layer styles of each way to look. Zoom and pan behave as
the file details' image and video do (`src/hooks/usePanZoom.ts`, with the
math in `src/lib/panZoom.ts`): Ctrl+wheel zooms toward the pointer, a
double-click toggles fit and actual pixels, and a drag pans, clamped at the
edges. The box that holds both images is what is fitted, 100% is actual
pixels of A, and pixels past 2× are drawn unsmoothed.

The renderer's CSP (`index.html`) does not reach this worker: OpenCV.js
compiles its wasm there without `'wasm-unsafe-eval'` in the packaged app
(`e2e/compare.spec.ts`). A worker takes the policy of its own script's
response, not the page's `<meta>` one, and a `file:` script has none. So
`connect-src` does not limit the worker's `fetch` either. The package is pinned to an exact version for that
reason. When updating it, check that its `dist/opencv.js` is the official
`https://docs.opencv.org/<version>/opencv.js` with the package's
`dist/opencv.js.patch` applied, and update `THIRD_PARTY_NOTICES.txt`.

## Provider hierarchy

The provider stack is set up in `renderApp()` (`src/renderApp.tsx`):

```text
QueryClientProvider → ThemeProvider → I18nProvider → PreferencesProvider → TourProvider → ConfirmProvider
```

## Starting the renderer

`renderApp()` (`src/renderApp.tsx`) starts the renderer: the window error
logging, the query client, the router and the provider stack. Nothing in it
runs on import. `src/main.tsx` is only Meguri's entry point, which calls it
with no options; it is the renderer-side counterpart of `startApp()` (see
[architecture.md](architecture.md)).

An app built on Meguri calls `renderApp()` from its own entry point (built with
`appBuildConfig()`'s `rendererEntry`, see
[Building from another project](build-and-ci.md#building-from-another-project))
and passes what it adds:

- `settingsSections`: settings tabs shown after Meguri's own, in order. Each
  has an `id`, a `label(lang)` (the app's strings are not in Meguri's
  catalogs, so it is called with the current language) and a `Component`
  rendered as the tab's panel. Their DOM ids are prefixed with `extra-`, so
  they cannot collide with Meguri's tabs.
- `routes`: React Router routes added after Meguri's as children of `/`. Like
  `/settings`, they mount over the list, so a page renders itself as a modal.

```tsx
// The app's renderer entry
import { renderApp } from "../vendor/meguri/src/renderApp";
import { SyncSettings } from "./SyncSettings";
import { SyncLog } from "./SyncLog";

renderApp({
  settingsSections: [
    {
      id: "sync",
      label: (lang) => (lang === "ja" ? "同期" : "Sync"),
      Component: SyncSettings,
    },
  ],
  routes: [{ path: "sync-log", element: <SyncLog /> }],
});
```

## Audio playback

Audio plays through one `<audio>` element owned by `AudioPlayerProvider`
(`src/audio/AudioPlayerProvider.tsx`), mounted in `App.tsx` outside the router
so a track survives navigation. Every surface that shows audio — the bottom
player bar, the detail stage, the side peek and the playlist stage — only
drives that element; none has audio of its own.

The OS media controls (MPRIS on Linux, the media flyout on Windows, Now
Playing on macOS) and the keyboard's media keys reach playback through
`navigator.mediaSession`, mapped by `useMediaSession(item, actions)`
(`src/hooks/useMediaSession.ts`). The bar, the playlist player and the detail
view's video each pass what they play and what play, pause, seek and
previous/next do; the session shows whichever started playing last, and falls
back to the next one when it stops or unmounts. The playlist plays audio
through the bar's element but owns the session, since only it knows the
queue, so the bar steps aside while the player is open
(`src/audio/barSession.ts`). Discovery's previews do not take the session.
The phone page takes it too: `AudioProvider` for audio and the file view
(`src/phone/FileView.tsx`) for video. While the file that plays is open,
next and previous step like a swipe, and the file they open plays on if the last
one was playing; the audio bar has no next or previous.
The OS runs the clock on from the last position and speed it was given, and a
video's host does not render as the video plays, so `VideoPlayer` reports a
landed seek, a speed change and a new source through `onTimingChange`, and the
host passes it the `refresh` that `useMediaSession` returns.

**Home on the phone page** (`src/phone/home/`) takes the queries, views and
sizes of `src/home/` and draws its own modules and cards, for a finger. To the
host Home is no workspace: the phone keeps `HOME_ID` as its selection, and
`selectedWorkspace.scope()` (`bridge.ts`) sends its calls to All, or to the one
workspace that is shared. Stepping from a file follows the module's files as they
were when it was opened. A See all is `LibraryPage` with a `preset`, shown in
Home's place under a history entry of its own. Every file starts at
its resume point, wherever it was opened from, as on the desktop: played from the
start it would overwrite that point.

A phone shows `PHONE_MODULES`. A tablet (`useWide`) shows the desktop's layout
out of `home_get`, settled as the desktop does and placed by a plain CSS grid, or
in one column under `STACK_BELOW`. It is arranged only on the desktop.

**Discovery on the phone page** (`src/phone/discover/`) is a screen of its own
over the library or Home: a full-screen feed of files, side by side, with
the desktop's orders, reasons and list of files shown this session
(`src/routes/Discover/utils.ts`). The browser does the swiping (scroll snap), and
a video only loads once the feed comes to rest on it. `useFeed` draws a batch,
then another near the end, until a draw is shorter than a batch and so holds all
there is; a full draw without anything new is added as repeats. The video on
screen plays muted until the sound is turned on; where a browser refuses sound
without a tap it plays on muted. The feed is a history entry, as a See all is,
and stays mounted under a file opened from it, which has no next or previous.

The **phone page** has a player of its own that follows the same rules: one
`<audio>` element in `AudioProvider` (`src/phone/player/AudioProvider.tsx`),
above the library, the file view and the workspace picker, and `AudioBar` over
the library while no file is open. It does not reuse `AudioPlayerProvider`
or `usePlaybackPosition`, which read the lists again while a file is open: here
the next swipe goes by the list under the file. `src/phone/recording.ts` sends
what was opened, played and where it stopped (#1156), and the lists are read
again once the file closes and the host has answered. The position goes out every
few seconds, and at once on a pause, at the end, on leaving the file and when the
page is hidden, since a phone may never run it again after that.

The phone can also drive the **host's own playback** (#851), through the
channels in [Remote access](architecture.md#remote-access).
`RemoteProvider` (`src/phone/remote/`) asks the host for its name and whether
it allows control (`host_get`), and only then do the file view and the
long-press menu offer "Play on PC". Playing a file there pauses it on the phone,
sends where it was, and opens `RemoteScreen`, which asks for the host's state
every second while it is open (`usePlaybackView`; react-query stops while the
page is hidden). Between answers the position runs on from the time the answer
came, and a command shows at once until the host's next state answers it.
A video's scenes are the file view's `SceneStrip`. Taps on the picture's
thirds stand in for the skip and play buttons, and `PressHint` (shared with
the phone's own `VideoPlayer`) shows over the picture what was pressed. On the
player a side takes a double tap and a single one does nothing; while a skip
still shows, each tap there skips again (`useSideTaps`).
After a play on the host, `RemoteMiniBar` sits over the library, as
`AudioBar` does, asking every five seconds.

The **spectrum display** (`src/audio/AudioSpectrum.tsx`) draws a live
frequency spectrum of that element on a canvas, in one of twelve patterns
(`src/audio/spectrumPatterns.ts`: bars, a ring, an LED meter, mirrored bars,
an oscilloscope, a filled area, particles, strings, a ridgeline, ripples,
orbs or a barcode — an "Audio" preference) and in a mode
the host picks for its box (over the art, instead of missing art, or inside
the side peek's tile). Hosts read `useSpectrumPattern()` and `PATTERN_LAYOUT`
to place it. Each pattern is a drawer built by `createDrawer()`; the ones with
motion of their own (falling sparks, a receding history) keep
that state per display and report when it has played out, so the frame loop
runs on after the track stops until nothing moves. It reads from a Web Audio
`AnalyserNode` built lazily by `src/audio/analyser.ts` on the first display
that asks for it: one `AudioContext`, one `MediaElementAudioSourceNode` (the
platform allows exactly one per element) and the analyser wired between the
element and the speakers. Two invariants follow:

- The element is loaded with `crossOrigin="anonymous"`. The media server is
  a different origin from the renderer, and an opaque source feeds the
  analyser silence; the server answers with `Access-Control-Allow-Origin: *`.
- Once attached, the graph stays connected for the element's lifetime. The
  tap follows the element's own events: `play` resumes the context (so a
  suspended context cannot silence the track), and a pause or an end suspends
  it a few seconds later so the audio thread does not stay awake for the rest
  of a tray-resident session.

The display is off under the "Audio spectrum" preference and under the OS
reduce-motion setting; where Web Audio is unavailable it draws nothing and
playback is unaffected.

The canvas itself is `SpectrumCanvas`, which knows no player and no
preferences, so the phone's audio view (`src/phone/player/AudioPlayer.tsx`)
draws the same patterns. The rest is the phone's own: the pattern is chosen in
its audio view and kept on the phone (`spectrumChoice.ts`), and
`src/phone/player/analyser.ts` builds the graph. A phone's browser may refuse
to start an `AudioContext` outside a tap, and a routed element is silent until
its context runs, so the element is routed only once the context is running.
With the spectrum off, it is not routed at all.

## Pet

The pet (`src/components/pet/`) is a pixel-art zabuton, or a character the user
picked, that lives in the window. `Pet.tsx` is mounted in Home, below the routed
modals in the stacking order, so a modal's backdrop covers it; it rests (no
timers, no frame loop, `inert`) until the list is back in the foreground.

- **Art**: `petSprites.ts` holds every frame as a text grid, one character per
  pixel naming a color role. `petRender.ts` turns a grid into rects and maps
  roles to colors; only the outline follows the theme's appearance.
  `npm run pet:preview` serves `tools/pet-preview`, which draws every state
  through the same conversion.
- **Other characters** come as spritesheets in the Codex pet format.
  `petSheet.ts` holds the format's table (rows, frame counts, times) and which
  row stands in for each state, since it has nine animations for the sixteen
  states. `PetSheetSprite.tsx` shows a cell as a CSS background;
  `usePetFrames.ts` steps the frames of both kinds. `petBox()` in
  `petCharacter.ts` gives each kind its size, and the `unit` its movement is
  measured in. Nothing else in the pet knows which kind it is.
- **Which character** is the `petCharacter` preference. `usePetCharacter()`
  (`src/hooks/usePets.ts`) resolves it: the zabuton when the pick is not
  listed or its sheet does not load at the right size, with the preference
  left alone so the pick comes back with its files; null (nothing drawn) while
  it is still loading. Main lists the pets and serves the sheets
  ([architecture.md](architecture.md#pets)). They are listed again when the
  window gets the focus.
- **Behaviour**: `petMachine.ts` is a pure reducer. Held or falling comes
  first, then a queue of one-shot reactions, then the app-driven poses (a file
  drag in progress, a scan running), then idle / walk / sleep.
- **Movement**: `petMotion.ts` is pure too. The floor is the bottom edge of
  Home's `<main>` (`LIST_MAIN_ID`), so it sits above the status bar, rises with the audio player
  bar and gives way to the docked side peek. The position is saved as a ratio
  of the floor's span (`meguri.pet.x`).
- **Actions**: the context menu opens Discover through Home's handler and the
  player through the playlist's URL helpers; "Play Watch Later" shows the
  collection first, the way the rail does. Files dropped on the pet go through `useAddFilesToCollection`, the
  same write as the rail's Watch Later entry. "Bring me something"
  (`petBring.ts`) draws a category, then a file through `files_random`.

Whether the pet is out, who it is and its size are preferences (`petVisible`,
`petCharacter`, `petSize`). With reduced motion preferred it neither walks nor
bounces and shows one frame per state.

## Tours

Guided tours (`src/tour/`) highlight an element and have the pet explain it.
[Tours](tours.md) explains how to add one; this is how they run.

- **Definitions**: `tours.ts` holds each tour as data: an id, a name, the screen
  it runs on, an optional version range, and a list of steps, each naming the
  `data-tour="<target>"` element to highlight and the i18n keys for its title
  and body. A step without a target, or whose target is not on screen, is shown
  with nothing highlighted. The first-launch tour leaves such steps out instead
  (`skipMissingTargets`: an empty library, the pet put away). A step can also
  carry a `picker`: the first-launch tour opens with the language picker, so
  the rest of it runs in the chosen language. The choice goes through
  `setLang`, the same store as the setting.
- **Starting one**: `HELP_TOURS` are listed in the help dialog
  (`HelpDialog.tsx`, the rail's "?"), which starts one through `useStartTour`:
  it opens the tour's screen (`TOUR_SCREENS`) and calls `play(id)`. The list and
  Home share a route, so it also switches the workspace when the other of the
  two is open. `TourButton`, in a screen's header,
  plays that screen's tour. `availability.ts` leaves out the tours whose version
  range does not include the running version (`window.api.appVersion`). A tour's
  `guide` page opens from its row and from the last step (`guide.ts`).
- **Running**: `TourProvider` uses driver.js only for the dimmed overlay and
  the cut-out (`highlight()`, with no popover of its own) and keeps the step
  itself. While a tour runs it takes the keyboard (Esc skips, the arrow keys
  move, Tab stays on the bubble's buttons) so the screen's shortcuts do not act
  behind the overlay. A tour starts only while its screen is in front, which
  Home and `TourButton` report through `reportScreen`; one whose screen does not
  open within a few seconds is dropped.
- **Presenter**: with the pet out, `Pet.tsx` raises itself above the overlay
  (and above a screen's modal), stops wandering, hops at each step and draws
  `TourBubble` over its head. With the pet put away, the provider draws the
  bubble at the bottom of the window instead.
- **Seen list**: `tourStore.ts` keeps the ids of finished or skipped tours in
  `localStorage["meguri.tours"]`. Only the tours that start on their own read
  it: the first-launch tour, then each of `FEATURE_TOURS` (none at present),
  once each. When the key is missing, any other `meguri.*` key means an upgrade
  from a version without tours, and the first-launch tour counts as seen. Ending
  the first-launch tour marks the feature tours as seen. Settings (App tab) can
  replay the first-launch tour.

## Data fetching

Data fetching uses `@tanstack/react-query`. The file list is an
`useInfiniteQuery` combined with `@tanstack/react-virtual` for infinite scroll
plus virtualization (`src/components/MediaGrid.tsx`). Five view modes — grid,
list, timeline, filmstrip and graph — are switchable.

A list that can grow without bound — loaded page by page, or not capped — is
virtualized: only the rows in view are mounted. Use `useVirtualizer` from
`@tanstack/react-virtual` directly, with `useInfiniteScrollTrigger` to load the
next page and `useScrollToRow` / `useGridKeyboardNav` where it has keyboard
navigation. Each list lays out its own rows; there is no shared list component.
Rows placed by transform cannot use `position: sticky`, so a pinned section
header is drawn over the list (the timeline, History). A list with a fixed cap
need not be virtualized: Duplicates (`MAX_DUPLICATE_GROUPS`, 500) and Tags
(`MAX_TAG_LIST`, 2,000) open in under 0.3 s at the cap and scroll at 60 fps,
while History, before it was virtualized, took 3.5 s to add its 100th page of
50 rows (#519).

A mutation that fails is reported by a generic toast
(`src/hooks/useMutationErrorNotifier.ts`), so an action never fails silently.
A mutation that shows its own error message sets
`meta: { reportsOwnError: true }` to keep the failure from being reported
twice.

The grid and the list have a "show by folder" option (`BY_FOLDER_KEY`, remembered apart
from the view mode) that browses one workspace like a file manager: the current
folder's child folders first, then its direct files, with a header above naming
the folder and what it holds (`FolderHeader`). A folder is drawn as a folder —
a tab and a body tinted with the theme's `accent2`, holding a mosaic of up to
four thumbnails (`FolderArt`) — as a card in the grid (`FolderCard`) and in the
thumbnail slot of a row in the list (`FolderRow`). Both views take the folders
as leading entries of their own virtualized rows, and each folder entry keeps
its view's item dimensions, because each view sizes every row from one measured
row. Where the view is is held by `useFolderNav` in memory (per workspace, with
a back stack), not in the URL — Home stays mounted under its child-route
modals, so the location survives opening and closing them, whereas a query
parameter on `/` would be dropped by the first navigation to `/file/:id`. With a
search or filter active, it searches everything below the current folder
instead (`hasFilterConditions`). Browsing a folder, the playlist and Discovery
both draw from its whole subtree rather than the direct files shown: the player
through its own order (`PlaylistNavContext`, in the list's sort or by name),
Discovery through its filter. Both name the folder they draw from
(`FolderScopeChip`, spelled from the workspace down — the workspace alone for
its root). Both buttons are
enabled on the same rule — something to draw from, which by folder is the
listing's direct files plus its child folders' counts. Below the root, the
folder is also read back in the filter bar as a chip (`filterValue` adds it to
the query the bar sees; `onFilterChange` splits it off again), so removing it
or "Clear all" returns to the root and a saved search carries it. The folder
shown in the header opens a menu of its child folders, and a file's detail
view offers "Show folder in library", which turns the option on and moves
there through `showFolderInLibrary` (switching workspace when needed). Such a
request commits only once its workspace is active: switches are serialized, a
removed workspace is refused before `workspace_switch` (which would rescan the
active one instead), and a request overtaken by another request or by another
workspace becoming active is dropped. A move (`useFolderNav().moves`) or a
change of conditions drops it only once it is in its own workspace, since a
switch cannot be taken back. A folder that cannot be resolved is not gone to:
with other conditions the view would only search it, never correct it. Over `All`
or a collection the view is drawn flat (`isFolderView`) without overwriting the
stored option.

Selecting a folder selects every file below it: `SelectionContext` fetches
them through `folder_files` when the folder is picked, because the selection bar
and the bulk tag dialog are computed from rows. Until they arrive the selection
is `pending` and the bulk actions wait; the selection's `count` includes files
beyond the cap so the bar can refuse an oversized edit.

A selected row is a snapshot, kept even when the list no longer holds it (a
picked folder's files, a row scrolled out, a row the edit itself filtered
away). The list refetch after a bulk edit renews only the rows still loaded,
so the edit also has the selection read itself again (`refresh`): the selected
rows through `files_by_ids` and the picked folders through `folder_files`. A
file that does not come back is gone and leaves the selection. The selection
can be larger than one call may name, so the rows are read in runs of
`MAX_BULK_FILES` (`readInBulkBatches`), all of which must succeed.

The timeline (`src/timeline/`) is the list ordered by a date, newest first, cut
into a section per calendar day under a header that stays at the top while
its files are shown, with a rail down the right edge (`TimelineScrubber`) in the manner of a photo
library's scrollbar: the distance the list scrolls at the height of the view,
as one column of dots — a larger one per month, a smaller one per day (one
per pixel row: of the days on a row only the fullest is drawn) — the years
written beside it and a grip at the list's position. Dragging the grip, or
pressing the track, scrolls the list there (`scrollToOffset`), a chip naming
the day under the pointer (at the grip while dragging); as a slider, the
arrow keys step a month at a time. The date is an axis — the filesystem's birth time (the
default), the day the file was added to the index or the capture date —
switched in the pinned header and remembered in
`TIMELINE_AXIS_KEY`; its values are the search's sort keys, so the list under
the sections is the same windowed `files_search` every other view reads, with
`sort`/`sortDir` put on the query sent (`timelineQuery`) and the filter's own
sort left as it was for the other views (the sort control is shown switched
off meanwhile). Files with no date on the axis sort last and make a "No date"
section at the end. The rail's keyboard steps are months, its dots and chip go down to days. The
rows are laid out from the day counts alone
(`timeline_counts`; see docs/architecture.md, "Timeline") by `layout.ts`: each
section is a header row and its files packed `cols` to a row, with the cards,
column count and row height of the grid (`MediaCard`, `useCardGridMetrics`),
so the whole height is known before any file is read and the rail can scroll
to any month. Rows the loaded window does not cover are drawn as placeholders.
The window follows the view: near its edges a page is added as in the grid;
away from it — a drag on the rail or the scrollbar — the list is read
again from where the view is (`anchor.ts`), which is a cursor passed to
`useFilesSearch` as a fourth key element and its `initialPageParam`. Near the
head of a section the cursor is keyed (the section's last second, with an
empty workspace id so no file on that second is skipped) and the main process
seeks straight to it; deeper in it is a page-aligned offset. A window opened
that way pages backwards to the top with a last, shorter page
(`FilesSearchHeadPage`). A jump is kept and realigned as the rows settle (the
estimate can move once fonts load), until the header is where it was sent or
the user scrolls. Keyboard focus is an index into the whole list and moves by
the layout (`useGridKeyboardNav`'s `layout` option: up and down keep the
column across sections), so it can reach a file the window has not, and the
window follows. The day counts and the list are two reads; a file found under
another day's header has the counts read again. The timeline has no
folder form (`hasFolderForm`), shows a collection in date order rather than
its manual order, and keeps the heatmap panel over it like any view.

The filmstrip (`src/filmstrip/`) draws the list one row per file, laid out along
its length: a video's frames at even intervals with their timecodes and a bar
marking its scene bookmarks, an audio file's waveform (the server's `waveform`
kind, used as a CSS mask over a theme color), an image's thumbnail. A frame, a
bookmark mark or a point on the waveform opens the file at that time and plays;
the rest of the row opens it paused, as in the list. The frame count is the
`filmstripFrames` preference (10 by default), never fitted to the width: the
frame times follow the count, so a width-fitted count would fetch every frame
again on each resize, such as a side peek docking. Frames are 16:9 boxes sharing
the row's width, so the strip always spans the row and their height (and every
row's) follows the view's width (`stripLayout`, worked out once per view); a
video of another aspect sits inside its box whole. Only when a box would drop
below 64px wide does the row scroll sideways. The quality follows
`frameQuality`. Each frame is an ffmpeg run on a decode slot shared with seek
previews, thumbnails and the scan, so images load only for the rows in the
viewport (the virtualizer's `range`, not its overscan), through one queue per
view that keeps every decode slot but one busy, never fewer than two
(`filmstripInFlight`, from `app_status`'s `decodeSlots`; `imageLimiter.ts`,
`fetch` with an `AbortController`, so a row scrolled away gives up its
requests). The search rows carry `codec`, `fps` and `bookmarkSecs` for it.
Keyboard, selection, the peek and paging are the list's; it has no folder form
and no drag-to-reorder.

The heatmap (`src/heatmap/`, "Contribution graph" in the UI) is not a view but
a panel under the filter bar, over whichever view is shown, toggled from the
filter bar (beside the favorites button) or the command menu and remembered in
`HEATMAP_OPEN_KEY`. It draws a
year of days as week columns, each cell shaded by how many of the files the
list would hold fall on that day (`activity_days`; see docs/architecture.md,
"Heatmap"). What a day counts is a metric — played, captured, created or
added — remembered in `HEATMAP_METRIC_KEY`. The page is the 53 weeks ending
today or one calendar year (`calendar.ts`, which also picks the shade: a
square-root scale against the busiest day shown, so one large import does not
flatten the rest). The week columns share out the full width, so the cells
grow with the window; below a minimum width the grid scrolls sideways instead.

Picking is an edit of the filter, not state of the panel: a click sets the
date range of the metric shown to that day, and a drag across cells sets it to
the days between where it started and where it was let go (`pickedDays.ts`,
`ACTIVITY_RANGE_FIELDS`) — the same condition "More conditions" offers as a
date range. So the days have the range's chip, show in the panel's inputs, are
carried by a saved search, narrow the graph as well as the lists, and a range
typed in the panel marks its cells. A drag is shown as it goes and written on
release (caught on the window, so it may end outside the grid; Escape gives it
up); a press that goes nowhere is a click, and on the one day picked it lets
that day go. Shift extends from the first day picked, which is also the
keyboard's way to a range (Shift+Enter). The counts leave the shown metric's
own range out — with it, only the picked days would have anything on them.
Changing the metric leaves the filter alone: a range already set stays a
condition, named by its chip, and narrows the new counts. Under the folder
view the counts cover the folder shown and everything below it, which is what
the list becomes once a range narrows it. The panel shows the page the range
starts on, and turns to it when the range is set from outside. `Home` keeps
this in `useHeatmapFilter`. The table of date ranges
(`src/lib/dateRanges.ts`) is what the panel of conditions, the chips, a saved
search's description and the fields a saved search keeps all read; a new range
is one row there plus its SQL in `queries/files.ts`. One cell is in the tab
order and the arrow keys move between days; those keys are stopped at the
panel, since the list below listens for them on the window.

The graph view (`src/graph/`, loaded lazily with `React.lazy` so the list views
never pay for it) draws the same list as a network of files and tags, from one
`graph_build` payload (see docs/architecture.md, "Graph view"):

- **Behaviour.** The view follows Obsidian's graph view: the same forces and
  defaults, the same drag, click and zoom, and the same way of drawing. It
  was matched against Obsidian's own renderer and simulation, not copied
  from them.
- **Rendering.** `GraphCanvas` owns one sigma.js (WebGL) instance over a
  graphology graph, framed by a fixed box (`setCustomBBox`) so the view never
  rescales itself as the graph spreads out: the camera works like Obsidian's,
  with `scale` (pixels per graph unit) as the frame's scale over the camera
  ratio. Nodes are discs of radius clamp(3·√(links + 1), 8, 30) graph units
  drawn at √scale (`zoomToSizeRatioFunction`), coloured by kind; links are a
  constant width in pixels (`minEdgeThickness`). Labels sit under their node
  and fade in with the zoom (opacity log2(scale) + 1 − the text fade
  setting), drawn by a custom label drawer. Hovering (or dragging, or picking
  from the graph search) highlights a node: it takes the highlight colour and
  a ring, its label drops a little and always shows, its links take the
  highlight colour, and everything not next to it fades to 20% (mixed into
  the background, since sigma blends colours as premultiplied). The wheel
  zooms by 1.5× a notch toward the pointer, eased over a few frames, between
  scales 1/128 and 8; a resize keeps the scale. The colours are the theme's
  `--c-*` values read by `useGraphColors`, since WebGL cannot see CSS
  variables. All of this is applied by sigma's node and edge reducers from
  state held in a ref. A WebGL failure swaps the canvas for a notice
  (`GraphErrorBoundary`). The canvas takes only the pointer, so the graph
  search is the keyboard's way in: Enter picks a match, Shift+Enter opens it
  as a click does, and Enter on an empty search opens the picked node.
  Hovering a file that has a thumbnail (a video's poster frame, an image, an
  audio track's cover art) also shows it in a card beside the pointer, sized
  to the picture's own shape within 192 × 144
  (`GraphHoverThumbnail`, an overlay shared by both canvases that tracks the
  pointer on the box around them; `model/hoverThumbnail.ts` keeps it inside the
  box). It hides during a drag. A video's card then plays through up to eight
  of its scenes, one frame request at a time, unless `hoverPreview` is off or
  reduced motion is on. Each mount of the view asks for thumbnails
  under a cache buster of its own, and it follows `thumb:done` itself, so a
  regenerated thumbnail is never read back from the HTTP cache, and one
  made after the payload was built shows without a refetch.
- **Thumbnail nodes.** When thumbnails are on and the visible files number
  no more than the limit (`display.thumbnails` / `display.thumbnailLimit`,
  150 by default; decided in `GraphView` by `model/thumbnails.ts`, from the
  visibility rather than the camera, so zooming never flips it), the flat
  canvas draws file nodes as their thumbnails, at a radius of at least 14.
  The node reducer switches a file node's `type` to `thumb` once its picture
  is in, so a file without one (or still loading, or failed) stays a disc.
  `render/thumbAtlas.ts` loads the pictures (`crossOrigin`, which the media
  server allows), crops each to a square and draws it into a 128 px cell of
  one canvas (decoded and scaled by `createImageBitmap`, off the main
  thread). Cells are keyed by file, so a regenerated thumbnail is drawn over
  its old cell, the old picture showing until the new one is in; a file new
  to the atlas takes the cell of one no longer on show before an empty one,
  so the canvas, which grows by doubling its height, stays about as large as
  the files shown need. Pictures with transparency show the background
  through. `render/NodeThumbProgram.ts`, a sigma
  node program built like `NodeCircleProgram`, keeps a texture per WebGL
  context (sigma draws the hovered node in a context of its own), uploads
  the cells written since it last looked, draws the picture inside a ring of
  the node's kind colour (so the legend still holds), and mixes faded nodes
  into the background as `fade()` does for the discs. The cache busters come from
  `useThumbVersions`, shared with the hover card. The 3D canvas does not draw
  thumbnails, and the settings panel says so.
- **A graph per payload.** Each payload builds a new graphology graph that
  takes over the previous one's positions by key (`model/buildGraphology.ts`),
  and the one sigma instance (`GraphView` is keyed by scope in Home) switches
  to it with `setGraph`, keeping the camera. Building a fresh graph rather than
  trimming the shown one matters: sigma v3 re-indexes the whole graph on every
  dropped node or edge, so removing thousands after a filter change would
  freeze the view. For the same reason sigma settings are only set when their
  value changes. Nodes a filter takes out of the data remember where they
  stood and come back there. `graph_build` is invalidated next to
  `files_search` (scan done, tag edits).
- **Simulation.** What is visible is what is simulated: every change of the
  data or the toggles reloads the simulation with the visible nodes and links (unless nothing shown changed). It is d3-force's
  model with Obsidian's forces (`sim/physics.ts`): forceX / forceY toward the
  origin, forceLink at d3's default strength (1 / the smaller degree) times
  the link force, a Barnes-Hut many-body force (θ 0.9, minimum distance 30),
  forceCollide (radius 60, strength 0.5) and a velocity decay of 0.6. It runs
  in a Web Worker (`sim/sim.worker.ts`, driven by `SimClient`) that ticks at
  60 Hz while alpha cools from its last reheat (1 for a mostly new graph, 0.3
  for a change) to 0.001, about 300 ticks, and posts each tick's positions,
  applied once per animation frame. The tick itself is WebAssembly
  (`assembly/forces.ts`, AssemblyScript, in 2 or 3 dimensions: a port of
  d3-force-3d, which in 2D is d3-force). For 5,000 files on the development
  machine it takes about 7 ms per tick in 2D and 11 ms in 3D, against 18 and
  40 for the JavaScript libraries. d3-force-3d is the fallback where
  WebAssembly cannot start; the two give identical results, which a test
  checks bit for bit in both dimensions.
  The module is compiled by `npm run build:wasm` into
  `src/graph/sim/forcesWasm.ts` (base64, so the worker needs no fetch from
  `file://`), and a test fails when that file is older than the source.
  WebAssembly compiles in the worker only: the page's CSP would need
  `'wasm-unsafe-eval'`, a module worker's does not.
- **Placement.** A node shown for the first time takes where it last stood,
  else its cached position, else Obsidian's seat for a newcomer
  (`model/placement.ts`): near the centroid of its seated neighbours with a
  jitter that grows with the number of newcomers, else in a ring outside the
  nodes already there. The camera frames the graph when it first has nodes,
  and once more when a fresh layout first settles unless the user has moved
  the camera. Positions are saved per scope when the simulation cools down
  (debounced, and on unmount); "Re-layout" seats every visible node afresh.
- **Dragging and clicking.** A press that moves 5 pixels is a drag
  (`GraphCanvas`); anything less is a click, and the release of a drag is not
  taken for one. A drag pins the node under the pointer and keeps the whole
  simulation warm (alpha and its target at 0.3) so everything linked to it
  follows; on release the pin goes and the graph cools down. A drag outlives a
  refetch. A click opens: a file in the detail (as a modal or the side peek),
  a tag as the list's filter. Holding the right button down pans the view,
  over nodes too (sigma pans with the left button only, and on a node that
  drags it); the canvas has no context menu.
- **3D view.** A "2D / 3D" switch (stored in
  `localStorage["meguri.graph.dims"]`) shows the same graph in three
  dimensions (`GraphCanvas3D`, three.js, loaded only when first used). The
  two lay a graph out differently, so each keeps its own layout cache and
  switching remounts the view. The simulation, forces, placement (a shell
  instead of a ring), filters, search, settings and sizing are
  shared; the 3D canvas takes the same props and handle as the flat one.
  - Nodes are one instanced sphere mesh and links one set of translucent
    line segments, so thousands of each cost two draw calls. Fog toward the
    background colour gives depth.
  - Sizes, colours, fading and labels follow the flat view's rules, with
    scale taken as pixels per graph unit at a node's depth: nodes are drawn
    at √scale of the orbit target, and labels fade in by the same formula.
    Link thickness does not apply (WebGL lines are one pixel).
  - Picking and labels work in screen space: visible nodes are projected
    once per frame, and the nearest 400 get a label.
  - Left drags a node across the plane facing the camera, or orbits from
    the background; right pans; the wheel zooms toward the pointer; a click
    without movement opens a node.
- **Settings.** The settings panel has Obsidian's Display (text fade
  threshold, node size, link thickness) and Forces (centre, repel, link force,
  link distance) sliders, stored as slider positions in
  `localStorage["meguri.graph.settings"]` (`graphSettings.ts`) and mapped to
  the physics with Obsidian's curves: centre and link force ease in
  exponentially, repel is the cube of its slider. A change of forces reheats
  the simulation to 0.3. Display also chooses what node size follows: the
  visible links (Obsidian's default) or how often the file was played or
  viewed (the payload's `plays`; a tag weighs the plays of its visible
  files), through the same radius formula (`nodeWeights`). Recording a play
  invalidates `graph_build`, so sizes follow.
- **Pure model.** Visibility (toggles, orphans),
  search, placement and node appearance are plain functions under
  `src/graph/model/`, tested without WebGL.
- **Options.** The relationship-kind, generated-tag and orphan toggles persist in
  `localStorage["meguri.graph.options"]`. The graph has no folder form: while it
  shows, `isFolderView` is false and the "show by folder" button is disabled,
  without changing the stored option; the selection bar is not offered.

Toggling a favorite patches both the list and detail react-query caches so they
stay in sync without a refetch. Discover pulls a weighted random sample with `randomFiles`
(a weighted reservoir that leans towards files not opened for a long time, see
`electron/core/discoverWeight.ts`; each row carries a `discoverReason` shown as a
chip, and the slides shown this session are sent back as `shown` to make them
less likely; the order switch in its header, stored under
`meguri.discover.order` and read by the pet's "Bring me something" too, sends
`order: "random"` for a plain uniform draw with no reasons, or `order: "recent"`
for only the files opened within `RECENT_DAYS`, drawn evenly with an "opened N days
ago" reason; an empty draw there shows its own empty state) and presents them one at a time as a full-bleed immersive
modal driven by embla-carousel, with a horizontal `SceneRail` of seekable scene
previews. The History route lists `history_list` pages (day-grouped, infinite
scroll, virtualized) across the active or all workspaces. The Missing route (opened from
the scan menu) lists `missing_files_list` (on the query worker, virtualized)
and removes the files the user selects with `missing_files_purge`.

Hovering a video thumbnail scrubs through frames fetched from the `frame`
endpoint (`src/hooks/useHoverFramePreview.ts`, shared by `MediaThumbnail` and
the Discover main media); the `hoverPreview` preference in
`PreferencesProvider` toggles it.

Styling is Tailwind CSS v4 (`@tailwindcss/vite`). `@/*` is an alias for `src/*`.

### Home

While Home is the active workspace, `src/routes/Home/` (the route, which keeps
its older name) shows `HomeView` (`src/home/`) in place of the list. The list's
filter and view mode are kept but neither shown nor searched with; the ways out
(a module's "See all", a search, a tag) switch to `All` with conditions of
their own (`goToAll`).

- **Modules** (`modules.ts`). A module pairs a query (which files) with a view
  (how they are arranged), a size and a place on a grid of four columns. Under
  900 px of width the modules stack in one column. Each is a panel tinted with
  the text color. Its heading and padding are counted in `metrics.ts`, which
  works out the box left for the view, so change them there too.
- **Views** (`views/`). A view only arranges `HomeCard`s in its box, as many as
  fit without scrolling; only the carousel holds more. The list draws them as
  rows of three sizes (`row`, `row-medium`, `row-large`), and the up and down
  keys go through those before they leave the module.
- **The layout** (`useHomeLayout.ts`) is the setting `homeLayout`, a list of
  modules. It is null until the user changes something, and `DEFAULT_LAYOUT`
  is shown, so a better default reaches everyone who never edited. An empty
  list is a Home whose modules were all removed.
- **Edit mode** is started from the pencil beside Home's name in the title bar
  (`HomeEditButton`), so its state is the shell's; leaving Home ends it. `HomeGrid.tsx`
  places the modules with react-grid-layout in and out of edit mode, which
  only turns dragging and resizing on. Each finished change is saved at once.
  The menu of a module does the same without a pointer, through the functions
  in `layout.ts`, as the library has no keyboard support.
- **Queries** (`useModuleFiles.ts`). Each but Suggestions is a `files_search`
  of one page, cached under `["files_search", HOME_ID, ...]`, so the helpers
  that patch or invalidate search results reach it. `QUERY_FILTERS` is both
  what a module searches for and what its "See all" opens.
- **One card per content.** Opening, favoriting and stopping partway are
  recorded for a file's content, so its copies all match a query at once. A
  module keeps one of them, in a workspace that can be read if there is one.
  "See all" lists files, and so every copy.
- **Suggestions** are a `files_random` draw that has to stay put while the app
  runs. The query is disabled once it has files: an invalidation passes over a
  disabled query, while the refresh button's `refetch()` still draws again. An
  empty draw stays enabled, so it fills after the first scan, and a scan that
  adds files resets a draw that came up short of the limit. "Open in
  Discovery" puts the same files in Discovery's own queue (`openFromHome`).
- **Views** (`views/`) are given files and a box, and show as many as fit; none
  knows which query it draws.
- **Previous and next** (`useHomeNav.ts`) follow the files of the module a file
  was opened from, as they were then: opening a file reorders "Recently
  opened". Home's searches are read again once the file is left.
- The side peek lies over Home rather than narrowing it, or the modules would
  rearrange with every file opened.

## Internationalization

i18n lives in `src/i18n/` (`I18nProvider` plus `t("key", { params })`, persisted
to `localStorage`). The supported languages are `ja`, `en`, `es`, `fr`, `ko`, and
`zh-CN`, with one file per locale in `src/i18n/locales/`. The key type
`TranslationKey` is defined primarily in `src/i18n/locales/ja.ts`. When adding a
key, sync **all** locales.

Strings do not spell out the app's name: write `{app}`, which `t()` always
fills in with `appName()` (`src/lib/appName.ts`), the name the main process
was started with. Because it needs no param, a locale may use `{app}` where
`ja` does not. The About section names the app by its one-character mark
instead, `appGlyph()` from the same file (Meguri's is 巡).

A string with a `{count}` can have plural forms: instead of a string, the locale
gives an object keyed by `Intl.PluralRules` category, with at least `other`
(`{ one: "{count} file", other: "{count} files" }`; `src/i18n/message.ts`).
`t()` picks the form for the `count` param, so pass the number itself; a count
that is not a number, such as `"1,000+"`, takes `other`. `ja.ts` has no forms,
and only the categories of the locale's language are allowed (a test checks).
Forms are given where the words around the number change with it and the
count can be one (in French, also zero), not where it never can (an action on
several selected tags, a list past its limit). Only `count` picks a form: a
string whose other number params (`{files}`, `{tags}`) decide the noun keeps
one wording, or is split into keys such as `…One` / `…Many` by its caller.
Number params are written with `Intl.NumberFormat` for the app's language, not
the OS's, so do not format them before passing them in.

## UI primitives and dialogs

UI primitives are in `src/components/ui/` (Radix plus class-variance-authority,
in the shadcn style). Confirmation dialogs use `ConfirmProvider` / `useConfirm`
(`src/components/ConfirmDialog.tsx`).

An experimental feature carries a beaker (`src/components/ExperimentalBadge.tsx`)
wherever it is offered or opens: `ExperimentalCorner` around the control that
starts it (the beaker overhangs its corner), `ExperimentalBadge` next to the
title of what it opens. Its title says the feature may change or be removed.
Take both off when the feature is no longer experimental. The image comparison
is one.

## Design tokens

The app's scales (#584). A new part takes its values from them; a value
outside them needs a reason.

Corner radii are named by what they round (`src/styles.css`), and a part
inside another gets a smaller one than its container:

| Class             | Size | For                                                     |
| ----------------- | ---- | ------------------------------------------------------- |
| `rounded-panel`   | 16px | the content panel set in the frame                      |
| `rounded-window`  | 12px | modals, dialogs, the selection bar, the modules of Home |
| `rounded-card`    | 8px  | cards, panels, list rows, bubbles                       |
| `rounded-control` | 6px  | buttons, fields, menus, popovers, badges                |
| `rounded-item`    | 4px  | menu items, small chips inside a control                |
| `rounded-full`    | pill | pills, switches, round buttons                          |

`cn()` (`src/lib/utils.ts`) knows these names, so a radius passed in
`className` replaces a component's own.

The other scales use Tailwind's classes, limited to these steps:

- **Spacing**: 0.5, 1, 1.5, 2, 3, 4, 6 and 8 (2 to 32px). Layout offsets built
  on layout variables (`--meguri-title-bar-height` and the like) are positions,
  not spacing.
- **Control heights**: 24px (`h-6`, icon buttons on cards and rows), 28px
  (`h-7`, `Button size="compact"`, controls in a window's dense rows and
  toolbars) and 32px (`h-8`, `Button size="sm"`, `Input`, `Select`: the bars,
  dialogs and forms).
- **Font sizes**: `text-2xs` (11px, badges, counts and secondary lines),
  `text-xs` (12px, most text), `text-sm` (14px, body text, menu items and
  fields), `text-base` (16px, window titles), `text-lg` and `text-xl`
  (headings in empty states and the tour). Unlike the others, `text-2xs` sets
  no line height. `font-medium` for emphasis,
  `font-semibold` for titles, `font-bold` for numbers that are the point.
- **Borders**: 1px; 2px only for focus and selection rings. `border-border`
  for dividers and containers, `border-border-strong` for the edge of a
  control; translucent white over video and images.
- **Tints**: `bg-fg/10` for hover on a bare button or row, `bg-primary/15` for
  a selected item, `bg-primary/25` for a selected item hovered or active,
  `bg-black/70` for a modal's backdrop.
- **Shadows**: `shadow-lg` for menus and popovers, `shadow-2xl` for windows.

So far the shared primitives (`src/components/ui/`), the content panel and
the modals use the radius names. Elsewhere a raw `rounded-md`, `text-[13px]`
or 26px control is either a part already at its scale's value that only needs
the name, or one that has to move; each sub-issue of #579 sorts out its own
area.

## Title bar

The app draws the window's title bar (`src/components/TitleBar.tsx`) across the
top of the shell, above the workspace rail. `titleBarOptions()` in
`electron/ipc/window.ts` hides the native one (`titleBarStyle: "hidden"`).
The bar and the rail share the `chrome` color (`--color-chrome` in
`src/styles.css`: a CSS theme's `--c-chrome`, or else the `surface` with 12%
of the text color, so it stands apart from the content in every theme) and read as one frame;
the content is a bordered panel set into it (`data-slot="content-panel"` in
`App.tsx`). The bar holds the logo, then the current screen's header, with the
window buttons at the end the user picks under "Window buttons" in the
Appearance settings (the `windowButtons` preference): left by default on macOS
and right elsewhere. "None" draws no buttons, for a window manager that handles
windows itself (a tiling one); it is offered on every OS.

The logo heads the rail's column: in the bar, above the rail, unless the
buttons take the bar's left end; then it is the rail's first item
(`AppLogo` in both places).

- The screen's header renders into the bar's slot through `<TitleBarPortal>`
  (`src/components/titleBarSlot.tsx`, with the slot in `titleBarSlotContext.ts`). Home's header (`HomeHeader`) is the one
  there now: the path on the left, the list's search (`SearchTrigger`, taken
  out of the filter bar) in the middle, the toolbar on the right. As in VS
  Code, the search is not typed in the bar: it shows the search on screen
  (conditions as removable chips) and opens the command menu over it, the
  menu's field laid where the search was (`searchAnchor`), so one field is on
  screen with the commands under it. The field starts from the search on
  screen, its conditions as chips (see "Full-text search" in data-model.md), and
  completes tags as rows of the menu. "Search for" is the first row whenever
  the field holds a search, so Enter runs the field as the search, and a
  recent or saved search, or a command, that matches is a pick below it. Until
  the field is edited its rows are not filtered, so the menu still lists every
  command.
  The focus-search keys (`/`, Ctrl+F) open the menu too. Without the
  provider, as in a screen's own tests, the header renders in place.
- On Windows and Linux there are no window buttons from the OS, so the bar
  draws minimize, maximize/restore and close: close last on the right, close
  first on the left. They call `window_minimize`, `window_toggle_maximize` and
  `window_close`; close goes through the window's `close` handler, so it hides
  the window to the tray as before. The `window:state` event tells the bar
  when the window is maximized, for the maximize button's icon. A double click
  on the bar is the OS's: the drag region is the window's caption there.
- On macOS the OS keeps its traffic lights. They do not zoom with the page, so
  the bar leaves them room sized in screen px (divided by `--meguri-zoom`,
  which `useContentZoom` publishes) and moves them into it with
  `window_set_button_position` on every resize (a zoom change fires one) and
  change of side. Full screen hides them, and their room with them; "None"
  hides them through `window_set_button_visibility`. The page
  gets a double click on the bar, and `window_title_bar_double_click` applies
  the system setting (zoom, minimize or nothing).

The bar is a drag region (`-webkit-app-region: drag`); its links, buttons and
fields are `no-drag` (`src/styles.css`), and the rest of it, the header's text
included, moves the window. While an immersive view covers it
(`data-immersive`), its controls are a drag region too.
The slot takes one screen's header at a time: today only Home, the parent of
every route, renders into it.

A modal's backdrop is `modal-backdrop` (`src/styles.css`): one layer that dims
and blurs the whole window, title bar included, with its content kept below the
bar. The bar still moves the window under it (a click on one of its controls
reaches the backdrop instead, which closes the modal), and the window buttons
sit above it, so the window can still be moved, minimized and closed while a modal is
open. The immersive views (Discover, the player and the file details' modal, not
its side peek) cover the bar instead. They take their backdrop from
`useImmersiveBackdrop()` (`src/components/immersiveView.ts`): the class
`modal-backdrop-full`, a layer over the whole window with their panel set into
it, and a hold that moves the bar's window buttons aside while it is up.
The app's own buttons are hidden with their room kept, and macOS's traffic
lights are hidden. Esc or the view's own close button leaves it, and a click on
the backdrop around the panel closes it. The bar still moves the window under the
backdrop: the panel alone is `no-drag`, and the bar's own controls stop being
`no-drag` meanwhile, so the whole band around the panel moves the window and a
click there does not close the view. That is the margin above the panel, or the
band's full width where the panel is centered below it (the compact Discover and
player). Another overlay that covers the window without dimming the bar (the
workspace rail's drop target) is `fixed inset-below-title-bar`. ESLint refuses
`fixed inset-0` in the renderer. The player's full screen takes its panel to the
screen's edges, over the bar, as any full-screen element does.

A drag region ignores what is painted over it, so a click on a toast, a menu or
a dialog over the bar's band would move the window. `src/styles.css` makes
those layers `no-drag` (`[data-sonner-toaster]`,
`[data-radix-popper-content-wrapper]`, a `[role="dialog"]` that is not a
backdrop (`modal-backdrop`, `modal-backdrop-full`), an immersive view's panel
(`.modal-backdrop-full > *`), the pet), and the
toasts start below the bar. A new floating layer that can reach the band goes
in that list. The crash screen (`ErrorBoundary`) replaces the whole app, title
bar included, so it draws a plain drag strip with a Close button of its own.

## Theming

Theming is a base16-based multi-theme system in `src/themes/`, covering schemes
such as gruvbox, solarized, and nord. It has four layers:

- `base16.ts` — the `Base16Scheme` shape only.
- `schemes.ts` — the palettes, kept verbatim from their upstream definitions.
- `derive.ts` — maps base16 slots onto semantic tokens **and enforces contrast
  floors** (`FLOORS`). A base16 palette is not a contrast-checked design system:
  several upstream schemes have non-monotonic ramps (ayu-light's base02 is
  lighter than base01) or repurpose slots for accents (catppuccin-latte's base06
  is salmon), so mapping slots straight onto UI roles produces themes where
  hairlines or even body text disappear. Corrections move only the OKLab
  lightness, so hue and chroma survive, and a color that already clears its floor
  is passed through untouched.
- `ThemeProvider.tsx` — injects one `html[data-theme="<id>"]` block per scheme at
  import time (before the first paint, which is what `public/theme-boot.js`
  assumes) and switches `<html data-theme>`. A switch cross-fades the window
  with `document.startViewTransition`, applying the new theme synchronously
  inside the callback (`flushSync` plus `applyTheme`) so the transition
  snapshots it, and skips the fade under reduced motion. It also holds the
  appearance preference (`meguri.appearance`: `system`, `light` or `dark`; a new
  install starts on `system`, an existing one keeps its theme's appearance).
  Under `system` the first render already uses the family's variant for
  `prefers-color-scheme`, and a change of that setting switches it. `setMode`
  (the header toggle, the command menu) leaves `system`. `applyTheme` mirrors the
  family's pair to `meguri.theme.pair`, from which `public/theme-boot.js` paints
  the system's variant under `system`.
- `startupTheme.ts` — with "Random theme on startup" on, picks and applies the
  theme before the first render. `public/theme-boot.js` reads the same
  preference from `meguri.prefs` and paints a neutral gray instead of the
  previous theme's color, with `data-boot-fade` on `<html>`; `styles.css` fades
  the picked theme in over `--meguri-theme-fade`, and `ThemeProvider` removes
  the attribute once that has played.

Adding a theme means adding its palette to `schemes.ts`; nothing else needs to be
touched. `src/themes/__tests__/derive.test.ts` runs every scheme through the
floors and the hierarchy invariants, so a palette that would break somewhere in
the UI fails there instead of shipping.

On top of the schemes, a user stylesheet (`custom.css`) can override the
`--c-*` variables; see the Custom CSS section of
[Architecture](architecture.md#custom-css) for the mechanism and
[Theming Meguri with CSS](theming.md) for the public API it may rely on.
`src/hooks/useAppearanceAttribute.ts` mirrors the current appearance onto
`<html data-appearance>` for those stylesheets; it lives outside the
series-shared `ThemeProvider.tsx` on purpose.

## Content zoom

Zoom uses `webFrame.setZoomFactor` rather than CSS zoom, so coordinate math is
not affected. It is driven via `preload` through
`src/hooks/useContentZoom.ts`.

The detail view's image and video and the image comparison have a zoom of
their own, with one behavior (`src/hooks/usePanZoom.ts`, with the math of
`src/lib/panZoom.ts`; #647). Ctrl+wheel over the picture zooms it instead of
the window: the hook's listener stops the event before it bubbles to the
window listener of `useContentZoom`, so that listener must stay on the bubble
phase. Zoomed in, the image is drawn at its zoomed size over its own stage
(`src/routes/MediaDetail/ZoomableImage.tsx`), not scaled with CSS zoom, so it
does not touch the rule above.

The detail view's video (`src/routes/MediaDetail/useVideoZoom.ts`) is on the
same hook.
It cannot be redrawn in a pane of its own, so the zoom is a CSS transform on
the element that holds the `<video>` (and on the adjusted picture's canvas,
which is drawn at the zoomed resolution), never on the `<video>` itself: that
element is handed to and from the playlist player, which must not inherit a
zoomed view. A press that moves a few pixels pans; one that does not still
plays or pauses, and a double-click is left alone. The zoom buttons sit in
the control bar.
