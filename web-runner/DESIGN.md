# Design of the Web Runner

Every colour, radius, size and duration lives in [`css/tokens.css`](css/tokens.css). Change a value there and it changes everywhere, in the app and in its dark and light theme. Components in [`css/base.css`](css/base.css) and [`css/studio.css`](css/studio.css) only use tokens.

The whole website has this look. The [docs, the templates, the icons and the sounds](../site/README.md#one-look) load the same three files and use the parts in `src/ui/`, so look at them too after a change here.

## Design language

- **Feel:** a calm, compact workbench. The site and the icons of its blocks are the only colourful things on screen.
- **Surface:** things stand out by a lighter fill (`--main-0` to `--main-4`), not by borders. Only what floats has a shadow: menus, dialogs, dragged blocks.
- **Shape:** rounded and small. One radius for panels, menus and dialogs, one for controls and blocks, a full circle for dots and knobs.
- **Colour:** neutral greys, one text colour at four strengths, one blue accent for the main button and the selection. Nothing has a ring because it has the focus: a field somebody writes in gets lighter. Red only deletes. Amber only means "there is a problem".
- **Type:** Geist, 13 px. Weight 400, 500 for buttons and names, 600 for titles. Geist Mono only where code is. Sentence case everywhere.
- **Motion:** 120 ms for hover and icons, 220 ms for what opens slowly, 300 ms for sheets on phones, ease-out. Panels at the side and the sections in them come and go at once. Things fade and slide a little, nothing pops or bounces.
- **Blocks look like in the game:** who knows the editor of CatWeb finds everything where it is there, and the other way round.
- **Signature:** the cat in the corner of the window. Nowhere else.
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

`--text`, `--text-2`, `--text-3` and `--text-4` are one colour (`--ink`) at 100, 72, 56 and 22 %. The light theme uses 64 and 30 % for the last two, because grey on white needs more to be readable. `--text-3` is the weakest one for anything somebody has to read: hints, line numbers, placeholders, layers and scripts that are off. `--text-4` is only for marks without a meaning of their own.

All text has a contrast of 4.5 at least on the surface it lies on, in both themes, also in the slots of blocks and on the `-soft` colours. `tests/editor_look.test.js` measures that, so run it after changing a colour.

### Colours with a meaning

| Token | Dark | Light | Only for |
|---|---|---|---|
| `--accent` | `#74abff` | `#1f5cc0` | Run, the selection, links |
| `--danger` | `#ff7b72` | `#b02c24` | deleting, and lines of code that are wrong |
| `--warn` | `#e8b562` | `#785005` | problems, missing values, warnings of scripts |

`-ink` is the text on top of the colour, `-soft` the same colour as a background, `-hover` that background under the pointer. `--soft` and `--soft-hover` say how much of the colour they get: 16 and 26 %, in the light theme 12 and 18 %, because the text on it gets hard to read with more. The selection (`--accent-soft`) has 18 %.

### Shape and space

| Token | Value | Used for |
|---|---|---|
| `--radius` | 10 px | panels, dialogs, menus, toasts |
| `--radius-sheet` | 16 px | sheets on phones: panels, menus, dialogs |
| `--radius-sm` | 6 px | buttons, fields, rows, blocks, tags |
| `50%` | | dots, knobs, handles |
| `--round` | 99 px | see "Exceptions" |
| `--s-1` to `--s-8` | 4, 8, 12, 16, 24, 32 px | spacing |
| `--control` | 32 px, 40 px on touch | height of buttons and fields |
| `--control-s` | 28 px, 40 px on touch | buttons inside of a row or a small bar |
| `--bar` | 48 px, 56 px on touch | the title bar |
| `--phone-bar` | 56 px | the bar at the bottom of a phone |
| `--sheet` | 62 % of the height | the sheet with the properties on a phone |
| `--block-h`, `--slot-h` | 32 and 24 px, 46 and 36 px on touch | a block, and a slot in it |

### Type

`--fs-xs` 11, `--fs-s` 12, `--fs` 13, `--fs-l` 15 px. `--fs-h2` 19 and `--fs-h1` 26 px are only for headings of text that somebody reads from top to bottom, such as the docs.

**Geist** because it was drawn for tools: it stays clear at 12 px, its numbers line up in columns, and Geist Mono beside it has the same shapes. Both come with the app in `fonts/` (SIL Open Font License), nothing is loaded from the web.

### Motion

`--t-fast` 120 ms, `--t` 220 ms, `--t-sheet` 300 ms, `--ease` `cubic-bezier(0.22, 0.8, 0.24, 1)`. With "reduce motion" everything takes 80 ms and nothing grows or blurs.

What takes the place of something else fades in with `enter()` of `src/ui/dom.js`: the other mode, another panel, the tabs of a dialog. Panels at the side open and close without a transition, because everything beside them would be laid out again in every frame. Nothing fades while somebody types or drags.

### Pressed and held

What is pressed gets `--press`, a tint that works on any colour, and buttons and tiles shrink to `--press-scale` (96 %, 100 % with "reduce motion"). It shows at once and fades afterwards, so a short tap can be seen too. What a finger holds gets the accent (`.is-held`) after 140 ms, and keeps it until its menu is closed. Hover is only for devices that have one (`@media (hover: hover)`), or it would stay after a tap.

### Blocks

They follow the editor of the game. An event is a card (`--block-card`) with its words in the middle, *Duplicate* and *Delete* at the right and an arrow down to its blocks. Every block is a line as wide as the card (`--block`), and what is inside of an If or a loop stands behind a thin line (`--block-line`). Each list ends with an empty line, where the next block goes. An empty slot says what the game calls it, such as `<any>`, and values are written as they are in the JSON: `{l!10}`, `l!9001`.

A category is only the colour of the icon (`[data-cat]` at the end of `tokens.css`, `--mark`). A grey icon (`.is-old`) is a block the game has a newer version of. A block is always one line: what doesn't fit fades out at the edge, and the card can be made wider. Only a value somebody is writing may grow. One thing differs on purpose: a colour shows itself in front of its value.

## Base components

| Component | Where | |
|---|---|---|
| Button, icon button | `.wr-btn`, `.wr-icon-btn` | `is-main`, `is-danger`, `is-quiet` |
| Fields | `src/ui/fields.js` | text, number (drag its letter to change it), switch, segments, list, color, anchor |
| Menu, context menu, list to pick from | `src/ui/menu.js` | a thin line between groups, a sheet from the bottom on phones |
| Dialog, confirmation, toast | `src/ui/dialog.js` | title, text and the buttons it needs. A sheet from the bottom on phones |
| Sheet | `src/ui/sheet.js` | `pullable()` gives it a grip: down closes it, and panels grow when they are pulled up |
| Scroll frame | `src/ui/scroll_frame.js` | fades where there is more, thin scrollbar |
| Color picker | `src/ui/color_picker.js` | shows the colours the site uses already |
| Divider | `src/ui/divider.js` | the bar between two parts of the window: drag, arrow keys, a double click for the normal width |
| Tooltip | `data-tip`, `data-keys` | on every button that is only an icon. Text that ends in "…" tells the rest by itself |
| Row | `.wr-row` | objects, menus: one height, one inset |
| Tabs | `.wr-tabs` | buttons with `role="tab"`, or links with `aria-current` when every tab is a page of its own |

## Behaviour

- Everything that can be acted on has a menu on right click, on a long press and behind "…". It is the same menu.
- Whatever can be undone happens at once. Whatever can't asks first, with a red button.
- Panels on both sides and the preview can be closed and made wider, and the window remembers that. Something of the work in the middle is always left (`_applyWidths()`). A closed preview leaves a narrow button at the edge.
- Every section of the properties is a card (`studio/property_cards.js`). Its title folds it at once, and moves it when it is dragged or held with a finger: to another place in the panel, or out of it, above the page. The order is one for all elements, and the menu of a title puts everything back.
- Panels are moved by their head to the other side of the work (`_movePanel()` in `app.js`). What can be moved has the grip of dots and is made movable by `movable()` in `src/ui/hold.js`: at once with a mouse, after holding it with a finger. On a phone the panels are sheets, so only the sections move.
- The window has no tabs for page, blocks and code. Everything starts at the objects on the left: a script opens from there, its bar has the way back and the switch between blocks and code. Blocks have a list of their own beside the objects from 1200 px on; below that both share the sidebar. The list of commands stays closed until somebody opens it, because text needs the space.
- A field for the ID of a picture or a sound has the button `.wr-find` at its end, a slot `.wr-slot-find`. Both open `studio/asset_finder.js`.
- While something is dragged, the view of the blocks moves only after it was held at the edge for a moment (`EDGE_WAIT`), so nothing jumps when it passes the edge.
- An object opens where it can be changed: an element on the page with its properties, a script as blocks or code, and the objects stay open beside it. A double click on something with a text starts writing on the page, on other elements it is for the name.
- The page fills its window at 100 %, and can be looked at in other sizes (`SCREENS` in `stage.js`). That never changes the document, and pictures for programs are always 1920 × 1080.
- The view of the blocks never leaves them behind, and keeps showing the same when the window changes until somebody moves it.
- Up to 1000 px only one panel is beside the page at a time (`isNarrow()`), so the page stays the largest part.
- Up to 760 px (`isPhone()`) both panels are sheets above the bar at the bottom, which stays in reach and marks the open one. The left one covers the page, and above the properties the page moves into the space that is left, so every change can be seen. On a phone on its side the panels are beside the page. How many problems there are stands at the button of the console, because the title bar has only room for the name of the site.
- Targets are at least 28 px, 40 px on touch, and 30 px in the properties, where many are below each other. Where the drawing should stay small, an invisible `::after` makes the area larger. Slots inside of blocks are 36 px high, because blocks can be zoomed.
- Keys belong to the button that was reached with the keyboard. After a click on a button they still work on the page, except for Delete and Backspace: from the properties they never delete the element.
- When a part of the window is drawn again, the same control has the focus again (`_focusAgain()` in the properties). When a button goes away, the nearest one that is left gets it (`passFocus()`).
- What is wrong is said where it is, inside of the window: notes in the code stay in sight when a long line is scrolled, and so do the line numbers. Where there is no room beside the lines, only the line somebody writes in shows its note. The head of the code names the line and the reason.
- A menu stays open above the keyboard of a phone. What floats is placed inside of `visibleArea()`.
- A disabled button stays where it is. An empty section is not shown at all.
- Texts say what happens, in plain words. "Export" is only the button that holds all ways out: "Copy for CatWeb", page code for AI apps, a file, a link, a picture, the JSON.

## Exceptions

| What | Why |
|---|---|
| `--round` on switches, sliders, thin lines | their ends are half circles, whatever their height is |
| Shadow under a dragged block | shows that it is lifted and lands where the line is |
| White knobs and handles (`--knob`) | they lie on top of any colour of the user |
| Gradients in the color picker | they are the thing that is being picked |
| Masks at scroll edges | they only fade the content, no colour is painted |
| Rainbow of icons on the blocks | finding a block by its colour is how the editor of the game works |
| A thin border around cards of blocks and around the lines of the palette | the game draws them that way |
| Browser window around the page | shows title, icon and address of the site the way the game does |
| Source Sans on the page | the page has to look like Roblox, not like this app |
