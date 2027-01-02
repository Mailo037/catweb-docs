# Hosting

The website is a folder of files, so it works anywhere. Some things need a program behind it, and those run on Vercel, at <https://catweb-docs.vercel.app>. Their code is in [`service.js`](service.js).

| Address | What it does |
|---|---|
| `/mcp` | The [MCP server](../mcp/README.md) as a web address, for every AI app |
| `/api/build` | [Page code](../docs/PAGE_CODE.md) to JSON, for AI apps without MCP: `POST` with the code, or `?code=`. `&small=true` and `&values=false` [change the words in the blocks](../docs/PAGE_CODE.md#when-roblox-censors-something), and `&names=keep` keeps the names of variables. Both also work in `/api/page` |
| `/api/page?id=` | The JSON of a page that an AI app made with the MCP server. `&as=code` gives its code, `&as=tar` a folder with a file for every long script, and `/?id=` opens it in the Web Runner. `POST` with a file, or a folder packed by `tar`, as the body checks it and keeps it |
| `/roblox/images?ids=` | Where the pictures of Roblox are. The Web Runner asks RoProxy when this isn't there |

Nobody has to sign in. The only thing stored are the pages of the MCP server: for up to a day, in the [Runtime Cache](https://vercel.com/docs/runtime-cache) of Vercel, which needs no setup. It may drop one earlier when it is full. The ID has 20 random characters, and whoever has it can open the page.

## Vercel

[`vercel.json`](../vercel.json) builds the website and puts [`api/`](../api) behind it. Import the repository on Vercel, and every push to `main` goes online.

The website names its own address in its texts. It takes the one Vercel tells it, or `CATWEB_SITE_URL` if you set that.

A preview looks for the docs at the address of the real website. Until that is online, set `CATWEB_SITE_URL` for previews.

`render_page` of the MCP server needs a browser. Vercel has none, so [`chromium.js`](chromium.js) brings one, and `vercel.json` gives that function 2 GB of memory and 2 minutes. It can only reach the pictures of Roblox. The address is open to everybody and pictures cost the most computing time, so set a rate limit for `/mcp` under **Firewall** in Vercel.

`npm run test:hosting` tests the answers without a network, with the browser of your computer.
