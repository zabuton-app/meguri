# Comparing two images

This feature is experimental, marked with a beaker: it may change or be removed in a later version.

Select exactly two images and click **Compare** in the selection bar to see what differs between them: an edited copy, a re-export, two shots in a row. The first image you selected is **A**, the second **B**; **Swap A and B** (<kbd>S</kbd>) turns them around.

Meguri looks for where B sits in A, so a cropped or shifted copy lines up instead of showing as changed everywhere. It goes by the outlines in the pictures, so a copy that is brighter, darker or in another theme still lines up, and by distinctive points it finds in both, so a large shift does too. A copy at another size (a thumbnail, an enlarged crop, up to four times either way) is drawn at the size that lines it up, and the bottom right shows the scale; it cannot be rotated. The bottom right shows the offset it found and how well the two match as a percentage. The match compares the outlines only, not the colours: it says how well the shapes line up, not whether the pixels are the same. A low match is flagged and the view opens with **Align** off, both images laid at the top-left corner: the images may not be the same picture, or one may be rotated, which the search does not handle. **Align** turns the offset on or off either way.

The views compare the two where they overlap. What lies outside the overlap, in either image, is shown dimmed.

Four ways to look at the pair (<kbd>1</kbd>–<kbd>4</kbd>):

- **Slider**: A on the left of the handle, B on the right. Drag the handle to move the split.
- **Difference**: pixels that are the same turn black, so only the changes show.
- **Onion skin**: B over A, at the opacity the slider in the toolbar sets.
- **Blink**: A and B take turns. With reduced motion on, press <kbd>Space</kbd> to switch.

Scroll to zoom and drag to pan; both images move together. <kbd>0</kbd> or a double-click fits the pair back in the window, and <kbd>Esc</kbd> closes the view. The button beside the close button shrinks the view to a centred panel and back, as in Discover. Videos cannot be compared.
