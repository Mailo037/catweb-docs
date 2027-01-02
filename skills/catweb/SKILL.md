---
name: catweb-development
description: >-
  Comprehensive guide, specification, and block reference for building 2D websites and visual block scripting in CatWeb (Roblox). Use whenever asked to create, edit, debug, convert, or script a CatWeb website or generate CatWeb JSON.
---

# CatWeb Development Skill (Roblox v2.19.0.0)

CatWeb is a Roblox game where players create 2D websites using a custom JSON-based UI layout schema and a visual block-based scripting system. Sites exist within an in-game simulated web browser (`.rbx` domain).

When the user asks for a website in the context of CatWeb, **NEVER** write HTML, CSS, or Lua/JavaScript. You must generate a single, strictly valid CatWeb site JSON object.

---

## 0. Write page code, not JSON

Don't write the JSON of a page yourself. Write page code, one short line for each element and scripts that look like Python, and let the builder make the JSON. It sets every ID, quote and `order`, and names the line of every mistake.

```catweb
site("Click counter", background=#0f0f11)

Frame card(size=(320, auto), position=center, fill=#18181b, corner=12, padding=20, layout=column, gap=12):
    Text count("Clicks: 0", size=(100%, 32), font_size=24, color=#ffffff, align=center)
    Button add("Click me", size=(100%, 44), fill=#3b82f6, color=#ffffff, corner=8)

script main:
    when loaded:
        clicks = 0

    when page.add.pressed:
        clicks += 1
        page.count.text = "Clicks: {clicks}"
```

- **Build:** `node tools/catweb.js build page.catweb` in the repository, `npx -y --allow-remote=root -p https://mailo037.github.io/catweb-docs/mcp/catweb-mcp.tgz catweb build page.catweb` anywhere else, or the tool `code_to_json` of the MCP server. Its `validate_page_or_script` checks JSON and single scripts as well, and `render_page` shows the page.
- **Change a page that exists:** `node tools/catweb.js code page.json -o page.catweb`, edit, build. With `--split -o folder` every long script gets a file of its own, and `build folder` puts it together.
- **No chats.** CatWeb forbids everything that sends what people type to other people (chats, private messages, replies), and the site loses Broadcast for it. Say so, and offer up to 12 ready messages about the game, one every 10 seconds, without punctuation at the end. All rules: `catweb.rbx/en/rules` and `catweb.rbx/en/rules/chat`.
- **Broadcast is only for talking to other players.** It is like an HTTP POST to the servers of Roblox, which hand the message to everybody on the page or site. Never use it to make scripts of the same page work together: call a function or set a variable.
- **Every page is seen in landscape, on phones too.** There is no upright view, so never build a portrait or "mobile" layout with everything stacked. A phone is a wide, low screen of about 800 x 360: what gets scarce there is height.
- **Large request? Several pages, not one crammed page.** When a page would get more than about 300 elements, or has parts that people use separately, tell the user which pages you would make and ask them to create these in CatWeb (15 per site, 30 with Premium). Show many things of the same kind on one page with an address such as `mysite.rbx/item?id=3`, read with `query_param("id")`. Details: https://mailo037.github.io/catweb-docs/docs/page-code.html#a-site-with-several-pages
- **Look at every text in the game.** Roblox can turn a harmless sentence into `####`, above all when its words can be read in two ways. Say it differently then.
- **Addresses in scripts** such as `catweb.rbx/users` are normally censored to `###`. Page code takes them apart. In JSON, set a variable to `catweb.`, then to `{l!1}rbx`, and use `{l!1}/users`. Even the parts are hit now and then, so search the scripts for `##` after the import and type such a field in again.
- **The language:** https://mailo037.github.io/catweb-docs/docs/page-code.md, and https://mailo037.github.io/catweb-docs/docs/code.md for scripts. Read both before the first page.

The rest of this skill explains the JSON. You need it for what elements and blocks can do, and for changing JSON by hand.

---

## 1. Output Contract & Hard Invariants (CRITICAL)

Breaking any of these rules causes immediate import rejection (`[INVALIDATED]`) or silent publish failure:

1. **Two Supported JSON Formats (Full Site vs. Component Snippet):**
   - **Full Site (JSON Object):** Contains `favicon`, `title`, `background`, and `webcontent: [...]`. Used when exporting, importing, or publishing an entire website.
   - **Component / Snippet (Bare JSON Array):** You do **NOT** need the top-level site object (`favicon`, `background`, `webcontent`) if creating modular components, button packs, or snippets! A bare JSON array of elements `[ { ... }, { ... } ]` is completely valid and directly importable in CatWeb.
