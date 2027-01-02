# CatWeb MCP server

Lets Claude, Cursor, VS Code and other AI apps search the CatWeb docs, the template library and the changelogs while you chat, so they stop guessing how CatWeb works. They can also build pages: the AI writes short [page code](../docs/PAGE_CODE.md), and the server turns it into the JSON you import. And they can look at what they made, because the server draws the page and hands them the pictures.

The server runs at **`https://catweb-docs.vercel.app/mcp`**. There is nothing to install, and you need no account and no key.

## Connect it

**Claude on the web, desktop and phone:** Settings > Connectors > Add custom connector, with the address `https://catweb-docs.vercel.app/mcp`.

**Claude Code:**

```bash
claude mcp add --transport http --scope user catweb https://catweb-docs.vercel.app/mcp
```

**Cursor and most other apps:** add this to the MCP settings.

```json
{
  "mcpServers": {
    "catweb": { "url": "https://catweb-docs.vercel.app/mcp" }
  }
}
```

**VS Code:** put this into `.vscode/mcp.json`.

```json
{
  "servers": {
    "catweb": { "type": "http", "url": "https://catweb-docs.vercel.app/mcp" }
  }
}
```

For an app that only starts programs, see [Run it on your computer](#run-it-on-your-computer).

Then ask something like "How do I animate the position of a frame in CatWeb?", "Make a CatWeb shop page with three items", "Find a loading screen for CatWeb and change its colours" or "When did CatWeb get attributes, and what else came with them?".

## What it can do

**Find out**

| Tool | What it does |
|---|---|
| `search_docs` | Finds the section of the docs that answers a question |
| `get_doc` | Reads a document or a section. Without a name it lists the documents and the CatWeb version they describe |
| `search_changelog` | Finds out when something came out, in every post of the changelogs, news and sneak peeks |

**Take something ready**

| Tool | What it does |
|---|---|
| `search_icons_and_sounds` | Finds icons and sounds by word, with the IDs to copy. Sounds come with a link to listen |
| `render_icons` | Shows icons as a numbered picture: a page of the catalog, or a few of them large |
| `search_templates` | Finds templates by words, tag, author, category or type. Without any it lists all tags and authors |
| `get_template` | Gets a template with its credits, its size and its upload code, as page code or JSON |

**Make a page**

| Tool | What it does |
|---|---|
| `validate_page_or_script` | Finds every mistake in a page, a component or only a script, as code or JSON, and recognizes which it is |
| `code_to_json` | Turns page code into CatWeb JSON, or names the line of every mistake. Adds a link that opens the page in the Web Runner |
| `render_page` | Shows the page as pictures, with its scripts running |
| `json_to_code` | Turns CatWeb JSON into page code, to read or change it |

`validate_page_or_script` and `render_page` take page code or JSON as `content`, or the slug of a `template`. A script alone needs no page around it: `validate_page_or_script` lists the elements it uses.

It only reads, and stores nothing. What an AI app sends, such as the code of a page, goes to this server to be answered. Only the IDs of the pictures on a page go on to Roblox.

### Pictures of a page

`render_page` draws the page in the sizes of a computer (1920 x 1080) and a phone (800 x 360), and names the warnings and errors of its scripts. `sizes` picks other sizes, and `press` presses elements first, for example to open a menu.

A picture takes a few seconds, and the first one after a break longer.

## Run it on your computer

The same server is a small program that starts with your app, reads the docs from the website and keeps your pages on your computer. It needs [Node.js](https://nodejs.org) 22 or newer.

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

For pictures it uses the Chrome, Chromium or Edge you have, without opening a window. If yours is in an unusual place, set the environment variable `CHROME_PATH` for this server.

### If it does not start

- **`ENOENT` with the name of a folder:** some npm versions stop when their own folder is missing. Create the folder it names, or update Node.js.
- **Nothing happens on Windows:** some apps can't start `npx` directly. Use `cmd` as the command and put `"/c", "npx"` in front of the other `args`.
- **"Could not reach …" in a company network:** set the environment variable `NODE_USE_ENV_PROXY` to `1` for this server, so Node.js uses the proxy of the system.

## Build pages without an AI app

The same package has a command for page code:

```bash
npx -y --allow-remote=root -p https://mailo037.github.io/catweb-docs/mcp/catweb-mcp.tgz catweb build page.catweb
```

## Updates

The server at the web address is always the newest. On your computer, new docs, templates and posts arrive on their own within an hour, but the program itself stays the version npx has stored. To get new tools, or when an app tells you that it is too old, delete the folder `_npx` inside the npm cache (`npm config get cache` prints where that is) and restart the app.

## Work on it

The code is in [`mcp/`](https://github.com/Mailo037/catweb-docs/tree/main/mcp) and has no dependencies. [Hosting](../hosting/README.md) tells how it gets its web address. `npm run build:site` packs it, and `npm run test:mcp` tests it. Set `CATWEB_SITE_URL` to let it read another copy of the website, such as one on your computer:

```bash
npm run build:site && npx --yes serve _site
CATWEB_SITE_URL=http://localhost:3000/ node mcp/server.js
```
