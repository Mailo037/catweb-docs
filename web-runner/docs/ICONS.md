# Icons

All icons are drawn for this app and live in [`src/ui/icons.js`](../src/ui/icons.js). No library, no emoji, no characters used as icons.

- **Grid:** 24 × 24, the drawing stays between 4 and 20. Centered by eye, not by its outline.
- **Line:** 1.7 on the 24 grid for every icon, round ends and round joins. Corners of boxes have a radius of 2 to 3.
- **Small parts:** dots and marks are solid.
- **State:** a panel that is open has a filled drawing (`layers` and `layers-on`), a thing that is switched off a line through it (`eye` and `eye-off`). `swapIcon()` fades from one to the other, an icon never just jumps.
- **Play and stop** are always filled, because they are the main action.
- **Colour:** `currentColor`, so an icon has the strength of the text beside it.
- **Size:** 18 px in buttons, 16 px in rows and fields, 20 px in the bar of phones, 24 px in empty lists.
- **The mark** (`logo`) is a cat looking over the edge of a page. `favicon.svg` is the same drawing on the accent.

An entry is `[outline]` or `[outline, solid]`: two SVG paths, the first is stroked, the second filled.

Before adding one: look whether an icon for the thing exists already, one meaning has one icon. Then put it beside `page`, `script` and `layers` at 18 px. It should not be heavier, larger or sharper than those.