2. **Multiple Root Sibling Elements Allowed:**
   Neither the full site's `webcontent` array nor a snippet array requires a single bundled root `Frame`. You can have multiple direct sibling elements at the root level separated by commas (e.g. `[ { "class": "Frame", ... }, { "class": "ImageLabel", ... }, { "class": "script", ... } ]`).
3. **Every scalar value is a quoted string:** Numbers, booleans, and nulls must be strings (`"font_size": "16"` or `"scaled"`, `"visible": "true"`, `"radius": "0,8"`, `"rich": "false"`). Never output raw numbers or raw booleans in properties.
4. **No JSON comments:** `//` and `/* */` break the parser. The output must be 100% valid JSON.
5. **Hex colors always keep `#`:** Always `"#1a1a1a"`, never `"1a1a1a"`.
6. **`globalid` format:** 2–3 characters from the printable ASCII set (`^[\x20-\x7E]{2,3}$`, e.g. `"5m"`, `"db"`, `"~O"`, `"P+"`, `"}L"`, `"W|"`), strictly unique across the entire file.
7. **`alias` format:** Unique, lowercase descriptive identifier (`"navbar"`, `"hero_btn"`, `"counter_lbl"`). Used for readability in the editor; scripts resolve via `globalid`.
8. **Layout order key is `"order"`:** NEVER `"layout_order"`. Writing `"layout_order"` throws a fatal `[INVALIDATED] default not found for property layout_order` import error.
9. **Always use `sort: "LayoutOrder"`:** When using `UIListLayout` or `UIGridLayout`, use `sort: "LayoutOrder"` and assign an integer `"order"` string to children (`"1"`, `"2"`, `"3"`). Avoid `sort: "Name"`.
10. **UI and scripts live in ONE JSON file:** Scripts are elements with `"class": "script"` inside `webcontent` (or the snippet array). Never split scripts and UI into separate files (global IDs regenerate upon separate import).
11. **Two Separate Vocabularies:** Never confuse JSON authoring keys with Script display names:
    - **JSON Authoring Keys (snake_case):** Used directly on elements (`background_color`, `font_color`, `stroke_thickness`, `size` for grid cells, `order`).
    - **Script Display Names (Title Case):** Used ONLY inside script action parameters (`"Background Color"`, `"Text Color"`, `"Thickness"`, `"Cell Size"`, `"Order"`, `"Text"`, `"Visible"`, `"Grow Ratio"`, `"Mouse Icon"`, etc.).
12. **Flat Control Flow in Scripts:** Control flow actions (`If` `18`, `Repeat` `22`, `Repeat forever` `23`) must **NEVER** contain a nested `actions: [...]` property. Their body consists of flat sibling actions in the event's `actions` array, terminated by `end` (`25`).
13. **Property Action Structure (`<property>` of `<object>`):**
    Property manipulation blocks are strictly structured with the property BEFORE the object:
    - **Set:** `Set <property> of <object> to <any>` (`["Set", {"value":"Background Color","t":"string","l":"property"}, "of", {"value":"obj","t":"object"}, "to", {"value":"#ff0000","t":"any"}]`). Action `31` accepts an empty `<any>` field (v2.18.3.1).
    - **Get:** `Get <property> of <object> → <variable>` (`["Get", {"value":"Text","t":"string","l":"property"}, "of", {"value":"obj","t":"object"}, "→", {"value":"1","t":"string","l":"variable"}]`).
    - **Tween:** `Tween <property> of <object> to <any> ...` (`["Tween", {"value":"Position","t":"string","l":"property"}, "of", {"value":"obj","t":"object"}, "to", ...]`).
    > [!CAUTION]
    > NEVER write `Set <object> property ...` or `Tween <object> property ...`. CatWeb expects `<property> of <object>`.
14. **`Wait` Block is Action ID `3` (Logic Category):**
    `Wait <number> seconds` has Action ID **`3`** under the **Logic** category (yellow lightbulb icon: `["Wait", {"value":"1","t":"number"}, "seconds"]`).
    **NEVER** use Loop action IDs (`22`, `23`, `24`) for waiting! Action ID `24` is `Break` (under Loops with circular arrows).
15. **Audio Blocks are Action ID `5` (`Play audio`) and `26` (`Play looped audio`):**
    The audio action is `Play audio` with Action ID **`5`** (under the **Audio** category with the speaker icon 🔊: `["Play audio", {"value":"88442833509532","t":"string","l":"id","assetbrowser":"audio"}, "→", {"value":"","t":"string","l":"variable?"}]`).
    > [!CAUTION]
    > Action ID **`48`** is `String length` (`Get length of <string> → <variable>`) in the **Strings** category (indicated by the **`TT`** font icon). **NEVER** use ID `48` for audio/sounds! Using `48` causes CatWeb to treat the audio action as a String block.
