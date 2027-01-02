# Building the Web Runner

The app has no dependencies. You need Node 20 or newer for the bundle and the tests, and Chrome, Chromium or Edge for the tests of the editor. All commands run in the root of the repository.

```bash
npm run build     # makes web-runner/bundle.js, needed after every change in src/ or css/catweb-engine.css
npm run serve     # serves the app at http://localhost:3000
npm test          # all tests
```

`web-runner/index.html` also works when it is opened as a file. It loads `bundle.js`, which is part of the repository, so commit it together with the change it belongs to.

## Structure

```
web-runner/
  index.html          loads the styles and the bundle, nothing else
  bundle.js           made by tools/bundle_runner.js
  css/tokens.css      every colour, radius, size and duration (see DESIGN.md)
  css/base.css        base components: buttons, fields, menus, dialogs, rows
  css/studio.css      the window and its panels
  css/catweb-engine.css   what CatWeb elements need on the page
  src/app.js          the window: which document is open, which panels, whether it runs
  src/model/          the document: edits, undo, element classes, templates, repairs
  src/scripting/      scripts: table of blocks, edits of blocks, the code language
  src/language/       whole pages as text: page code to JSON and back
  src/studio/         one file for each part of the window
  src/ui/             base components without any knowledge of CatWeb, the website uses them too
  src/*.js            the engine: draws elements, runs scripts, validates
  tests/
```

`ui` knows nothing of documents. `model` and `scripting` know nothing of the window and run in Node. `studio` uses all of them, and only `app.js` knows every part.

**Documents** are never changed in place. An edit returns a new document that shares everything untouched with the old one. Undo keeps the old object, and views compare with `===`. A node keeps its key (`keyOf`) when it is copied by an edit, so a selection stays where it is.

**Scripts** are blocks, because blocks are what the game imports. Code is a view of them: `code_printer.js` writes blocks as code, `code_parser.js` and `code_compiler.js` make blocks of code, and `code_sync.js` matches the result with the blocks that were there. What didn't change stays the same object, with its ID and place. The printer reads back every line while it writes. If a line wouldn't give the same block again, it writes the block as `block({…})`.

Blocks can't hold comments, empty lines or half a line. `code_source.js` keeps the text of every event of the open site beside them, and a text with a mistake as a draft. When blocks and text have changed, `code_sync.js` puts both together event by event, and asks only when the same event has changed on both sides. `ui/text_history.js` undoes text, and the code editor takes the document along with it.

**The page** runs on a copy of the document, since scripts change what they run on. `studio/page_view.js` knows which copy belongs to which node, and draws only what an edit has changed.

**What the browser remembers** is in `localStorage`: the open site under one key, saved with every change, and one key for each of "Your sites". The texts of the code have one key for each site beside it (`studio/code_storage.js`), and the open site has a stamp that changes with them, so that another window notices comments and unfinished code too. Everything that opens another document goes through `studio/documents.js`, which first puts an edited one into that list, together with JSON that isn't finished. All windows share these places, so they are checked before they are overwritten: every window knows which version it has, and when another one has kept a newer version, a changed copy becomes a site of its own and an unchanged one isn't written. A window whose own version was moved into the list by another one notices that and stays the same site. JSON that is being written counts as work, also in a site nobody has changed. Nothing is deleted to make room: when the browser is full, the app asks.

Text in the JSON (Export, "Edit the JSON") belongs to the open site, or it is a file with a mistake that isn't open yet. `studio/json_editor.js` keeps both apart, asks when the site has changed since the text was written, and treats a text with other elements as another site. Undo then goes back to the site before in its own place, with its texts.

## The bundle

`tools/bundle_runner.js` starts at `src/app.js` and follows its imports. It is small and only understands

- `import { a, b as c } from './x.js'`, `import * as x from './x.js'` and `import './x.js'`
- `export` in front of a function, class or `const`, and `export { a, b }`

No default exports, no `export … from`, no packages, and no modules that import each other in a circle: the build stops and names them. The bundle sets `window.CatWeb`, where scripts in the console or a test find the app and its modules.

## Tests

| Command | What it tests |
|---|---|
| `npm run test:runner` | engine, script blocks, document, code language, and the whole editor in a browser |
| `npm run test:app` | running pages |
| `npm run test:api` | the [protocol for AI agents](../docs/AI_API.md) |
| `npm run test:engine`, `npm run test:visual` | drawing elements |
| `npm run test:examples` | the example sites against the validator |

Pick what you need:

```bash
node web-runner/tests/runner.js editor        # suites with this in their name
node web-runner/tests/runner.js editor 3.1    # only the tests with this number
```

`game_look` draws the pages of [`tests/game`](tests/game/README.md) and compares them with pictures of the game. If you change how something looks and it fails, the game looks different from your change.

The suites that start with `editor` use the app like a person does: they click, drag, type and swipe in a real browser without a window. `tests/editor_page.js` has what they share, and `tests/browser.js` finds an installed one. Set `CHROME_PATH` if yours is somewhere else.

`docs/CODE.md` is tested too: every example in it has to compile.

## Release

CI runs all tests for every pull request and fails when `bundle.js` is not up to date. A push to `main` runs them again and publishes the app together with the [rest of the website](../site/README.md) on GitHub Pages: [mailo037.github.io/catweb-docs](https://mailo037.github.io/catweb-docs/). The app is `index.html`, `bundle.js`, `css/`, `fonts/`, `src/` and `favicon.svg`. A new file beside them has to be added to `COPIES` in [`site/build.js`](../site/build.js).
