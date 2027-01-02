/** Starts the MCP server as an app would and talks to it over stdin and stdout. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSite } from '../../site/build.js';

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server.js');
const MODERN = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };

let folder;
let website;
let address;

before(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'catweb-mcp-'));
  buildSite(folder);
  website = http.createServer((request, response) => {
    const file = path.join(folder, decodeURIComponent(request.url));
    if (!fs.existsSync(file)) return response.writeHead(404).end();
    return response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => website.listen(0, resolve));
  address = `http://localhost:${website.address().port}/`;
});

after(() => {
  website.close();
  website.closeAllConnections();
  fs.rmSync(folder, { recursive: true, force: true });
});

/** Runs a server for one test. `ask` resolves with the response that has the same id. */
function connect(t, site = address, server = SERVER) {
  const child = spawn(process.execPath, [server], { env: { ...process.env, CATWEB_SITE_URL: site }, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  const received = [];
  let rest = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      const message = JSON.parse(line); // anything that is not JSON breaks the app
      received.push(message);
      const first = Array.isArray(message) ? message[0] : message;
      waiting.get(first.id)?.(message);
    }
  });
  t.after(() => child.kill());
  let id = 0;
  const write = (message) => child.stdin.write(`${typeof message === 'string' ? message : JSON.stringify(message)}\n`);
  const answerTo = (key) => new Promise((resolve) => { waiting.set(key, resolve); });
  const ask = (method, params) => {
    id += 1;
    const response = answerTo(id);
    write({ jsonrpc: '2.0', id, method, ...(params && { params }) });
    return response;
  };
  const call = async (name, args) => {
    const { result } = await ask('tools/call', { name, arguments: args });
    return { ...result, text: result.content[0].text, data: () => JSON.parse(result.content[0].text) };
  };
  return { ask, call, write, answerTo, received, child };
}

