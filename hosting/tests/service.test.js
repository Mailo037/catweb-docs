/** Asks the functions of Vercel as an app would, without a network. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { answerBuild, answerImages, answerMcp, answerPage } from '../service.js';
import { Pages } from '../../mcp/pages.js';
import { TOOLS } from '../../mcp/tools.js';
import { compilePage } from '../../web-runner/src/language/page_compiler.js';

const META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
let site;
let siteUrl;
const pages = new Pages(undefined, 'https://x.test/');
const ask = (request) => (new URL(request.url).pathname === '/mcp' ? answerMcp(request, siteUrl, undefined, pages) : answerBuild(request));

before(async () => {
  const index = { format: 1, site: 'https://x.test/', catwebVersion: 'v1', docs: [], templates: [{ slug: 'a', title: 'A', author: 'B', tags: [], type: 'json', category: 'page', description: 'C', credits: null, source: 'D', uploadCode: null, catwebVersion: 'v1', content: 'library/a/content.json' }] };
  const files = { '/mcp/index.json': index, '/library/a/content.json': [{ class: 'TextLabel', globalid: 'aa', text: 'Hi' }] };
  site = http.createServer((request, response) => (files[request.url] ? response.end(JSON.stringify(files[request.url])) : response.writeHead(404).end()));
  await new Promise((resolve) => site.listen(0, resolve));
  siteUrl = `http://localhost:${site.address().port}/`;
});
after(() => site.close());

const post = (body, headers = {}, path = '/mcp') => ask(new Request(`https://w.test${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }));
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, ...(params && { params }) });

test('MCP: older apps', async () => {
  const hello = await post(rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {} }));
  assert.equal(hello.status, 200);
  assert.equal(hello.headers.get('content-type'), 'application/json');
  assert.equal(hello.headers.get('mcp-session-id'), null);
  assert.equal((await hello.json()).result.protocolVersion, '2025-11-25');
  const note = await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { 'mcp-protocol-version': '2025-11-25' });
  assert.equal(note.status, 202);
  assert.equal(await note.text(), '');
  const list = await (await post(rpc('tools/list'), { 'mcp-protocol-version': '2025-11-25' })).json();
  assert.equal(list.result.tools.length, TOOLS.length + 2);
  assert.equal((await post(rpc('nope'))).status, 200);
  assert.equal((await post(rpc('ping'), { 'mcp-protocol-version': '1999-01-01' })).status, 400);
});

test('a page is kept under its ID, and its links open it', async () => {
  const use = async (name, args) => {
    const { result } = await (await post(rpc('tools/call', { name, arguments: args }), { 'mcp-protocol-version': '2025-11-25' })).json();
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const checked = await use('validate_page_or_script', { content: 'Text("Hi", size=(200, 40))' });
  const built = await use('code_to_json', { page: checked.page, edits: [{ old: 'Hi', new: 'Hello' }], with_json: false });
  assert.equal(built.preview_url, `https://x.test/?id=${built.page}`);
  assert.match(built.links_expire, /^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  const answer = await answerPage(new Request(built.json_url), pages);
  assert.equal(answer.status, 200);
  assert.match(JSON.stringify(await answer.json()), /Hello/);
  const own = await use('validate_page_or_script', { content: JSON.stringify([{ class: 'TextLabel', globalid: 'aa', text: 'Mine' }]) });
  assert.match(await (await answerPage(new Request(own.json_url), pages)).text(), /Mine/);
  assert.equal((await answerPage(new Request('https://x.test/api/page?id=pnope'), pages)).status, 404);
});

test('the address says which words the blocks have, and whether names stay', async () => {
  const code = 'script main:\n    when loaded:\n        score = "Hello"\n';

  const { id } = await pages.keep(code);
  const page = async (query) => (await (await answerPage(new Request(`https://docs.test/api/page?id=${id}${query}`), pages)).json())[0].content[0].actions[0].text.filter((part) => typeof part === 'string').join('|');
  const built = async (query) => (await (await answerBuild(new Request(`https://docs.test/api/build?x${query}`, { method: 'POST', body: code }))).json()).json[0].content[0].actions[0].text.filter((part) => typeof part === 'string').join('|');
  for (const [query, words] of [['', 'Set (1)|to (Hello)'], ['&values=1', 'Set (1)|to (Hello)'], ['&values=false', 'Set|to'], ['&small', '|'], ['&small=true&values=yes', '|(Hello)'], ['&names=keep', 'Set (score)|to (Hello)']]) {
    assert.equal(await page(query), words, query);
    assert.equal(await built(query), words, query);
  }
});

test('files go in and come back', async () => {
  const send = (body, method = 'POST') => answerPage(new Request('https://x.test/api/page', { method, body }), pages);
  const sent = await (await send('Text("From a file", size=(200, 40))\n')).json();
  assert.equal(sent.valid, true);
  const get = (url) => answerPage(new Request(url), pages);
  assert.match((await get(sent.json_url)).headers.get('content-disposition'), /page\.json/);
  assert.equal(await (await get(sent.code_url)).text(), 'Text("From a file", size=(200, 40))\n');
  const wrong = await (await send('Text("Hi", sise=3)', 'PUT')).json();
  assert.equal(wrong.valid, false);
  assert.match(wrong.errors[0], /sise/);
  assert.ok(wrong.page);
  const own = await (await send(JSON.stringify([{ class: 'TextLabel', globalid: 'aa', text: 'Mine' }]))).json();
  assert.match(await (await get(own.code_url)).text(), /^Text.*Mine/m);
  const two = await (await send(JSON.stringify({ content: 'include "a.catweb"\nhello x()', files: { 'a.catweb': 'component hello():\n    Text("Two")' } }))).json();
  assert.deepEqual(two.errors, []);
  assert.equal((await send('')).status, 400);
  assert.equal((await (await send('{')).json()).valid, false);
  assert.equal((await send('x'.repeat(1_000_001))).status, 413);
});

test('a folder goes in and comes back with tar', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'catweb-tar-'));
  const tar = (args, options) => execFileSync('tar', args, { cwd: folder, ...options });
  const send = async (body) => (await answerPage(new Request('https://x.test/api/page', { method: 'POST', body }), pages)).json();
  const get = async (url) => Buffer.from(await (await answerPage(new Request(url), pages)).arrayBuffer());
  const long = `scripts/${'long_name_'.repeat(12)}.catweb`;
  try {
    fs.mkdirSync(path.join(folder, 'shop/scripts'), { recursive: true });
    const files = { 'index.catweb': 'Button buy("Büy")\ninclude "scripts"', 'scripts/buy.catweb': 'when page.buy.pressed:\n    page.buy.hide()', [long]: 'when loaded:\n    log("hi")' };
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, 'shop', name), text);
    fs.writeFileSync(path.join(folder, 'shop/index.json'), 'x'.repeat(2000));
    for (const args of [['-cf', '-', '-C', 'shop', '.'], ['-cf', '-', 'shop']]) {
      const sent = await send(tar(args));
      assert.deepEqual([sent.errors, sent.stats.scripts], [[], 2]);
      fs.mkdirSync(path.join(folder, 'back'));
      tar(['-xf', '-', '-C', 'back'], { input: await get(sent.folder_url) });
      for (const [name, text] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(folder, 'back', name), 'utf8'), text);
      fs.rmSync(path.join(folder, 'back'), { recursive: true });
    }
    assert.match((await send(tar(['-czf', '-', 'shop']))).errors[0], /without z/);
    assert.match((await send(tar(['-cf', '-', 'shop/scripts']))).errors[0], /no index\.catweb/);

    // JSON becomes a folder
    const { doc } = compilePage(`Text a()\nscript main:\n  when loaded:\n${'    page.a.hide()\n'.repeat(12)}`);
    const own = await send(JSON.stringify(doc));
    fs.mkdirSync(path.join(folder, 'own'));
    tar(['-xf', '-', '-C', 'own'], { input: await get(`${own.json_url}&as=tar`) });
    assert.equal(fs.readFileSync(path.join(folder, 'own/index.catweb'), 'utf8'), 'Text a()\ninclude "scripts/main.catweb"\n');
    assert.match(fs.readFileSync(path.join(folder, 'own/scripts/main.catweb'), 'utf8'), /^script main:/);
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
});

test('MCP: newer apps repeat the message in the headers', async () => {
  const head = { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'get_doc' };
  const call = rpc('tools/call', { _meta: META, name: 'get_doc', arguments: {} });
  const right = await post(call, head);
  assert.equal(right.status, 200);
  assert.equal((await right.json()).result.resultType, 'complete');
  assert.equal((await post(call, { ...head, 'mcp-name': `=?base64?${btoa('get_doc')}?=` })).status, 200);
  for (const wrong of [{ ...head, 'mcp-name': 'search_docs' }, { ...head, 'mcp-method': 'ping' }, { ...head, 'mcp-protocol-version': '2025-11-25' }, {}, { ...head, 'mcp-name': '=?base64?%%%?=' }]) {
    const answer = await post(call, wrong);
    assert.equal(answer.status, 400);
    assert.equal((await answer.json()).error.code, -32020);
  }
  const unknown = await post(rpc('nope', { _meta: META }), { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'nope' });
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).error.code, -32601);
});

test('MCP: apps that count alike don’t disturb each other, and nonsense is refused', async () => {
  const answers = await Promise.all(Array.from({ length: 20 }, () => post(rpc('tools/call', { name: 'get_template', arguments: { slug: 'a', format: 'code' } }))));
  for (const answer of answers) assert.match((await answer.json()).result.content[1].text, /^Text\("Hi"/);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post('[]')).status, 400);
  assert.equal((await post('null')).status, 400);
  assert.equal((await post('x'.repeat(4_000_001))).status, 413);
  assert.equal((await ask(new Request('https://w.test/mcp'))).status, 405);
  assert.equal((await ask(new Request('https://w.test/mcp', { method: 'OPTIONS' }))).status, 204);
});

test('MCP: a page comes back as a picture', async () => {
  const answer = await post(rpc('tools/call', { name: 'render_page', arguments: { content: 'Text("Hi")', sizes: '400x300' } }));
  const { result } = await answer.json();
  assert.equal(result.isError, false, result.content[0].text);
  assert.equal(result.content[1].mimeType, 'image/png');
});

test('build: code in the body, in the address, or with more files', async () => {
  const good = await post('Text("Hi")', {}, '/api/build');
  assert.equal(good.status, 200);
  assert.equal((await good.json()).json[0].text, 'Hi');
  const bad = await post('Text(nope=1)', {}, '/api/build');
  assert.equal(bad.status, 422);
  assert.match((await bad.json()).errors[0], /1:6: Text has no “nope”/);
  const many = await post({ code: 'include "a.catweb"', files: { 'a.catweb': 'Frame()' } }, {}, '/api/build');
  assert.equal((await many.json()).stats.elements, 1);
  const linked = await answerBuild(new Request(`https://w.test/api/build?code=${encodeURIComponent('Text("a & b")')}`));
  assert.equal((await linked.json()).json[0].text, 'a & b');
  for (const body of ['', '{', '{}', '{"code": "Frame()", "files": null}']) assert.equal((await post(body, {}, '/api/build')).status, 400);
  assert.equal((await post('x'.repeat(1_000_001), {}, '/api/build')).status, 413);
  assert.equal((await answerBuild(new Request('https://w.test/api/build', { method: 'DELETE' }))).status, 405);
});

test('pictures: only numbers reach Roblox', async () => {
  const asked = [];
  const ask = async (ids) => { asked.push(ids); return { 1: 'https://tr.rbxcdn.com/1', 2: '' }; };
  const get = (ids) => answerImages(new Request(`https://w.test/roblox/images?ids=${ids}`), ask);
  const answer = await get('1,1,2,3');
  assert.deepEqual(await answer.json(), { 1: 'https://tr.rbxcdn.com/1', 2: '', 3: null });
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  assert.deepEqual(asked, [['1', '2', '3']]);
  for (const wrong of ['', 'a', '1&x=2,', '1/../2', Array.from({ length: 51 }, (_, i) => i).join()]) if (wrong !== '1&x=2,') assert.equal((await get(wrong)).status, 400);
  assert.equal((await answerImages(new Request('https://w.test/roblox/images?ids=1'), async () => { throw new Error('down'); })).status, 502);
});