16. **Function Calling Semantics:**
    Use `Run function` (`132`), `Run function in background` (`133`) and `Run function protected` (`134`). They run in **Strict Mode** (v2.18.3.0+) and stop with an error if the function does not exist. The older `87`, `63` and `128` are deprecated: they run in compatibility mode and only warn.
17. **Always Validate with the Semantic Validator Tool (MANDATORY):**
    Whenever creating, modifying, or delivering a CatWeb JSON site or component snippet, ALWAYS run:
    ```bash
    node tools/validate.js <path-to-json>
    ```
    This tool performs deep semantic validation across all invariants, coordinates, property vocabularies, and script block structures, ensuring 0 import errors in Roblox.

---

## 2. Top-Level Structure: Full Site vs. Component Snippet

### Format A: Full Website Object
Used when creating or publishing an entire site:
```json
{
  "favicon": "16944769468",
  "title": "My CatWeb Site",
  "background": "#0f0f11",
  "thumbnail_id": "16944769468",
  "thumbnail": "rbxassetid://16944769468",
  "webcontent": [
    {
      "class": "Frame",
      "globalid": "5m",
      "alias": "card_a",
      "size": "{0.5,0},{0.5,0}",
      "position": "{0,0},{0,0}",
      "background_color": "#18181b",
      "children": []
    },
    {
      "class": "ImageLabel",
      "globalid": "db",
      "alias": "logo",
      "size": "{0.1,0},{0.1,0}",
      "image_id": "107783162934966",
      "image": "rbxassetid://107783162934966"
    }
  ]
}
```
*Note: `webcontent` can contain multiple sibling root elements as shown above.*

### Format B: Component / Snippet Array (Unwrapped Sibling Elements)
Used when generating reusable components, button packs, cards, or partial UI snippets. Multiple elements can exist completely unwrapped, directly side-by-side in the array without any parent container:
```json
[
  {
    "class": "Frame",
    "globalid": "5m",
    "background_color": "#c8c8c8",
    "size": "{0.1, 0},{0.1, 0}",
    "children": [
      {
        "class": "TextLabel",
        "globalid": "KR",
        "text": "Text",
        "font_size": "scaled",
        "rich": "false",
        "align_x": "Center",
        "align_y": "Center",
        "background_transparency": "1",
        "size": "{0.1, 0},{0.1, 0}",
        "children": []
      },
      {
        "class": "ScrollingFrame",
        "globalid": "~O",
        "canvassize": "{0, 0},{2, 0}",
        "background_color": "#c8c8c8",
        "size": "{0.1, 0},{0.1, 0}"
      }
    ]
  },
  {
    "class": "ImageLabel",
    "globalid": "db",
    "image_id": "107783162934966",
    "image": "rbxassetid://70877710889686",
    "size": "{0.1, 0},{0.1, 0}",
    "children": []
  },
  {
    "class": "ImageButton?link",
    "globalid": "d;",
    "image_id": "107783162934966",
    "image": "rbxassetid://70877710889686",
    "size": "{0.1, 0},{0.1, 0}"
  }
]
```

### Supported Element Classes

CatWeb supports the following confirmed element classes:

| Category | Classes |
|---|---|
| **Visual Containers & Controls** | `Frame`, `ScrollingFrame`, `TextLabel`, `TextButton`, `TextBox`, `ImageLabel`, `ImageButton` |
| **Interactive Button Subtypes** | `TextButton?link`, `ImageButton?link`, `TextButton?donation`, `ImageButton?donation`, `TextButton?transfer`, `ImageButton?transfer`, `TextButton?avataritem`, `ImageButton?avataritem` |
| **Structure & Scripts** | `Folder`, `script` |
| **Styling & Modifiers** | `UICorner`, `UIStroke`, `UIGradient`, `UIPadding`, `UIListLayout`, `UIGridLayout`, `UIAspectRatioConstraint`, `UISizeConstraint`, `UITextSizeConstraint`, `UIFlexItem`, `UIShadow` |

### Page Layout Architecture Patterns

#### Pattern 1: Sticky Navbar + Body Scroller (Recommended for full sites)
Root non-scrolling container with navbar and scrolling body as siblings:
```text
Root Frame {1,0},{1,0} (background_color: "#0f0f11")
  ├── Navbar Frame {1,0},{0,56} (z_index: "10", stays fixed at top)
  └── Body ScrollingFrame {1,0},{1,-56} (position: "{0,0},{0,56}", canvassize: "auto_y")
       └── Page Container Frame (size: "auto_y", width: "{1,0}", UIListLayout Vertical)
            ├── Hero Section
            ├── Content Section
            └── Footer
```
> [!CAUTION]
> Never nest the `ScrollingFrame` inside the navbar `Frame`!

