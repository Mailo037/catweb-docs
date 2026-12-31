/** The search over all documents and templates. Mod+K opens it everywhere. */
import { enter, fill, h, icon, leave } from '../../web-runner/src/ui/dom.js';
import { closeMenus } from '../../web-runner/src/ui/menu.js';
import { scrollFrame } from '../../web-runner/src/ui/scroll_frame.js';
import { fetchText } from './menus.js';

const root = document.body.dataset.root;

let loading = null;
const load = () => {
  loading ??= Promise.all([import('../../mcp/search.js'), fetchText(`${root}mcp/index.json`)])
    .then(([{ prepare, search, searchTerms }, text]) => ({ entries: prepare(JSON.parse(text)), search, searchTerms }))
    .catch((error) => { loading = null; throw error; });
  return loading;
};

let open = false;

export function openSearch() {
  if (open) return;
  open = true;
  closeMenus();
  const opener = document.activeElement;
  const input = h('input.wr-input', { type: 'search', placeholder: 'Search docs and templates', autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'results', 'aria-label': 'Search docs and templates' });
  const list = h('div.wr-menu-list', { id: 'results', role: 'listbox', hidden: true });
  const message = h('p.wr-empty-line', { role: 'status', hidden: true });
  const shade = h('div.wr-shade', { onclick: () => close() });
  const box = h('div.wr-menu.search', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search' }, h('div.wr-picker-search', null, icon('search', 16), input), list, message);
  document.body.append(shade, box);
  scrollFrame(list);
  enter(shade);
  enter(box, 'drop');
  input.focus();
  load().catch(() => {});

  const close = () => {
    if (!open) return;
    open = false;
    removeEventListener('keydown', keys, true);
    removeEventListener('pagehide', close);
    leave(shade);
    leave(box);
    opener?.focus?.({ preventScroll: true });
  };
  addEventListener('pagehide', close);

  let selected = 0;
  const select = (index) => {
    const items = [...list.children];
    if (!items.length) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    selected = (index + items.length) % items.length;
    items.forEach((item, i) => item.setAttribute('aria-selected', String(i === selected)));
    input.setAttribute('aria-activedescendant', items[selected].id);
    items[selected].scrollIntoView({ block: 'nearest' });
  };
  const keys = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') select(selected + 1);
    else if (e.key === 'ArrowUp') select(selected - 1);
    else if (e.key === 'Enter' && !e.isComposing) list.children[selected]?.click();
    else if (e.key === 'Tab') input.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  addEventListener('keydown', keys, true);

  const say = (text) => {
    message.textContent = text;
    message.hidden = !text;
  };
  input.addEventListener('input', async () => {
    const query = input.value;
    const waiting = setTimeout(() => say('Loading the search'), 200);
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
    say(problem || (query.trim() && !results.length ? 'Nothing found' : ''));
    list.hidden = !results.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    fill(list, results.map((result, i) => resultRow(result, tools.searchTerms(query), i, close)));
    list.scrollTop = 0;
    select(0);
  });
}

function resultRow({ entry, snippet }, terms, index, close) {
  const { doc, section, template } = entry;
  const [address, shape, title, where] = entry.kind === 'doc'
    ? [`${doc.url}${section.id ? `#${section.id}` : ''}`, 'page', section.title || doc.title, [doc.title, ...section.path].join(' › ')]
    : [`library/${template.slug}/`, template.category === 'snippet' ? 'script' : 'grid', template.title, `Template by ${template.author.replace(/ \(Roblox: \d+\)$/, '')}`];
  return h('a.wr-menu-item', { id: `result-${index}`, role: 'option', tabindex: '-1', href: `${root}${address}`, onclick: close },
    icon(shape), h('span.wr-menu-label', null, marked(title, terms), h('small', null, where), h('small', null, marked(snippet, terms))));
}

/** A text with the words that were searched for in colour. */
function marked(text, terms) {
  const pattern = new RegExp(`(${terms.map((term) => term.replace(/[^\p{L}\p{N}_]/gu, '\\$&')).join('|')})`, 'giu');
  return text.split(pattern).map((part, i) => (i % 2 ? h('mark', null, part) : part));
}
