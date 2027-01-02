# Page Code

A whole CatWeb page as short text: one line for each element, and scripts that look like Python. A program turns it into the JSON that CatWeb imports. It is made for AI apps, because there is no ID, no quote around a number and no comma between blocks that can go wrong, and it takes about a third of the text.

```catweb
site("Click counter", icon=16944769468, background=#0f0f11)

Frame card(size=(320, auto), position=center, fill=#18181b, corner=12, padding=20, layout=column, gap=12):
    Text count("Clicks: 0", size=(100%, 32), font=BuilderSansBold, font_size=24, color=#ffffff, align=center)
    Button add("Click me", size=(100%, 44), fill=#3b82f6, color=#ffffff, corner=8)

script main:
    when loaded:
        clicks = 0

    when page.add.pressed:
        clicks += 1
        page.count.text = "Clicks: {clicks}"
```

- [Build it](#build-it)
  - [When Roblox censors something](#when-roblox-censors-something)
- [Elements](#elements)
- [Values](#values)
- [Short forms](#short-forms)
- [Scripts](#scripts)
- [Styles and names for values](#styles-and-names-for-values)
- [Loops and conditions](#loops-and-conditions)
- [Components](#components)
- [Several files and several agents](#several-files-and-several-agents)
- [A site with several pages](#a-site-with-several-pages)
- [What is done for you](#what-is-done-for-you)

## Build it

| Where | How |
|---|---|
| In this repository | `node tools/catweb.js build page.catweb` writes `page.json`. `check` only looks for mistakes. Both also take a [folder](#several-files-and-several-agents) |
| On any computer with Node.js | `npx -y --allow-remote=root -p https://mailo037.github.io/catweb-docs/mcp/catweb-mcp.tgz catweb build page.catweb` |
| In an AI app with the [MCP server](../mcp/README.md) | The tool `code_to_json` |
| In the [Web Runner](https://mailo037.github.io/catweb-docs/) | Paste the code or drop the file. **Export** → **Copy for CatWeb** has the JSON |

The way back is `node tools/catweb.js code page.json` (with `--split` it becomes a folder with a file for every long script), the tool `json_to_code`, or **Export** → **Copy as page code**. So an AI can read a page somebody made in the game and change it.

A mistake names its line, and often what was meant:

```text
FAIL page.catweb:12:30: “border_radius” doesn’t exist. Write corner=12
FAIL page.catweb:20:14: No element is called coutn. Did you mean page.count?
```

### When Roblox censors something

Roblox turns some texts in blocks into `###` while a page is imported. So that you don't have to look for the original, it stands beside its field: `Set (1)` … `to (catweb.rbx/users/1)`. These notes aren't censored. **Type the text into the field again before you load the page in CatWeb anew:** after that the game shows its own words, and the notes are gone. The blocks themselves work the same with and without them.

| `catweb build page.catweb` with | In a block | For |
|---|---|---|
| nothing | `Set (1)` … `to (Hello)` | the normal case |
| `--no-values` | `Set` … `to` | blocks as the game shows them |
| `--small` | only the fields | about 14 % less JSON, the least of all. The blocks have no words until the page is loaded anew |
| `--small --values` | `(Hello)`, only beside texts that are likely to be censored | less JSON, and still something to type in again. Plain numbers and single variables have no note, and Roblox rarely censors those as well |

Elements, choices from a list and long lists of numbers have no note. Texts are cut after 200 characters. In `code_to_json` the same options are called `small` and `values`, and in the Web Runner they are under **Export** → **Copy with less text**.

## Elements

`Class name("text", key=value, …)`. The name is what scripts use, so it has to be there only once. Without a script that needs it, leave it out. With a `:` at the end, everything indented below lies inside.

| Write | It is | The first value |
|---|---|---|
| `Frame` | a box, also for everything that only holds others | |
| `Text` | `TextLabel` | the text |
| `Button` | `TextButton` | the text |
| `Link` | a button that opens `href="mysite.rbx/page"` | the text |
| `Input` | `TextBox` | the placeholder |
| `Image`, `ImageButton`, `ImageLink` | pictures | the number of the picture |
| `Scroll` | `ScrollingFrame` | |
| `Donate`, `ImageDonate` | a button with `robux_amount` | the text or the picture |
| `Folder` | holds others without a place of its own | |

All keys of the JSON work, as they are in [UI JSON](../game/UIGPT.md). These have a short name as well:

| Short | Key | Short | Key |
|---|---|---|---|
| `fill` | `background_color` | `layer` | `z_index` |
| `color` | `font_color`, or `image_color` on a picture | `clip` | `canvas` |
| `image` | `image_id` and `image` | `weight` | `font_weight` |

The line with `site(…)` stands at the top: `title` (the first value), `icon`, `background`, `thumbnail`, `description`. A thumbnail can have both of its numbers, like the picture of an `Image`: `thumbnail=(85951345076197, 119092658260980)`. Without this line the result is a component to paste into a page.

Values can go on over several lines inside of the parentheses. `#` with a space begins a comment.

## Values

| You want | Write |
|---|---|
| 16 pixels | `16` |
| half of the element around it | `50%` |
| both | `100% - 32` |
| width and height | `size=(320, 44)` |
| as wide as the parent, as high as the content | `size=(100%, auto)` |
| everything | `size=full` |
| as big as the content | `size=auto` |
| a place from the top left | `position=(16, 80)` |
| in the middle | `position=center` |
| centered, 80 pixels from the top | `position=(center, 80)` |
| 16 pixels from the bottom right corner | `position=(right - 16, bottom - 16)` |
| a color | `#18181b`, `#fff`, `rgb(24, 24, 27)` or `white` |
| no background | `fill=none` |
| one of several words | `align_x=center`, `font=BuilderSans`, `scale_type=fit` |
| text | `"Hello"`, a new line is `\n` |
| a picture by its number | `Image(77505819126275)` |
| an icon from the [list](../game/Assets.md) or the [library](../asset-library/README.md), with `image_id` and `image`. Take one with the look `white`: a `dark` one can't be seen on a dark page | `Image((77505819126275, 122573675988962))` |
| own data for scripts | `attributes={"price": 20}` |

**Every page is seen in landscape, on phones too.** There is no upright view, so never build a portrait or "mobile" layout with everything stacked. A phone is a wide, low screen of about 800 x 360: what gets scarce there is height.

`center`, `right` and `bottom` in a position set the anchor too. `none` leaves a key out.

## Short forms

These stand on the element itself and become the modifiers CatWeb needs:

| Write | It makes |
|---|---|
| `corner=12` | rounded corners. Four values begin at the top left: `corner=(12, 12, 0, 0)` |
| `stroke=(#27272a, 1)` | an outline: color and thickness |
| `padding=16`, `padding=(8, 16)`, `padding=(8, 16, 8, 16)` | space inside: all, up/down and sideways, or top, right, bottom, left |
| `layout=column`, `layout=row` | a list, with `gap=8`, `align=(left, center)`, `spread=between` and `wrap_list=true` |
| `layout=grid, cell=(160, 120)` | a grid, with `gap` and `align` |
| `gradient=[#4e9bff, #7274e0]`, `gradient=([#fff, #888 30%, #000], 90)` | a gradient, with places and an angle |
| `aspect=16 / 9` | a fixed shape |

`align` is about the layout when there is one, and about the text otherwise. `spread` takes `between`, `around`, `evenly` and `fill`.

Everything else is a line of its own inside of the element: `Shadow(color=#000, transparency=0.6, offset=(0, 8), blur=24)`, `SizeLimits(max=(1200, inf))`, `TextSizeLimits(min=10, max=32)`, `FlexItem(mode=fill)`, `Stroke(…)`, `Gradient(…)`, `Corner(…)`, `Padding(…)`, `List(…)`, `Grid(…)`.

```catweb
Frame panel(size=(100%, auto), fill=#18181b, corner=12, padding=16, layout=row, gap=12, align=(left, center)):
    Shadow(color=#000, transparency=0.6, offset=(0, 8), blur=24)
    Image(77505819126275, size=(24, 24))
    Text("Settings", size=(100% - 36, 24), color=#fff, align=(left, center))
```

## Scripts

`script name:` and below it [CatWeb Code](CODE.md), the same as in the Web Runner. Elements are `page.name`. A script can stand anywhere, and `script.parent` is the element it is in.

```catweb
Input search("Search", size=(240, 36))
Text result("", size=(240, 24))

script find:
    when page.search.submitted:
        query = page.search.get_text()
        if query == "":
            page.result.text = "Type something first"
        else:
            page.result.text = "Nothing found for {query}"
```

**To switch a script off,** write `enabled=false` behind its name. It is imported with everything in it, but it doesn't run until somebody enables it in the editor of CatWeb. Without the value a script is on.

```catweb
testing = false

script cheats(enabled=testing):
    when key("P"):
        coins = 1000

script old_menu(enabled=false):
    when loaded:
        log("This doesn't run")
```

Use it for tests, for parts that aren't ready, and for an old version you want to keep. It works in components and in files of their own as well. A script can't switch another one on or off while the page runs: use a variable and an `if` for that.

**Addresses in scripts get censored.** Expect the text filter of Roblox to turn an address in a script, such as `"catweb.rbx/users"`, into `###` when the page is imported, without a message. Write it normally all the same: the build takes every `.rbx` address in a script apart, and the page puts it together while it runs. No decoder is needed.

```catweb
Link profile("Profile", size=(200, 44))

script links:
    when loaded:
        id = user_id()
        page.profile.reference = "catweb.rbx/users/{id}"
```

- In the blocks there are two more in front, `Set l!9001 to "catweb."` and `Set l!9001 to "{l!9001}rbx"`. When a variable follows, as `{id}` here, a `Concatenate` puts it behind them, because Roblox often censors a field with two variables. Back in page code it is one address again.
- What stands behind `.rbx` is still read by the filter. Use numbers or short IDs there.
- An event has room for 360 blocks. Where these two don't fit any more, the address stays whole and the build tells you.
- `redirect("mysite.rbx/shop")` is taken apart as well: in the game its field was censored on import (January 2027). The `href` of a `Link` stays as it is.
- This helps, but is no guarantee: in one import even `{l!9002}rbx` became `###`. Search the scripts for `##` after every import and [type such a field in again](#when-roblox-censors-something).
- Only scripts are changed. For an address that people read on the page, set the text in a script: `page.label.text = "mysite.rbx"`.

**Elements inside of a script** exist in some pages from the game. They follow the script below the line `inside:`, as far to the left as the script itself:

```catweb
script spawner:
    when loaded:
        log("ready")
inside:
    Folder templates:
        Frame enemy(size=(40, 40))
```

That is there so that such a page stays as it is. The Web Runner doesn't draw them, so put the elements of a new page into a `Folder` or `Frame`, and not into a script.

**Properties have other names here than on an element.** A script sets what CatWeb calls them in its blocks:

| On the element | In a script |
|---|---|
| `color`, `font_color` | `text_color` |
| `fill`, `background_color` | `background_color` |
| `text`, `visible`, `size`, `position`, `rotation`, `background_transparency` | the same |
| `font_transparency` | `text_transparency` |
| `font_size` | `text_size` |
| `layer`, `z_index` | `layer` |
| `stroke=(…)` | `outline_color`, `outline_thickness`, but only on an outline with a name of its own: `Stroke edge(color=#333, thickness=1)` inside of the element, then `page.edge.outline_color = "#f00"` |
| | `canvas_position` of a `Scroll`, as `"0, 520"` |

Colors and places are texts there: `page.card.background_color = "#18181b"` (the `#` may be left out in scripts), `page.card.position = "{0.5,0},{0,80}"`. A value from the page code goes in with a dollar: `"$accent"`. Some names differ: `color` is `text_color` on a text and `tint` on an image. [Script commands](SCRIPT_COMMANDS.md#properties) has all of them.

When the name of a property is in a variable, write `page.card.property[name] = value`. The variable has to hold the name as CatWeb writes it, `"Background Color"` and not `"background_color"`.

**`tween` changes one property and doesn't wait.** Write one line for each property: they run at the same time. `wait(0.3)` behind it waits until it is done.

`find_child("name")` looks only directly inside of an element, `find_descendant("name")` at any depth. Inside of components you usually need the second.

**All scripts of the page share functions and variables**, also those of other files and components. Indent `def` and `when` below `script name:`. A variable that only one run may see is `l!name`, also in a loop: `for l!i in range(9):`. `page.search.changed` fires while somebody types, `submitted` after Enter.

**To act on one of many elements,** for example the cells of a board, give each a small script in its component, as `buy_$name` below does, and keep the work in one function outside. That function finds the element by its name:

```catweb
Frame board(size=(200, 40), layout=row, gap=4):
    for i in range(1, 5):
        Button cell$i("", size=(40, 40)):
            script:
                when page.cell$i.pressed:
                    show($i)

script logic:
    def show(i):
        l!cell = page.board.find_child("cell{i}")
        l!cell.text = "{i}"
```

> [!IMPORTANT]
> **`broadcast()` is only for talking to other players.** It is like an HTTP POST to the servers of Roblox, which hand the message to everybody on the page or site. Never use it to make scripts of the same page work together: it arrives late, for everybody, and only 5 times in 2 seconds. Call a function or set a variable instead.

If Roblox censors harmless words of your own, or for a long list of words, `encoded("…")` and `encoded(["…", "…"])` write them as numbers. The page then needs a decoder, which you import in CatWeb: [Words written as numbers](CODE.md#words-written-as-numbers).

Name variables as you like. They get numbers in the JSON, because Roblox censors names like chat messages.

## Styles and names for values

```catweb
accent = #3b82f6
space = 16

style Text(font=BuilderSans, color=#f4f4f5)
style muted(color=#a1a1aa, font_size=14)
style primary(fill=accent, color=#fff, corner=8)

Frame box(size=(320, auto), fill=#18181b, padding=space, layout=column, gap=space / 2):
    Text("Name", size=(100%, 24), font_size=18)
    Text("Everybody can see it", size=(100%, 20), style=muted)
    Button save("Save", size=(100%, 40), style=primary)
```

A style with the name of a class counts for all of them, one with any other name where `style=` says so, also several: `style=(primary, wide)`. What stands on the element itself wins. Styles have to be above the elements that use them.

## Loops and conditions

They run while the page is built, so eight times `Button` in a loop are eight buttons in the JSON. `$i` and `${i + 1}` put a value into a name, a text or a script. `{i}` in braces is a variable of a script, while the page runs. The dollar belongs only into names, texts and scripts: a value alone is written without it, `size=(width, 40)`. A loop or an `if` of this kind stands around elements or a whole `script:`, not inside of it.

```catweb
Frame board(size=(320, 320), layout=grid, cell=(40, 40), gap=0):
    for y in range(8):
        for x in range(8):
            Button cell_$x_$y("", fill=#f0d9b5 if (x + y) % 2 == 0 else #b58863)

for i, name in enumerate(["Home", "Shop", "Help"]):
    Button tab_$i("$name", size=(100, 36), position=(i * 108, 340))
```

There are `if`, `elif`, `else`, `range()`, `enumerate()` (`enumerate(list, 1)` starts at 1), `len()`, `+ - * / // %`, comparisons, `and`, `or`, `not`, `in` and `a if test else b`. Lists of pairs go into several names: `for title, price in [("Sword", 20), ("Shield", 35)]:`.

## Components

A piece of the page that is used more than once. The name of its use is `$name` inside, and the first element gets it when it has none.

```catweb
component item(title, price, hot=false):
    Frame(size=(100%, auto), fill=#18181b, corner=12, padding=12, layout=row, gap=12, align=(left, center)):
        Text("$title", size=(100% - 112, 24), color=#fff)
        Button buy_$name("$price coins", size=(100, 36), fill=#3b82f6 if hot else #27272a, color=#fff, corner=8)
        script:
            when page.buy_$name.pressed:
                if coins >= $price:
                    coins -= $price
                    page.buy_$name.text = "Sold"

component panel(title):
    Frame(size=(360, auto), fill=#0f0f11, padding=16, layout=column, gap=8):
        Text("$title", size=(100%, 28), font_size=20, color=#fff)
        slot

panel shop("Shop"):
    item sword("Sword", 20)
    item shield("Shield", 35, hot=true)
```

`slot` is the place for what is indented below the use. Scripts inside of a component exist once for each use. For more than a handful of copies that do the same, one script outside is easier on the limits of the game.

## Several files and several agents

One file is enough for a small page. When the scripts get long, make it a folder, like a website with `index.html` and its scripts beside it:

```text
shop/
  index.catweb           site(…), colors, styles, components, the elements, the includes
  parts/hero.catweb      a section of the page
  scripts/buy.catweb     one script each
  scripts/save.catweb
```

```text
site("Shop")
include "parts/hero.catweb"
Button buy("Buy", size=(200, 44))
include "scripts"
```

- `include "parts/hero.catweb"` puts that file there, as if it stood in that place. `include "scripts"` takes all `.catweb` files of a folder and the folders in it, in the order of the alphabet. Where the order matters, name the files one by one.
- All files share the names of elements, components, styles and values. Names of files always go from `index.catweb` on, also in a file that lies deeper.
- A file that begins with `when` or `def` is one script and needs no `script name:` around it. `scripts/buy.catweb` becomes the script `buy_script`. With `script buy:` in the first line you choose the name and values such as `enabled=false` yourself.
- Scripts in different files work together as always: they call each other's functions and share global variables.

| You want to | In this repository | With the [MCP server](../mcp/README.md) |
|---|---|---|
| build the folder | `node tools/catweb.js build shop` writes `shop/index.json` | `code_to_json` with `files`: `{"index.catweb": "…", "scripts/buy.catweb": "…"}` |
| split a page that exists | `node tools/catweb.js code page.json --split -o shop` | `json_to_code`, which splits long pages by itself |
| read one file | open it | `read_page` with `page` and `file` |
| change one file | edit it and build again | `code_to_json` with `page` and `edits`, or `files` with only that file |

Splitting puts every script with more than 10 lines into `scripts/`, and shorter ones stay with their elements. Built again, the page is the same.

So several agents can work on one page without getting into each other's way:

1. One agent writes `index.catweb` with the colors, styles and components, and with the `include` lines. It also decides the names of the elements that scripts of other files use, and the names of shared variables.
2. Every other agent gets one file, the list of those names and this document. It changes nothing but its file.
3. Each of them runs `node tools/catweb.js check shop`. Mistakes name their file.
4. The first agent builds the page and looks at it in the Web Runner.

## A site with several pages

Don't cram a large request into one page. A page with too many elements and blocks is slow, can go over the cost limit of the site, which blocks publishing, and is hard to change later. Split it when one of these is true:

- it would have more than about 300 elements, or its scripts would be hard to keep in view
- it has parts that people use separately, such as a shop, an inventory, settings and help
- it shows many things of the same kind, each with its own details

**Tell the user before you build,** because only they can create the pages in CatWeb. Name each page, its path and what is on it, and ask them to create these pages:

> This is too much for one page. I would make three. Please create them in your site in CatWeb, then import one file into each:
>
> | Page | File | What is on it |
> |---|---|---|
> | `mysite.rbx` | `home.json` | Start, the newest items |
> | `mysite.rbx/shop` | `shop.json` | All items |
> | `mysite.rbx/item` | `item.json` | One item, chosen by `?id=` |

A site can have 15 pages, 30 with Premium. If the user wants it on one page after all, build it on one. Ask for the address of the site when you don't know it, because links need it.

Each page is a file of its own that you build by itself. What they share, such as colors, styles and the bar, stands in one file that all of them `include`.

**One page for many things.** Don't make a page for every item. Put what should be shown behind a `?` in the address, and read it with `query_param`:

```catweb
Link sword("Sword", href="mysite.rbx/item?id=1", size=(200, 44))
Link shield("Shield", href="mysite.rbx/item?id=2&from=shop", size=(200, 44), position=(0, 52))
```

```catweb
site("Item")
Text title("Loading", size=(100%, 32))

script item:
    when loaded:
        names = ["Sword", "Shield"]
        id = query_param("id")
        if not exists(id) or id == "":
            page.title.text = "Choose an item in the shop first"
        else:
            name = names[id]
            if exists(name):
                page.title.text = name
            else:
                page.title.text = "This item doesn't exist"
```

- It works for items, profiles, articles, levels and open tabs, and people can share the address. From a script: `redirect("mysite.rbx/item?id={id}")`.
- **Use numbers or short IDs as values,** not text that somebody typed. Roblox can censor what stands behind the `?`, and a space or `&` in it breaks the address.
- **Anybody can change the address.** Handle a missing and a wrong value, and never let it decide about a price, a purchase, a password or admin rights.
- Variables are gone on the next page, because its scripts start again. Hand over small things in the address, and keep the rest in cookies (the owner needs the Cookies gamepass).

## What is done for you

- Every `globalid`, the same ones each time the same code is built. `id="b1"` sets a certain one.
- `order` in lists and grids, from top to bottom. As soon as one element says `order` itself, all of them have to.
- `Text` and pictures have no white box behind them unless they have a `fill`. A `Frame`, `Button` and `Input` are white without one.
- The text of a button is in its middle, and the one of an `Input` halfway up. `align` changes that.
- `Scroll` scrolls up and down as far as its content goes. `canvassize=auto_x` scrolls sideways.
- A single number for a picture also gets the address Roblox draws it from.
- A local variable that is first set inside of an `if` or a loop is set to 0 before it, because the game forgets it after the block.
- The result goes through the same checks as `node tools/validate.js`. One is milder: when a script of an existing page names an element that was deleted, as in `page["k3"]`, that is a warning. `validate.js` still calls it an error.
