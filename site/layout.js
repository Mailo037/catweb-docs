/**
 * The HTML of every page. All of them are the window of the Web Runner: its title bar, rail and
 * panels, with its classes from web-runner/css. Pages use relative addresses, so the website
 * works in any folder.
 */
import { codeHtml, escapeHtml } from './code.js';
import { icon } from './icon.js';
import { REPO_URL, SITE_URL } from './pages.js';

/** Theme and open panels, before anything is drawn. site/assets/window.js goes on from here. */
const START = `(function(d){function read(k){try{return JSON.parse(localStorage.getItem(k))||{}}catch(e){return{}}}
var t=read('catweb-runner:window').theme,w=read('catweb-docs:window'),n=matchMedia('(max-width: 1000px)').matches,s=d.dataset.side;
d.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
d.classList.toggle('no-sidebar',n?s!=='left':w.left===false);d.classList.toggle('no-properties',n?s!=='right':w.right===false)})(document.documentElement)`;

/** The parts of the website: [key, address, name, icon] */
const AREAS = [
  ['docs', 'docs/', 'Docs', 'page'],
  ['library', 'library/', 'Templates', 'grid'],
  ['icons', 'asset-library/', 'Icons', 'image'],
  ['sounds', 'asset-library/#sounds', 'Sounds', 'sound']
];

const attributes = (values) => Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== false && value !== '')
  .map(([name, value]) => ` ${name}="${value === true ? '' : escapeHtml(value)}"`).join('');

const iconButton = (name, label, more = {}, size = 18) => `<button class="wr-icon-btn${more.class ? ` ${more.class}` : ''}" type="button" aria-label="${label}"${attributes({ 'data-tip': label, ...more, class: undefined })}>${icon(name, size)}</button>`;

const row = ({ href, name, label, note, current, level }) => `<a class="wr-row${current ? ' is-selected' : ''}${level ? ` is-${level}` : ''}" href="${href}"${current ? ' aria-current="page"' : ''}>${name ? icon(name, 16) : ''}<span class="wr-row-label">${escapeHtml(label)}</span>${note ? `<span class="wr-row-note">${escapeHtml(note)}</span>` : ''}</a>`;

/** A panel beside the page. `side` is "left" or "right". */
const panel = (side, title, content, { label = title } = {}) => `<aside class="wr-side is-${side}" id="${side}" aria-label="${escapeHtml(label)}">
<header class="wr-side-head"><h2>${escapeHtml(title)}</h2>${iconButton('x', 'Close', { class: 'wr-phone-only', 'data-close': side, 'data-tip': null })}</header>
<div class="wr-side-content">${content}</div>
</aside>`;

/**
 * @param {object} page
 * @param {string} page.title
 * @param {string} page.description
 * @param {string} page.path - Address below the website
 * @param {string} page.root - The way from the page back to it, such as "../"
 * @param {string} page.area - Key of AREAS
 * @param {string} page.name - What the title bar calls it
 * @param {object} [page.menu] - What its menu offers, as data attributes: see `pageItems()` in assets/menus.js
 * @param {{ icon: string, name: string, html: string }} page.left
 * @param {{ icon: string, name: string, html: string }} [page.right]
 * @param {'left'|'right'} [page.side] - The panel that stays in a window with space for only one of them
 * @param {{ href: string, label: string, quiet?: boolean }} [page.run] - The blue button
 * @param {string} page.main
 */
