/**
 * What the website can answer when something runs behind it, and not only files lie there:
 *
 *   /mcp                      the MCP server behind a web address
 *   /api/build                page code to JSON, for AI apps without MCP
 *   /roblox/images?ids=1,2    where Roblox keeps its pictures, for the Web Runner
 *
 * Every function takes a Request and gives a Response. Vercel runs them from api/. Nothing is stored.
 */
import mcp from '../mcp/package.json' with { type: 'json' };
import { createHandler, readBody } from '../mcp/http.js';
import { pictureTools } from '../mcp/render_page.js';
import { compilePage, isPageCode, problemText } from '../web-runner/src/language/page_compiler.js';
import { askRoblox } from '../web-runner/src/roblox_thumbnails.js';

const MOST_IDS = 50;
const MOST_BYTES = 1_000_000;
const ANYONE = { 'access-control-allow-origin': '*' };

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { ...ANYONE, ...headers } });
const handlers = new Map();

/**
 * @param {string} site - Address of the website with the docs and templates
 * @param {Parameters<typeof pictureTools>[0]} [findBrowser] - The browser for the pictures, when none is installed
 */
export function answerMcp(request, site, findBrowser) {
  if (!handlers.has(site)) handlers.set(site, createHandler({ url: site, version: mcp.version, more: pictureTools(findBrowser) }));
  return handlers.get(site)(request);
}

/**
 * The code is the body of a POST, or `code` in the address for apps that can only open links.
 * `{"code": "…", "files": {"shop.catweb": "…"}}` works as well.
 */
export async function answerBuild(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...ANYONE, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' } });
  if (request.method !== 'GET' && request.method !== 'POST') return json({ ok: false, errors: ['Use POST with the page code as the body'] }, 405, { allow: 'GET, POST, OPTIONS' });
  const query = new URL(request.url).searchParams;
  const body = request.method === 'POST' ? await readBody(request, MOST_BYTES) : query.get('code') ?? '';
  if (body === null) return json({ ok: false, errors: ['The code is too long'] }, 413);
  let [code, files] = [body, {}];
  if (!isPageCode(body) && body.trimStart().startsWith('{')) {
    try {
      ({ code, files = {} } = JSON.parse(body));
    } catch (error) {
      return json({ ok: false, errors: [`The body is neither page code nor JSON: ${error.message}`] }, 400);
    }
  }
  if (typeof code !== 'string' || !code.trim()) return json({ ok: false, errors: ['There is no page code. Its language is described in docs/page-code.md'] }, 400);
  if (typeof files !== 'object' || files === null) return json({ ok: false, errors: ['“files” has to be an object of texts'] }, 400);
  const { doc, errors, warnings, stats } = compilePage(code, { files, numbers: query.get('names') !== 'keep' });
  const texts = (problems) => problems.map((problem) => problemText(problem));
  return json({ ok: Boolean(doc), errors: texts(errors), warnings: texts(warnings), ...(doc && { stats, json: doc }) }, doc ? 200 : 422);
}

export async function answerImages(request, ask = askRoblox) {
  if (request.method !== 'GET') return json({ error: 'Only GET' }, 405, { allow: 'GET' });
  const ids = [...new Set((new URL(request.url).searchParams.get('ids') ?? '').split(','))];
  if (ids.length > MOST_IDS || !ids.every((id) => /^(avatar:)?\d{1,20}$/.test(id))) return json({ error: 'ids has to be up to 50 numbers' }, 400);
  try {
    const found = await ask(ids);
    // '' is still being drawn, so that answer may not be kept
    const isDone = !Object.values(found).includes('');
    return json(Object.fromEntries(ids.map((id) => [id, found[id] ?? null])), 200, { 'cache-control': isDone ? 'public, max-age=3600, s-maxage=3600' : 'no-store' });
  } catch (error) {
    return json({ error: error.message }, 502);
  }
}