test('older apps: initialize keeps the version of the app, or offers the newest', async (t) => {
  const { ask, write } = connect(t);
  const { result } = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(result.protocolVersion, '2025-06-18');
  assert.equal(result.serverInfo.name, 'catweb-mcp');
  assert.deepEqual(result.capabilities, { tools: {} });
  write({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal((await ask('initialize', { protocolVersion: '1900-01-01' })).result.protocolVersion, '2025-11-25');
  assert.deepEqual((await ask('ping')).result, {});
  const { result: list } = await ask('tools/list');
  assert.equal(list.resultType, undefined);
  assert.deepEqual(list.tools.map((tool) => tool.name), ['search_docs', 'get_doc', 'search_changelog', 'search_icons_and_sounds', 'search_templates', 'get_template', 'validate_page_or_script', 'code_to_json', 'json_to_code', 'read_page', 'encode_text', 'decode_text', 'render_page', 'render_icons']);
  for (const tool of list.tools) {
    assert.equal(tool.inputSchema.type, 'object');
    assert.ok(tool.description && tool.title);
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.run, undefined);
  }
});

test('newer apps: server/discover and the version in every request', async (t) => {
  const { ask } = connect(t);
  const { result } = await ask('server/discover', { _meta: MODERN });
  assert.equal(result.resultType, 'complete');
  assert.deepEqual(result.supportedVersions, ['2026-07-28']);
  assert.equal(result._meta['io.modelcontextprotocol/serverInfo'].name, 'catweb-mcp');
  assert.equal(typeof result.ttlMs, 'number');
  assert.equal(result.cacheScope, 'public');
  const list = (await ask('tools/list', { _meta: MODERN })).result;
  assert.equal(list.resultType, 'complete');
  assert.equal(list.cacheScope, 'public');
  const answer = (await ask('tools/call', { _meta: MODERN, name: 'get_doc', arguments: {} })).result;
  assert.equal(answer.resultType, 'complete');
  assert.equal(answer.isError, false);

  const wrong = await ask('tools/list', { _meta: { ...MODERN, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } });
  assert.equal(wrong.error.code, -32022);
  assert.deepEqual(wrong.error.data, { supported: ['2026-07-28'], requested: '2099-01-01' });
  const incomplete = await ask('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } });
  assert.equal(incomplete.error.code, -32602);
});

test('broken messages, batches and cancelled requests', async (t) => {
  const { ask, write, answerTo, received } = connect(t);
  const broken = answerTo(null);
  write('{ not json');
  assert.equal((await broken).error.code, -32700);
  assert.equal((await ask('resources/list')).error.code, -32601);
  assert.equal((await ask('tools/call', { name: 'nope' })).error.code, -32602);
  assert.match((await ask('tools/call', { name: 'get_doc', arguments: { name: 'a\u2028b' } })).result.content[0].text, /a\u2028b/);

  const batch = answerTo('a');
  write([{ jsonrpc: '2.0', id: 'a', method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 'b', method: 'ping' }]);
  assert.deepEqual((await batch).map((response) => response.id), ['a', 'b']);

  // Both in one piece, or the answer can be out before the cancelling arrives
  write([
    { jsonrpc: '2.0', id: 'gone', method: 'tools/call', params: { name: 'get_doc' } },
    { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'gone' } }
  ].map((message) => JSON.stringify(message)).join('\n'));
  await ask('tools/call', { name: 'get_doc' });
  assert.ok(!received.some((message) => message.id === 'gone'));
});

test('search finds sections and templates', async (t) => {
  const { call } = connect(t);
  const docs = async (args) => (await call('search_docs', args)).data().results;
  const templates = async (args) => (await call('search_templates', args)).data().templates;
  assert.equal((await docs({ query: 'UIStroke stroke_type' }))[0].section, 'uistroke');
  assert.equal((await docs({ query: 'cookies gamepass' }))[0].section, 'cookies');
  assert.equal((await docs({ query: 'button', limit: 3 })).length, 3);
  assert.deepEqual(await docs({ query: 'qqqzzzxxx' }), []);
  assert.deepEqual(await docs({ query: '???' }), []);
  assert.equal((await templates({ query: 'gif runner' }))[0].slug, 'gif-runner');
  assert.equal((await templates({ query: 'caesar' }))[0].slug, 'caesar-cipher');
  assert.ok((await templates({ query: 'button', category: 'component' })).every((item) => item.category === 'component'));
});

test('search_icons_and_sounds finds icons and sounds with their IDs', async (t) => {
  const { call } = connect(t);
  const library = (kind) => JSON.parse(fs.readFileSync(new URL(`../../asset-library/${kind}.json`, import.meta.url), 'utf8'));
  const { icons } = (await call('search_icons_and_sounds', { query: 'shopping cart' })).data();
  assert.match(icons[0].name, /cart/);
  assert.equal(icons[0].preferred, true);
  assert.equal(library('icons').find((icon) => icon.id === icons[0].image_id).image, icons[0].image);
  assert.equal((await call('code_to_json', { code: icons[0].page_code })).isError, false);
  const { sounds } = (await call('search_icons_and_sounds', { query: 'click', kind: 'sounds', limit: 3 })).data();
  assert.equal(sounds.length, 3);
  assert.ok(library('sounds').some((sound) => sound.id === sounds[0].id));
  assert.match((await call('search_icons_and_sounds', { query: 'qqqzzz' })).data().note, /another word/);
  assert.match(sounds[0].listen_url, /\/store\/asset\/\d+$/);
  assert.ok((await call('search_icons_and_sounds', { kind: 'sounds' })).data().categories.success > 0);
  const pages = await Promise.all([1, 2].map(async (page) => (await call('search_icons_and_sounds', { category: 'navigation', page })).data().icons));
  assert.ok(pages.flat().every((icon) => icon.category === 'navigation') && pages[0][0].name !== pages[1][0].name);
  assert.match((await call('search_icons_and_sounds', { category: 'nope' })).text, /Available: .*navigation/);
});

test('render_icons refuses what it can\'t show', async (t) => {
  const { call } = connect(t);
  for (const args of [{}, { ids: '1', query: 'a' }, { ids: '1' }, { ids: '1,2,3,4,5,6,7,8,9' }]) assert.equal((await call('render_icons', args)).isError, true);
});

test('validate recognizes pages, components and single scripts', async (t) => {
  const { call } = connect(t);
  const check = async (content, more) => (await call('validate_page_or_script', { content, ...more })).data();
  const good = await check('Button buy("Buy")\nscript:\n  when page.buy.pressed:\n    warn("sold")');
  assert.deepEqual([good.valid, good.checked_as, good.errors, good.stats], [true, 'page code', [], { elements: 1, scripts: 1, events: 1, actions: 1 }]);
  const wrong = await check('Frame(sise=1)');
  assert.equal(wrong.valid, false);
  assert.match(wrong.errors[0], /1:7: Frame has no “sise”/);
  const frame = await check('[{"class":"Frame","globalid":"fr","font_size":"16"}]');
  assert.deepEqual([frame.valid, frame.checked_as], [false, 'component as JSON']);
  assert.match(frame.errors[0], /font_size/);

  // Only a script, with and without its first line
  for (const script of ['when page.buy.pressed:\n  warn("sold")', 'script:\n  when page.buy.pressed:\n    warn("sold")']) {
    const { valid, checked_as: kind, elements_needed: needed } = await check(script);
    assert.deepEqual([valid, kind, needed], [true, 'script code', ['buy']]);
  }
  const around = await check('script a:\n  when loaded:\n    page.buy.hide()\ninside:\n  Frame b()');
  assert.deepEqual([around.valid, around.checked_as, around.elements_needed], [true, 'script code', ['buy']]);
  const byId = await check('when loaded:\n  page["k3"].hide()');
  assert.deepEqual([byId.valid, byId.warnings, byId.elements_needed], [true, [], ['k3']]);
  const typo = await check('# a note\nwhen loaded:\n  wran("sold")\n  page.a.txt = 1');
  assert.equal(typo.valid, false);
  assert.match(typo.errors[0], /4:\d+: There is no property called txt/);
  assert.match((await check('# a note\nwhen loaded:\n  wran("sold")')).warnings[0], /3:3: No function is called wran/);

  // Blocks as JSON: a script, an event, actions
  const action = { id: '0', globalid: 'a1', text: ['Log', { value: 'x', t: 'any' }] };
  const event = { id: '1', globalid: 'e1', x: '5000', y: '4800', width: '350', text: ['When', { value: 'bt', t: 'object', l: 'button' }, 'pressed...'], actions: [action] };
  const script = { class: 'script', globalid: 'sc', enabled: 'true', content: [event] };
  for (const blocks of [script, [script], event, [event]]) {
    const { valid, checked_as: kind, elements_needed: needed } = await check(JSON.stringify(blocks));
    assert.deepEqual([valid, kind, needed], [true, 'script as JSON', ['bt']]);
  }
  assert.deepEqual([(await check(JSON.stringify([action]))).valid, (await check(JSON.stringify(action))).checked_as], [true, 'script actions as JSON']);
  const unknown = await check(JSON.stringify([action, { ...action, id: '9999', globalid: 'a2' }]));
  assert.match(unknown.errors[0], /^INVALID_ACTION_ID \$\[1\]/);

  assert.match((await check('[{')).errors[0], /no JSON/);
  assert.ok((await call('validate_page_or_script', { template: 'gif-runner' })).data().stats.elements > 0);
  for (const args of [{}, { content: 'Frame()', template: 'gif-runner' }, { content: '[]', files: {} }, { template: 'nope' }]) assert.equal((await call('validate_page_or_script', args)).isError, true);
});

test('pages: code becomes JSON and comes back', async (t) => {
  const { call } = connect(t);
  const built = await call('code_to_json', { code: 'site("Shop")\ninclude "a.catweb"', files: { 'a.catweb': 'Button buy("Buy")\nscript:\n  when page.buy.pressed:\n    coins = 1' } });
  assert.equal(built.isError, false);
  assert.deepEqual([built.data().stats.elements, built.data().stats.scripts], [1, 1]);
  const json = built.content[1].text;
  assert.doesNotMatch(json, /coins/);
  assert.match((await call('json_to_code', { json })).text, /^site\("Shop".*\n\nButton buy\("Buy"\)/);
  assert.equal(built.data().preview_url, undefined);
  assert.equal((await call('code_to_json', { code: 'Frame()' })).data().preview_url, `${address}#code=Frame()`);
  const wrong = await call('code_to_json', { code: 'Frame()\nFrame(sise=1)' });
  assert.equal(wrong.isError, true);
  assert.match(wrong.text, /2:7: Frame has no “sise”/);
  for (const files of ['x', ['x'], { a: 1 }]) assert.equal((await call('code_to_json', { code: 'Frame()', files })).isError, true);
  assert.match((await call('json_to_code', { json: '{' })).text, /no JSON/);
  assert.match((await call('json_to_code', { json: '{}' })).text, /no CatWeb elements/);
  assert.match((await call('get_template', { slug: 'gif-runner', format: 'code' })).content[1].text, /^Folder\(/);
  assert.match((await call('get_doc', { name: 'PageCode' })).text, /^# Page Code/);
  assert.match((await call('get_doc', { name: 'Design' })).text, /^# CatWeb design/);
  assert.match((await call('get_doc', { name: 'DesignKit' })).text, /component card\(/);
});

test('render_page shows page code and JSON as pictures', async (t) => {
  const { ask, call } = connect(t);
  assert.match((await ask('initialize', { protocolVersion: '2025-11-25' })).result.instructions, /render_page/);
  const sizeOf = (part) => {
    assert.deepEqual([part.type, part.mimeType], ['image', 'image/png']);
    const png = Buffer.from(part.data, 'base64');
    return [png.readUInt32BE(16), png.readUInt32BE(20)];
  };
  const code = 'site("Shop", background=#0f0f11)\ninclude "a.catweb"';
  const files = { 'a.catweb': 'Button buy("Buy", size=(200, 44))\nscript:\n  when page.buy.pressed:\n    x, y = cursor_position()\n    warn("sold at {x} {y}")' };
  const [drawn, json, pressed] = await Promise.all([
    call('render_page', { content: code, files }),
    call('render_page', { content: '[{"class":"Frame","globalid":"fr","size":"{1,0},{1,0}","font_size":16}]', sizes: '400x300' }),
    call('render_page', { content: code, files, press: 'buy', wait: 100, sizes: '400x300' })
  ]);
  assert.equal(drawn.isError, false, drawn.text);
  assert.deepEqual(drawn.content.slice(1).map(sizeOf), [[1920, 1080], [800, 360]]);
  assert.equal(drawn.data().script_messages, undefined);
  assert.equal(json.isError, false, json.text);
  assert.deepEqual(json.content.slice(1).map(sizeOf), [[400, 300]]);
  assert.match(json.data().errors[0], /^UNKNOWN_PROPERTY .*font_size/);
  assert.match(pressed.data().script_messages[0], /sold at 100 22/);
});

test('render_page explains what is wrong', async (t) => {
  const { call } = connect(t);
  const wrong = async (args, pattern) => {
    const answer = await call('render_page', args);
    assert.equal(answer.isError, true);
    assert.match(answer.text, pattern);
  };
  await wrong({}, /either "content", "template" or "page"/);
  await wrong({ content: 'when loaded:\n  x = 1' }, /only a script/);
  await wrong({ content: 'Frame(sise=1)' }, /1:7: Frame has no “sise”/);
  await wrong({ content: '{' }, /no JSON/);
  await wrong({ content: '{}' }, /no CatWeb elements/);
  for (const sizes of ['big', '100x100', ',', '300x300,300x300,300x300,300x300,300x300']) await wrong({ content: 'Frame()', sizes }, /"sizes" has to be/);
  await wrong({ content: 'Frame()', steps: 'hop a' }, /no step “hop”/);
  await wrong({ content: 'Frame()', steps: Array(9).fill('wait 9000').join('; ') }, /Up to 40000 are possible/);
  await wrong({ page: 'pnope' }, /no page "pnope" any more/);
});

const COUNTER = `Button add("0", size=(200, 40), font_size=20)
Input who("Name", size=(200, 40), position=(0, 60))
script:
    when page.add.pressed:
        o!n += 1
        page.add.text = o!n
        log("now {o!n}")
    when page.who.submitted:
        log("hello " + page.who.get_text())`;

test('a page is sent once, and then changed with its ID', async (t) => {
  const { call } = connect(t);
  const first = (await call('validate_page_or_script', { content: COUNTER.replace('font_size', 'fontsize') })).data();
  assert.equal(first.valid, false);
  const fixed = (await call('code_to_json', { page: first.page, edits: [{ old: 'fontsize', new: 'font_size' }], with_json: false })).data();
  assert.notEqual(fixed.page, first.page);
  assert.equal(fixed.json, undefined);
  const twice = await call('code_to_json', { page: fixed.page, edits: [{ old: 'page.add', new: 'x' }] });
  assert.match(twice.text, /is in the page 2 times/);
  assert.match((await call('code_to_json', { page: fixed.page, edits: [{ old: 'not there', new: 'x' }] })).text, /edit was not made/);
  const { isError, content, data } = await call('render_page', { page: fixed.page, sizes: '400x300', steps: 'press add; press add; picture; type who "Mia"; submit who' });
  assert.equal(isError, false);
  assert.equal(content.filter((part) => part.type === 'image').length, 2);
  assert.deepEqual(data().script_messages, ['log: now 1', 'log: now 2', 'log: hello Mia']);
  const stopped = (await call('render_page', { page: fixed.page, sizes: '400x300', steps: 'press add; press nope; press add' })).data();
  assert.match(JSON.stringify(stopped.stopped_at), /nope/);
  assert.deepEqual(stopped.script_messages, ['log: now 1']);
});

test('a page in several files: sent, read and changed one by one', async (t) => {
  const { call } = connect(t);
  const script = (text) => `when page.buy.pressed:\n    page.buy.text = "${text}"\n`;
  const files = { 'shop/index.catweb': 'site("Shop")\nButton buy("Buy", size=(200, 44))\ninclude "scripts"', 'shop/scripts/buy.catweb': script('Bought'), 'shop/scripts/other.catweb': 'when loaded:\n    log("hi")' };
  const built = (await call('code_to_json', { files, with_json: false })).data();
  assert.deepEqual([built.stats.elements, built.stats.scripts], [1, 2]);
  const read = await call('read_page', { page: built.page });
  assert.deepEqual(read.data().files, { 'scripts/buy.catweb': '2 lines', 'scripts/other.catweb': '2 lines' });
  assert.match(read.content[1].text, /^site\("Shop"\)/);
  assert.equal((await call('read_page', { page: built.page, file: './scripts/buy.catweb', from_line: 2 })).content[1].text, '    page.buy.text = "Bought"');
  assert.match((await call('read_page', { page: built.page, file: 'nope.catweb' })).text, /It has: index\.catweb, scripts\/buy\.catweb/);

  // An edit finds its file, one file can be replaced, and an empty one goes away
  const changed = (await call('code_to_json', { page: built.page, edits: [{ old: 'Bought', new: 'Sold' }], files: { 'scripts/other.catweb': '' } })).data();
  assert.equal(changed.stats.scripts, 1);
  assert.match((await call('read_page', { page: changed.page, file: 'scripts/buy.catweb' })).content[1].text, /Sold/);
  const whole = await call('code_to_json', { page: changed.page, files: { 'index.catweb': 'Button buy("Get it")\ninclude "scripts"' } });
  assert.match(whole.content[1].text, /Get it.*Sold/);
  assert.match((await call('code_to_json', { page: built.page, edits: [{ old: 'buy', new: 'x' }] })).text, /3 times \(index\.catweb, scripts\/buy\.catweb\)/);
  assert.match((await call('code_to_json', { files: { 'scripts/a.catweb': 'Frame()' } })).text, /no index\.catweb/);
  assert.match((await call('code_to_json', { code: 'Frame()', files: { '../a.catweb': 'Frame()' } })).text, /can't be the name/);
  assert.match((await call('code_to_json', { page: built.page, files: { 'index.catweb': '' } })).text, /can't be deleted/);
});

test('JSON with long scripts comes back in files', async (t) => {
  const { call } = connect(t);
  const code = (lines) => `Text a()\nscript main:\n  when loaded:\n${'    page.a.text = "some longer text"\n'.repeat(lines)}`;
  const jsonOf = async (lines) => (await call('code_to_json', { code: code(lines) })).content[1].text;
  const short = await jsonOf(12);
  assert.match((await call('json_to_code', { json: short })).text, /^Text a\(\)\n\nscript main:/);
  assert.equal((await call('json_to_code', { json: short, split: true })).text, 'Text a()\ninclude "scripts/main.catweb"');
  const long = await jsonOf(3500);
  assert.ok(long.length > 550_000); // as long as large pages from the game
  const { page } = (await call('validate_page_or_script', { content: long })).data();
  assert.match((await call('read_page', { page })).text, /is JSON\. Call json_to_code/);
  const answer = await call('json_to_code', { page });
  assert.equal(answer.text, 'Text a()\ninclude "scripts/main.catweb"');
  const facts = JSON.parse(answer.content[1].text);
  assert.deepEqual(facts.files, { 'scripts/main.catweb': '3502 lines' });
  const read = [];
  for (let line = 1; line;) {
    const part = await call('read_page', { page: facts.page, file: 'scripts/main.catweb', from_line: line });
    read.push(part.content[1].text);
    line = part.data().next_from_line;
  }
  assert.ok(read.length > 1);
  assert.equal(read.join('\n'), code(3500).slice('Text a()\n'.length).replace(/^ +/gm, (pad) => pad.repeat(2)).trimEnd());
  assert.match((await call('json_to_code', { page: facts.page })).text, /page code already/);
  assert.match((await call('json_to_code', {})).text, /either "json" or "page"/);
});

test('the reference of all commands is found', async (t) => {
  const { call } = connect(t);
  const { results } = (await call('search_docs', { query: 'script commands', limit: 5 })).data();
  assert.ok(results.some((item) => item.doc === 'ScriptCommands'), JSON.stringify(results));
});

test('the package brings everything it needs to draw', async (t) => {
  const unpacked = path.join(folder, 'unpacked');
  fs.mkdirSync(unpacked);
  execFileSync('tar', ['-xzf', '../mcp/catweb-mcp.tgz'], { cwd: unpacked });
  const { call } = connect(t, address, path.join(unpacked, 'package/mcp/server.js'));
  const { isError, content, text } = await call('render_page', { content: 'Frame()', sizes: '400x300' });
  assert.equal(isError, false, text);
  assert.equal(content[1].type, 'image');
});

test('questions in full sentences find the right section', async (t) => {
  const { call } = connect(t);
  const top = async (query) => (await call('search_docs', { query, limit: 5 })).data().results.map((item) => item.section);
  assert.ok((await top('how do I add a gradient')).includes('uigradient'));
  assert.ok((await top('how do I save data')).some((id) => id.includes('cookies')));
  assert.ok((await top('how do I detect a key press')).some((id) => /events|event-types/.test(id)));
  assert.ok((await top('how do I')).length); // nothing but fillers still searches for them
});

test('get_doc reads documents and sections', async (t) => {
  const { call } = connect(t);
  const source = fs.readFileSync(new URL('../../game/CatDocs.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal((await call('get_doc', { name: 'catdocs.md' })).text, source);
  const section = (await call('get_doc', { name: 'UIGPT', section: 'uistroke' })).text;
  assert.match(section, /^### UIStroke/);
  assert.match(section, /stroke_sizing_mode/);
  assert.doesNotMatch(section, /### UIShadow/);
  assert.match((await call('get_doc', { name: 'JSONScript', section: '§3.3' })).text, /^### 3\.3 /);
  assert.match((await call('get_doc', { name: 'JSONScript', section: '§7' })).text, /^## 7\. [^]*### 7\.2 /);
  assert.match((await call('get_doc', { name: 'UIGPT', section: 'Styling > `UIStroke`' })).text, /^### UIStroke/);
  const parent = (await call('get_doc', { name: 'CatDocs', section: '#events' })).text;
  assert.match(parent, /### Event Types/);
  assert.match((await call('get_doc', { name: 'Changelog' })).text, /too long.*\n\n- Changelog/);

  const unknown = await call('get_doc', { name: 'nope' });
  assert.equal(unknown.isError, true);
  assert.match(unknown.text, /CatDocs, UIGPT, JSONScript/);
  assert.match((await call('get_doc', { name: 'UIGPT', section: 'stroke' })).text, /Did you mean: uistroke/);
});

/** The exports are replaced by newer ones from time to time, so these tests only look at posts up to this day. */
const UNTIL = '2026-10-11';

test('search_changelog finds out when something came out', async (t) => {
  const { call } = connect(t);
  const updates = async (args) => (await call('search_changelog', { to: UNTIL, ...args })).data();
  const versions = ({ posts }) => posts.map((post) => post.version).filter(Boolean);

  const attributes = [['v2.19.0.0', UNTIL]];
  for (const query of ['attributes', 'when did attributes come out', 'When did CatWeb get attributes, and what else came with them?']) {
    assert.deepEqual((await updates({ query })).posts.map((post) => [post.version, post.date]), attributes, query);
  }

  // However it is asked, and also with the names the JSON has
  const first = {
    folder: 'v2.8.0', premium: 'v2.2.0', table: 'v2.5.0', 'image button': 'v2.18.0.0', 'version history': 'v2.13.0.0', 'Get URL': 'v2.13.0.0', tween: 'v2.9.2',
    UIStroke: 'v1.3.0', uilistlayout: 'v1.3.0', UISizeConstraint: 'v1.7.0', UITextSizeConstraint: 'v2.14.0.0', UIGradient: 'v2.10.0', ImageButton: 'v2.18.0.0', 'scrolling frame': 'v1.3.0', canvas_size: 'v2.0.9'
  };
  for (const [name, version] of Object.entries(first)) {
    for (const query of [name, `${name}s`, `When was ${name} added?`, `when were ${name}s first introduced`, `in which update did we get the ${name} element`]) {
      assert.equal(versions(await updates({ query, channel: 'changelogs', sort: 'oldest' }))[0], version, query);
      assert.ok(versions(await updates({ query })).includes(version), query);
    }
  }
  assert.equal((await updates({ query: 'when was collaboration added' })).searched.sort, 'oldest');
  assert.deepEqual((await updates({ query: 'UIStroke' })).searched, { words: ['uistroke (outline, stroke)'], to: UNTIL, sort: 'best' });

  // Other forms of the word, and names of words that are left out otherwise
  const other = { 'When were scripts added?': 'v2.0.0', 'hover event': 'v2.2.5', 'When could you first rotate elements?': 'v2.0.6', 'When was the if block added?': 'v2.0.8', "When was the What's New page added?": 'v2.8.0', 'When was the current date block added?': 'v2.6.1' };
  for (const [query, version] of Object.entries(other)) assert.equal(versions(await updates({ query, sort: 'oldest' }))[0], version, query);
  assert.ok(versions(await updates({ query: 'When was the else block added?' })).includes('v2.12.0.0'));
  assert.deepEqual((await updates({ query: 'when did CatWeb come out' })).posts.map((post) => post.date), ['2024-05-26', '2024-06-28']);

  // Posts with only some of the words follow, one of them can be the right one
  const comments = await updates({ query: 'When were comments in scripts added?' });
  assert.ok(versions(comments).includes('v2.13.0.0'));
  assert.match(comments.note, /^The first post fits best/);

  // The latest change is not the best match
  const editor = await updates({ query: 'When was the script editor last updated?' });
  assert.deepEqual([editor.searched.sort, editor.posts[0].version], ['newest', 'v2.18.3.1']);

  // Whole words: "between" is no tween and "domain" no AI
  for (const [query, pattern] of [['tween', /\btween/i], ['AI', /\bAI\b/i], ['400', /\b400\b/]]) {
    const { posts } = await updates({ query, limit: 100 });
    assert.ok(posts.length && posts.every((post) => pattern.test(post.text.replace(/https?:\S+/g, ''))), query);
  }
  const none = await updates({ query: 'xylophone' });
  assert.equal(none.found, 0);
  assert.match(none.note, /^No (?:such )?post has these words/);
});

test('search_changelog knows versions, channels and days', async (t) => {
  const { call } = connect(t);
  const updates = async (args) => (await call('search_changelog', { to: UNTIL, ...args })).data();
  const versions = ({ posts }) => posts.map((post) => post.version).filter(Boolean);

  // One version, asked for in many ways. 2.1 is not 2.10
  for (const args of [{ version: '2.18.0.0' }, { version: 'v2.18.0.0' }, { query: 'what changed in 2.18.0.0' }, { query: "what's new in v2.18.0.0?" }, { query: 'whats new in v2.18.0.0' }]) {
    assert.deepEqual(versions(await updates({ ...args, channel: 'changelogs' })), ['v2.18.0.0']);
  }
  for (const args of [{ version: '2.1' }, { query: 'what changed in version 2.1?' }, { query: 'update 2.1' }]) {
    const found = versions(await updates({ ...args, channel: 'changelogs', limit: 100 }));
    assert.ok(found.length > 1 && found.every((version) => version.startsWith('v2.1.')));
  }
  assert.deepEqual(versions(await updates({ version: '2.10.0.0', channel: 'changelogs' })), ['v2.10.0']);
  assert.equal((await updates({ version: '99.1' })).found, 0);
  assert.equal((await updates({ query: '1.5 seconds' })).searched.version, undefined);

  // Several versions, and everything after one
  assert.deepEqual(versions(await updates({ query: 'compare v2.17.0.0 and v2.18.0.0', channel: 'changelogs' })), ['v2.18.0.0', 'v2.17.0.0']);
  const { searched } = await updates({ query: 'what changed since v2.18.0.0' });
  assert.deepEqual(searched, { from: '2026-06-28', to: UNTIL, sort: 'newest' });
  for (const query of ['between v2.17.0.0 and v2.18.0.0', 'What changed after 2.17.0.0 but before 2.18.0.0?']) {
    const { from, to } = (await call('search_changelog', { query })).data().searched;
    assert.deepEqual([from, to], ['2026-03-24', '2026-06-28'], query);
  }

  // News call a big update by its name, sneak peeks come before it
  assert.match((await updates({ version: '2.18.0.0', channel: 'news' })).posts[0].text, /COMPILATION UPDATE/);
  assert.match((await updates({ query: 'sneak peeks of 2.19.0.0' })).note, /came out on 2026-10-11/);


  // The first post of a version tells when it came out and what it brought, also when many fixes followed
  for (const args of [{ version: '2.18' }, { query: 'When was 2.18 released?' }, { query: 'release date of version 2.18' }]) {
    const { posts, note } = await updates(args);
    assert.equal(posts[0].version, 'v2.18.0.0');
    assert.match(note, /v2\.18\.0\.0 came out on 2026-06-28/);
  }
  assert.equal((await updates({ query: 'latest 2.18 version' })).posts[0].version, 'v2.18.3.1');
  // Other words don't hide the posts of a version
  for (const query of ['patch notes 2.17.0.0', 'List all changes in 2.17.0.0', 'xylophone 2.17.0.0']) assert.deepEqual(versions(await updates({ query })), ['v2.17.0.0'], query);

  // Days, the last one included
  const may = await updates({ channel: 'news', from: '2026-05', to: '2026-05-12' });
  assert.ok(may.found && may.posts.every((post) => post.channel === 'news' && post.date >= '2026-05-01' && post.date <= '2026-05-12'));
  assert.ok(may.posts.some((post) => post.date === '2026-05-12'));
  const all = (await updates({ limit: 1 })).found;
  assert.equal((await updates({ to: '2024' })).found + (await updates({ from: '2025' })).found, all);
  assert.match((await updates({ query: 'what was new in December 2025' })).note, /only work in "from" and "to"/);
  const december = await updates({ from: '2025-12', to: '2025-12' });
  assert.deepEqual((await updates({ query: 'what was new in December 2025', from: '2025-12', to: '2025-12' })).posts, december.posts);
  assert.equal((await updates({ query: 'any news about attributes' })).posts[0].version, 'v2.19.0.0');

  // Answers show what they belong to
  assert.match((await updates({ query: 'now closed', from: '2026-01', to: '2026-01' })).posts[0].reply_to.url, /^https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+$/);

  assert.match((await call('search_changelog', { from: '11.10.2026' })).text, /has to be a day such as/);
  assert.match((await call('search_changelog', { to: '2026-02-30' })).text, /"to" has to be a day/);
  assert.match((await call('search_changelog', { from: '2026-10', to: '2026-09' })).text, /is after "to"/);
  assert.match((await call('search_changelog', { version: 'latest' })).text, /has to look like/);
});

test('search_changelog lists the newest posts', async (t) => {
  const { call } = connect(t);
  const updates = async (args) => (await call('search_changelog', args)).data();
  const newest = await updates({});
  assert.equal(newest.posts.length, 10);
  assert.equal(newest.shown, 10);
  assert.ok(newest.posts.every((post, i) => !i || post.date <= newest.posts[i - 1].date));
  assert.match(newest.posts_until, /^\d{4}-\d\d-\d\d$/);
  const last = (await updates({ channel: 'changelogs', limit: 50 })).posts.find((post) => post.version);
  assert.equal(newest.newest_version, `${last.version} (${last.date})`);

  for (const query of ['what is new?', "What's new in CatWeb?", 'What’s in the latest update', 'newest version', 'recent changes', 'when was the last update']) {
    const { posts, note } = await updates({ query });
    assert.deepEqual(posts, newest.posts, query);
    assert.equal(note, undefined);
  }
  assert.match((await updates({ query: '???' })).note, /names nothing to search for/);
  assert.equal((await updates({ query: 'What was the first version of CatWeb?', channel: 'changelogs' })).posts[0].version, 'v1.0.1');
  assert.ok((await updates({ query: 'latest sneak peeks' })).posts.every((post) => post.channel === 'sneak-peeks'));

  // Long lists stay short enough for an answer
  const { text } = await call('search_changelog', { limit: 100 });
  assert.ok(text.length < 80_000);
});

test('templates can be filtered and fetched', async (t) => {
  const { ask, call } = connect(t);
  const jexx = (await call('search_templates', { author: 'jexx', limit: 2 })).data();
  assert.equal(jexx.templates.length, 2);
  assert.ok(jexx.found > 2);
  assert.ok((await call('search_templates', { type: 'upload-code', limit: 100 })).data().templates.every((item) => item.upload_code));
  assert.ok((await call('search_templates', { tag: 'UI', category: 'component' })).data().templates.every((item) => item.category === 'component'));

  const { result } = await ask('tools/call', { name: 'get_template', arguments: { slug: 'caesar-cipher', format: 'json' } });
  const file = fs.readFileSync(new URL('../../library/caesar-cipher/content.json', import.meta.url), 'utf8');
  assert.equal(result.content[1].text, file);
  assert.match(JSON.parse(result.content[0].text).credits, /dirt\.nation/);

  const long = (await call('get_template', { slug: 'arthemys-vm-software', format: 'json' })).data();
  assert.match(long.note, /full: true/);
  const full = await ask('tools/call', { name: 'get_template', arguments: { slug: 'arthemys-vm-software', format: 'json', full: true } });
  assert.ok(full.result.content[1].text.length > 100_000);
  const code = (await call('get_template', { slug: 'animatorrbx' })).data();
  assert.match(code.upload_code, /^\w{6}$/);
  assert.equal((await call('get_template', { slug: '../../etc' })).isError, true);

  assert.ok(JSON.parse(result.content[0].text).stats.elements > 0);
  const overview = (await call('search_templates')).data();
  assert.ok(overview.found >= 81);
  assert.ok(overview.authors['@dirt.nation'] >= 1);
  assert.ok(Object.keys(overview.tags).length > 20);
  assert.match((await call('get_doc')).data().catweb_version, /^v2\./);
});

test('text becomes a code for the decoder and comes back', async (t) => {
  const { ask, call } = connect(t);
  const { content, isError } = await call('encode_text', { text: 'Cat (1)\n' });
  assert.equal(isError, false);
  const [first, code, use] = content.map((part) => part.text);
  assert.match(first.split('\n')[0], /imported the decoder .* Import .* RlBByg/);
  assert.equal(code, '03306909101080980902640');
  assert.match(use, /page\.label\.text = d\("…"\)/);
  assert.match(use, /names = split\(d\("…"\), ","\)/);
  assert.match(use, /encoded\(\["apple", "banana", "cherry"\]\)/);
  assert.equal((await call('decode_text', { code })).text, 'Cat (1)\n');

  // The message it prepares the AI for is the one that comes, once per page
  for (const value of [`d("${code}")`, 'encoded("Cat") + encoded("Dog")']) {
    const built = (await call('code_to_json', { code: `site("A")\nText label("")\nscript s:\n    when loaded:\n        page.label.text = ${value}`, with_json: false })).data();
    assert.equal(built.warnings.length, 1);
    assert.match(built.warnings[0], /Import the script "Text Encoder\/Decoder" .* upload code RlBByg/);
  }
  assert.match((await call('validate_page_or_script', { content: 'when loaded:\n    log(encoded("Cat"))' })).text, /RlBByg/);
  assert.match((await call('get_doc', { name: 'Assets', section: '4.4' })).text, /file-antipiracy\.rbx/);
  assert.match((await call('get_template', { slug: 'text-encoder-decoder' })).text, /"upload_code": "RlBByg"/);

  for (const [args, message] of [[{ text: 'Hi 😀' }, /no number for: 😀/], [{ text: '5%' }, /shows % twice/], [{}, /needs "text"/]]) {
    const wrong = await call('encode_text', args);
    assert.equal(wrong.isError, true);
    assert.match(wrong.text, message);
  }
  assert.equal((await call('decode_text', { code: '12 34' })).isError, true);
  // A code that somebody else made can show something else than it was made for
  for (const code of ['01130118060', '09809901110']) assert.match((await call('decode_text', { code })).text, /does not show the text that was meant/);
  const { tools } = (await ask('tools/list')).result;
  const { description } = tools.find((tool) => tool.name === 'encode_text');
  for (const limit of [/Only for words the owner/, /what users type/, /broadcasts/, /right to block/]) assert.match(description, limit);
});

test('wrong arguments are explained', async (t) => {
  const { call } = connect(t);
  assert.match((await call('search_docs', {})).text, /needs "query"/);
  assert.match((await call('search_docs', { query: 'a', limit: 0 })).text, /1 to 100/);
  assert.match((await call('search_icons_and_sounds', { query: 'a', kind: 'x' })).text, /icons, sounds/);
  assert.match((await call('search_docs', { q: 'a' })).text, /no argument "q"/);
  assert.match((await call('search_docs', { query: 5 })).text, /has to be a string/);
  assert.equal((await call('search_templates', { tag: '', author: null })).isError, false);
});

test('without a connection the answer says so', async (t) => {
  const { call } = connect(t, 'http://localhost:1/');
  const answer = await call('get_doc');
  assert.equal(answer.isError, true);
  assert.match(answer.text, /Could not reach http:\/\/localhost:1\/mcp\/index\.json/);
});

test('many requests at once share one download', async (t) => {
  let downloads = 0;
  const count = (request) => { downloads += request.url === '/mcp/index.json'; };
  website.on('request', count);
  t.after(() => website.off('request', count));
  const { call } = connect(t);
  const answers = await Promise.all(Array.from({ length: 30 }, () => call('get_doc')));
  assert.ok(answers.every((answer) => !answer.isError));
  assert.equal(downloads, 1);
});

test('it ends when the app closes the connection', async (t) => {
  const { ask, call, child } = connect(t);
  await ask('ping');
  await call('get_doc');
  const ended = new Promise((resolve) => { child.on('exit', resolve); });
  child.stdin.end();
  assert.equal(await Promise.race([ended, new Promise((resolve) => { setTimeout(resolve, 3000, 'still running').unref(); })]), 0);
});