#### Pattern 2: Multi-Root Sibling Elements
Elements placed directly next to each other inside `webcontent` or the root array without a single wrapping parent.

---

## 3. Layout & Positioning Fundamentals

### 3.1 Coordinate & Sizing Types
- **UDim2 Format:** `"{xScale,xOffset},{yScale,yOffset}"`
  - Scale (`0`–`1`): fraction of parent dimension (`1` = 100%, `0.5` = 50%).
  - Offset (pixels): pixel integer added to scale (`0,56` = 56px).
- **UDim Format:** `"scale,offset"` used by `radius`, `padding`, `width`, `height` (e.g. `"0,16"` = 16px).
- **Auto-Sizing:**
  - `"auto"`: Both axes shrink/expand to fit child content (ideal for buttons, chips, tags).
  - `"auto_y"` + `"width": "{1,0}"`: Height expands to fit content, width matches parent (sections, cards, lists).
  - `"auto_x"` + `"height": "{0,32}"`: Width expands to fit content, fixed height (pills, badges).

  Without that `width` or `height` the other side is 0. An element without `size` is 100 x 100 px.

### 3.2 Centering Elements
CatWeb does **not** have an auto-margin or center property. To center horizontally:
- Set `position`: `"{0.5,0},{yScale,yOffset}"`
- Set `anchor`: `"0.5,0"` (or `"0.5,0.5"` for full 2D centering)

### 3.3 Canonical Inset & Padding Pattern
**Never** fake padding by manually offsetting `position` and shrinking `size`. Always attach a `UIPadding` modifier element to the container, and allow the child element to fill (`size: "{1,0},{1,0}"`).

### 3.4 Defaults Worth Knowing
- **Background:** opaque white, also on images. Write `"background_transparency": "1"` on images and labels that should have none.
- **Text:** `"Text"`, black, `14`, left, top, wrapped. Wrapped lines that don't fit are left out without "…".
- **`ScrollingFrame`:** doesn't scroll without `canvassize`.

---

## 4. UI Element Reference

### Visual Elements

#### `Frame`
Container element for grouping and visual surfaces:
```json
{
  "class": "Frame",
  "globalid": "f1",
  "alias": "card",
  "size": "{1,0},{0,120}",
  "position": "{0,0},{0,0}",
  "background_color": "#18181b",
  "background_transparency": "0",
  "order": "1",
  "children": []
}
```

#### `ScrollingFrame`
Scrollable container element:
```json
{
  "class": "ScrollingFrame",
  "globalid": "sf",
  "alias": "main_scroll",
  "size": "{1,0},{1,-56}",
  "position": "{0,0},{0,56}",
  "canvassize": "auto_y",
  "scrollbar_thickness": "6",
  "scrollbar_color": "#3f3f46",
  "scrollbar_transparency": "0",
  "background_transparency": "1",
  "children": []
}
```

#### `TextLabel`
Text display element:
```json
{
  "class": "TextLabel",
  "globalid": "tl",
  "alias": "heading",
  "size": "{1,0},{0,32}",
  "position": "{0,0},{0,0}",
  "text": "Hello World",
  "font": "GothamBold",
  "font_size": "24",
  "font_color": "#ffffff",
  "align_x": "Left",
  "align_y": "Center",
  "rich": "false",
  "wrap": "true",
  "truncate": "AtEnd",
  "background_transparency": "1"
}
```
*Valid Fonts:* `"SourceSans"`, `"SourceSansBold"`, `"Gotham"`, `"GothamBold"`, `"GothamBlack"`, `"AmaticSC"`, `"ComicSans"`.
*`font_size`:* Integer string (e.g. `"16"`, `"24"`) OR `"scaled"` (enables auto-scaling text to fit bounds).
*`rich`:* `"true"` or `"false"` (Roblox RichText formatting tags support).
*Align X:* `"Left"`, `"Center"`, `"Right"`. *Align Y:* `"Top"`, `"Center"`, `"Bottom"`.

#### `TextButton`
Interactive clickable button:
```json
{
  "class": "TextButton",
  "globalid": "btn",
  "alias": "primary_btn",
  "size": "auto",
  "position": "{0,0},{0,0}",
  "text": "Click Me",
  "font": "GothamBold",
  "font_size": "14",
  "font_color": "#ffffff",
  "background_color": "#2563eb",
  "auto_color": "true",
  "children": [
    { "class": "UIPadding", "globalid": "bp", "top": "0,10", "bottom": "0,10", "left": "0,20", "right": "0,20" },
    { "class": "UICorner", "globalid": "bc", "radius": "0,8" }
  ]
}
```

