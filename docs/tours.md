# Tours

A tour is a few short steps in which the pet explains one feature, pointing at
the parts of the screen it talks about. People play tours from **Help** (the
**?** in the left sidebar) or with the **?** in the header of a screen that has
one.

Adding a tour takes no knowledge of the code that runs it: it is a definition,
a few attributes and some text. For how the code works, see
[Tours in the renderer docs](renderer.md#tours).

## Add a tour

The steps below add a tour of the list's filters as an example.

1. **Define it** in [src/tour/tours.ts](../src/tour/tours.ts), and add it to
   `HELP_TOURS` where it should appear in the help list:

   ```ts
   const FILTERS_TOUR: Tour = {
     id: "filters",
     name: "tour.filtersName",
     description: "tour.filtersDescription",
     screen: "list",
     guide: "search",
     steps: [
       { title: "tour.filtersIntroTitle", body: "tour.filtersIntroBody" },
       {
         target: "filter-rating",
         title: "tour.filtersRatingTitle",
         body: "tour.filtersRatingBody",
       },
     ],
   };
   ```

   The `id` is stored on people's machines, so it never changes once released.
   `name` can be a string the app already has, such as the screen's title.
   `description` is the line under it in the help list: in a few words, what the
   tour covers.
   `guide` is the feature's page in the [user guide](../guide/), if it has one
   (see [Link to the guide](#link-to-the-guide)).

2. **Mark what it points at** with a `data-tour` attribute that has the same
   value as the step's `target`:

   ```tsx
   <div data-tour="filter-rating">
   ```

   A step without a `target` highlights nothing, which suits the first step.

3. **Write the text** in every file of
   [src/i18n/locales/](../src/i18n/locales/), next to the other `tour.` strings.
   `npm run typecheck` names the ones that are missing. If you can only write
   English, put the English text in all of them: a maintainer translates it in
   the same pull request before it is merged.

4. **Check it** with `npm run dev`: open **Help** and play it. To try it without
   touching your own library, see
   [Trying changes without touching your own library](../CONTRIBUTING.md#trying-changes-without-touching-your-own-library).

You do not write a test. `npm test` checks the definition, and the end-to-end
tests (`npm run test:e2e:headless`) play every tour in `HELP_TOURS` to the end
and name the step whose target they cannot find.

## Write for the pet

- Keep to 3–6 steps, each with one or two short sentences.
- Say what the feature is good for before how to use it.
- In the first step, say where the screen is opened from: the help list opens it
  on its own, so people do not see the way there.
- Write as the pet talks: friendly and direct. The first-launch tour sets the
  tone in each language.
- Write `{app}` for the app's name, and use the same words as the app's own
  buttons and menus.
- Point at things that are there as soon as the screen opens, such as its header
  and tabs, not at what loads later or depends on the user's files. When a
  target is not on screen (a narrow window folds the view buttons into a menu),
  the step is shown with nothing highlighted, so the text has to work alone.

## Link to the guide

With `guide` set, the help list and the tour's last step open that page in the
browser. Leave it out when there is no page, and no link is shown.

```ts
guide: "auto-tag", // guide/auto-tag.md, in the language the app is in
guide: "getting-started#apt", // one of its headings, by its {#id}
guide: "https://example.com/page", // a page outside the guide
```

Write the page, not the address of the site: that is in one place,
`GUIDE_URL` in [src/tour/guide.ts](../src/tour/guide.ts). `npm test` fails when
the guide does not have the page, so renaming one means changing the tours that
link to it. Versions already released keep opening the old address, so leave a
redirect there when a page is renamed or the site moves.

## Put a tour on another screen

A tour runs on one screen. To add one to a screen that has none yet:

1. Add the screen and its route to `TOUR_SCREENS` in `src/tour/tours.ts`.
2. Put a `TourButton` in the screen's header, styled like its neighbors:

   ```tsx
   <TourButton screen="tags" className="…" />
   ```

The button starts the screen's tour, and it also tells the tours when the screen
is in front. A screen other than the list has one tour.

The list (`list`) and Home (`home`) are one route. Starting a tour of either from
the help list or Settings switches the workspace when the other is open: to Home, or to All.
The tour of Home is not offered while Home is turned off in Settings.

## Limit a tour to some versions

Most tours need no version: a tour ships in the same release as the feature it
explains, and it stays for as long as the feature does. When one does need it:

```ts
versions: { from: "0.20.0", until: "0.22.0" },
```

- `from` is the first version that shows the tour. Use it when the tour is merged
  before the feature is ready to be announced. Development builds ignore it, as
  their version is still that of the last release. The end-to-end test skips the
  tour until then, so run it before you add `from`.
- `until` is the first version that no longer shows it. Set it only when the
  feature is being removed. When a screen changes, change its tour instead.

Either can be left out. Outside its versions a tour is in neither the help list
nor the screen's header.
