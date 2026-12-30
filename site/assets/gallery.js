/** Filters, menus and copy buttons of the template library. */
import { copy, fetchText, openMenu } from './ui.js';

const copyFile = (url) => copy(fetchText(url), 'JSON copied. Import it in CatWeb');

// One template
for (const button of document.querySelectorAll('[data-copy-file]')) button.addEventListener('click', () => copyFile(button.dataset.copyFile));
for (const button of document.querySelectorAll('[data-copy-text]')) button.addEventListener('click', () => copy(button.dataset.copyText, 'Upload code copied'));

// All templates
const cards = document.getElementById('cards');
if (cards) {
  const filter = document.getElementById('filter');
  const filters = document.querySelector('.filters');
  const empty = document.getElementById('empty');
  const buttons = [...document.querySelectorAll('[data-category][aria-pressed]')];
  const items = [...cards.children];
  const state = new URLSearchParams(location.search);
  let category = state.get('kind') ?? '';

  const update = () => {
    const terms = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const item of items) {
      const fits = (!category || item.dataset.category === category) && terms.every((term) => item.dataset.text.includes(term));
      item.classList.toggle('is-new', fits && item.hidden);
      item.hidden = !fits;
      shown += fits;
    }
    empty.hidden = shown > 0;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.category === category));
    const query = new URLSearchParams();
    if (filter.value.trim()) query.set('q', filter.value.trim());
    if (category) query.set('kind', category);
    history.replaceState(null, '', `${location.pathname}${query.size ? `?${query}` : ''}`);
  };

  /** Someone chose something: the results start at the top again. */
  const change = () => {
    update();
    const above = cards.getBoundingClientRect().top - filters.getBoundingClientRect().bottom;
    if (above < 0) scrollBy(0, above);
  };

  if (!buttons.some((button) => button.dataset.category === category)) category = '';
  filter.value = state.get('q') ?? '';
  filter.addEventListener('input', change);
  for (const button of buttons) button.addEventListener('click', () => { category = button.dataset.category; change(); });
  document.getElementById('reset').addEventListener('click', () => { category = ''; filter.value = ''; change(); filter.focus(); });
  if (filter.value || category) update();

  const icons = JSON.parse(document.getElementById('icons').textContent);
  const menuFor = (item, at, opener) => {
    const { slug, code } = item.dataset;
    openMenu(at, [
      ...('json' in item.dataset ? [
        { label: 'Open in Web Runner', icon: icons.play, href: `../?url=library/${slug}/content.json` },
        { label: 'Copy JSON', icon: icons.copy, run: () => copyFile(`${slug}/content.json`) }
      ] : []),
      ...(code ? [{ label: 'Copy upload code', icon: icons.copy, run: () => copy(code, 'Upload code copied') }] : []),
      { label: 'Copy link', icon: icons.link, run: () => copy(new URL(`${slug}/`, location.href.split(/[?#]/)[0]).href, 'Link copied') }
    ], opener);
  };
  cards.addEventListener('click', (event) => {
    const button = event.target.closest('[data-more]');
    if (!button) return;
    const { left, bottom } = button.getBoundingClientRect();
    menuFor(button.closest('li'), { x: left, y: bottom + 4 }, button);
  });
  cards.addEventListener('contextmenu', (event) => {
    const item = event.target.closest('li');
    if (!item) return;
    event.preventDefault();
    menuFor(item, { x: event.clientX, y: event.clientY }, item.querySelector('[data-more]'));
  });
}
