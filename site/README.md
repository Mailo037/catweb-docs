# Website

Turns the Markdown files and the template library into the website next to the Web Runner:

| Address                                     | What it is                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| [`/docs/`](https://mailo037.github.io/catweb-docs/docs/) | The documents, listed in [`pages.js`](pages.js)                     |
| [`/library/`](https://mailo037.github.io/catweb-docs/library/) | The gallery, and one page per template                        |
| `/mcp/catweb-mcp.tgz`                       | The [MCP server](../mcp/README.md), ready for npx                                |
| `/mcp/index.json`                           | All sections and templates, for the search of the website and the MCP server     |
| `/llms.txt`                                 | Overview for AI tools. Every document is there as `/docs/<name>.md` too          |

```bash
npm ci                     # once
npm run build:site         # writes _site/
npx --yes serve _site      # shows it
npm run test:site
```

To see it together with the Web Runner, copy `web-runner/*` into `_site/` as well. [`deploy.yml`](../.github/workflows/deploy.yml) does the same on every push to `main`.

## Change something

- **A new document:** add a line to `pages.js`. Links between documents are written as for GitHub, the build turns them into web addresses and the test fails when one leads nowhere.
- **The look:** [`assets/site.css`](assets/site.css). It uses the tokens of the Web Runner, so keep the two the same.
- **Pictures of templates:** `npm run previews` draws the missing ones with the Web Runner. It needs Playwright, see [`render_previews.js`](../tools/render_previews.js).

The fonts are Geist and Geist Mono (SIL Open Font License, `assets/fonts/LICENSE.txt`).
