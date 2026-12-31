# Pages that were drawn by the game

Every JSON here was imported into the editor of CatWeb in Roblox (December 2026), so what is in it is accepted by the game. `styles.webp` and `layout.webp` are pictures of what the game drew, 1558 x 871 pixels. [`game_look.test.js`](../game_look.test.js) draws the same pages with the engine and compares the pictures.

| File | What is in it |
|---|---|
| `styles.json` | borders, corners, shadows, gradients, rotation, layers |
| `layout.json` | lists, grids, padding, constraints, scrollbars, automatic sizes |
| `text.json` | sizes, wrapping, cutting off, fonts, rich text |
| `images.json` | images, gradients at every angle, text that doesn't fit |
| `mixed.json` | flex items, line heights, missing sizes, unusual colours |
| `defaults.json` | what the game does when a key is missing |

There is no picture of the last four, because they depend on Roblox fonts and images that the engine doesn't have.
