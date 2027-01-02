/**
 * Finds pictures and sounds in the asset library, so nobody has to look for IDs.
 */

import { ICON_SHEET, iconFile, iconLibrary, soundLibrary } from '../roblox_images.js';
import { openDialog } from '../ui/dialog.js';
import { h, icon, isTouch } from '../ui/dom.js';
import { selectField } from '../ui/fields.js';

/** So many are added whenever the end of the list comes into view */
const PART = 120;

/** Those with all the words, the ones whose name fits best first. When there are none, those with the most of the words. */
function find(items, text, wordsOf) {
  const words = text.toLowerCase().split(/[\s-]+/).filter(Boolean);
  const name = words.join('-');
  const found = [];
  let most = 1;
  for (const item of items) {
    const all = `${wordsOf(item)} ${item.id}`.toLowerCase();
    const count = words.filter((word) => all.includes(word)).length;
    if (count < most) continue;
    if (count > most) found.length = 0;
    most = count;
    const fits = item.name === name ? 0 : item.name.startsWith(name) ? 2 : item.name.includes(name) ? 4 : 6;
    found.push([fits + (item.preferred ? 0 : 1), item]);
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, item]) => item);
}

export function findIcons(icons, text) {
  if (!text.trim()) return [...icons.filter((item) => item.preferred), ...icons.filter((item) => !item.preferred)];
  return find(icons, text, (item) => `${item.name} ${item.category} ${item.style} ${item.title} ${(item.tags ?? []).join(' ')}`);
}

export function findSounds(sounds, text) {
  if (!text.trim()) return sounds;
  return find(sounds, text, (item) => `${item.name} ${item.category} ${item.title} ${item.creator} ${(item.tags ?? []).join(' ')}`);
}

/** @param {number} seconds - 0 when it is shorter than one */
export const lengthOf = (seconds) => (seconds < 1 ? 'under 1 s' : `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`);

/**
 * @param {object} options
 * @param {'image'|'audio'} options.kind
 * @param {string} options.value - The ID that is there now
 * @param {(id: string) => void} options.onpick
 */
export async function openAssetFinder({ kind, value, onpick }) {
  const images = kind === 'image';
  const list = h(images ? 'div.wr-icons' : 'div.wr-sounds');
  const end = h('span.wr-icons-end');
  const none = h('p.wr-hint', null, 'Loading…');
  const search = h('input.wr-input', { type: 'search', placeholder: images ? 'Search, like home or star' : 'Search, like click or coin', 'aria-label': images ? 'Search images' : 'Search audio', autocomplete: 'off', spellcheck: 'false' });
  const scroller = h('div.wr-icons-scroll', null, none, list, end);
  const bar = h('div.wr-find-bar', null, h('div.wr-search', null, icon('search', 16), search));
  let category = '';
  let items = [];
  let found = [];
  let shown = 0;
  const watch = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) more(); }, { root: scroller, rootMargin: '300px' });
  const dialog = openDialog({ title: images ? 'Find Images' : 'Find Audio', width: images ? 620 : 520, body: [bar, scroller], onclose: () => watch.disconnect() });
  dialog.box.classList.add('is-icons');
  const pick = (item) => { dialog.close(); onpick(item.id); };
  const draw = (item) => (images ? imageTile : soundRow)(item, item.id === value, () => pick(item));

  function more() {
    const part = found.slice(shown, shown + PART);
    shown += part.length;
    list.append(...part.map(draw));
    // The observer only tells about changes, so it has to look again when the end is still in view
    watch.unobserve(end);
    if (shown < found.length) watch.observe(end);
  }
  const show = () => {
    found = (images ? findIcons : findSounds)(category ? items.filter((item) => item.category === category) : items, search.value);
    shown = 0;
    list.replaceChildren();
    scroller.scrollTop = 0;
    none.hidden = found.length > 0;
    const what = images ? 'picture' : 'sound';
    none.textContent = items.length ? `Nothing with this name${category ? ` in ${category}` : ''}. You can also paste the ID of any Roblox ${what} into the field.` : `The library is only there when the app runs on a server. Paste the ID of a Roblox ${what} into the field instead.`;
    more();
  };
  search.addEventListener('input', () => { if (items.length) show(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter' && found.length) pick(found[0]); });
  if (!isTouch()) search.focus();
  items = await (images ? iconLibrary : soundLibrary)();
  if (!dialog.box.isConnected) return;
  const names = [...new Set(items.map((item) => item.category))].sort();
  const label = (name) => (name === 'ui' ? 'UI' : name[0].toUpperCase() + name.slice(1));
  if (names.length > 1) bar.append(selectField({
    value: '', options: ['', ...names], names: Object.fromEntries([['', 'All'], ...names.map((name) => [name, label(name)])]), label: 'Category',
    onchange: (name) => { category = name; show(); }
  }).el);
  show();
}

/** @private */
function imageTile(item, isOn, onclick) {
  const { columns, count } = ICON_SHEET;
  const at = item.p % count;
  const rows = count / columns;
  const name = item.name.replaceAll('-', ' ');
  return h('button.wr-icon-tile', { class: `${item.tone === 'dark' ? 'is-dark' : ''} ${isOn ? 'is-on' : ''}`, title: name, 'aria-label': name, onclick },
    h('span', { style: { backgroundImage: `url(${iconFile(item.p)})`, backgroundSize: `${columns * 100}% ${rows * 100}%`, backgroundPosition: `${(at % columns) / (columns - 1) * 100}% ${Math.floor(at / columns) / (rows - 1) * 100}%` } }));
}

/** @private Roblox only plays sounds for people with a login, so its page is one press away. */
function soundRow(item, isOn, onclick) {
  return h('div.wr-sound', { class: isOn ? 'is-on' : '' },
    h('button.wr-sound-pick', { title: item.title, onclick }, icon('sound', 16), h('b', null, item.name.replaceAll('-', ' ')), h('small', null, `${item.creator} - ${lengthOf(item.seconds)}`)),
    h('a.wr-icon-btn', { href: `https://create.roblox.com/store/asset/${item.id}`, target: '_blank', rel: 'noopener', 'aria-label': 'Listen on Roblox', title: 'Listen on Roblox' }, icon('external', 16)));
}
