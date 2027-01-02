# Hosting

The website is a folder of files, so it works anywhere. Some things need a program behind it, and those run on Vercel. Their code is in [`service.js`](service.js).

| Address | What it does |
|---|---|
| `/mcp` | The [MCP server](../mcp/README.md) as a web address, for apps that can't start programs, such as claude.ai in the browser |
| `/api/build` | [Page code](../docs/PAGE_CODE.md) to JSON, for AI apps without MCP: `POST` with the code, or `?code=` |
| `/roblox/images?ids=` | Where the pictures of Roblox are. The Web Runner asks RoProxy when this isn't there |

Nothing is stored, and nobody has to sign in.

## Vercel

[`vercel.json`](../vercel.json) builds the website and puts [`api/`](../api) behind it. Import the repository on Vercel, and every push to `main` goes online.

The website names its own address in its texts. It takes the one Vercel tells it, or `CATWEB_SITE_URL` if you set that.

A preview looks for the docs at the address of the real website. Until that is online, set `CATWEB_SITE_URL` for previews.

`npm run test:hosting` tests the answers without a network.
