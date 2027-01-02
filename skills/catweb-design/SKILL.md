---
name: catweb-design
description: >-
  How to make CatWeb (Roblox) pages look good: layout, color, type, states, motion and ready-made blocks in page code. Use whenever a CatWeb page or component is designed, restyled or reviewed, or when somebody says a CatWeb page looks plain, generic or messy.
---

# CatWeb design

Rules measured on seventeen pages that CatWeb users call well designed, and where those pages themselves fall short. Ready blocks that follow them are in the [design kit](KIT.md). The language is [page code](https://mailo037.github.io/catweb-docs/docs/page-code.md). With the MCP server of these docs, `get_doc` has all three as "Design", "DesignKit" and "PageCode".

- [Work in this order](#work-in-this-order)
- [Decide before you build](#decide-before-you-build)
- [Layout](#layout)
- [Color](#color)
- [Type](#type)
- [Surfaces](#surfaces)
- [States](#states)
- [Motion](#motion)
- [Words](#words)
- [Each kind of page](#each-kind-of-page)
- [What makes a page look generated](#what-makes-a-page-look-generated)
- [Check before you hand it over](#check-before-you-hand-it-over)

## Work in this order

1. Answer the questions in [Decide before you build](#decide-before-you-build) in a few lines.
2. Copy the values and styles of the [kit](KIT.md), then **change them to fit the subject**. Take only the blocks you need.
3. Build, then look at the page at 1920 x 1080 and at 800 x 360: `node tools/picture.js page.catweb` in the repository, the tool `render_page` of the MCP server, or the [Web Runner](https://mailo037.github.io/catweb-docs/) anywhere else. Press things too: `--press name --wait 2500 --as pressed`. Builder Sans may be drawn with another font there, so leave room for one more line in a headline. A page that was never looked at is not finished.
4. Go through the [check](#check-before-you-hand-it-over) and repair what fails.

## Decide before you build

| Question | Example |
|---|---|
| Who opens this, and what do they want to do first? | A player who wants to know if the server is up |
| What is the one thing they see first? | "Everything works", large, with a sign |
| Which single action matters most? | "Join". Everything else is quieter |
| What belongs to this subject and to no other? | Kelp green and depth marks for a diving game |
| Is it one page or several? | Shop, item and settings are three. Ask the user to create them, and open items as `mysite.rbx/item?id=3` ([how](https://mailo037.github.io/catweb-docs/docs/page-code.html#a-site-with-several-pages)) |
| Dark or light, and why? | Light, because people read there for a long time |

The fourth answer decides the color, the picture and one detail people remember. One such detail is enough. Keep everything around it calm.

## Layout

**Every page is seen in landscape, on phones too.** There is no upright view, so never build a portrait or "mobile" layout with everything stacked. A phone is a wide, low screen of about 800 x 360: what gets scarce there is height. The first screen has to work with a height of 360. Computers go up to 1920 x 1080.

- Something to try, such as a game or a tool, fits in a height of 296 with its buttons: a bar of 56 leaves 304 on a phone.
- **One column in the middle with a maximum width.** All parts share its left and right edge. Write `size=(100%, auto)` with `SizeLimits(max=(700, inf))`.

  | Content | Maximum width |
  |---|---|
  | Form, login, feed, search field | 400 to 480 |
  | Text to read | 520 to 700 |
  | Product page, magazine | 700 to 860 |
  | Panel next to a side bar | 800 |
  | Cards side by side | 1000 to 1240 |

- **Distance shows what belongs together.** Inside a group 4 to 12, between groups 24 to 32, between sections 64 to 96. Use few values, and never the same distance everywhere.
- A list of results needs no cards and no lines. Distance is enough.
- Offers that people compare stand side by side, with the same parts at the same height.
- Cards that wrap: `layout=row, wrap_list=true`, each with a width in percent and `SizeLimits(min=(220, 0))`. Check that the last line is not one stretched card.
- A row that scrolls sideways cuts off its last entry, so people see that there is more.
- No empty frames as spacers. `gap` and `padding` do that.

## Color

- **Start with neutrals:** page, surface, raised surface and line, each one small step brighter (on light pages: darker). Give them a slight tint of the accent instead of pure grey.
- **A dark surface on a light page** (or the other way round) needs its own set of text, quiet text, line and state colors. Name them, for example `night_ink`, and measure them against that surface.
- **One accent,** for the main action, for what is selected and for links. A page with colored pictures needs even less of it.
- Red, amber and green are for states only, always together with a word or an icon.
- **Long text is neither `#000000` nor `#ffffff`.** Titles may be white.
- **Contrast is at least 4.5** for text, 3 from 24 pixels on and for icons. Measured failures on well-made pages: white on orange `#ff8d28` has 2.3, blue `#1971c2` as a link on dark has 3.0. On a bright accent write with a very dark tint of it, not white.
- Quiet text gets a color of its own, not transparency. `font_transparency` over a picture makes it unreadable.
- A gradient runs between neighbors (orange to red, sky to blue), not across the color wheel.

## Type

- One family for everything. `BuilderSans` is calm and made for Roblox. A second, wide one (`font=16658237174`, Builder Extended) only for headlines from 28 on.
- Sizes need clear steps. Four are enough:

  | Use | Size | Weight |
  |---|---|---|
  | Headline of the page | 36 to 48 | SemiBold or Bold |
  | Title of a section | 22 to 26 | SemiBold |
  | Title in a card, button | 17 to 18 | SemiBold |
  | Text | 16 to 18 | Regular |
  | Small notes, never below | 14 | Medium |

- Weight and color carry the order, before size does.
- At most three lines for a headline. Long text is left-aligned, and only a short headline with one or two lines may be centered.
- Long rules and help: each point starts with its subject in bold (`rich=true`, `<b>Refunds.</b> …`), then one or two sentences.
- Text that grows: `size=(100%, auto)` with `wrap=true`. A fixed height cuts it off.

## Surfaces

- **Pick one way to lift things and keep it:** a brighter surface, or a fine outline of 1 to 1.5. No gray blur shadow under every card. A shadow is for what really floats: a dialog, a menu, a toast.
- Light from above: an outline that is brighter at the top than at the bottom gives depth on dark pages. The kit does this with a gradient in the `Stroke`.
- **One set of corners:** for example 20 on large surfaces, 12 on cards and fields, round on pills. Something inside is less round than what is around it: outer corner minus padding.
- A card inside a card inside a card is a sign that distance would have done.

## States

A page that shows only its best moment breaks the first time something goes wrong. Design these where they can happen:

| State | How |
|---|---|
| Loading | Everything keeps its place: grey bars in the shape of the content, or a ring inside the finished surface. Nothing jumps when it arrives |
| Loading a tool | Bar and side bar are there at once, only the content waits |
| Empty | Say what belongs here and give the action that fills it |
| Error | What failed, why, and what to do now. In the place where it happened |
| Done | The button itself says it: "Buy" becomes "Owned" |
| Not possible | Say so before people choose it, not after |
| Field in use, field wrong | Outline 2 in a lighter color, outline and help text in red |

- Everything that can be pressed is at least 40 high and looks like it. Nothing important appears only on hover, because phones have no hover.
- Ask before something is deleted or bought, and only then.
- Fill names and numbers in before the text becomes visible. People must never see a placeholder such as `{1}`.

## Motion

- It explains a change: where something came from, what opened. 0.15 to 0.25 seconds for hover, 0.3 to 0.5 for panels, `Exponential` or `Quad` with direction `Out`.
- Nothing moves without end except a ring while something loads.
- Nothing important waits for an animation, and the page is usable before its script has run.

## Words

- Say what it does for the reader, in the words they use. "Save changes", not "Submit".
- A button is a verb, and the same verb follows through: "Publish", then "Published".
- Avoid words that can be read in two ways. Roblox hides the whole sentence behind `####`, and nobody sees it before the page is in the game.
- No invented numbers, customers or quotes. Leave the section out instead.
- No emoji and no arrows as text. Use icons from the [list](https://mailo037.github.io/catweb-docs/docs/assets.md).

## Each kind of page

- **Product or game:** what it is in one sentence, one action, and a real picture of it. Then two or three reasons, each with its own picture or proof. Picture and text may change sides.
- **Shop:** picture, name, one line of benefit and the price on every card. The button shows the state. One offer may stand out, not all.
- **Status:** the answer first, large, with a sign and a sentence. Details below.
- **Form:** one card, label above the field, limits in the label, counter and errors below the field. Show only fields that the earlier answer needs. The main action is the strongest thing in the card.
- **Search:** the field first. Results: source small, title strong, two lines of text, no cards.
- **Feed:** writing at the top on the brightest surface, name and time in one line, text, then the picture. At the end say that it is the end.
- **Settings:** groups with a title, label left and switch right, each change takes effect and says so.
- **Panel, dashboard:** side bar with at most seven places, the chosen one on a brighter surface, help at the bottom. Then title, two to four figures, the most used actions, the list. The list is one card with fine lines, not a card for each entry: name and state on the left, amount and one button on the right, lined up over all rows. A problem takes the place of the state and says what to do.
- **Detail page:** way back, name, tabs, content. Links to other areas already say how things are there ("2 of 10 backups saved").
- **Something is down:** a human sentence, when to come back, and a way out.

## What makes a page look generated

If you see several of these, go back to [Decide before you build](#decide-before-you-build):

- a centered headline, a gray sentence and two equal buttons, then three equal cards with an icon on top
- a pill with "New" or a small line in capitals above every title
- purple to blue gradients, glowing edges, glass everywhere
- a colored stripe at the left edge of a card
- three large numbers that nobody can check
- every section built the same way, at the same height
- text that would fit any other product just as well

Draw pictures from frames when there is no image: a small window, a map, a chart of the real thing. That says more than an icon in a circle.

## Check before you hand it over

1. Squint: is the most important thing still the strongest?
2. At 800 x 360: is the main action visible, is nothing cut off and does nothing overlap?
3. At 1920 x 1080: is no line of text wider than 700?
4. Do all left edges sit on the same line?
5. Is the contrast of every text at least 4.5, also on the button?
6. Are there at most one accent, two families and three corner sizes?
7. Does every state that can happen have a look?
8. Could the page belong to a different subject without changing anything but the text? Then the detail is still missing.
9. `node tools/catweb.js build page.catweb` or `code_to_json` reports no mistake and no warning.

Learn from other people's pages, but don't copy their text, logo or pictures.
