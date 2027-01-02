/**
 * Builds the whole website: the Web Runner, the docs, the templates, the icons and sounds, and the
 * files of the MCP server.
 *
 *   npm run build:site            into _site/
 *   node site/build.js some/dir
 *
 * All pages use the styles and parts of the Web Runner, which lies at the root of the website.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LIBRARY_DIR, isFile, loadLibrary } from '../tools/library.js';
import { scriptsOf } from './code.js';
import { assetsPage, docPage, docsHome, galleryPage, templatePage } from './layout.js';
import { changelogToMarkdown, decode, renderMarkdown, repoTarget } from './markdown.js';
import { GITHUB_PAGES, PAGES, REPO_URL, SITE_URL } from './pages.js';
import { CHANNELS, collectUpdates } from './updates.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_FORMAT = 1;
const SERVER_FILES = ['mcp/server.js', 'tools/catweb.js'];
/** The Web Runner, which the server draws pages with */
const RUNNER_FILES = ['index.html', 'bundle.js', 'favicon.svg', 'css', 'fonts'].map((name) => `web-runner/${name}`);
/** What the website gets as it is: [from, to] */
const COPIES = [
  ...['index.html', 'bundle.js', 'favicon.svg', 'css', 'fonts', 'src'].map((name) => [`web-runner/${name}`, name]),
  ['asset-library', 'asset-library'],
  ['site/assets', 'site'],
  ['mcp/search.js', 'site/search.js'],
  // Pages people open in the Web Runner with ?url=
  ['skills/catweb/examples', 'skills/catweb/examples'],
  ['tools/test_fixtures', 'tools/test_fixtures']
];
/** The scripts of the website find the parts of the Web Runner at other addresses than in the repository. */
const ADDRESSES = [['../../web-runner/', '../'], ['../../mcp/search.js', './search.js']];

/** The texts name the address on GitHub Pages. Elsewhere the website names its own. */
const here = (text) => text.replaceAll(GITHUB_PAGES, SITE_URL);
/** Git on Windows can write other line ends than there are in the repository. */
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
const exists = (file) => fs.existsSync(path.join(ROOT, file));

function writer(out) {
  return (file, content) => {
    const target = path.join(out, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
}

/** What a program of the repository needs: the file and everything it imports. */
export function importsOf(file, found = new Set()) {
  if (found.has(file)) return found;
  found.add(file);
  for (const [, name] of read(file).matchAll(/^(?:import|export|\}).*? from '(\.[^']+)';?\r?$/gm)) importsOf(path.posix.join(path.posix.dirname(file), name), found);
  return found;
}

/**
 * Packs the MCP server and the command line for page code the way `npm publish` would, so npx can
 * install them from the website. The files lie as in the repository, so their imports fit.
 */
function packServer(out) {
  const folder = path.join(out, 'mcp');
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'catweb-pack-'));
  fs.mkdirSync(folder, { recursive: true });
  const files = [...SERVER_FILES.flatMap((file) => [...importsOf(file)]).map((file) => [file, file]), ['mcp/package.json', 'mcp/package.json'], ['mcp/package.json', 'package.json'], ['mcp/README.md', 'README.md']];
  for (const [from, to] of files) {
    fs.mkdirSync(path.dirname(path.join(staging, to)), { recursive: true });
    fs.writeFileSync(path.join(staging, to), here(read(from)));
  }
  for (const file of RUNNER_FILES) fs.cpSync(path.join(ROOT, file), path.join(staging, file), { recursive: true });
  const windows = process.platform === 'win32';
  const [{ filename }] = Object.values(JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', windows ? `"${folder}"` : folder], { cwd: staging, encoding: 'utf8', shell: windows, stdio: ['ignore', 'pipe', 'pipe'] }))); // a list up to npm 11, an object since npm 12
  fs.renameSync(path.join(folder, filename), path.join(folder, 'catweb-mcp.tgz'));
  fs.rmSync(staging, { recursive: true, force: true });
}

/**
 * @param {string} out - folder to write to
 * @returns {{ problems: string[], pages: number, templates: number }} problems: links that lead nowhere
 */
