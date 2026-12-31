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

## Scripts that were run by the game

`scripts.json` holds small checks for the blocks: what the game gave (`!` for an error), and the blocks that lead there. [`game_scripts.test.js`](../game_scripts.test.js) runs the same page in the engine and compares. To run a group in the game again:

1. `node web-runner/tests/game/scripts.js tables > page.json` writes the page. The groups are the keys of `scripts.json`.
2. Import it in the editor of CatWeb, choose **Test** in the menu beside **Publish**, and open the **Output**.
3. Every check logs a line such as `t_len=[3] true`, and `END` comes last. Roblox filters some of them to `####`.

Dates are those of a computer in Europe/Berlin. Left out are values that change (time, window, fonts, order of keys) and three differences that are known: a font the game doesn't know becomes `Legacy`, `\u{…}` in a plain text sometimes works in the game and sometimes doesn't, and the math block only takes the name of its function from a variable.