export function layout({ title, description, path, root, area, name, menu = {}, left, right, side = 'left', run, main, image, kind = '', scripts = [] }) {
  const text = escapeHtml(description);
  const go = run ?? { href: root, label: 'Web Runner' };
  const panels = { left, right };
  return `<!DOCTYPE html>
<html lang="en" data-side="${side}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${text}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${text}">
<meta property="og:url" content="${SITE_URL}${path}">
${image ? `<meta property="og:image" content="${SITE_URL}${image}">\n<meta name="twitter:card" content="summary_large_image">\n` : ''}<meta name="color-scheme" content="dark light">
<link rel="canonical" href="${SITE_URL}${path}">
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<link rel="preload" href="${root}fonts/geist-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${root}css/tokens.css">
<link rel="stylesheet" href="${root}css/base.css">
<link rel="stylesheet" href="${root}css/studio.css">
<link rel="stylesheet" href="${root}site/site.css">
<script>${START}</script>
<script type="module" src="${root}site/site.js"></script>
${scripts.map((file) => `<script type="module" src="${root}site/${file}"></script>\n`).join('')}</head>
<body data-root="${root}">
<a class="skip wr-btn" href="#content">Skip to the content</a>
<div class="wr-app${kind ? ` is-${kind}` : ''}" data-mode="page">
<header class="wr-top">
<div class="wr-top-side"><a class="wr-logo" href="${root}docs/" aria-label="CatWeb Docs">${icon('logo', 24)}</a><button class="wr-doc" type="button" aria-haspopup="menu" data-page${attributes(menu)}><span>${escapeHtml(name)}</span>${icon('chevron-down', 16)}</button></div>
<nav class="wr-tabs wr-modes" aria-label="Website">${AREAS.map(([key, href, label, shape]) => `<a href="${root}${href}" data-area="${key}" data-tip="${label}"${key === area ? ' aria-current="page"' : ''}>${icon(shape)}<span>${label}</span></a>`).join('')}</nav>
<div class="wr-top-side is-end"><a class="wr-btn wr-run${go.quiet ? '' : ' is-main'}" href="${escapeHtml(go.href)}" data-tip="${escapeHtml(go.label)}">${icon('play')}<span>${escapeHtml(go.label)}</span></a>${right ? iconButton('panel-right-on', `Hide ${right.name}`, { class: 'wr-side-button', 'data-toggle': 'right', 'data-name': right.name, 'data-keys': 'Mod+Shift+B' }) : ''}${iconButton('more', 'More', { 'data-app': true, 'aria-haspopup': 'menu' })}</div>
</header>
<div class="wr-main">
<nav class="wr-rail" aria-label="Panels">${iconButton(left.icon, left.name, { 'data-toggle': 'left', 'data-pressed': true, 'data-tip-side': 'right' }, 20)}${iconButton('search', 'Search', { 'data-search': true, 'data-keys': 'Mod+K', 'data-tip-side': 'right' }, 20)}<span class="wr-rail-gap"></span>${iconButton('moon', 'Light or dark', { 'data-theme-toggle': true, 'data-tip-side': 'right' }, 20)}${iconButton('help', 'Shortcuts', { 'data-shortcuts': true, 'data-keys': '?', 'data-tip-side': 'right' }, 20)}${iconButton('panel-left-on', 'Hide the sidebar', { 'data-toggle': 'left', 'data-name': 'the sidebar', 'data-keys': 'Mod+B', 'data-tip-side': 'right' }, 20)}</nav>
${panel('left', left.name, left.html)}
${right ? right.html ?? panel('right', right.title, right.content) : ''}
<div class="page"><main class="page-scroll" id="content" tabindex="-1">
${main}
</main></div>
</div>
<nav class="wr-phone-bar" aria-label="Panels">${Object.entries(panels).filter(([, part]) => part && !part.inPage).map(([key, part]) => `<button type="button" data-toggle="${key}" data-pressed>${icon(part.icon, 20)}<span>${part.short ?? part.name}</span></button>`).join('')}<button type="button" data-search>${icon('search', 20)}<span>Search</span></button></nav>
<div class="wr-side-shade"></div>
</div>
</body>
</html>
`;
}

/* ============================================================
 * DOCUMENTS
 * ============================================================ */

const groupsOf = (pages) => [...new Set(pages.map((page) => page.group))].map((name) => ({ name, pages: pages.filter((page) => page.group === name) }));

