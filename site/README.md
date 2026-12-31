# Website

`npm run build:site` makes the whole website. It puts the Web Runner at the start and builds the pages beside it from the Markdown files, the template library and the asset library:

| Address                                     | What it is                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| [`/`](https://mailo037.github.io/catweb-docs/) | The [Web Runner](../web-runner/README.md), as it is in the repository          |
| [`/docs/`](https://mailo037.github.io/catweb-docs/docs/) | The documents, listed in [`pages.js`](pages.js)                     |
| [`/library/`](https://mailo037.github.io/catweb-docs/library/) | The gallery, and one page per template                        |
| [`/asset-library/`](https://mailo037.github.io/catweb-docs/asset-library/) | Icons and sounds with their IDs                   |
| `/mcp/catweb-mcp.tgz`                       | The [MCP server](../mcp/README.md), ready for npx                                |
| `/mcp/index.json`                           | All sections and templates, for the search of the website and the MCP server     |
| `/mcp/updates.json`                         | All posts of the changelogs, news and sneak peeks in [`guild/`](../guild/README.md), for the MCP server |
| `/llms.txt`                                 | Overview for AI tools. Every document is there as `/docs/<name>.md` too          |

```bash
npm ci                     # once
npm run build:site         # writes _site/
npx --yes serve _site      # shows it
npm run test:site
```

[`deploy.yml`](../.github/workflows/deploy.yml) does the same on every push to `main`.

## One look

Every page is the window of the Web Runner: title bar, rail, panels, menus, dialogs and search are its own parts. The pages load `css/tokens.css`, `css/base.css` and `css/studio.css` of the Web Runner, and their scripts use its modules in `src/ui/`. Change a colour or a button there, and it changes on the whole website. [`DESIGN.md`](../web-runner/DESIGN.md) has the rules.

| File                                           | What is in it                                                        |
| ---------------------------------------------- | -------------------------------------------------------------------- |
| [`layout.js`](layout.js)                       | The HTML of the window and of every kind of page                     |
| [`markdown.js`](markdown.js), [`code.js`](code.js) | Markdown and code as HTML                                        |
| [`assets/site.css`](assets/site.css)           | Only what the Web Runner doesn't have: text to read, cards, tiles. No colours of its own |
| [`assets/window.js`](assets/window.js)         | Panels, theme, menus and keys                                        |
| `assets/search_box.js`, `gallery.js`, `scripts.js`, `assets.js` | The search, the templates, their scripts as code or blocks, and the icons and sounds |

The theme is the one of the Web Runner, so both always look the same.

## Change something

- **A new document:** add a line to `pages.js`. Links between documents are written as for GitHub, the build turns them into web addresses and the test fails when one leads nowhere.
- **Pictures of templates:** `npm run previews` draws the missing ones with the Web Runner. It needs Chrome or Edge, `-- --all` draws every one again, see [`render_previews.js`](../tools/render_previews.js).