#### `TextButton?link` (Hyperlink)
Navigates to another CatWeb domain or subpage:
```json
{
  "class": "TextButton?link",
  "globalid": "lk",
  "alias": "nav_link",
  "size": "auto",
  "position": "{0,0},{0,0}",
  "text": "About Us",
  "font": "SourceSans",
  "font_size": "14",
  "font_color": "#60a5fa",
  "href": "about.rbx",
  "new_tab": "false",
  "background_transparency": "1"
}
```

#### `TextButton?transfer` (Donation)
Prompts a Robux donation to the site owner:
```json
{
  "class": "TextButton?transfer",
  "globalid": "dn",
  "alias": "donate_btn",
  "size": "{0,140},{0,38}",
  "text": "Donate 50 R$",
  "font": "GothamBold",
  "font_size": "14",
  "font_color": "#ffffff",
  "background_color": "#16a34a",
  "robux_amount": "50",
  "transfer_id": "1"
}
```

#### `TextButton?avataritem`
Prompts in-game purchase of a Roblox catalog accessory/clothing:
```json
{
  "class": "TextButton?avataritem",
  "globalid": "ai",
  "alias": "buy_item",
  "size": "{0,140},{0,38}",
  "text": "Get Item",
  "font": "GothamBold",
  "font_size": "14",
  "font_color": "#ffffff",
  "background_color": "#7c3aed",
  "product": "12345678"
}
```

#### `TextBox`
Interactive text input:
```json
{
  "class": "TextBox",
  "globalid": "tb",
  "alias": "user_input",
  "size": "{1,0},{0,40}",
  "position": "{0,0},{0,0}",
  "text": "",
  "placeholder": "Enter username...",
  "placeholder_color": "#71717a",
  "font": "SourceSans",
  "font_size": "14",
  "font_color": "#ffffff",
  "background_color": "#27272a",
  "editable": "true",
  "multiline": "false"
}
```

#### `ImageLabel`
Image display:
```json
{
  "class": "ImageLabel",
  "globalid": "im",
  "alias": "icon",
  "size": "{0,24},{0,24}",
  "position": "{0,0},{0,0}",
  "image_id": "76297972789266",
  "image": "rbxassetid://140159270887922",
  "image_color": "#ffffff",
  "scale_type": "Fit",
  "background_transparency": "1"
}
```
*`scale_type`:* `"Fit"`, `"Crop"`, `"Stretch"`, `"Tile"`, `"Slice"`.

#### `ImageButton?link` (Image Hyperlink)
Clickable image navigating to another `.rbx` URL:
```json
{
  "class": "ImageButton?link",
  "globalid": "il",
  "alias": "logo_btn",
  "size": "{0.1,0},{0.1,0}",
  "image_id": "107783162934966",
  "image": "rbxassetid://70877710889686",
  "href": "dashboard.rbx",
  "new_tab": "false",
  "background_transparency": "1"
}
```
*`scale_type`:* `"Fit"`, `"Crop"`, `"Stretch"`, `"Tile"`, `"Slice"`.

#### `Folder`
Non-visual organizational container:
```json
{
  "class": "Folder",
  "globalid": "fd",
  "alias": "section_group",
  "children": []
}
```

---

### Styling Modifier Elements (Children of Visual Elements)

1. **`UICorner`:** Rounds corners.
   ```json
   { "class": "UICorner", "globalid": "c1", "radius": "0,8" }
   ```
2. **`UIStroke`:** Border / outline.
   ```json
   { "class": "UIStroke", "globalid": "s1", "stroke_color": "#27272a", "stroke_thickness": "1", "stroke_transparency": "0", "stroke_mode": "Border" }
   ```
3. **`UIPadding`:** Inner padding.
   ```json
   { "class": "UIPadding", "globalid": "p1", "top": "0,16", "bottom": "0,16", "left": "0,20", "right": "0,20" }
   ```
4. **`UIListLayout`:** Flexbox list layout.
   ```json
   {
     "class": "UIListLayout",
     "globalid": "ll",
     "direction": "Vertical",
     "padding": "0,12",
     "sort": "LayoutOrder",
     "alignment_horizontal": "Left",
     "alignment_vertical": "Top",
     "horizontal_flex": "None",
     "vertical_flex": "None"
   }
   ```
5. **`UIGridLayout`:** Grid layout. Note: cell size key is `"size"`! `padding` is required, without it the page crashes in the game.
   ```json
   {
     "class": "UIGridLayout",
     "globalid": "gl",
     "size": "{0,180},{0,120}",
     "padding": "0,16",
     "sort": "LayoutOrder",
     "alignment_horizontal": "Center",
     "alignment_vertical": "Top"
   }
   ```
   A list also takes `alignment_item_line` (`"Start"`, `"Center"`, `"End"`, `"Stretch"`), a grid takes no `direction`.
