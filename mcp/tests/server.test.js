/** Starts the MCP server as an app would and talks to it over stdin and stdout. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
function connect(t, site = address) {
  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, CATWEB_SITE_URL: site }, stdio: ['pipe', 'pipe', 'inherit'] });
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
  assert.deepEqual(list.tools.map((tool) => tool.name), ['search', 'get_doc', 'build_page', 'page_to_code', 'search_updates', 'find_templates', 'get_template', 'list_tags', 'list_authors', 'stats']);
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
  const answer = (await ask('tools/call', { _meta: MODERN, name: 'stats', arguments: {} })).result;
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
    { jsonrpc: '2.0', id: 'gone', method: 'tools/call', params: { name: 'stats' } },
    { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'gone' } }
  ].map((message) => JSON.stringify(message)).join('\n'));
  await ask('tools/call', { name: 'stats' });
  assert.ok(!received.some((message) => message.id === 'gone'));
});

test('search finds sections and templates', async (t) => {
  const { call } = connect(t);
  const first = async (query, kind) => (await call('search', { query, ...(kind && { kind }) })).data()[0];
  assert.equal((await first('UIStroke stroke_type')).section, 'uistroke');
  assert.equal((await first('cookies gamepass')).section, 'cookies');
  assert.equal((await first('gif runner')).slug, 'gif-runner');
  assert.equal((await first('caesar', 'templates')).slug, 'caesar-cipher');
  assert.ok((await call('search', { query: 'button', kind: 'docs', limit: 3 })).data().every((item) => item.kind === 'doc'));
  assert.equal((await call('search', { query: 'button', limit: 3 })).data().length, 3);
  assert.deepEqual((await call('search', { query: 'qqqzzzxxx' })).data(), []);
  assert.deepEqual((await call('search', { query: '???' })).data(), []);
});

test('pages: code becomes JSON and comes back', async (t) => {
  const { call } = connect(t);
  const built = await call('build_page', { code: 'site("Shop")\ninclude "a.catweb"', files: { 'a.catweb': 'Button buy("Buy")\nscript:\n  when page.buy.pressed:\n    coins = 1' } });
  assert.equal(built.isError, false);
  assert.deepEqual([built.data().elements, built.data().scripts], [1, 1]);
  const json = built.content[1].text;
  assert.doesNotMatch(json, /coins/);
  assert.match((await call('page_to_code', { json })).text, /^site\("Shop".*\n\nButton buy\("Buy"\)/);
  assert.equal((await call('build_page', { code: 'Frame()', check_only: true })).content.length, 1);
  const wrong = await call('build_page', { code: 'Frame()\nFrame(sise=1)' });
  assert.equal(wrong.isError, true);
  assert.match(wrong.text, /2:7: Frame has no “sise”/);
  for (const files of ['x', ['x'], { a: 1 }]) assert.equal((await call('build_page', { code: 'Frame()', files })).isError, true);
  assert.match((await call('page_to_code', { json: '{' })).text, /no JSON/);
  assert.match((await call('page_to_code', { json: '{}' })).text, /no CatWeb elements/);
  assert.match((await call('get_template', { slug: 'gif-runner', format: 'code' })).content[1].text, /^Folder\(/);
  assert.match((await call('get_doc', { name: 'PageCode' })).text, /^# Page Code/);
});

test('questions in full sentences find the right section', async (t) => {
  const { call } = connect(t);
  const top = async (query) => (await call('search', { query, limit: 5 })).data().map((item) => item.section ?? item.slug);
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

test('search_updates finds out when something came out', async (t) => {
  const { call } = connect(t);
  const updates = async (args) => (await call('search_updates', { to: UNTIL, ...args })).data();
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

test('search_updates knows versions, channels and days', async (t) => {
  const { call } = connect(t);
  const updates = async (args) => (await call('search_updates', { to: UNTIL, ...args })).data();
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
    const { from, to } = (await call('search_updates', { query })).data().searched;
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

  assert.match((await call('search_updates', { from: '11.10.2026' })).text, /has to be a day such as/);
  assert.match((await call('search_updates', { to: '2026-02-30' })).text, /"to" has to be a day/);
  assert.match((await call('search_updates', { from: '2026-10', to: '2026-09' })).text, /is after "to"/);
  assert.match((await call('search_updates', { version: 'latest' })).text, /has to look like/);
});

test('search_updates lists the newest posts', async (t) => {
  const { call } = connect(t);
  const updates = async (args) => (await call('search_updates', args)).data();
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
  const { text } = await call('search_updates', { limit: 100 });
  assert.ok(text.length < 80_000);
});

test('templates can be filtered and fetched', async (t) => {
  const { ask, call } = connect(t);
  const jexx = (await call('find_templates', { author: 'jexx', limit: 2 })).data();
  assert.equal(jexx.templates.length, 2);
  assert.ok(jexx.found > 2);
  assert.ok((await call('find_templates', { type: 'upload-code', limit: 100 })).data().templates.every((item) => item.upload_code));
  assert.ok((await call('find_templates', { tag: 'UI', category: 'component' })).data().templates.every((item) => item.category === 'component'));

  const { result } = await ask('tools/call', { name: 'get_template', arguments: { slug: 'caesar-cipher' } });
  const file = fs.readFileSync(new URL('../../library/caesar-cipher/content.json', import.meta.url), 'utf8');
  assert.equal(result.content[1].text, file);
  assert.match(JSON.parse(result.content[0].text).credits, /dirt\.nation/);

  const long = (await call('get_template', { slug: 'arthemys-vm-software' })).data();
  assert.match(long.note, /full: true/);
  const full = await ask('tools/call', { name: 'get_template', arguments: { slug: 'arthemys-vm-software', full: true } });
  assert.ok(full.result.content[1].text.length > 100_000);
  const code = (await call('get_template', { slug: 'animatorrbx' })).data();
  assert.match(code.upload_code, /^\w{6}$/);
  assert.equal((await call('get_template', { slug: '../../etc' })).isError, true);

  const total = (await call('stats')).data();
  assert.ok(total.templates >= 81);
  assert.match(total.catweb_version, /^v2\./);
  assert.ok((await call('list_authors')).data()['@dirt.nation'] >= 1);
  assert.ok(Object.keys((await call('list_tags')).data()).length > 20);
});

test('wrong arguments are explained', async (t) => {
  const { call } = connect(t);
  assert.match((await call('search', {})).text, /needs "query"/);
  assert.match((await call('search', { query: 'a', limit: 0 })).text, /1 to 100/);
  assert.match((await call('search', { query: 'a', kind: 'x' })).text, /all, docs, templates/);
  assert.match((await call('search', { q: 'a' })).text, /no argument "q"/);
  assert.match((await call('search', { query: 5 })).text, /has to be a string/);
  assert.equal((await call('find_templates', { tag: '', author: null })).isError, false);
});

test('without a connection the answer says so', async (t) => {
  const { call } = connect(t, 'http://localhost:1/');
  const answer = await call('stats');
  assert.equal(answer.isError, true);
  assert.match(answer.text, /Could not reach http:\/\/localhost:1\/mcp\/index\.json/);
});

test('many requests at once share one download', async (t) => {
  let downloads = 0;
  const count = (request) => { downloads += request.url === '/mcp/index.json'; };
  website.on('request', count);
  t.after(() => website.off('request', count));
  const { call } = connect(t);
  const answers = await Promise.all(Array.from({ length: 30 }, () => call('stats')));
  assert.ok(answers.every((answer) => !answer.isError));
  assert.equal(downloads, 1);
});

test('it ends when the app closes the connection', async (t) => {
  const { ask, call, child } = connect(t);
  await ask('ping');
  await call('stats');
  const ended = new Promise((resolve) => { child.on('exit', resolve); });
  child.stdin.end();
  assert.equal(await Promise.race([ended, new Promise((resolve) => { setTimeout(resolve, 3000, 'still running').unref(); })]), 0);
});
