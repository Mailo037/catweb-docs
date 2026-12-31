#!/usr/bin/env node
/**
 * MCP server for CatWeb. It talks JSON-RPC over stdin and stdout, one message per line, and reads
 * everything from the website, so it needs no account, no key and no dependencies.
 *
 * It speaks both kinds of MCP: apps that begin with `initialize` (up to 2025-11-25), and apps that
 * send their version with every request (2026-07-28).
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio
 */
import fs from 'node:fs';
import { DEFAULT_SITE, readArguments, Site, ToolError, TOOLS } from './tools.js';

const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const META = 'io.modelcontextprotocol/';
const CACHE = { ttlMs: 3_600_000, cacheScope: 'public' };

const serverInfo = { name: 'catweb-mcp', title: 'CatWeb docs and templates', version };
const capabilities = { tools: {} };
const instructions = 'Docs and templates for CatWeb, the Roblox game where pages are one JSON file of UI elements and block scripts. '
  + 'Use search first, then get_doc with a section, or get_template. Use search_updates for when something was added or changed. Read get_doc "Agents" before you write CatWeb JSON for the first time.';

class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

const site = new Site(process.env.CATWEB_SITE_URL || DEFAULT_SITE);
const tools = TOOLS.map(({ run, ...tool }) => ({ ...tool, annotations: { readOnlyHint: true, openWorldHint: false } }));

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

/** Checks what a request says about its MCP version. Returns true for the kind without `initialize`. */
function isModern(meta) {
  const requested = meta?.[`${META}protocolVersion`];
  if (requested === undefined) return false;
  if (!MODERN.includes(requested)) throw new RpcError(-32022, 'Unsupported protocol version', { supported: MODERN, requested });
  if (typeof meta[`${META}clientCapabilities`] !== 'object') throw new RpcError(-32602, `_meta needs "${META}clientCapabilities"`);
  return true;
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

/** Handles one message. Returns the response, or null when none may be sent. */
async function handle(message) {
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
}

async function receive(line) {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  if (!Array.isArray(message)) {
    const response = await handle(message);
    if (response) send(response);
    return;
  }
  const responses = (await Promise.all(message.map(handle))).filter(Boolean);
  if (responses.length) send(responses);
}

const send = (response) => process.stdout.write(`${JSON.stringify(response)}\n`);

if (process.argv.includes('--version')) {
  console.log(version);
} else {
  process.stdout.on('error', () => process.exit(0)); // the app has gone away
  // Not readline: since Node.js 24 it also splits at U+2028 and U+2029, which may be inside of a message
  let rest = '';
  process.stdin.setEncoding('utf8').on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    lines.forEach(receive);
  }).on('end', () => receive(rest));
}