/** All documents, with the search above them. */
const documents = (pages, current) => ({
  icon: 'layers',
  name: 'Documents',
  html: `<div class="wr-search wr-panel-search"><button class="wr-input search-field" type="button" data-search>${icon('search', 16)}<span>Search</span><kbd>/</kbd></button></div>
<nav class="list wr-scrolls" data-fade aria-label="Documents">${groupsOf(pages).map((group) => `<h3>${group.name}</h3>${group.pages.map((page) => row({ href: `${page.slug}.html`, name: page.icon, label: page.title, current: page.slug === current })).join('')}`).join('')}</nav>`
});

export function docPage({ page, pages, rendered }) {
  const toc = rendered.headings.filter((heading) => heading.level === 2 || heading.level === 3);
  const short = toc.length > 60 ? toc.filter((heading) => heading.level === 2) : toc;
  return layout({
    title: `${page.title} | CatWeb Docs`,
    description: page.about,
    path: `docs/${page.slug}.html`,
    root: '../',
    area: 'docs',
    name: page.title,
    menu: { 'data-text': `${page.slug}.md`, 'data-source': `${REPO_URL}/blob/main/${page.file}` },
    left: documents(pages, page.slug),
    right: short.length > 1 && {
      icon: 'align-left',
      name: 'the contents',
      short: 'On this page',
      title: 'On this page',
      content: `<nav class="list wr-scrolls" id="toc" data-fade aria-label="On this page">${short.map((heading) => row({ href: `#${heading.id}`, label: heading.title, level: heading.level })).join('')}</nav>`
    },
    main: `<div class="text">
${rendered.html}
</div>`
  });
}

/** A number and what it counts, as in the panel of a site in the Web Runner. */
const numbers = (values) => `<dl class="wr-numbers">${values.map(([name, value]) => `<div><dd>${value.toLocaleString('en')}</dd><dt>${name}</dt></div>`).join('')}</dl>`;
const fact = ([name, value]) => `<div class="wr-prop"><dt class="wr-prop-label">${name}</dt><dd>${/^https?:\/\//.test(value) ? `<a href="${escapeHtml(value)}">${escapeHtml(value.replace(/^https?:\/\/(www\.)?/, ''))}</a>` : escapeHtml(value)}</dd></div>`;
const section = (title, content) => `<section class="wr-prop-section"><h3 class="wr-prop-title">${title}</h3><div class="wr-prop-list">${content}</div></section>`;

export function docsHome({ pages, catwebVersion, counts }) {
  const card = (href, shape, name, about) => `<li class="wr-card"><a href="${href}">${icon(shape, 20)}<b>${name}</b><small>${about}</small></a></li>`;
  return layout({
    title: 'CatWeb Docs',
    description: 'Reference, script blocks, UI elements and templates for CatWeb, the Roblox game where you build websites.',
    path: 'docs/',
    root: '../',
    area: 'docs',
    name: 'CatWeb Docs',
    kind: 'home',
    menu: { 'data-source': REPO_URL },
    left: documents(pages, null),
    right: {
      icon: 'info',
      name: 'the facts',
      inPage: true,
      title: 'CatWeb',
      content: `<div class="wr-props wr-scrolls" data-fade>${section('General', `<dl class="facts">${[['Version', catwebVersion], ['Source', REPO_URL.replace('https://', 'https://www.')]].map(fact).join('')}</dl>`)}${section('Contents', numbers([['Templates', counts.templates], ['Icons', counts.icons], ['Sounds', counts.sounds]]))}</div>`
    },
    main: `<div class="text is-home">
<h1>Build pages and games in CatWeb</h1>
<p class="lead">The elements, blocks and limits of CatWeb, the Roblox game where you make websites.</p>
<ul class="wr-cards">
${card('../', 'play', 'Web Runner', 'Build and try a page in the browser')}
${card('../library/', 'grid', 'Templates', 'Open one and change it')}
${card('../asset-library/', 'image', 'Icons', 'Find one and copy its ID')}
${card('../asset-library/#sounds', 'sound', 'Sounds', 'Clicks, whooshes and coins')}
</ul>
${groupsOf(pages).map((group) => `<h2>${group.name}</h2>
<ul class="rows">${group.pages.map((page) => `<li><a class="wr-row is-tall" href="${page.slug}.html">${icon(page.icon)}<span class="wr-row-label">${escapeHtml(page.title)}<small>${escapeHtml(page.about)}</small></span></a></li>`).join('')}</ul>`).join('\n')}
</div>`
  });
}