6. **`UIGradient`:** Color gradient.
   ```json
   {
     "class": "UIGradient",
     "globalid": "g1",
     "gradient_color": "[[0,\"#3b82f6\"],[1,\"#1d4ed8\"]]",
     "gradient_transparency": "[[0,0],[1,0]]",
     "rotation": "90"
   }
   ```

---

## 5. JSONScript Block Scripting Engine

Scripts are elements placed inside `webcontent`:
```json
{
  "class": "script",
  "globalid": "sc1",
  "alias": "main_logic",
  "enabled": "true",
  "content": []
}
```

### 5.1 Event Block Structure
Events are top-level items inside `content`:
```json
{
  "id": "1",
  "text": ["When", {"value": "btn", "t": "object", "l": "button"}, "pressed..."],
  "globalid": "ev1",
  "x": "4900",
  "y": "4900",
  "width": "350",
  "actions": []
}
```

### 5.2 The Flat Control Flow Rule
Actions inside `actions` are executed sequentially.
> [!WARNING]
> Control flow blocks (`If` `18`, `Repeat` `22`, etc.) MUST NEVER have an `actions: [...]` property!
> All child actions must be **flat sibling elements** following the control block, terminated by an `end` block (`id: "25"`).

Example flat structure:
```json
"actions": [
  {
    "id": "18",
    "text": ["If", {"value": "{1}", "t": "string", "l": "any"}, "is equal to", {"value": "5", "t": "string", "l": "any"}],
    "globalid": "if1"
  },
  {
    "id": "31",
    "text": ["Set", {"value": "Text", "t": "string", "l": "property"}, "of", {"value": "tl", "t": "object"}, "to", {"value": "Reached 5!", "t": "any"}],
    "globalid": "st1"
  },
  {
    "id": "25",
    "text": ["end"],
    "globalid": "en1"
  }
]
```

### 5.3 Variable Scoping & Anti-Moderation
- **Anti-Moderation Rule:** ALWAYS use numbers for variable names: `{1}`, `{2}`, `{10}`. Words like `{score}` or `{name}` often get censored by Roblox into `{######}`.
- Global variable: `{1}` (accessible across scripts).
- Object variable: `{o!1}` (scoped to current script).
- Local variable: `{l!1}` (scoped to event/function).
- **Dynamic Object Variable:** Returned by Action `49` (`Duplicate <object> → <variable>`) into a variable. Reference in `<object>` slots using `{1}` or `{o!clone}` (`{"value": "{1}", "t": "object"}`).

### 5.4 Parameter Shape Rules (`t` and `l`)
- **Bare `{"t": "any"}` (No `l` property):**
  - Action `31` Set Property (value slot: `"to", {"value": "...", "t": "any"}`)
  - Action `88` Tween ("to" value slot)
  - Action `0` Log, `1` Warn, `2` Error, `34` Set Cookie
- **`{"t": "string", "l": "property"}` (Property Name slot in 31, 39, 88):**
  - Uses Title Case property name (`"Background Color"`, `"Text"`, `"Visible"`, `"Size"`, `"Position"`, `"Order"`, `"Thickness"`)
- **`{"t": "string", "l": "any"}` (Has `l: "any"`):**
  - Action `11` Set Variable
  - Action `12` Add to Variable
  - Action `115` Return
  - Both operands of all comparison actions (`18`, `19`, `20`, `21`, `125`, `126`)

### 5.5 High-Frequency Block Reference

#### Events
| ID | Event | Exact `text` Array |
|---|---|---|
| `0` | When website loaded | `["When website loaded..."]` |
| `1` | When button pressed | `["When", {"value":"btn","t":"object","l":"button"}, "pressed..."]` |
| `2` | When key pressed | `["When", {"value":"key","t":"key"}, "pressed..."]` |
| `3` | When mouse enters | `["When mouse enters", {"value":"obj","t":"object"}, "..."]` |
| `5` | When mouse leaves | `["When mouse leaves", {"value":"obj","t":"object"}, "..."]` |
| `6` | Define function | `["Define function", {"value":"10","t":"string","l":"function"}]` |
| `8` | When input submitted | `["When", {"value":"inp","t":"object","l":"input"}, "submitted..."]` |
| `15` | When donation completed | `["When donation completed..."]` |

