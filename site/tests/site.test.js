/** Builds the website into a temporary folder and checks what comes out. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { loadLibrary, parseInfo, readTemplate } from '../../tools/library.js';
import { prepare, search } from '../../mcp/search.js';
import { buildSite, importsOf } from '../build.js';
import { anchor, changelogToMarkdown, renderMarkdown, repoTarget } from '../markdown.js';
import { CHANNELS } from '../updates.js';

let out;
let built;
const page = (file) => fs.readFileSync(path.join(out, file), 'utf8');

before(() => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'catweb-site-'));
  built = buildSite(out);
});
after(() => fs.rmSync(out, { recursive: true, force: true }));

test('links between the documents lead somewhere', () => {
  assert.deepEqual(built.problems, []);
});

test('the Web Runner is the start page, unchanged', () => {
  for (const file of ['index.html', 'bundle.js', 'css/tokens.css']) assert.equal(page(file), fs.readFileSync(`web-runner/${file}`, 'utf8'));
});

test('the scripts of the website find each other and the parts of the Web Runner', () => {
  const missing = [];
  const seen = new Set();
  const follow = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, address] of page(file).matchAll(/^import .*?'(\.[^']+)';$/gm)) {
      const target = path.posix.join(path.posix.dirname(file), address);
      if (fs.existsSync(path.join(out, target))) follow(target);
      else missing.push(`${file}: ${address}`);
    }
  };
  for (const file of ['site.js', 'gallery.js', 'scripts.js', 'assets.js']) follow(`site/${file}`);
  assert.deepEqual(missing, []);
  assert.ok(seen.has('src/ui/menu.js'));
});

test('every page wears the styles of the Web Runner', () => {
  for (const file of ['docs/index.html', 'docs/mcp.html', 'library/index.html', 'library/archemysrbx/index.html', 'asset-library/index.html']) {
    for (const name of ['tokens', 'base', 'studio']) assert.match(page(file), new RegExp(`<link rel="stylesheet" href="[./]+css/${name}\\.css">`), file);
  }
  const own = page('site/site.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(own.match(/#[0-9a-f]{3,8}\b(?![\w-]*[ ,.:>{])|\b(?:rgb|hsl|oklch)a?\(/gi) ?? [], [], 'colours belong into web-runner/css/tokens.css');
});

test('every address in the pages exists', () => {
  const missing = new Set();
  const visit = (folder) => {
    for (const entry of fs.readdirSync(path.join(out, folder), { withFileTypes: true })) {
      const file = path.posix.join(folder, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.name.endsWith('.html') && file !== 'index.html') {
        for (const [, address] of page(file).matchAll(/ (?:href|src)="([^"#]+)/g)) {
          if (/^(https?|mailto):/.test(address)) continue;
          const target = path.posix.join(path.posix.dirname(file), decodeURIComponent(address.split('?')[0].replace(/&amp;/g, '&')));
          const full = path.join(out, target);
          if (!fs.existsSync(full) || (fs.statSync(full).isDirectory() && !fs.existsSync(path.join(full, 'index.html')))) missing.add(`${file}: ${address}`);
        }
        for (const [, address] of page(file).matchAll(/ href="[^"]*\?url=([^"&]+)"/g)) {
          if (!fs.existsSync(path.join(out, decodeURIComponent(address)))) missing.add(`${file}: ${address}`);
        }
      }
    }
  };
  visit('');
  assert.deepEqual([...missing], []);
});

test('every template has a card, a page and its unchanged files', () => {
  const gallery = page('library/index.html');
  const templates = loadLibrary().map((entry) => entry.template);
  assert.equal(gallery.match(/<li class="wr-card" data-slug=/g).length, templates.length);
  for (const { slug, hasJson } of templates) {
    assert.match(page(`library/${slug}/index.html`), /<h1[ >]/);
    if (hasJson) assert.equal(page(`library/${slug}/content.json`), fs.readFileSync(`library/${slug}/content.json`, 'utf8'));
  }
});

test('the index of the search has all documents and templates', () => {
  const index = JSON.parse(page('mcp/index.json'));
  assert.equal(index.format, 1);
  assert.equal(index.templates.length, built.templates);
  assert.equal(index.docs.length, built.pages);
  for (const doc of index.docs) assert.equal(doc.sections.map((section) => section.text).join(''), page(doc.url.replace('.html', '.md')));
  const [first] = search(prepare(index), 'uigradient');
  assert.equal(first.entry.section.id, 'uigradient');
  assert.ok(first.snippet.length <= 230);
});

test('the posts of the Discord are complete, in the order of time, and about nobody else', () => {
  const { format, until, posts } = JSON.parse(page('mcp/updates.json'));
  assert.equal(format, 1);
  assert.match(until, /^\d{4}-\d\d-\d\d$/);
  for (const name of CHANNELS) {
    const { messages } = JSON.parse(fs.readFileSync(`guild/json/${name}.json`, 'utf8'));
    assert.equal(posts.filter((post) => post.channel === name).length, messages.length);
  }
  assert.ok(posts.every((post, i) => !i || post.date >= posts[i - 1].date));
  assert.ok(posts.filter((post) => post.channel === 'changelogs').filter((post) => post.version).length > 190);
  // Whoever reacted is in the export, but not on the website
  const known = new Set(posts.flatMap(Object.keys));
  assert.deepEqual([...known].sort(), ['author', 'channel', 'date', 'files', 'links', 'reply_to', 'text', 'url', 'version']);
  assert.doesNotMatch(page('mcp/updates.json'), /avatars|"users"/);
});

test('the package holds the server, the command line and what they import', () => {
  const files = execFileSync('tar', ['-tzf', 'mcp/catweb-mcp.tgz'], { cwd: out, encoding: 'utf8' }).trim().split('\n').sort();
  const wanted = ['README.md', 'package.json', 'mcp/package.json', ...importsOf('mcp/server.js'), ...importsOf('tools/catweb.js'), ...['index.html', 'bundle.js', 'favicon.svg', 'css', 'fonts'].flatMap((name) => (fs.statSync(`web-runner/${name}`).isDirectory() ? fs.readdirSync(`web-runner/${name}`).map((file) => `${name}/${file}`) : [name])).map((name) => `web-runner/${name}`)];
  assert.deepEqual(files, [...new Set(wanted)].map((file) => `package/${file}`).sort());
  assert.ok(files.every((file) => !/\.test\.|\/ui\//.test(file)));
  // Started from the package, without the repository around it
  const folder = path.join(out, 'unpacked');
  fs.mkdirSync(folder);
  execFileSync('tar', ['-xzf', '../mcp/catweb-mcp.tgz'], { cwd: folder });
  fs.writeFileSync(path.join(folder, 'page.catweb'), 'Text("Hi")');
  execFileSync(process.execPath, ['package/tools/catweb.js', 'build', 'page.catweb'], { cwd: folder });
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, 'page.json'), 'utf8'))[0].text, 'Hi');
  assert.match(execFileSync(process.execPath, ['package/mcp/server.js', '--version'], { cwd: folder, encoding: 'utf8' }), /^\d/);
});

test('Markdown: anchors as on GitHub, HTML is shown as text', () => {
  const used = new Map();
  assert.equal(anchor('Tips & Tricks', used), 'tips--tricks');
  assert.equal(anchor('Tips & Tricks', used), 'tips--tricks-1');
  assert.equal(anchor('7.7 Actions — Looks 🎨', used), '77-actions--looks-');
  const { html, sections } = renderMarkdown('# A\n\nGet <any> <script>alert(1)</script> [x](javascript:alert(1)) [y](data:text/html,1)\n\n> [!NOTE]\n> Hi\n\n## `B` c\n\n```json\n{"a": "<b>", "c": 1}\n```\n');
  assert.doesNotMatch(html, /<script|<any|javascript:|data:/);
  assert.match(html, /&lt;any&gt;/);
  assert.match(html, /<aside class="callout is-note"><strong>Note<\/strong><p>Hi<\/p>/);
  assert.match(html, /<span class="is-property">&quot;a&quot;<\/span>: <span class="is-string">&quot;&lt;b&gt;&quot;<\/span>/);
  const tricky = '<img/src=x onerror=alert(1)>';
  assert.doesNotMatch(renderMarkdown(`## <kbd>${tricky}</kbd>\n\nPress <kbd>${tricky}</kbd>\n\n| a |\n|---|\n| <code>${tricky} |\n`).html, /<img/);
  assert.equal(renderMarkdown('<!-- note --> Text').html.trim(), 'Text');
  assert.deepEqual(sections.map(({ id, title, level }) => [id, title, level]), [['a', 'A', 1], ['b-c', 'B c', 2]]);
});

test('links in repository files are found from the file they are in', () => {
  assert.deepEqual(repoTarget('../docs/CODE.md#x', 'game/UIGPT.md'), { file: 'docs/CODE.md', hash: 'x' });
  assert.deepEqual(repoTarget('#top', 'game/UIGPT.md'), { file: 'game/UIGPT.md', hash: 'top' });
  assert.equal(repoTarget('https://example.com', 'README.md'), null);
  assert.equal(repoTarget('a%zz', 'README.md').file, 'a%zz');
});

test('the changelog starts with the newest version and has no Discord leftovers', () => {
  const text = changelogToMarkdown('====================\n[01.02.2025 10:00] someone\n**v1.0**\n\n- a (https://discord.com/channels/1/2)\n- https://discord.com/channels/1/3\n- [b](https://discord.com/channels/1/4)\n**Removed:**\n- d\n\n{Reactions}\n👍 (4)\n\n[03.02.2025 10:00] someone\n**v1.1** Big one\n- c\n\n====================\nExported 2 message(s)\n');
  assert.equal(text, '# Changelog\n\n## v1.1\n\n3 February 2025\n\nBig one\n\n- c\n\n## v1.0\n\n1 February 2025\n\n- a ([thread](https://discord.com/channels/1/2))\n- [Thread on Discord](https://discord.com/channels/1/3)\n- [b](https://discord.com/channels/1/4)\n\n**Removed:**\n- d\n');
});

test('the template check finds mistakes', () => {
  assert.throws(() => parseInfo('title: x'), /start with/);
  assert.deepEqual(parseInfo('---\ntitle: "a \\"b\\""\ntags: [x, "y z"]\nauthor: me  # note\n---\nText\n'), { data: { title: 'a "b"', tags: ['x', 'y z'], author: 'me' }, body: 'Text' });
  const folder = path.join(out, 'Bad Name');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'info.md'), '---\ntitle: [a, b]\ncategory: "thing"\ntags: a\ntype: "upload-code"\n---\n');
  fs.writeFileSync(path.join(folder, 'content.json'), '[]');
  fs.writeFileSync(path.join(folder, 'notes.txt'), '');
  fs.mkdirSync(path.join(folder, 'preview.webp'));
  const { problems, template } = readTemplate(folder);
  assert.equal(template.title, 'a, b');
  assert.equal(template.hasPreview, false);
  for (const part of ['kebab-case', 'notes.txt', '"author" is missing', '"catweb_version" is missing', 'category "thing"', '"tags" has to be a list', 'no CatWeb element', '"title" has to be one text', 'preview.webp has to be a normal file', 'type is "upload-code"']) {
    assert.ok(problems.some((problem) => problem.includes(part)), `${part} not in ${problems}`);
  }
});

test('a template shows its scripts as code and as blocks, and only the beginning of long ones', () => {
  const html = page('library/arthemys-vm-software/index.html');
  assert.match(html, /<section class="script is-long" data-script="\d+" data-view="code">/);
  assert.match(html, /data-view-as="blocks"/);
  assert.match(html, /class="wr-btn is-main is-large" href="[^"]*\?url=library\/arthemys-vm-software/);
  assert.match(html, /site\/scripts\.js/);
});