/* ============================================================
 * TEMPLATES
 * ============================================================ */

const KINDS = { site: ['Sites', 'Site', 'site'], page: ['Pages', 'Page', 'page'], component: ['Components', 'Component', 'card'], snippet: ['Snippets', 'Snippet', 'script'] };
/** They say where a template comes from or repeat its author, so they are no use as a filter. */
const DULL_TAGS = new Set(['discord-import', 'jexx', 'scripted', 'script', 'ui']);
/** Some authors are written as "Name (Roblox: 123)". The number is in the credits anyway. */
const authorName = (author) => author.replace(/ \(Roblox: \d+\)$/, '');
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** What the menu of a template offers. */
const actionsOf = (template, base) => ({
  'data-run': template.hasJson && `library/${template.slug}/content.json`,
  'data-json': template.hasJson && `${base}content.json`,
  'data-code': template.uploadCode,
  'data-source': `${REPO_URL}/tree/main/library/${template.slug}`
});

const countNote = (template) => (!template.hasJson ? 'Upload code' : template.counts.scripts ? plural(template.counts.actions, 'action') : plural(template.counts.elements, 'element'));

const picture = (template, base, eager) => (template.hasPreview
  ? `<img src="${base}preview.webp" alt="" width="640" height="360"${eager ? '' : ' loading="lazy"'}>`
  : `<span class="no-image">${icon(template.hasJson ? KINDS[template.category][2] : 'copy', 24)}${countNote(template)}</span>`);

export function galleryPage({ templates }) {
  const kinds = Object.keys(KINDS).filter((kind) => templates.some((template) => template.category === kind));
  const tags = new Map();
  for (const tag of templates.flatMap((template) => template.tags)) if (!DULL_TAGS.has(tag.toLowerCase())) tags.set(tag, (tags.get(tag) ?? 0) + 1);
  const choice = (group, value, label, count, shape) => `<button class="wr-row" type="button" data-group="${group}" data-value="${escapeHtml(value)}" aria-pressed="false">${shape ? icon(shape, 16) : ''}<span class="wr-row-label">${escapeHtml(label)}</span><span class="wr-row-note">${count}</span></button>`;
  return layout({
    title: 'CatWeb templates',
    description: `${templates.length} ready-made pages, components and scripts for CatWeb, made by the community.`,
    path: 'library/',
    root: '../',
    area: 'library',
    name: 'Templates',
    menu: { 'data-source': `${REPO_URL}/tree/main/library` },
    scripts: ['gallery.js'],
    left: {
      icon: 'layers',
      name: 'Filter',
      html: `<label class="wr-search wr-panel-search" id="find">${icon('search', 16)}<input class="wr-input" type="search" placeholder="Find a template" aria-label="Find a template" autocomplete="off" spellcheck="false"></label>
<div class="list wr-scrolls" data-fade id="filters">${choice('kind', '', 'All', templates.length, 'grid')}${kinds.map((kind) => choice('kind', kind, KINDS[kind][0], templates.filter((template) => template.category === kind).length, KINDS[kind][2])).join('')}
<h3>Tags</h3>${[...tags].filter(([, count]) => count > 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => choice('tag', tag, tag, count)).join('')}</div>
<div class="wr-panel-foot"><a class="wr-btn" href="../docs/add-a-template.html">${icon('plus')}Add your own</a></div>`
    },
    main: `<header class="page-head"><h1>Templates</h1><span class="wr-row-note" id="count" role="status">${templates.length}</span></header>
<ul class="wr-cards" id="cards">
${templates.map((template, i) => `<li class="wr-card" data-slug="${template.slug}" data-kind="${template.category}" data-tags="${escapeHtml(template.tags.join(' '))}" data-find="${escapeHtml([template.title, template.author, template.slug, ...template.tags, template.description].join(' ').toLowerCase())}"${attributes(actionsOf(template, `${template.slug}/`))}><a href="${template.slug}/"><span class="wr-thumb">${picture(template, `${template.slug}/`, i < 8)}</span><b>${escapeHtml(template.title)}</b><small>${escapeHtml(authorName(template.author))}</small></a>${iconButton('more', `Options for ${escapeHtml(template.title)}`, { 'data-more': true, 'aria-haspopup': 'menu', 'data-tip': null })}</li>`).join('\n')}
</ul>
<div class="wr-empty" id="empty" hidden>${icon('grid', 24)}<span>No template fits</span><button class="wr-btn" type="button" id="reset">Show all</button></div>`
  });
}

