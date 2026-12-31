# Graph view

![The graph view — picking a tag from the search to light up its files, then orbiting the same graph in 3D](../docs/assets/graph.gif)

The fifth layout in the header draws your library as a **network**: files and tags are dots, and a line joins a file to each of its tags. Files that share tags gather around them, so clusters and odd ones out are easy to spot. It follows the same search and filters as the list, and it needs tags to have anything to connect. Up to 5,000 files are drawn at once; narrow the list down to see the rest.

- **Hover** a dot to light up what it is linked to (a file also shows its thumbnail beside the pointer), and **drag** it to pull the graph around. A video thumbnail cycles through up to eight frames after a short pause when **Settings → Hover preview** is on. It stays still when that setting is off, reduced motion is enabled, or the video's duration is unknown. Clicking a file opens its detail view; clicking a tag filters the library by that tag.
- The **search box** above the graph (<kbd>G</kbd>) finds a file or tag by name: <kbd>Enter</kbd> highlights the match and <kbd>Shift</kbd>+<kbd>Enter</kbd> opens it. Click the background to clear the highlight. <kbd>F</kbd> fits the whole graph on screen.
- **2D / 3D** switches between a flat map and one you can orbit by dragging the background.
- **Auto tags** and **Orphans** show or hide automatically generated tags and files with no links. **Re-layout** arranges the graph afresh.
- The settings button opens a panel for the look and the physics: size the dots by their number of links or by how often a file was played, set when labels fade in, and tune the forces that push and pull the graph.
- When only a few files are shown, file dots turn into their **thumbnails**, so you can tell them apart at a glance; each keeps a ring in its kind's colour, as in the legend. **Thumbnails** in the settings panel switches this on or off, and **Thumbnail limit** sets how many files can be shown before the graph goes back to dots (150 by default); past the limit the panel says how many files are shown. Thumbnails are drawn in 2D only.
