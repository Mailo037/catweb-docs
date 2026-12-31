/** Filters, menus and copy buttons of the templates. */
import { contextMenu, openMenu } from '../../web-runner/src/ui/menu.js';
import { copyCode, copyJson, pageItems } from './menus.js';
import { placeFind, toTop } from './window.js';

const words = (text) => text.toLowerCase().split(/\s+/).filter(Boolean);

// One template
for (const button of document.querySelectorAll('[data-copy-file]')) button.addEventListener('click', () => copyJson(button.dataset.copyFile));
for (const button of document.querySelectorAll('[data-copy-text]')) button.addEventListener('click', () => copyCode(button.dataset.copyText));

const all = document.getElementById('all');
if (all) {
  const input = document.querySelector('#find input');
  const rows = [...all.querySelectorAll('a')];
  input.addEventListener('input', () => {
    const wanted = words(input.value);
    for (const row of rows) row.hidden = !wanted.every((word) => row.textContent.toLowerCase().includes(word));
    all.lastElementChild.hidden = rows.some((row) => !row.hidden);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') rows.find((row) => !row.hidden)?.click();
  });
}

// All templates
const cards = document.getElementById('cards');
if (cards) {
  const input = placeFind(document.querySelector('.page-head'));
  const count = document.getElementById('count');
  const empty = document.getElementById('empty');
  const choices = [...document.querySelectorAll('[data-group]')];
  const items = [...cards.children];
  const query = new URLSearchParams(location.search);
  const known = (group, value) => (choices.some(({ dataset }) => dataset.group === group && dataset.value === value) ? value : '');
  const chosen = { kind: known('kind', query.get('kind') ?? ''), tag: known('tag', query.get('tag') ?? '') };
  input.value = query.get('q') ?? '';

  const update = () => {
    const wanted = words(input.value);
    let shown = 0;
    for (const item of items) {
      const { kind, tags, find } = item.dataset;
      const fits = (!chosen.kind || kind === chosen.kind) && (!chosen.tag || tags.split(' ').includes(chosen.tag)) && wanted.every((word) => find.includes(word));
      item.classList.toggle('is-new', fits && item.hidden);
      item.hidden = !fits;
      shown += fits;
    }
    empty.hidden = shown > 0;
    count.textContent = shown;
    for (const button of choices) button.setAttribute('aria-pressed', String(chosen[button.dataset.group] === button.dataset.value));
    const next = new URLSearchParams(Object.entries({ q: input.value.trim(), ...chosen }).filter(([, value]) => value));
    history.replaceState(history.state, '', `${location.pathname}${next.size ? `?${next}` : ''}`);
  };
  const change = () => {
    update();
    toTop();
  };

  input.addEventListener('input', change);
  for (const button of choices) {
    button.addEventListener('click', () => {
      const { group, value } = button.dataset;
      chosen[group] = group === 'tag' && chosen.tag === value ? '' : value;
      change();
    });
  }
  document.getElementById('reset').addEventListener('click', () => {
    Object.assign(chosen, { kind: '', tag: '' });
    input.value = '';
    change();
    input.focus();
  });
  update();

  const menuOf = (item) => pageItems(item.dataset, new URL(item.querySelector('a').getAttribute('href'), location.href.split(/[?#]/)[0]).href);
  cards.addEventListener('click', (e) => {
    const button = e.target.closest('[data-more]');
    if (button) openMenu(button, menuOf(button.closest('li')), { title: button.closest('li').querySelector('b').textContent });
  });
  contextMenu(cards, (e) => {
    const item = e.target.closest('li');
    return item && menuOf(item);
  }, (e) => e.target.closest('li').querySelector('b').textContent);
}
