/** Theme, search, copy buttons and the sidebar. */
import { copy, fadeEdges, fetchText, hide, root, show } from './ui.js';

// Theme. A page that comes back with the Back button still has the one it was left with
addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return;
  try { document.documentElement.dataset.theme = localStorage.getItem('catweb-docs:theme') ?? document.documentElement.dataset.theme; } catch { /* private window */ }
});
document.querySelector('[data-theme-toggle]').addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('catweb-docs:theme', theme); } catch { /* private window */ }
});

// Copy buttons of code blocks
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-copy]');
  if (button) copy(button.parentElement.querySelector('code').textContent.replace(/\n$/, ''), 'Copied');
});

for (const element of document.querySelectorAll('.scroll, .table, .code pre, .bar-nav, .segments')) fadeEdges(element);

// Sidebar on small windows
const side = document.getElementById('side');
const sideButton = document.querySelector('[data-side]');
if (side && sideButton) {
  let shade = null;
  const behind = document.querySelectorAll('.skip, .bar, main');
  const close = () => {
    if (!shade) return;
    hide(shade);
    shade = null;
    side.classList.remove('is-open');
    for (const element of behind) element.inert = false;
    sideButton.setAttribute('aria-expanded', 'false');
    sideButton.focus({ preventScroll: true });
  };
  sideButton.addEventListener('click', () => {
    if (shade) return;
    shade = Object.assign(document.createElement('div'), { className: 'shade' });
    shade.addEventListener('click', close);
    show(shade);
    side.classList.add('is-open');
    for (const element of behind) element.inert = true;
    sideButton.setAttribute('aria-expanded', 'true');
    side.querySelector('[aria-current]')?.focus({ preventScroll: true });
  });
  addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  addEventListener('pagehide', close);
  matchMedia('(min-width: 861px)').addEventListener('change', close);
}

// Marks the heading that is being read
const toc = document.querySelector('.toc');
if (toc) {
  const links = new Map([...toc.querySelectorAll('a')].map((link) => [decodeURIComponent(link.hash.slice(1)), link]));
  const headings = [...links.keys()].map((id) => document.getElementById(id)).filter(Boolean);
  let here = null;
  const update = () => {
    const line = 120;
    let heading = headings.findLast((item) => item.getBoundingClientRect().top < line) ?? headings[0];
    // The last sections can't reach the top of the window
    if (scrollY > 0 && innerHeight + scrollY > document.documentElement.scrollHeight - 2) {
      const target = headings.find((item) => links.get(item.id).hash === location.hash);
      heading = target && target.getBoundingClientRect().top > 0 ? target : headings.at(-1);
    }
    if (heading === here) return;
    links.get(here?.id)?.classList.remove('is-here');
    here = heading;
    const link = links.get(here.id);
    link.classList.add('is-here');
    const middle = link.offsetTop - toc.clientHeight / 2;
    if (Math.abs(toc.scrollTop - middle) > toc.clientHeight / 3) toc.scrollTo({ top: middle });
  };
  let waiting = false;
  addEventListener('scroll', () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; update(); });
  }, { passive: true });
  addEventListener('hashchange', update);
  update();
}

// Search
let loading = null;
const load = () => {
  loading ??= Promise.all([import('./search.js'), fetchText(`${root}mcp/index.json`)])
    .then(([{ prepare, search, searchTerms }, text]) => ({ entries: prepare(JSON.parse(text)), search, searchTerms }))
    .catch((error) => { loading = null; throw error; });
  return loading;
};

