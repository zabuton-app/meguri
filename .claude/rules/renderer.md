---
paths:
  - "src/**"
---

# Renderer

See [docs/renderer.md](../../docs/renderer.md) and [docs/theming.md](../../docs/theming.md).

- **i18n**: when adding a translation key, add it to every locale in `src/i18n/locales/`. `ja.ts` defines the `TranslationKey` type. Write `{app}` for the app's name, never "Meguri": `t()` fills it in. Pass counts and other numbers to `t()` as numbers: it formats them for the app's language and picks a `{count}` string's plural form (`{ one, other }` objects in the locales other than `ja`).
- **Routes**: the routes under `/` (file details, settings, tags…) are children of Home and open as modals over the mounted list.
- **Tours**: a new one is data in `src/tour/tours.ts`, `data-tour` attributes and strings. Follow [docs/tours.md](../../docs/tours.md); set `until` only for a feature being removed.
- **UI primitives** are in `src/components/ui/` (Radix + class-variance-authority). Confirmations use `useConfirm`.
- **Long lists**: a list that can grow without bound (loaded page by page, or uncapped) is virtualized with `useVirtualizer` plus `useInfiniteScrollTrigger` (and `useScrollToRow` / `useGridKeyboardNav` for keyboard navigation). A capped list need not be. See "Data fetching" in docs/renderer.md.
- **Zoom** uses `webFrame.setZoomFactor` through preload, never CSS `zoom`.
- **Window-covering overlays**: never `fixed inset-0`. A modal's backdrop is `modal-backdrop` and any other overlay (the rail's drop target) is `fixed inset-below-title-bar`, so the custom title bar stays usable. Only the immersive views (Discover, the player, the file details' modal, the image comparison) cover the bar on purpose: they take `useImmersiveBackdrop()`, which also moves the bar's window buttons aside (see "Title bar" in docs/renderer.md).
- **Design tokens**: take radii, spacing, control heights, font sizes, borders, tints and shadows from the scales in "Design tokens" in docs/renderer.md. Radii are named by role (`rounded-control`, `rounded-card`, ...), not `rounded-md`.
- **Parts a stylesheet can target**: CSS themes and `custom.css` find the parts of the UI by `data-slot`.
  - The same thing takes the same name wherever it is shown: a file is a `media-card` or a `media-row`, on a new screen too. Under a name of its own, no existing theme reaches it.
  - Name the main parts of a new screen. List those meant for stylesheets in the tables of docs/theming.md (and the top-level ones in the template in `electron/core/customCss.ts`); any other name is internal.
  - A listed name is public. Renaming or removing it breaks people's themes: avoid it, and call it out in the release notes.
  - Themes give cards thick borders and hard shadows. Leave room for them where a container clips (`overflow`), and keep what a theme should change out of inline `style`. Sizes that code calculates with are the exception; docs/theming.md says to leave those alone.
  - Colors come from the theme's variables (`bg-surface`, `text-fg/…`). Fixed black and white are only for what lies on a picture or a video.
  - Look at UI work with a CSS theme on, in light and dark, before calling it done.
- **Theme variables** are declared on `html[data-theme="<id>"]`, so `:root` cannot override them.
