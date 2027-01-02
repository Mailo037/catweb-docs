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
const instructions = 'Docs, templates and a page builder for CatWeb, the Roblox game where pages are one JSON file of UI elements and block scripts. '
  + 'Use search first, then get_doc with a section, or get_template. Use search_updates for when something was added or changed. '
  + 'To make a page, don\'t write its JSON yourself: read get_doc "PageCode" once, write short page code, and let build_page check it and turn it into the JSON. page_to_code is the way back, for pages that exist already.';

class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

const tools = TOOLS.map(({ run, ...tool }) => ({ ...tool, annotations: { readOnlyHint: true, openWorldHint: false } }));

/** Checks what a request says about its MCP version. Returns true for the kind without `initialize`. */
function isModern(meta) {
  const requested = meta?.[`${META}protocolVersion`];
  if (requested === undefined) return false;
  if (!MODERN.includes(requested)) throw new RpcError(-32022, 'Unsupported protocol version', { supported: MODERN, requested });
  if (typeof meta[`${META}clientCapabilities`] !== 'object') throw new RpcError(-32602, `_meta needs "${META}clientCapabilities"`);
  return true;
}

/**
 * @param {{ site: import('./tools.js').Site, version: string }} options
 * @returns {(message: any) => Promise<object|null>} Handles one message. Gives the response, or null when none may be sent
 */
export function createServer({ site, version }) {
  const serverInfo = { name: 'catweb-mcp', title: 'CatWeb docs and templates', version };

  async function callTool(params) {
    const tool = TOOLS.find((item) => item.name === params?.name);
    if (!tool) throw new RpcError(-32602, `Unknown tool: ${params?.name}`);
    try {
      const result = await tool.run(site, readArguments(tool, params.arguments));
      const texts = Array.isArray(result) && result.every((part) => typeof part === 'string') && result.length ? result : [result];
      return { content: texts.map((part) => ({ type: 'text', text: typeof part === 'string' ? part : JSON.stringify(part, null, 2) })), isError: false };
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