function openSearch() {
  if (document.querySelector('.search')) return;
  const opener = document.activeElement;
  const shade = Object.assign(document.createElement('div'), { className: 'shade' });
  const box = Object.assign(document.createElement('div'), { className: 'search' });
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Search');
  const field = Object.assign(document.createElement('label'), { className: 'field' });
  field.innerHTML = document.querySelector('[data-search] svg').outerHTML;
  const input = Object.assign(document.createElement('input'), { type: 'search', placeholder: 'Search docs and templates', autocomplete: 'off', spellcheck: false });
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', 'results');
  const list = Object.assign(document.createElement('div'), { className: 'results scroll', id: 'results', hidden: true });
  list.setAttribute('role', 'listbox');
  const message = Object.assign(document.createElement('p'), { className: 'message' });
  message.setAttribute('role', 'status');
  field.append(input);
  box.append(field, list, message);
  show(shade);
  show(box);
  const updateFade = fadeEdges(list);
  input.focus();
  load().catch(() => {});

  const close = () => {
    removeEventListener('keydown', keys, true);
    hide(shade);
    hide(box);
    opener?.focus?.({ preventScroll: true });
  };
  let selected = 0;
  const select = (index) => {
    const items = [...list.children];
    if (!items.length) return input.removeAttribute('aria-activedescendant');
    selected = (index + items.length) % items.length;
    items.forEach((item, i) => item.setAttribute('aria-selected', String(i === selected)));
    input.setAttribute('aria-activedescendant', items[selected].id);
    items[selected].scrollIntoView({ block: 'nearest' });
  };
  const keys = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); select(selected + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); select(selected - 1); }
    else if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); list.children[selected]?.click(); }
    else if (event.key === 'Tab') { event.preventDefault(); input.focus(); }
  };
  addEventListener('keydown', keys, true);
  shade.addEventListener('click', close);

  input.addEventListener('input', async () => {
    const query = input.value;
    const waiting = setTimeout(() => { message.textContent = 'Loading the search'; }, 200);
    let tools;
    let problem = '';
    try {
      tools = await load();
    } catch {
      problem = 'The search could not be loaded. Check your connection and type again.';
    }
    clearTimeout(waiting);
    if (query !== input.value) return;
    const results = tools ? tools.search(tools.entries, query, { limit: 20 }) : [];
    message.textContent = problem || (query.trim() && !results.length ? 'Nothing found' : '');
    list.hidden = !results.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    list.replaceChildren(...results.map((result, i) => resultRow(result, tools.searchTerms(query), i, close)));
    list.scrollTop = 0;
    select(0);
    updateFade();
  });
}

function resultRow({ entry, snippet }, terms, index, close) {
  const row = document.createElement('a');
  row.id = `result-${index}`;
  row.setAttribute('role', 'option');
  const where = document.createElement('small');
  where.className = 'where';
  if (entry.kind === 'doc') {
    row.href = `${root}${entry.doc.url}${entry.section.id ? `#${entry.section.id}` : ''}`;
    where.textContent = [entry.doc.title, ...entry.section.path].join(' › ');
  } else {
    row.href = `${root}library/${entry.template.slug}/`;
    where.textContent = `Template by ${entry.template.author.replace(/ \(Roblox: \d+\)$/, '')}`;
  }
  const bit = document.createElement('small');
  bit.className = 'bit';
  marked(bit, snippet, terms);
  const title = document.createElement('div');
  marked(title, entry.kind === 'doc' ? entry.section.title || entry.doc.title : entry.template.title, terms);
  row.append(where, title, bit);
  row.addEventListener('click', close);
  return row;
}

/** Writes text into an element with the words that were searched for in colour. */
function marked(element, text, terms) {
  const pattern = new RegExp(`(${terms.map((term) => term.replace(/[^\p{L}\p{N}_]/gu, '\\$&')).join('|')})`, 'giu');
  element.append(...text.split(pattern).map((part, i) => (i % 2 ? Object.assign(document.createElement('mark'), { textContent: part }) : part)));
}

document.querySelector('[data-search]').addEventListener('click', openSearch);
addEventListener('keydown', (event) => {
  const typing = event.target.closest?.('input, textarea, [contenteditable]');
  if ((event.key === 'k' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey)) {
    event.preventDefault();
    openSearch();
  }
});
