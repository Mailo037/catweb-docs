/**
 * The MCP server behind a web address, for everything that answers a Request with a Response, such
 * as Vercel. Nothing in here remembers a request, only the pages are kept, see pages.js.
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */
import { createServer, LEGACY, META, MODERN } from './protocol.js';
import { Site } from './tools.js';

const MOST_BYTES = 4_000_000;
/** Everything here is public and nothing knows who asks, so every website may ask. */
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': '*', 'access-control-max-age': '86400' };
const NAMED = { 'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri' };

/** Header values that aren't plain text arrive as =?base64?…?= */
function decoded(value) {
  const coded = /^=\?base64\?(.*)\?=$/.exec(value ?? '')?.[1];
  if (coded === undefined) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(coded), (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** What is wrong with the headers, or null. Only newer apps have to repeat the message in them. */
function headerProblem(headers, { method, params }) {
  const stated = headers.get('mcp-protocol-version');
  const inside = params?._meta?.[`${META}protocolVersion`];
  if (stated && !MODERN.includes(stated) && !LEGACY.includes(stated)) return { code: -32022, message: 'Unsupported protocol version', data: { supported: [...MODERN, ...LEGACY], requested: stated } };
  if (inside === undefined && !MODERN.includes(stated)) return null;
  const wrong = (name, value, expected) => ({ code: -32020, message: `Header mismatch: ${name} header value '${value ?? ''}' does not match body value '${expected ?? ''}'` });
  if (stated !== inside) return wrong('MCP-Protocol-Version', stated, inside);
  if (headers.get('mcp-method') !== method) return wrong('Mcp-Method', headers.get('mcp-method'), method);
  const key = Object.hasOwn(NAMED, method) && NAMED[method];
  if (key && decoded(headers.get('mcp-name')) !== params?.[key]) return wrong('Mcp-Name', headers.get('mcp-name'), params?.[key]);
  return null;
}

/** The text of a request, or null when it is too long. */
export async function readBody(request, most) {
  const bytes = await readBytes(request, most);
  return bytes && new TextDecoder().decode(bytes);
}

/** @returns {Promise<Uint8Array|null>} Null when it is too long */
export async function readBytes(request, most = MOST_BYTES) {
  if (Number(request.headers.get('content-length')) > most) return null;
  const parts = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > most) return null;
    parts.push(part);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/**
 * @param {{ url: string, version: string, more?: object[], pages?: import('./pages.js').Pages }} options - See createServer and Site
 * @returns {(request: Request) => Promise<Response>}
 */
export function createHandler({ url, version, more, pages }) {
  const site = new Site(url, pages);
  const json = (body, status = 200) => Response.json(body, { status, headers: CORS });
  const refuse = (status, code, message, id = null) => json({ jsonrpc: '2.0', id, error: { code, message } }, status);

  return async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'POST') return new Response('This address is for AI apps that speak MCP.\n', { status: 405, headers: { ...CORS, allow: 'POST, OPTIONS' } });
    const text = await readBody(request);
    if (text === null) return refuse(413, -32600, 'The message is too long');
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return refuse(400, -32700, 'Parse error');
    }
    if (Array.isArray(message)) return refuse(400, -32600, 'Send every message on its own');
    const id = message?.id;
    if (typeof message?.method === 'string' && id !== undefined) {
      const problem = headerProblem(request.headers, message);
      if (problem) return json({ jsonrpc: '2.0', id, error: problem }, 400);
    }
    // One for each request, because all apps count their messages from 1
    const response = await createServer({ site, version, more })(message);
    if (!response) return new Response(null, { status: 202, headers: CORS });
    // Older apps take a 404 for a lost session
    const isModern = message?.params?._meta?.[`${META}protocolVersion`] !== undefined;
    const status = { [-32601]: isModern ? 404 : 200, [-32022]: 400, [-32600]: 400 }[response.error?.code] ?? 200;
    return json(response, status);
  };
}
