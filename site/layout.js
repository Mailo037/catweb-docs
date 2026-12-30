/** The HTML around every page. Pages use relative addresses, so the site works in any folder. */
import { escapeHtml } from './markdown.js';
import { iconSvg } from './icons.js';
import { REPO_URL, SITE_URL } from './pages.js';

/** Sets the theme before anything is drawn. */
const THEME = "document.documentElement.dataset.theme=(function(){try{return localStorage.getItem('catweb-docs:theme')}catch{}})()||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark')";

/**
 * @param {{ title: string, description: string, path: string, root: string, active: string,
 *   body: string, image?: string, scripts?: string[], extra?: string[][] }} page
 *   path: address below the site; root: the way from the page back to it, such as "../";
 *   extra: more links for the title bar as [key, address, label]
 */
export function layout({ title, description, path, root, active, body, image, scripts = [], extra = [] }) {
  const nav = [['docs', `${root}docs/`, 'Docs'], ['library', `${root}library/`, 'Templates'], ...extra.map(([key, href, label]) => [key, `${root}${href}`, label]), ['runner', root, 'Web Runner']];
  const text = escapeHtml(description);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${text}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${text}">
<meta property="og:url" content="${SITE_URL}${path}">
${image ? `<meta property="og:image" content="${SITE_URL}${image}">\n<meta name="twitter:card" content="summary_large_image">\n` : ''}<link rel="canonical" href="${SITE_URL}${path}">
<link rel="icon" href="${root}site/favicon.svg">
<link rel="preload" href="${root}site/fonts/geist-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${root}site/site.css">
<script>${THEME}</script>
<script type="module" src="${root}site/site.js"></script>
${scripts.map((name) => `<script type="module" src="${root}site/${name}"></script>\n`).join('')}</head>
<body data-root="${root}">
<a class="skip" href="#content">Skip to the content</a>
<header class="bar">
<a class="brand" href="${root}docs/">${iconSvg('logo', 22)}<span>CatWeb Docs</span></a>
<nav class="bar-nav" aria-label="Site">${nav.map(([key, href, label]) => `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
<button class="search-open" type="button" data-search>${iconSvg('search')}<span>Search</span><kbd>/</kbd></button>
<button class="icon-btn theme" type="button" data-theme-toggle aria-label="Switch between light and dark">${iconSvg('sun')}${iconSvg('moon')}</button>
</header>
${body}
</body>
</html>
`;
}

/** Sidebar with all documents. */
export function docsNav(pages, current) {
  const groups = [...new Set(pages.map((page) => page.group))];
  return `<nav class="side scroll" id="side" aria-label="Documents">${groups.map((group) => `<h2>${group}</h2><ul>${pages.filter((page) => page.group === group)
    .map((page) => `<li><a href="${page.slug}.html"${page.slug === current ? ' aria-current="page"' : ''}>${escapeHtml(page.title)}</a></li>`).join('')}</ul>`).join('')}</nav>`;
}

export function docPage({ page, pages, rendered, extra }) {
  const toc = rendered.headings.filter((heading) => heading.level === 2 || heading.level === 3);
  const short = toc.length > 60 ? toc.filter((heading) => heading.level === 2) : toc;
  return layout({
    title: `${page.title} | CatWeb Docs`,
    description: page.about,
    path: `docs/${page.slug}.html`,
    root: '../',
    active: 'docs',
    extra,
    body: `<div class="docs">
${docsNav(pages, page.slug)}
<main id="content" class="text">
<button class="btn side-open" type="button" data-side aria-controls="side" aria-expanded="false">${iconSvg('menu')}<span>${escapeHtml(page.title)}</span></button>
${rendered.html}
<p class="source"><a href="${REPO_URL}/blob/main/${page.file}">Edit this page on GitHub</a></p>
</main>
${short.length > 1 ? `<nav class="toc scroll" aria-label="On this page"><h2>On this page</h2><ul>${short.map((heading) => `<li class="is-${heading.level}"><a href="#${heading.id}">${escapeHtml(heading.title)}</a></li>`).join('')}</ul></nav>` : ''}
</div>`
  });
}

export function docsHome({ pages, catwebVersion, templates, extra }) {
  const groups = [...new Set(pages.map((page) => page.group))];
  return layout({
    title: 'CatWeb Docs',
    description: 'Reference, script blocks, UI elements and templates for CatWeb, the Roblox game where you build websites.',
    path: 'docs/',
    root: '../',
    active: 'docs',
    extra,
    body: `<main id="content" class="home">
<h1>Build pages and games in CatWeb</h1>
<p class="lead">Everything about the elements, blocks and limits of CatWeb ${escapeHtml(catwebVersion)}, the Roblox game where you make websites.</p>
<div class="actions"><a class="btn is-main" href="../">${iconSvg('play')}Open the Web Runner</a><a class="btn" href="../library/">Browse ${templates} templates</a></div>
${groups.map((group) => `<h2>${group}</h2><ul class="rows">${pages.filter((page) => page.group === group)
    .map((page) => `<li><a href="${page.slug}.html"><strong>${escapeHtml(page.title)}</strong><span>${escapeHtml(page.about)}</span></a></li>`).join('')}</ul>`).join('\n')}
</main>`
  });
}

const CATEGORY_LABELS = { site: 'Sites', page: 'Pages', component: 'Components', snippet: 'Snippets' };
/** Some authors are written as "Name (Roblox: 123)". The number is in the credits anyway. */
const authorName = (author) => author.replace(/ \(Roblox: \d+\)$/, '');
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** What a template without a picture shows instead. */
function placeholder(template) {
  if (!template.hasJson) return `${iconSvg('copy', 28)}<span>Upload code only</span>`;
  if (!template.counts.scripts) return `${iconSvg('page', 28)}<span>${plural(template.counts.elements, 'element')}</span>`;
  return `${iconSvg('script', 28)}<span>${plural(template.counts.events, 'event')}, ${plural(template.counts.actions, 'action')}</span>`;
}

const picture = (template, base, eager) => (template.hasPreview
  ? `<img src="${base}preview.webp" alt="" width="640" height="360"${eager ? '' : ' loading="lazy"'}>`
  : `<div class="no-image">${placeholder(template)}</div>`);

export function galleryPage({ templates, extra }) {
  const categories = Object.keys(CATEGORY_LABELS).filter((category) => templates.some((template) => template.category === category));
  return layout({
    title: 'CatWeb templates',
    description: `${templates.length} ready-made pages, components and scripts for CatWeb, made by the community.`,
    path: 'library/',
    root: '../',
    active: 'library',
    scripts: ['gallery.js'],
    extra,
    body: `<main id="content" class="gallery">
<div class="gallery-head">
<h1>Templates</h1>
<p><a href="../docs/add-a-template.html">Add your own</a></p>
</div>
<div class="filters">
<label class="field">${iconSvg('search')}<input id="filter" type="search" placeholder="Search ${templates.length} templates" aria-label="Search templates" autocomplete="off" spellcheck="false"></label>
<div class="segments" role="group" aria-label="Kind"><button type="button" data-category="" aria-pressed="true">All</button>${categories.map((category) => `<button type="button" data-category="${category}" aria-pressed="false">${CATEGORY_LABELS[category]}</button>`).join('')}</div>
</div>
<ul class="cards" id="cards">
${templates.map((template, i) => `<li data-slug="${template.slug}" data-category="${template.category}" data-text="${escapeHtml([template.title, template.author, template.slug, ...template.tags, template.description].join(' ').toLowerCase())}"${template.hasJson ? ' data-json' : ''}${template.uploadCode ? ` data-code="${template.uploadCode}"` : ''}><a href="${template.slug}/">${picture(template, `${template.slug}/`, i < 8)}<strong>${escapeHtml(template.title)}</strong><span>${escapeHtml(authorName(template.author))}</span></a><button class="icon-btn" type="button" data-more aria-haspopup="menu" aria-label="Options for ${escapeHtml(template.title)}">${iconSvg('more')}</button></li>`).join('\n')}
</ul>
<p class="empty" id="empty" hidden>No template fits. <button type="button" id="reset">Show all</button></p>
<script type="application/json" id="icons">${JSON.stringify({ play: iconSvg('play'), copy: iconSvg('copy'), link: iconSvg('link') })}</script>
</main>`
  });
}

export function templatePage({ template, creditsHtml, descriptionHtml, extra }) {
  const facts = [
    ['Kind', { site: 'Site', page: 'Page', component: 'Component', snippet: 'Script or snippet' }[template.category]],
    ['CatWeb version', template.catwebVersion],
    ['Content', template.counts ? [plural(template.counts.elements, 'element'), template.counts.events && plural(template.counts.events, 'event'), template.counts.actions && plural(template.counts.actions, 'action')].filter(Boolean).join(', ') : 'Upload code'],
    ['Upload code', template.uploadCode],
    ['Site', template.site],
    ['From', template.source],
    ['Tags', template.tags.join(', ')]
  ].filter(([, value]) => value);
  return layout({
    title: `${template.title} by ${authorName(template.author)} | CatWeb templates`,
    description: template.description.replace(/\s+/g, ' ').slice(0, 200) || `A CatWeb ${template.category} by ${template.author}.`,
    path: `library/${template.slug}/`,
    root: '../../',
    active: 'library',
    image: template.hasPreview ? `library/${template.slug}/preview.webp` : undefined,
    scripts: ['gallery.js'],
    extra,
    body: `<main id="content" class="template" data-slug="${template.slug}">
<p class="back"><a href="../">All templates</a></p>
<div class="template-grid${template.hasPreview ? '' : ' is-plain'}">
${template.hasPreview ? `<div class="shot">${picture(template, '', true)}</div>` : ''}
<div class="template-main">
<h1>${escapeHtml(template.title)}</h1>
<p class="by">by ${escapeHtml(authorName(template.author))}</p>
<div class="actions">${template.hasJson ? `<a class="btn is-main" href="../../?url=library/${template.slug}/content.json">${iconSvg('play')}Open in Web Runner</a><button class="btn" type="button" data-copy-file="content.json">${iconSvg('copy')}<span>Copy JSON</span></button>` : ''}${template.uploadCode ? `<button class="btn${template.hasJson ? '' : ' is-main'}" type="button" data-copy-text="${template.uploadCode}">${iconSvg('copy')}<span>Copy upload code</span></button>` : ''}</div>
<div class="text">${descriptionHtml}</div>
<dl class="facts">${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${/^https?:\/\//.test(value) ? `<a href="${escapeHtml(value)}">${escapeHtml(value.replace(/^https?:\/\/(www\.)?/, ''))}</a>` : escapeHtml(value)}</dd></div>`).join('')}</dl>
${creditsHtml ? `<div class="text credits">${creditsHtml}</div>` : ''}
<p class="source"><a href="${REPO_URL}/tree/main/library/${template.slug}">Files on GitHub</a></p>
</div>
</div>
</main>`
  });
}