export function buildSite(out) {
  const write = writer(out);
  for (const [from, to] of COPIES) fs.cpSync(path.join(ROOT, from), path.join(out, to), { recursive: true });
  for (const name of fs.readdirSync(path.join(out, 'site')).filter((file) => file.endsWith('.js'))) {
    write(`site/${name}`, ADDRESSES.reduce((text, [from, to]) => text.replaceAll(from, to), fs.readFileSync(path.join(out, 'site', name), 'utf8')));
  }
  const problems = [];
  const pages = PAGES.filter((page) => exists(page.file));
  const templates = loadLibrary().map((entry) => entry.template);
  const pageOf = new Map(pages.map((page) => [page.file, page]));
  const anchors = new Map();
  const wanted = [];

  /** Web address for a link in a repository file, seen from a page `depth` folders below the site. */
  const linkFrom = (file, root) => (href) => {
    const target = repoTarget(href, file);
    if (!target) return href;
    const hash = target.hash ? `#${target.hash}` : '';
    if (target.file === file) return hash || '#';
    const page = pageOf.get(target.file);
    if (page) {
      if (target.hash) wanted.push({ from: file, page: page.file, hash: target.hash });
      return `${root}docs/${page.slug}.html${hash}`;
    }
    if (target.file === 'web-runner') return root;
    if (target.file === 'library' || target.file === 'asset-library') return `${root}${target.file}/`;
    const template = /^library\/([a-z0-9][^/]*)$/.exec(target.file);
    if (template && exists(target.file)) return `${root}${target.file}/`;
    if (!exists(target.file)) {
      problems.push(`${file}: the link to ${href} leads nowhere`);
      return `${REPO_URL}/blob/main/${target.file}${hash}`;
    }
    const kind = fs.statSync(path.join(ROOT, target.file)).isDirectory() ? 'tree' : 'blob';
    return `${REPO_URL}/${kind}/main/${target.file}${hash}`;
  };

  // Docs
  const docs = pages.map((page) => {
    // The lines between --- at the top of a skill are for the app that loads it
    const source = page.kind === 'changelog' ? changelogToMarkdown(read(page.file)) : here(read(page.file).replace(/^---\n[\s\S]*?\n---\n+/, ''));
    const rendered = renderMarkdown(source, { link: linkFrom(page.file, '../'), catweb: page.catweb });
    anchors.set(page.file, new Set(rendered.headings.map((heading) => heading.id)));
    for (const match of rendered.html.matchAll(/ href="#([^"]+)"/g)) wanted.push({ from: page.file, page: page.file, hash: match[1] });
    write(`docs/${page.slug}.md`, source);
    return { page, rendered };
  });
  for (const { page, rendered } of docs) write(`docs/${page.slug}.html`, docPage({ page, pages, rendered }));
  const catwebVersion = /\*\*Current Version:\*\* (v[\d.]+)/.exec(read('game/CatDocs.md'))?.[1] ?? '';
  const [icons, sounds] = ['icons', 'sounds'].map((name) => JSON.parse(read(`asset-library/${name}.json`)).length);
  const counts = { templates: templates.length, icons, sounds };
  write('docs/index.html', docsHome({ pages, catwebVersion, counts }));
  write('asset-library/index.html', assetsPage({ counts }));

  // Templates
  const pictureFirst = [...templates].sort((a, b) => b.hasPreview - a.hasPreview);
  write('library/index.html', galleryPage({ templates: pictureFirst }));
  for (const template of templates) {
    const folder = `library/${template.slug}`;
    const text = (source) => renderMarkdown(source, { link: linkFrom(`${folder}/info.md`, '../../') }).html;
    const credits = template.credits?.replace(/^# Credits\s*/, '');
    write(`${folder}/index.html`, templatePage({
      template,
      templates,
      scripts: template.hasJson ? scriptsOf(JSON.parse(read(`${folder}/content.json`))) : [],
      descriptionHtml: text(template.description),
      creditsHtml: credits ? text(credits).replace(/<(\/?)h2/g, '<$1h3').replace(/<a class="anchor".*?<\/a>/g, '') : ''
    }));
    for (const name of ['info.md', 'content.json', 'credits.md', 'preview.webp']) {
      const file = path.join(LIBRARY_DIR, template.slug, name);
      if (isFile(file)) fs.copyFileSync(file, path.join(out, folder, name));
    }
  }

  for (const { from, page, hash } of wanted) {
    if (!anchors.get(page).has(decode(hash))) problems.push(`${from}: ${page} has no heading #${hash}`);
  }

  // MCP server, and the index it shares with the search of the website
  packServer(out);
  // Vercel would answer /mcp with an index.json, in place of the server. vercel.json leads the old address here
  write(process.env.VERCEL ? 'mcp/search.json' : 'mcp/index.json', JSON.stringify({
    format: INDEX_FORMAT,
    site: SITE_URL,
    catwebVersion,
    docs: docs.map(({ page, rendered }) => ({
      id: page.id,
      title: page.title,
      about: page.about,
      url: `docs/${page.slug}.html`,
      ...(page.weight && { weight: page.weight }),
      sections: rendered.sections
    })),
    templates: templates.map(({ hasJson, hasPreview, ...template }) => ({
      ...template,
      content: hasJson ? `library/${template.slug}/content.json` : null,
      preview: hasPreview ? `library/${template.slug}/preview.webp` : null
    }))
  }));

  const updates = collectUpdates(CHANNELS.map((name) => JSON.parse(read(`guild/json/${name}.json`))));
  write('mcp/updates.json', JSON.stringify({ format: INDEX_FORMAT, ...updates }));

  write('llms.txt', `# CatWeb Docs

> CatWeb is a Roblox game where people build 2D websites. A page is one JSON file of UI elements and block scripts, never HTML, CSS, Lua or JavaScript. AI apps write it as page code, which a program turns into that JSON: ${SITE_URL}docs/page-code.md. These docs describe CatWeb ${catwebVersion}.

## Docs

${pages.map((page) => `- [${page.title}](${SITE_URL}docs/${page.slug}.md): ${page.about}`).join('\n')}
- [All posts](${SITE_URL}mcp/updates.json): changelogs, news and sneak peeks from the CatWeb Discord with their dates, as JSON

## Templates

- [All templates](${SITE_URL}mcp/index.json): JSON with the facts of ${templates.length} templates under "templates". The CatWeb JSON of each is at ${SITE_URL}library/<slug>/content.json

## Tools

- [MCP server](${SITE_URL}docs/mcp.md): search the docs, the templates and these posts from an AI app, and build pages from page code
- Command line: npx -y --allow-remote=root -p ${SITE_URL}mcp/catweb-mcp.tgz catweb build page.catweb
- [Web Runner](${SITE_URL}): opens a page with ?url=library/<slug>/content.json
`);

  return { problems, pages: pages.length, templates: templates.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = path.resolve(process.argv[2] ?? path.join(ROOT, '_site'));
  const { problems, pages, templates } = buildSite(out);
  for (const problem of problems) console.warn(`Warning: ${problem}`);
  console.log(`Built ${pages} documents and ${templates} templates into ${path.relative(process.cwd(), out) || '.'}`);
}