/** A script with more lines only shows its beginning at first */
const SHOWN_LINES = 24;

/**
 * @param {{ template: object, templates: object[], scripts: { name: string, text: string, at: number }[], descriptionHtml: string, creditsHtml: string }} data
 *   scripts: what its scripts are as CatWeb Code
 */
export function templatePage({ template, templates, scripts, creditsHtml, descriptionHtml }) {
  const { counts, hasJson, hasPreview, uploadCode } = template;
  const facts = [
    ['Kind', KINDS[template.category][1]],
    ['Version', template.catwebVersion],
    ['Site', template.site],
    ['From', template.source],
    ['Tags', template.tags.join(', ')]
  ].filter(([, value]) => value);
  const run = hasJson && `../../?url=library/${template.slug}/content.json`;
  const code = uploadCode && `<button class="wr-btn${hasJson ? '' : ' is-main'}" type="button" data-copy-text="${uploadCode}">${icon('copy')}<span>Copy ${uploadCode}</span></button>`;
  return layout({
    title: `${template.title} by ${authorName(template.author)} | CatWeb templates`,
    description: template.description.replace(/\s+/g, ' ').slice(0, 200) || `A CatWeb ${template.category} by ${template.author}.`,
    path: `library/${template.slug}/`,
    root: '../../',
    area: 'library',
    name: template.title,
    kind: 'template',
    menu: actionsOf(template, ''),
    side: 'right',
    run: run ? { href: run, label: 'Open in Web Runner', quiet: true } : { href: '../../', label: 'Web Runner', quiet: true },
    image: hasPreview ? `library/${template.slug}/preview.webp` : undefined,
    scripts: scripts.length ? ['gallery.js', 'scripts.js'] : ['gallery.js'],
    left: {
      icon: 'layers',
      name: 'Templates',
      html: `<label class="wr-search wr-panel-search" id="find">${icon('search', 16)}<input class="wr-input" type="search" placeholder="Find a template" aria-label="Find a template" autocomplete="off" spellcheck="false"></label>
<nav class="list wr-scrolls" data-fade id="all" aria-label="Templates">${templates.map((other) => row({ href: `../${other.slug}/`, name: KINDS[other.category][2], label: other.title, current: other === template })).join('')}<p class="wr-empty-line" hidden>Nothing found</p></nav>`
    },
    right: {
      icon: 'info',
      name: 'the details',
      inPage: true,
      html: `<aside class="wr-side is-right" id="right" aria-label="Details">
<header class="wr-props-head">${icon(KINDS[template.category][2])}<h1 class="wr-props-count">${escapeHtml(template.title)}</h1></header>
<div class="wr-props wr-scrolls" data-fade>
<p class="by">by ${escapeHtml(authorName(template.author))}</p>
<div class="about">${descriptionHtml}</div>
<div class="buttons">${run ? `<a class="wr-btn is-main is-large" href="${run}">${icon('play')}Open in Web Runner</a><button class="wr-btn" type="button" data-copy-file="content.json">${icon('copy')}<span>Copy JSON</span></button>` : ''}${code || ''}</div>
${section('General', `<dl class="facts">${facts.map(fact).join('')}</dl>`)}
${counts ? section('Contents', numbers([['Elements', counts.elements], ['Events', counts.events], ['Actions', counts.actions]])) : ''}
${creditsHtml ? section('Credits', `<div class="about">${creditsHtml}</div>`) : ''}
</div>
</aside>`
    },
    main: [
      (hasPreview || !scripts.length) && `<figure class="wr-window shot"><figcaption class="wr-window-bar"><span class="wr-window-icon">${icon('site', 16)}</span><span class="wr-window-title">${escapeHtml(template.title)}</span></figcaption>${picture(template, '', true)}</figure>`,
      ...scripts.map(({ name, text, at }) => {
        const lines = text.trimEnd().split('\n').length;
        const views = hasJson ? `<div class="wr-segmented" role="group" aria-label="Show as">${[['code', 'Code', 'code'], ['blocks', 'Blocks', 'blocks']].map(([view, label, shape]) => `<button type="button" data-view-as="${view}" aria-pressed="${view === 'code'}">${icon(shape, 16)}${label}</button>`).join('')}</div>` : '';
        const label = 'Show all';
        return `<section class="script${lines > SHOWN_LINES ? ' is-long' : ''}" data-script="${at}" data-view="code"><header><h2>${icon('script', 16)}${escapeHtml(name)}<span class="wr-row-note">${plural(lines, 'line')}</span></h2>${views}</header>
${codeHtml(text.trimEnd(), 'catweb')}<button class="wr-btn show-all" type="button" aria-expanded="false" data-label="${label}">${icon('chevron-down', 16)}<span>${label}</span></button></section>`;
      })
    ].filter(Boolean).join('\n')
  });
}

