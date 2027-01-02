# CatWeb MCP server

Lets Claude, Cursor, VS Code and other AI apps search the CatWeb docs, the template library and the changelogs while you chat, so they stop guessing how CatWeb works. They can also build pages: the AI writes short [page code](../docs/PAGE_CODE.md), and the server turns it into the JSON you import.

It is a small program that runs on your computer and reads everything from this website. You need [Node.js](https://nodejs.org) 22 or newer, but no account and no key.

## Connect it

**Claude Code:**

```bash
claude mcp add --scope user catweb -- npx -y --allow-remote=root https://mailo037.github.io/catweb-docs/mcp/catweb-mcp.tgz
```

**Claude Desktop, Cursor, Windsurf and most other apps:** add this to the MCP settings and restart the app. In Claude Desktop that is Settings > Developer > Edit Config, which opens `claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "catweb": {
      "command": "npx",
      "args": ["-y", "--allow-remote=root", "https://mailo037.github.io/catweb-docs/mcp/catweb-mcp.tgz"]
    }
  }
}
```

**VS Code:** put this into `.vscode/mcp.json`.

```json
{
  "servers": {
    "catweb": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "--allow-remote=root", "https://mailo037.github.io/catweb-docs/mcp/catweb-mcp.tgz"]
    }
  }
}
```

`--allow-remote=root` is needed since npm 12, which otherwise only installs from the npm registry. It allows this one address, not anything it might pull in, and older versions ignore it.

Then ask something like "How do I animate the position of a frame in CatWeb?", "Make a CatWeb shop page with three items", "Find a loading screen for CatWeb and change its colours" or "When did CatWeb get attributes, and what else came with them?".

## What it can do

| Tool             | What it does                                                                    |
| ---------------- | ------------------------------------------------------------------------------- |
| `search`         | Searches the docs and the templates                                             |
| `get_doc`        | Reads a document, or one section of it                                          |
| `build_page`     | Turns page code into CatWeb JSON, or names the line of every mistake            |
| `page_to_code`   | Turns CatWeb JSON into page code, to read or change it                          |
| `search_updates` | Finds out when something came out: every post of the changelogs, news and sneak peeks, by words, channel, version and date |
| `find_templates` | Lists templates by tag, author, category, type or source                        |
| `get_template`   | Gets one template with its credits, upload code and JSON or page code           |
| `list_tags`      | All tags and how often they are used                                            |
| `list_authors`   | All authors and how many templates they made                                    |
| `stats`          | Which documents there are, and the CatWeb version they describe                 |

It only reads. It sends nothing about you or your project anywhere, only requests for the files of this website.

## If it does not start

- **`ENOENT` with the name of a folder:** some npm versions stop when their own folder is missing. Create the folder it names, or update Node.js.
- **Nothing happens on Windows:** some apps can't start `npx` directly. Use `cmd` as the command and put `"/c", "npx"` in front of the other `args`.
- **"Could not reach …" in a company network:** set the environment variable `NODE_USE_ENV_PROXY` to `1` for this server, so Node.js uses the proxy of the system.

## Build pages without an AI app

The same package has a command for page code:

```bash
npx -y --allow-remote=root -p https://mailo037.github.io/catweb-docs/mcp/catweb-mcp.tgz catweb build page.catweb
```

## Updates

New docs, templates and posts arrive on their own within an hour. The program itself stays the version npx has stored. To get new tools, or when an app tells you that it is too old, delete the folder `_npx` inside the npm cache (`npm config get cache` prints where that is) and restart the app.

## Why it is not a web address

GitHub Pages can only hand out files, and an MCP server that apps reach over a URL has to answer requests. So the program and its data come from GitHub Pages, and your computer runs it. Apps that only accept a URL, such as claude.ai in the browser, can't use it this way. The server can run behind an address as well, on Vercel: see [Hosting](../hosting/README.md).

## Work on it

The code is in [`mcp/`](https://github.com/Mailo037/catweb-docs/tree/main/mcp) and has no dependencies. `npm run build:site` packs it, and `npm run test:mcp` tests it. Set `CATWEB_SITE_URL` to let it read another copy of the website, such as one on your computer:

```bash
npm run build:site && npx --yes serve _site
CATWEB_SITE_URL=http://localhost:3000/ node mcp/server.js
```
