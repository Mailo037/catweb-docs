# CatWeb for AI Agents — Start Here

CatWeb is a Roblox game where people build 2D websites. A CatWeb page is **one JSON file**: UI elements plus block scripts. It is never HTML, CSS, Lua or JavaScript.

**Don't write that JSON yourself.** Write [page code](docs/PAGE_CODE.md): one short line for each element, scripts that look like Python. `node tools/catweb.js build page.catweb` turns it into the JSON, makes all IDs and names the line of every mistake. Write JSON by hand only to change a few values in a file that exists.

This page is the short version. Read it first, then open the detailed docs only for the part you need.

---

## 1. Which file answers which question

| You need to… | Read |
|---|---|
| Make a page or a component | [`docs/PAGE_CODE.md`](docs/PAGE_CODE.md), and [`docs/CODE.md`](docs/CODE.md) for its scripts |
| Look up a command, an event or what a property is called in a script | [`docs/SCRIPT_COMMANDS.md`](docs/SCRIPT_COMMANDS.md) |
| Read or change a page that exists | `node tools/catweb.js code page.json -o page.catweb`, then `build`. A long one: `code page.json --split -o folder`, then `build folder` |
| Build something large, or hand a value to another page | [`docs/PAGE_CODE.md`](docs/PAGE_CODE.md#a-site-with-several-pages) |
| Keep long scripts in files of their own, or split a page between several agents | [`docs/PAGE_CODE.md`](docs/PAGE_CODE.md#several-files-and-several-agents) |
| Start from a finished page, game or component | [`library/`](library/README.md): one folder per template with `info.md` and `content.json` |
| Lay out UI (classes, sizes, padding, lists, grids) | [`game/UIGPT.md`](game/UIGPT.md) |
| Make it look good | [`skills/catweb-design/SKILL.md`](skills/catweb-design/SKILL.md), and ready blocks in its [kit](skills/catweb-design/KIT.md) |
| Make it responsive, or fit the element budget | [`game/UIGPT.md`](game/UIGPT.md) §11, §12 |
| Write scripts (event/action IDs, exact slot shapes) | [`game/JSONScript.md`](game/JSONScript.md) §3.3 and §7 |
| Check a script before shipping | [`game/JSONScript.md`](game/JSONScript.md) §9 |
| Use icons, sounds or ready-made components | [`game/Assets.md`](game/Assets.md) |
| Find an icon or sound that isn't in there | [`asset-library/`](asset-library/README.md): search the category file for the name, take a "Preferred" icon if one fits, copy both IDs. The [MCP server](mcp/README.md) finds them with `search_icons_and_sounds` |
| Show harmless words of your own that Roblox censors, or a long list of words | `encoded("…")` in page code: [`docs/CODE.md`](docs/CODE.md#words-written-as-numbers). The user has to import a decoder for it. Never for what users type |
| Save data across visits or share it between users | [`game/CatDocs.md`](game/CatDocs.md), "Persistent / Cross-User Data" |
| Tell the user where to press in CatWeb: import, test, publish, add a page, settings, shortcuts | [`game/CatWebApp.md`](game/CatWebApp.md) |
| Look up a game limit, property name or behaviour | [`game/CatDocs.md`](game/CatDocs.md) |
| Find out when something was added or changed | [`guild/`](guild/README.md): search `changelogs.md` for the name CatWeb shows ("Outline", not `UIStroke`, [`game/CatDocs.md`](game/CatDocs.md) has both), or use `search_changelog` of the [MCP server](mcp/README.md) |
| Render or validate from code (URL, postMessage, HTTP) | [`docs/AI_API.md`](docs/AI_API.md) |
| Put the website, the MCP server or the builder online | [`hosting/README.md`](hosting/README.md) |
| Change the Web Runner itself | [`web-runner/AGENTS.md`](web-runner/AGENTS.md) |
| Read or write a script as code in the Web Runner | [`docs/CODE.md`](docs/CODE.md) |
| Copy a complete, valid page | [`skills/catweb/examples/click_counter_minimal.json`](skills/catweb/examples/click_counter_minimal.json) |

---

## 2. Rules that break an import

Page code takes care of all of these. They matter when you write JSON yourself: each one makes CatWeb reject the file (`[INVALIDATED]`) or refuse to publish it. The validator catches all of them.

1. **Every value is a string.** `"font_size": "16"`, `"visible": "true"` — never `16` or `true`.
2. **Every `globalid` is 2–3 printable ASCII characters**, unique across the file — on elements, events *and* actions (`"bt"`, `"e1"`, `"a7"`). Not `"click_btn"`.
3. **Scripts reference elements by `globalid`**, never by `alias`. `"(parent)"` is the element the script is in ([`JSONScript.md` §5.3](game/JSONScript.md)).
4. **Colours keep `#`:** `"#1a1a1a"`. Exception: `UIGradient` stops drop it (`"[[0,\"4e9bff\"],[1,\"7274e0\"]]"`).
5. **Use `order`, not `layout_order`. Use `size` (not `cell_size`) on `UIGridLayout`. Use `anchor`, not `anchor_point`.**
6. **JSON keys are snake_case; script property names are Title Case.** `background_color` on an element, `"Background Color"` inside a Set/Get/Tween block.
7. **Control flow is flat.** `If`, `Repeat` and friends never get a nested `actions` array; their body follows them in the same list and ends with `{"id":"25","text":["end"]}`.
8. **Use only event/action IDs from [`JSONScript.md` §7](game/JSONScript.md).** Never guess an ID.
9. **Name variables with numbers** (`{1}`, `{o!2}`, `{l!3}`). Words like `{score}` can be censored to `{######}` by Roblox.
10. **No comments in JSON.**
11. **Only documented keys.** Any key not listed for that class fails with `default not found for property <key>`. CSS-style keys (`padding`, `gap`, `margin`, `border-radius`) don't exist; use modifier children. `tools/validate.js` only catches the keys in rule 5, so check the class tables in [`UIGPT.md`](game/UIGPT.md). The Web Runner reports every key an element can't have.

> [!IMPORTANT]
> **Broadcast is only for talking to other players.** It is like an HTTP POST to the servers of Roblox, which hand the message to everybody on the page or site. Never use it to make scripts of the same page work together: call a function or set a global variable.

> [!IMPORTANT]
> **No chats.** CatWeb forbids everything that sends what people type to other people: chats, private messages, replies. The site loses Broadcast for it. If the user asks for one, say so and offer up to 12 ready messages about the game, or comments without replies. All rules: [`game/CatWebApp.md`](game/CatWebApp.md#rules-for-sites).

> [!IMPORTANT]
> **Large request? Several pages, not one crammed page.** When a page would get more than about 300 elements, or has parts that people use separately, tell the user which pages you would make and ask them to create these in CatWeb (15 per site, 30 with Premium). Show many things of the same kind on one page with an address such as `mysite.rbx/item?id=3`. How: [`docs/PAGE_CODE.md`](docs/PAGE_CODE.md#a-site-with-several-pages).

**Addresses in scripts get censored.** An address in the text of a block, such as `catweb.rbx/users`, normally becomes `###` on import, without a message. Page code takes it apart by itself. In JSON, join `catweb.` and `rbx` in a variable ([`CatDocs.md`](game/CatDocs.md#custom-encoders)); the validator warns about it. `Redirect to` is censored as well, only the `href` of an element is fine.

**Every page is seen in landscape, on phones too.** There is no upright view, so never build a portrait or "mobile" layout with everything stacked. A phone is a wide, low screen of about 800 x 360: what gets scarce there is height.

Also keep in mind (not import errors, but they break pages): `20` is *greater than* and `21` is *lower than* (swapping them silently inverts the condition), no emoji or arrow glyphs in site text (use icons), keep pages under ~500 elements, and center fixed-width blocks with `position` x `0.5` + `anchor` x `0.5`.

---

## 3. The shape of a page

```json
{
  "favicon": "16944769468",
  "title": "My Page",
  "background": "#0f0f11",
  "webcontent": [
    { "class": "Frame", "globalid": "rt", "size": "{1,0},{1,0}", "background_color": "#0f0f11", "children": [
      { "class": "TextButton", "globalid": "bt", "text": "Click me", "size": "{0,200},{0,44}" },
      { "class": "script", "globalid": "sc", "enabled": "true", "content": [ "…event blocks…" ] }
    ]}
  ]
}
```

- A **component or snippet** can be a bare array `[ {…}, {…} ]` instead of the object.
- Sizes and positions are UDim2: `"{scaleX,offsetX},{scaleY,offsetY}"`. `"{1,0},{0,56}"` = full width, 56 px high.
- Scripts are elements (`"class": "script"`) inside `webcontent`, never a top-level key.

## 4. The shape of a script

```json
{
  "id": "1", "globalid": "e1", "x": "5000", "y": "4800", "width": "350",
  "text": ["When", {"value": "bt", "t": "object", "l": "button"}, "pressed..."],
  "actions": [
    {"id": "12", "globalid": "a1", "text": ["Increase", {"value": "1", "t": "string", "l": "variable"}, "by", {"value": "1", "t": "number"}]},
    {"id": "18", "globalid": "a2", "text": ["If", {"value": "{1}", "t": "string", "l": "any"}, "is equal to", {"value": "10", "t": "string", "l": "any"}]},
    {"id": "0",  "globalid": "a3", "text": ["Log", {"value": "Reached {1}", "t": "any"}]},
    {"id": "25", "globalid": "a4", "text": ["end"]}
  ]
}
```

- `text` alternates words and **slots**. Each slot is `{"value": …, "t": type, "l": role}`; copy `t`/`l` exactly from the table in JSONScript §7 — they are fixed per block, not guessed from the value.
- `{1}` inside a text value is replaced by variable 1. A `<variable>` slot takes the bare name `"1"`.
- `x`/`y` place the block stack on the 9992×9992 editor canvas (centre `5000,5000`).

---

## 5. Workflow

1. **Write** `page.catweb` in [page code](docs/PAGE_CODE.md).
2. **Build:** `node tools/catweb.js build page.catweb` — fix every `FAIL`. It runs the validator as well. For JSON written by hand that is `node tools/validate.js page.json`.
3. **Preview & test the scripts** in the Web Runner: `npm run serve`, or open [the live runner](https://mailo037.github.io/catweb-docs/) and paste the page code or the JSON.
   - **Run** (`Ctrl+Enter`) starts the page with its scripts, `R` starts it again.
   - **Blocks** (`2`) and **Code** (`3`) show the same script: press it under **Objects** to open it. Blocks light up while they run, and errors are marked on the block that caused them.
   - **Logs** (`C`) shows `Log`/`Warn`/`Error` and runtime errors, and a second tab the variables while they change. **Problems** (`D`) lists what CatWeb would refuse and repairs what it can.
   - **Export** → **Copy for CatWeb** copies the JSON to import. Like `build`, it writes what belongs into a field beside it, for when Roblox [censors it](docs/PAGE_CODE.md#when-roblox-censors-something). **Edit the JSON** (`4`) in the same menu opens it as text.
4. **Look at it** without a browser window: `node tools/picture.js page.catweb` saves it at 1920 x 1080 and 800 x 360. `--do 'type name "Mia"; submit name; picture; reload'` tries it out first. With the [MCP server](mcp/README.md), `render_page` shows it to you from page code or JSON.
5. From code, render a PNG or get errors via [`docs/AI_API.md`](docs/AI_API.md).

### Fixing validator errors

| Code | What it means | Fix |
|---|---|---|
| `RAW_NUMBER_SCALAR` / `RAW_BOOLEAN_SCALAR` / `RAW_NULL_SCALAR` | A value isn't a string | Quote it: `"16"`, `"true"` |
| `INVALID_GLOBALID` / `INVALID_GLOBALID_FORMAT` | ID is longer than 3 characters or empty | Use 2–3 characters: `"e1"` |
| `DUPLICATE_GLOBALID` | Two things share an ID | Give one of them a new ID (a warning between events and actions, an error between elements) |
| `FORBIDDEN_PROPERTY` | `layout_order` / `cell_size` / `anchor_point` | Use `order` / `size` / `anchor` |
| `NESTED_CONTROL_FLOW_ACTIONS` | `actions` inside an If/Repeat | Flatten the body and close it with `end` (25) |
| `UNRESOLVED_OBJECT_REFERENCE` | Script names an element that doesn't exist | Use the element's `globalid`, not its alias |
| `INVALID_ACTION_ID` / `INVALID_EVENT_ID` | Unknown block ID | Pick the ID from JSONScript §7 |
| `INVALID_SCRIPT_PROPERTY` | Property name isn't a script name | Use the Title Case name (`"Text Color"`) |
| `WRONG_WAIT_BLOCK_ID` | Wait written with a loop ID | Wait is action `3` |
| `INVALID_HEX_COLOR` | Colour without `#` or malformed | `"#rrggbb"` |
| `MISSING_GRID_PADDING` | `UIGridLayout` without `padding`, which crashes the page in the game | Add `"padding": "0,5"` |
| `MISSING_AUTO_SIDE` (warning) | `auto_y` without `width`, or `auto_x` without `height`: that side is 0 | Add `"width": "1,0"` |
| `LOCAL_LOST_AFTER_BLOCK` (warning) | `{l!…}` is first set inside of an If or a loop and read after it, where the game has forgotten it | Set it once before the block |
| `CENSORED_ADDRESS` (warning) | An address such as `catweb.rbx/users` is written out in a block | Join `catweb.` and `rbx` in a variable, or use page code |
| `MANY_BLOCKS` (warning) | From 4,500 blocks on. A page with 4,613 could not be published, one with 4,478 could | Move a part to [a page of its own](docs/PAGE_CODE.md#a-site-with-several-pages), or use loops |
| `LOOP_OVER_ENTRY` (warning) | Iterate goes through `{l!value}` or `{l!index}`, which it changes itself, and breaks in round 2 | Set another variable to it before the loop, and go through that one |
| `MISSING_DECODER` (warning) | The page has text made with `encoded("…")`, but not the decoder for it | Tell the user to import it in CatWeb, upload code `RlBByg` |
| `POTENTIAL_MODERATION_VARIABLE` (warning) | Word-named variable | Rename to a number |

---

## 6. What the Web Runner simulates

The runner executes scripts in the browser so you can test logic before importing. Over 500 cases were compared with the game block by block; [`JSONScript.md` §6.2.1](game/JSONScript.md) lists what is surprising. It covers:

- **Events:** website loaded, button pressed / right-clicked / mouse down / mouse up, mouse enters / leaves, key pressed, any key pressed, input submitted, object changed, message received (from Broadcast on the same page), functions.
- **Control flow:** all `If` variants incl. `else` and `If key down`, `Repeat`, `Repeat forever` (once per frame, with a warning, if it never Waits), `Break`, `Iterate`, `Return`.
- **Variables** in all three scopes, tables/arrays with `{tbl.key}` access (`{tbl.{key}}` doesn't work in the game, use `Get entry`), math, strings, colours, dates, cookies (kept until the tab closes).
- **Objects:** Set/Get property for every script property (including `Absolute Position` / `Absolute Size`), attributes, Tween with all easing styles, parent/child/ancestor lookups, objects at a position, delete, re-parent, and duplicates with their own IDs, whose scripts run too.
- **Functions** with arguments and return values, in the background and protected.
- **Audio blocks** keep volume, speed, pause and position; what you hear is a short tone.

Not simulated (skipped with a note in the Console): purchases and donations, messages to other sites, asset info. Roblox images and avatars are the real ones; one that Roblox doesn't hand out shows as a placeholder with its ID. Sounds need a Roblox login, so they are a short tone. A page that works in the runner can still hit Roblox limits or moderation in the game, so test there before publishing.