/* ============================================================
 * ICONS AND SOUNDS
 * ============================================================ */

/** Everything that depends on the lists is drawn by assets/assets.js. */
export function assetsPage({ counts }) {
  return layout({
    title: 'Icons and sounds for CatWeb',
    description: `${counts.icons.toLocaleString('en')} icons and ${counts.sounds.toLocaleString('en')} sounds from Roblox. Pick one and copy its ID.`,
    path: 'asset-library/',
    root: '../',
    area: 'icons',
    name: 'Icons',
    kind: 'assets',
    menu: { 'data-source': `${REPO_URL}/tree/main/asset-library` },
    scripts: ['assets.js'],
    left: {
      icon: 'layers',
      name: 'Filter',
      html: `<label class="wr-search wr-panel-search" id="find">${icon('search', 16)}<input class="wr-input" type="search" placeholder="Find an icon" aria-label="Find an icon" autocomplete="off" spellcheck="false"></label>
<div class="list wr-scrolls" data-fade id="filters"></div>`
    },
    right: {
      icon: 'info',
      name: 'the details',
      short: 'Details',
      title: 'Details',
      content: '<div class="wr-props wr-scrolls" data-fade id="details"></div>'
    },
    main: `<header class="page-head"><h1>Icons</h1><span class="wr-row-note" id="count" role="status"></span></header>
<div id="items"></div>
<noscript><div class="wr-empty"><p>The search needs JavaScript. The lists are <a href="${REPO_URL}/tree/main/asset-library">on GitHub</a> too.</p></div></noscript>
<div class="wr-empty" id="empty" hidden>${icon('search', 24)}<span>Nothing found. Try a shorter word.</span></div>
<button class="wr-btn" type="button" id="more" hidden>Show more</button>`
  });
}
