/**
 * What the website can answer when something runs behind it, and not only files lie there:
 *
 *   /mcp                      the MCP server behind a web address
 *   /api/build                page code to JSON, for AI apps without MCP
 *   /api/page?id=…            the JSON of a page that an AI app made with the MCP server, &as=code for its code.
 *                             POST with a file as the body keeps it, and gives the ID for the MCP server
 *   /roblox/images?ids=1,2    where Roblox keeps its pictures, for the Web Runner
 *
 * Every function takes a Request and gives a Response. Vercel runs them from api/. Only the pages of AI apps
 * are kept, for a day: see mcp/pages.js.
 */
import mcp from '../mcp/package.json' with { type: 'json' };
import { createHandler, readBody, readBytes } from '../mcp/http.js';
import { pictureTools } from '../mcp/render_page.js';
import { isGzip, isTar, readTar, writeTar } from '../mcp/tar.js';
import { Site, ToolError, TOOLS } from '../mcp/tools.js';
import { compilePage, isPageCode, problemText } from '../web-runner/src/language/page_compiler.js';
import { isCodeFile, MAIN_FILES } from '../web-runner/src/language/page_files.js';
import { splitPage } from '../web-runner/src/language/page_printer.js';
import { askRoblox } from '../web-runner/src/roblox_thumbnails.js';
import { withWords } from '../web-runner/src/scripting/block_words.js';

const MOST_IDS = 50;
const MOST_BYTES = 1_000_000;
const ANYONE = { 'access-control-allow-origin': '*' };

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { ...ANYONE, ...headers } });
const handlers = new Map();

/** A switch in the address: true, 1, yes or only its name is on. Undefined when it isn't there or something else. */
function isOn(query, name) {
  const value = query.get(name)?.toLowerCase();
  if (['', 'true', '1', 'yes', 'on'].includes(value)) return true;
  return ['false', '0', 'no', 'off'].includes(value) ? false : undefined;
}

/** `&small=true` and `&values=…` in the address, as in code_to_json. */
const wordsOf = (query) => ({ small: isOn(query, 'small'), values: isOn(query, 'values') });

/**
 * @param {string} site - Address of the website with the docs and templates
 * @param {Parameters<typeof pictureTools>[0]} [findBrowser] - The browser for the pictures, when none is installed
 * @param {import('../mcp/pages.js').Pages} [pages] - Where pages are kept
 */
export function answerMcp(request, site, findBrowser, pages) {
  if (!handlers.has(site)) handlers.set(site, createHandler({ url: site, version: mcp.version, more: pictureTools(findBrowser), pages }));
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
  return json({ ok: Boolean(doc), errors: texts(errors), warnings: texts(warnings), ...(doc && { stats, json: withWords(doc, wordsOf(query)) }) }, doc ? 200 : 422);
}

const PRIVATE = { 'cache-control': 'private, max-age=3600', 'x-robots-tag': 'noindex' };

const useTool = (name, pages, args) => TOOLS.find((tool) => tool.name === name).run(new Site(undefined, pages), args);
const asFile = (name) => ({ ...PRIVATE, 'content-disposition': `inline; filename="${name}"` });

/**
 * Files in both directions, for AI apps that can run commands:
 *   curl --data-binary @page.catweb …/api/page      checks and keeps the file, and answers with its ID
 *   curl -o page.json "…/api/page?id=…"             gets the JSON, or the code with &as=code
 *   tar -cf - -C shop . | curl --data-binary @- …/api/page    the same with a folder that has index.catweb in it
 *   curl "…/api/page?id=…&as=tar" | tar -xf - -C shop         gets a folder, with every long script as a file
 * `{"content": "…", "files": {"kit.catweb": "…"}}` sends several files at once too.
 *
 * @param {import('../mcp/pages.js').Pages} pages
 */
export async function answerPage(request, pages) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...ANYONE, 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS', 'access-control-allow-headers': 'content-type' } });
  if (request.method === 'POST' || request.method === 'PUT') return keepFile(request, pages);
  if (request.method !== 'GET') return json({ error: 'Use GET, or POST with a file' }, 405, { allow: 'GET, POST, PUT, OPTIONS' });
  const query = new URL(request.url).searchParams;
  const kept = await pages.open(query.get('id') ?? '');
  if (!kept) return json({ error: 'This page is gone. They are kept for a day: ask your AI app to build it again' }, 404);
  if (query.get('as') === 'tar') {
    let { main = MAIN_FILES[0], text, files } = kept;
    if (/^\s*[[{]/.test(text)) {
      try {
        ({ text, files } = splitPage(JSON.parse(text)));
      } catch (error) {
        return json({ error: error.message }, 422);
      }
    }
    return new Response(writeTar({ [main]: text, ...files }), { headers: { ...ANYONE, ...PRIVATE, 'content-disposition': 'attachment; filename="page.tar"', 'content-type': 'application/x-tar' } });
  }
  if (query.get('as') === 'code') {
    let code = kept.text;
    if (/^\s*[[{]/.test(code)) {
      try {
        code = [await useTool('json_to_code', pages, { json: code })].flat()[0];
      } catch (error) {
        return json({ error: error.message }, 422);
      }
    }
    return new Response(code, { headers: { ...ANYONE, ...asFile('page.catweb'), 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' } });
  }
  if (!isPageCode(kept.text)) {
    try {
      const own = JSON.parse(kept.text);
      // Somebody's own JSON stays as it is, unless the address asks for something else
      return json(Object.values(wordsOf(query)).some((value) => value !== undefined) ? withWords(own, wordsOf(query)) : own, 200, asFile('page.json'));
    } catch { /* then it is page code without anything typical in it */ }
  }
  const { doc, errors } = compilePage(kept.text, { files: kept.files, numbers: query.get('names') !== 'keep' });
  if (!doc) return json({ error: errors.map((problem) => problemText(problem)) }, 422);
  return json(withWords(doc, wordsOf(query)), 200, asFile('page.json'));
}

async function keepFile(request, pages) {
  const bytes = await readBytes(request, MOST_BYTES);
  if (bytes === null) return json({ valid: false, errors: ['This is too long. Of a folder send only the code: tar -cf - -C shop index.catweb scripts'] }, 413);
  if (isGzip(bytes)) return json({ valid: false, errors: ['This is compressed. Send the folder without z: tar -cf - -C shop .'] }, 400);
  if (isTar(bytes)) return check(pages, { files: readTar(bytes, isCodeFile) });
  let content = new TextDecoder().decode(bytes);
  if (!content.trim()) return json({ valid: false, errors: ['The body is empty. Send the file with: curl --data-binary @page.catweb'] }, 400);
  let files;
  if (/^\s*\{/.test(content)) {
    try {
      const several = JSON.parse(content);
      if (typeof several.content === 'string' || (several.files && !several.webcontent && !several.class)) ({ content, files } = several);
    } catch { /* The check below says what is wrong with it */ }
  }
  if (files !== undefined && (!files || typeof files !== 'object' || Object.values(files).some((one) => typeof one !== 'string'))) return json({ valid: false, errors: ['“files” has to be an object of texts'] }, 400);
  return check(pages, { ...(content !== undefined && { content }), ...(files && { files }) });
}

async function check(pages, args) {
  try {
    return json(await useTool('validate_page_or_script', pages, args), 200, { 'cache-control': 'no-store' });
  } catch (error) {
    if (!(error instanceof ToolError)) throw error;
    return json({ valid: false, errors: [error.message] }, 422);
  }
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
