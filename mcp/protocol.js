/**
 * What the MCP server says, no matter how the messages arrive: server.js reads them from stdin,
 * http.js from requests. So nothing in here may need Node.js.
 *
 * It speaks both kinds of MCP: apps that begin with `initialize` (up to 2025-11-25), and apps that
 * send their version with every request (2026-07-28).
 */
import { readArguments, ToolError, TOOLS } from './tools.js';

export const MODERN = ['2026-07-28'];
export const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const META = 'io.modelcontextprotocol/';
const CACHE = { ttlMs: 3_600_000, cacheScope: 'public' };

const capabilities = { tools: {} };
/**
 * @param {boolean} canRender
 * @param {string} [online] - The website, when it keeps pages and takes files
 */
const instructionsFor = (canRender, online) => `CatWeb is a Roblox game where people build 2D websites. A page is one JSON file of UI elements and block scripts, never HTML or Lua. This server has its docs, community templates, icons and sounds, and it builds and checks pages.

To answer a question: search_docs, then get_doc with the section. For when something was added or changed: search_changelog.

To make a page:
1. Read get_doc "PageCode" (the language), get_doc "ScriptCommands" (everything a script can call, on one page) and get_doc "Design" (how it looks good) once. Ready blocks are in get_doc "DesignKit", and get_doc "Code" explains scripts in full.
2. Look for something to start from with search_templates, and take icons and sounds from search_icons_and_sounds${canRender ? ' (render_icons shows them)' : ''}. Never invent an ID.
3. Write page code, never JSON. code_to_json names mistakes by line and returns the JSON, and a "page" ID. From then on never send the whole page again: every tool takes that ID as "page", and small changes as "edits".
   Long scripts belong into files of their own: send "files" with index.catweb (the elements, and include "scripts") and scripts/shop.catweb, scripts/save.catweb and so on. Later read one with read_page, and send only the file you wrote again.
${canRender ? '4. Look at it with render_page, and correct what looks wrong. Try it out as well: its "steps" press, type, wait and reload. For a value you can\'t see, put log(…) into the script.\n5.' : '4.'} Give the user the JSON to import, or json_url to copy it from, and preview_url to look at the page. Say when they expire (links_expire): everyone who has the link can open it until then.

${online ? `If you can run commands, work with files instead of writing the page into a call: write page.catweb (or page.json), then
  curl -s --data-binary @page.catweb ${online}api/page
It answers like validate_page_or_script, with the "page" ID for every tool here and links. After a change send the file again. To get a file: curl -s -o page.json "<json_url>", or code_url for the code.
A page can be a folder with index.catweb in it. Send and get it with one command each:
  tar -cf - -C shop . | curl -s --data-binary @- ${online}api/page
  mkdir -p shop && curl -s "${online}api/page?id=p…&as=tar" | tar -xf - -C shop
The second one also turns JSON you sent into such a folder, with every long script in a file of its own.

` : ''}To change a page the user has: json_to_code (a long page comes back in files, read_page shows each), then code_to_json with its "page" ID and "edits". To check anything, also JSON or only a script without a page: validate_page_or_script.
If Roblox wrongly censors harmless words the owner wrote, or for a long list of words: write encoded("…") or encoded(["…", "…"]) in page code, and tell the user which script the page needs for that (code_to_json warns with its name). encode_text makes such a code by hand. Never for what users type.
CatWeb forbids chats: never send what people type to other people with broadcast (get_doc "CatWebApp", section "rules-for-sites").
If a request is large, propose several pages instead of cramming it into one, ask the user to create them in CatWeb, and pass values like mysite.rbx/item?id=3 (get_doc "PageCode", section "a-site-with-several-pages").`;

class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

/** Checks what a request says about its MCP version. Returns true for the kind without `initialize`. */
function isModern(meta) {
  const requested = meta?.[`${META}protocolVersion`];
  if (requested === undefined) return false;
  if (!MODERN.includes(requested)) throw new RpcError(-32022, 'Unsupported protocol version', { supported: MODERN, requested });
  if (typeof meta[`${META}clientCapabilities`] !== 'object') throw new RpcError(-32602, `_meta needs "${META}clientCapabilities"`);
  return true;
}

/**
 * @param {{ site: import('./tools.js').Site, version: string, more?: object[] }} options - more: tools that don't work everywhere
 * @returns {(message: any) => Promise<object|null>} Handles one message. Gives the response, or null when none may be sent
 */
export function createServer({ site, version, more = [] }) {
  const all = [...TOOLS, ...more];
  const tools = all.map(({ run, ...tool }) => ({ ...tool, annotations: { readOnlyHint: true, openWorldHint: false } }));
  const instructions = instructionsFor(all.some((tool) => tool.name === 'render_page'), site.pages.address);
  const serverInfo = { name: 'catweb-mcp', title: 'CatWeb docs and templates', version };

  async function callTool(params) {
    const tool = all.find((item) => item.name === params?.name);
    if (!tool) throw new RpcError(-32602, `Unknown tool: ${params?.name}`);
    try {
      const result = await tool.run(site, readArguments(tool, params.arguments));
      const isPicture = (part) => part?.type === 'image';
      const parts = Array.isArray(result) && result.every((part) => typeof part === 'string' || isPicture(part)) && result.length ? result : [result];
      return { content: parts.map((part) => (isPicture(part) ? part : { type: 'text', text: typeof part === 'string' ? part : JSON.stringify(part, null, 2) })), isError: false };
    } catch (error) {
      if (!(error instanceof ToolError)) console.error(error);
      return { content: [{ type: 'text', text: error.message }], isError: true };
    }
  }

  async function answer({ method, params }) {
    const modern = isModern(params?._meta);
    const finish = (result, extra) => (modern ? { resultType: 'complete', ...result, ...extra, _meta: { [`${META}serverInfo`]: serverInfo } } : result);
    switch (method) {
      case 'initialize': {
        const protocolVersion = LEGACY.includes(params?.protocolVersion) ? params.protocolVersion : LEGACY[0];
        return { protocolVersion, capabilities, serverInfo, instructions };
      }
      case 'server/discover':
        return { resultType: 'complete', supportedVersions: MODERN, capabilities, instructions, ...CACHE, _meta: { [`${META}serverInfo`]: serverInfo } };
      case 'ping':
        return finish({});
      case 'tools/list':
        return finish({ tools }, CACHE);
      case 'tools/call':
        return finish(await callTool(params));
      default:
        throw new RpcError(-32601, `Method not found: ${method}`);
    }
  }

  const running = new Set();

  return async function handle(message) {
    if (message === null || typeof message !== 'object' || typeof message.method !== 'string') {
      if (message && typeof message === 'object' && ('result' in message || 'error' in message)) return null;
      return { jsonrpc: '2.0', id: message?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
    }
    const { id } = message;
    if (id === undefined) {
      if (message.method === 'notifications/cancelled') running.delete(message.params?.requestId);
      return null;
    }
    running.add(id);
    let response;
    try {
      response = { jsonrpc: '2.0', id, result: await answer(message) };
    } catch (error) {
      if (!(error instanceof RpcError)) console.error(error);
      const { code = -32603, data } = error;
      response = { jsonrpc: '2.0', id, error: { code: error instanceof RpcError ? code : -32603, message: error.message, ...(data && { data }) } };
    }
    return running.delete(id) ? response : null; // a cancelled request gets no answer
  };
}
