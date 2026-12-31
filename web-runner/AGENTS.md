# Working on the Web Runner

For agents and people who change the app. To make CatWeb sites, read the [`AGENTS.md`](../AGENTS.md) of the repository instead.

- What it is: [`README.md`](README.md)
- How it looks, and why: [`DESIGN.md`](DESIGN.md), icons in [`docs/ICONS.md`](docs/ICONS.md)
- How it is built and tested: [`BUILD.md`](BUILD.md)
- The code language: [`docs/CODE.md`](../docs/CODE.md)

## Rules

1. **Plain JavaScript modules, no dependencies.** It must work from `file://` and offline. The bundler only knows some forms of `import` and `export`, see BUILD.md.
2. **Never lose anything of a document.** Sites from the game contain unknown keys, odd IDs and old blocks. Show what you can, leave the rest as it is. Never write a key that is not in `model/element_schema.js`, the import refuses it.
3. **Documents are never changed in place.** Use the functions of `model/document.js` and `model/arrange.js`, and send the result through `app.store`, with a name for the undo step.
4. **One command, one place.** What can be done to elements is in `studio/editing.js`. Keyboard, menus and buttons call the same function.
5. **A new block** goes into the table in `scripting/blocks.js` with the exact slots from [`JSONScript.md` §7](../game/JSONScript.md). The palette, the code language and its reference pick it up from there. Give it a name in `scripting/code_commands.js`, and what it does in `runtime.js`.
6. **Only tokens and base components.** No colour, radius, font size or duration in a component. No second kind of button. If a value is missing, it belongs into `css/tokens.css` and into DESIGN.md.
7. **Nothing pops.** Use `enter()`, `leave()` and `swapIcon()` from `ui/dom.js`.
8. **Mouse, keyboard and finger.** Whatever has a right click works with a long press. Look at every change at the width of a phone.
9. **The website uses these files too.** The docs, the templates, the icons and the sounds are drawn with `css/tokens.css`, `css/base.css`, `css/studio.css` and the modules in `src/ui/`, see [`site/README.md`](../site/README.md#one-look). Renaming a class or a function there also means a change in `site/`.
10. **Words:** English, sentence case, short. Say what happens, not how it works inside. No line that only repeats its title.
11. **Never the browser's own dialogs**, selects or color pickers.

## Before you are done

```bash
npm run build
node web-runner/tests/runner.js <suite>    # while you work
npm test                                   # once at the end
```

- A changed behaviour has a test. What people do with the mouse belongs into one of the `tests/editor….test.js`.
- Look at a screenshot of every state you changed, dark and light, and at 390 px width.
- DESIGN.md, CODE.md and README.md still say the truth.
- `bundle.js` is part of the commit.
