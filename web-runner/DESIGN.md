# Design of the Web Runner

Every colour, radius, size and duration lives in [`css/tokens.css`](css/tokens.css). Change a value there and it changes everywhere, in the app and in its dark and light theme. Components in [`css/base.css`](css/base.css) and [`css/studio.css`](css/studio.css) only use tokens.

## Design language

- **Feel:** a calm, compact workbench. The site and its blocks are the only colourful things on screen.
- **Surface:** things stand out by a lighter fill (`--main-0` to `--main-4`), not by borders. Only what floats has a shadow: menus, dialogs, dragged blocks.
- **Shape:** rounded and small. One radius for panels, menus and dialogs, one for controls and blocks, a full circle for dots and knobs.
- **Colour:** neutral greys, one text colour at four strengths, one blue accent for the main button, the selection and the focus. Red only deletes. Amber only means "there is a problem".
- **Type:** Geist, 13 px. Weight 400, 500 for buttons and names, 600 for titles. Geist Mono only where code is. Sentence case everywhere.
- **Motion:** 120 ms for hover and icons, 220 ms for panels, ease-out. Things fade and slide a little, nothing pops or bounces.
- **Signature:** the cat. Two ears on every event block and the cat in the corner of the window. Nowhere else.
- **Never:** uppercase labels, pills, gradients, borders around cards, a second accent, a line of text that only repeats its title.

## Tokens

### Surfaces

| Token | Dark | Light | Used for |
|---|---|---|---|
| `--main-0` | `#0b0b0d` | `#e9e9ec` | the window, around the page |
| `--main-1` | `#141417` | `#f8f8f9` | panels, editors, dialogs |
| `--main-2` | `#1e1e22` | `#ededf0` | fields, menus, tabs |
| `--main-3` | `#29292f` | `#e1e1e6` | buttons, selected rows, toasts |
| `--main-4` | `#37373f` | `#d1d1d8` | the same under the pointer, switches |

### Text

`--text`, `--text-2`, `--text-3` and `--text-4` are one colour (`--ink`) at 100, 72, 56 and 22 %. The light theme uses 64 and 30 % for the last two, because grey on white needs more to be readable. `--text-4` is for things that are not there yet, such as placeholders and disabled marks, never for text somebody has to read.

### Colours with a meaning

| Token | Dark | Light | Only for |
|---|---|---|---|
| `--accent` | `#74abff` | `#2466d1` | Run, the selection, focus, links |
| `--danger` | `#ff7b72` | `#c93a31` | deleting, and lines of code that are wrong |
| `--warn` | `#e8b562` | `#97650a` | problems, missing values, warnings of scripts |

`-ink` is the text on top of the colour, `-soft` the same colour at 16 to 18 % as a background.

### Shape and space

| Token | Value | Used for |
|---|---|---|
| `--radius` | 10 px | panels, dialogs, menus, toasts |
| `--radius-sm` | 6 px | buttons, fields, rows, blocks, tags |
| `50%` | | dots, knobs, handles |
| `--round` | 99 px | see "Exceptions" |
| `--s-1` to `--s-8` | 4, 8, 12, 16, 24, 32 px | spacing |
| `--control` | 32 px, 40 px on touch | height of buttons and fields |
| `--bar` | 48 px, 56 px on touch | the title bar |

### Type

`--fs-xs` 11, `--fs-s` 12, `--fs` 13, `--fs-l` 15 px.

**Geist** because it was drawn for tools: it stays clear at 12 px, its numbers line up in columns, and Geist Mono beside it has the same shapes. Both come with the app in `fonts/` (SIL Open Font License), nothing is loaded from the web.

### Motion

`--t-fast` 120 ms, `--t` 220 ms, `--ease` `cubic-bezier(0.22, 0.8, 0.24, 1)`. With "reduce motion" both are 80 ms and only fade.

### Blocks

A block category is only a hue (`[data-cat]` at the end of `tokens.css`). Lightness and strength are the same for all of them, so no category is louder than another, and white text is readable on each. `--block` is the block, `--mark` the dot of the category in the palette.

## Base components

| Component | Where | |
|---|---|---|
| Button, icon button | `.wr-btn`, `.wr-icon-btn` | `is-main`, `is-danger`, `is-quiet` |
| Fields | `src/ui/fields.js` | text, number (drag its letter to change it), switch, segments, list, color, anchor |
| Menu, context menu, list to pick from | `src/ui/menu.js` | a sheet from the bottom on phones |
| Dialog, confirmation, toast | `src/ui/dialog.js` | title, text and the buttons it needs |
| Scroll frame | `src/ui/scroll_frame.js` | fades where there is more, thin scrollbar |
| Color picker | `src/ui/color_picker.js` | shows the colours the site uses already |
| Tooltip | `data-tip`, `data-keys` | on every button that is only an icon |
| Row | `.wr-row` | layers, scripts, menus: one height, one inset |

## Behaviour

- Everything that can be acted on has a menu on right click, on a long press and behind "…". It is the same menu.
- Whatever can be undone happens at once. Whatever can't asks first, with a red button.
- Panels can be closed, and the window remembers that. On a phone they are drawers over the page.
- Targets are at least 32 px, 40 to 44 px on touch.
- A disabled button stays where it is. An empty section is not shown at all.
- Texts say what happens, in plain words: "Copy for CatWeb", not "Export".

## Exceptions

| What | Why |
|---|---|
| `--round` on switches, sliders, thin lines | their ends are half circles, whatever their height is |
| `--round` on variables inside blocks | a variable must look different from a typed value at one glance, as in Scratch |
| Shadow under a dragged block | shows that it is lifted and lands where the line is |
| White knobs and handles (`--knob`) | they lie on top of any colour of the user |
| Gradients in the color picker | they are the thing that is being picked |
| Masks at scroll edges | they only fade the content, no colour is painted |
| Rainbow of block categories | finding a block by its colour is how Scratch works, and how CatWeb looks too |
| Browser window around the page | shows title, icon and address of the site the way the game does |
| Source Sans on the page | the page has to look like Roblox, not like this app |