#### Common Actions
| ID | Category | Action | Exact `text` Array |
|---|---|---|---|
| `3` | **Logic** | Wait seconds | `["Wait", {"value":"1","t":"number"}, "seconds"]` |
| `5` | **Audio** | Play audio | `["Play audio", {"value":"88442833509532","t":"string","l":"id","assetbrowser":"audio"}, "→", {"value":"","t":"string","l":"variable?"}]` |
| `26` | **Audio** | Play looped audio | `["Play looped audio", {"value":"88442833509532","t":"string","l":"id","assetbrowser":"audio"}, "→", {"value":"","t":"string","l":"variable?"}]` |
| `11` | Variables | Set Variable | `["Set", {"value":"1","t":"string","l":"variable"}, "to", {"value":"0","t":"string","l":"any"}]` |
| `12` | Variables | Add to Variable | `["Add", {"value":"1","t":"string","l":"any"}, "to", {"value":"1","t":"string","l":"variable"}]` |
| `31` | Looks | Set Property | `["Set", {"value":"Background Color","t":"string","l":"property"}, "of", {"value":"obj","t":"object"}, "to", {"value":"#ff0000","t":"any"}]` |
| `39` | Looks | Get Property | `["Get", {"value":"Text","t":"string","l":"property"}, "of", {"value":"obj","t":"object"}, "→", {"value":"1","t":"string","l":"variable"}]` |
| `49` | Looks | Duplicate Object | `["Duplicate", {"value":"obj","t":"object"}, "→", {"value":"1","t":"string","l":"variable"}]` |
| `48` | Strings | String length | `["Get length of", {"value":"str","t":"string"}, "→", {"value":"1","t":"string","l":"variable"}]` |
| `88` | Looks | Tween Property | `["Tween", {"value":"Position","t":"string","l":"property"}, "of", {"value":"obj","t":"object"}, "to", {"value":"{0,0},{0,100}","t":"any"}, "-", {"value":"0.3","t":"number","l":"time"}, {"value":"Quad","t":"string","l":"style"}, {"value":"Out","t":"string","l":"direction"}]` |
| `4` | Navigation | Redirect | `["Redirect to", {"value":"other.rbx","t":"string","href":"true"}]` |
| `18` | Logic | If equal | `["If", {"value":"{1}","t":"string","l":"any"}, "is equal to", {"value":"10","t":"string","l":"any"}]` |
| `20` | Logic | If greater than | `["If", {"value":"{1}","t":"string","l":"any"}, "is greater than", {"value":"0","t":"string","l":"any"}]` |
| `21` | Logic | If lower than | `["If", {"value":"{1}","t":"string","l":"any"}, "is lower than", {"value":"10","t":"string","l":"any"}]` |
| `22` | Loops | Repeat (N times) | `["Repeat", {"value":"5","t":"number"}, "times"]` |
| `23` | Loops | Repeat forever | `["Repeat forever"]` |
| `24` | Loops | Break | `["Break"]` |
| `25` | Control | End (Closes If/Repeat) | `["end"]` |
| `132` | Functions | Run function | `["Run function", {"value":"10","t":"string","l":"function"}, {"value":[],"t":"tuple"}, "→", {"value":"1","t":"string","l":"variable?"}]` |
| `115` | Functions | Return | `["Return", {"value":"0","t":"string","l":"any"}]` |

---

## 6. Curated Asset Quick Reference

For anything not listed here, search [`asset-library/`](https://github.com/Mailo037/catweb-docs/tree/main/asset-library) (6,242 labelled icons, 2,406 UI sounds): open the category file, take an icon from its "Preferred" table if one fits, and copy `image_id` **and** `image` exactly (they are different). Never invent an ID.

### High-Frequency Icons (Preferred Set, Pure White)
Use these first. They match each other, and `image_color` tints them.

| Icon Name | `image_id` | `image` | Usage |
|---|---|---|---|
| `home` | `77267754233811` | `rbxassetid://107161927526146` | Home, dashboard, navbar |
| `search` | `77505819126275` | `rbxassetid://122573675988962` | Search bar, lookup |
| `menu` | `79255772679253` | `rbxassetid://133861962933866` | Mobile menu |
| `x` | `96089977023576` | `rbxassetid://76491990024731` | Close, dismiss |
| `user` | `76527276016929` | `rbxassetid://81489458260315` | Profile, account |
| `users` | `109610668768803` | `rbxassetid://83629360001062` | Friends, team, members |
| `gear` | `134405362843996` | `rbxassetid://132952243561816` | Settings |
| `bell` | `110813859893297` | `rbxassetid://108376802555749` | Notifications |
| `mail` | `136288862076245` | `rbxassetid://98059765995885` | Contact, email |
| `heart` | `85566723106626` | `rbxassetid://105291564639239` | Like, wishlist |
| `star` | `114977965236166` | `rbxassetid://97216314189993` | Rating, favourite |
| `external-link` | `103735983210679` | `rbxassetid://86308989595310` | Opens another page |
| `copy` | `108742513507248` | `rbxassetid://87588920601893` | Copy text |
| `plus` | `120619574272967` | `rbxassetid://94122143082656` | Add, create |
| `check` | `112808388077811` | `rbxassetid://114592686614728` | Done, included |
| `check-circle` | `136359820253042` | `rbxassetid://106855593386237` | Success |
| `alert-triangle` | `136188578550326` | `rbxassetid://104463236123312` | Warning |
| `info-circle` | `133214048711476` | `rbxassetid://106847273191219` | Info, hint |
| `pencil` | `120303499896230` | `rbxassetid://113697900979967` | Edit, write |
| `trash-can` | `134000466029585` | `rbxassetid://137246078911422` | Delete |
| `lock` | `99239332563166` | `rbxassetid://126222221680611` | Private, locked |
| `arrow-left` | `101385593254440` | `rbxassetid://74012981875411` | Back |
| `arrow-right` | `77232814417592` | `rbxassetid://98966134143954` | Next, CTA suffix |
| `chevron-down` | `72464454138335` | `rbxassetid://134271374549103` | Dropdown |
| `shopping-cart` | `11385395257` | `rbxassetid://11385395241` | Cart, checkout |
| `trophy` | `75409943362283` | `rbxassetid://111619666750400` | Leaderboard, win |
| `play` | `96618943241588` | `rbxassetid://138745967577280` | Play, start |
| `globe` | `138987262346737` | `rbxassetid://101622691313973` | Language, website |
| `sun` | `80788164629601` | `rbxassetid://134247383335888` | Light mode |
| `crescent-moon` | `113935425136725` | `rbxassetid://84442069486927` | Dark mode |

### UI Audio Asset IDs (Confirmed from Assets.md)
| Sound Name | Asset ID | Usage |
|---|---|---|
| `click` | `88442833509532` | Button tap, general click feedback |
| `hover` | `107511012621133` | Mouse hover over button/card |
| `toggle` | `94316899429786` | Toggle switch, checkbox toggle |
| `success` | `136211732441165` | Action completed, goal reached |
| `error` | `131661013076677` | Validation error, blocked action |
| `notification` | `131039887376992` | Toast alert, incoming message |
| `send` | `5485567028` | Message sent, prompt dispatched |
| `transition` | `119137729729534` | Tab switch, view swoosh |

---

## 7. Pre-flight Validation Checklist

Before outputting any CatWeb JSON, verify all 13 checks:

1. [ ] Output is a single JSON object with `favicon`, `title`, `background`, and `webcontent` (for full sites), OR a bare JSON array `[...]` (for component snippets).
2. [ ] Every scalar value is a quoted string (`"font_size": "16"`, `"visible": "true"`).
3. [ ] No comments (`//` or `/* */`) anywhere.
4. [ ] All hex colors start with `#` (`"#ffffff"`).
5. [ ] Every `globalid` — on elements, events and actions — is 2–3 printable ASCII characters (`"bt"`, `"e1"`, `"~O"`) and unique across the file.
6. [ ] Layout order key is `"order"`, NEVER `"layout_order"`.
7. [ ] Grid layout cell size key is `"size"`, NEVER `"cell_size"`.
8. [ ] UI authoring properties are in `snake_case`, script property display names are in `Title Case`.
9. [ ] No control flow actions contain an `actions: [...]` property; all branches are flat siblings ending with `{"id":"25","text":["end"]}`.
10. [ ] Script variables use pure numbers (`{1}`, `{2}`) to prevent Roblox moderation filtering.
11. [ ] Property manipulation blocks are strictly ordered as `Set/Tween <property> of <object> to ...` (property BEFORE object, e.g. `["Set", {"value":"Text","t":"string","l":"property"}, "of", {"value":"tl","t":"object"}, "to", ...]`).
12. [ ] `Wait <number> seconds` uses Action ID `3` (Logic category, lightbulb), NEVER Action ID `24` (Break in Loops).
13. [ ] Audio blocks use Action ID `5` (`Play audio`) or `26` (`Play looped audio`) under the **Audio** category (speaker icon 🔊), NEVER Action ID `48` (which is `String length` in the Strings category with the `TT` icon).
14. [ ] **Automated Semantic Validator Check (`node tools/validate.js`):** Run the validator tool before delivering or importing the JSON to ensure `PASS (0 errors)`:
    ```bash
    node tools/validate.js <path-to-json>
    ```
15. [ ] **Preview in Web Runner (`web-runner/`):** Open `web-runner/index.html` (or `npm run serve`) and paste the JSON. Press **Run** to try its scripts, `2` to see them as blocks (errors are marked on the block that caused them), `C` for the console (`Log`/`Warn`/`Error`, runtime errors, live variables) and `D` for what the validator finds.


