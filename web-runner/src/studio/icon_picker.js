/**
 * Picks a picture out of the asset library, so nobody has to look for IDs.
 */

import { ICON_SHEET, iconFile, iconLibrary } from '../roblox_images.js';
import { openDialog } from '../ui/dialog.js';
import { h, icon, isTouch } from '../ui/dom.js';

/** So many are added whenever the end of the list comes into view */
const PART = 120;

/** Those with all the words, the ones whose name fits best first */
export function findIcons(icons, text) {
  const words = text.toLowerCase().split(/[\s-]+/).filter(Boolean);
  if (!words.length) return [...icons.filter((item) => item.preferred), ...icons.filter((item) => !item.preferred)];
  const name = words.join('-');
  const found = [];
  for (const item of icons) {
    const all = `${item.name} ${item.category} ${item.style} ${item.title} ${(item.tags ?? []).join(' ')}`.toLowerCase();
    if (!words.every((word) => all.includes(word))) continue;
    const fits = item.name === name ? 0 : item.name.startsWith(name) ? 2 : item.name.includes(name) ? 4 : 6;
    found.push([fits + (item.preferred ? 0 : 1), item]);
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, item]) => item);
}

/** @param {{ value: string, onpick: (id: string) => void }} options */
export async function openIconPicker({ value, onpick }) {
  const list = h('div.wr-icons');
  const end = h('span.wr-icons-end');
  const none = h('p.wr-hint', null, 'Loading…');
  const search = h('input.wr-input', { type: 'search', placeholder: 'Find an icon, like home or star', 'aria-label': 'Find an icon', autocomplete: 'off', spellcheck: 'false' });
  const scroller = h('div.wr-icons-scroll', null, none, list, end);
  let icons = [];
  let found = [];
  let shown = 0;
  const watch = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) more(); }, { root: scroller, rootMargin: '300px' });
  const dialog = openDialog({ title: 'Choose a picture', width: 620, body: [h('div.wr-search', null, icon('search', 16), search), scroller], onclose: () => watch.disconnect() });
  dialog.box.classList.add('is-icons');

  function more() {
    const part = found.slice(shown, shown + PART);
    shown += part.length;
    list.append(...part.map((item) => {
      const { columns, count } = ICON_SHEET;
      const at = item.p % count;
      const rows = count / columns;
      return h('button.wr-icon-tile', {
        class: `${item.tone === 'dark' ? 'is-dark' : ''} ${item.id === value ? 'is-on' : ''}`, title: item.name.replaceAll('-', ' '), 'aria-label': item.name.replaceAll('-', ' '),
        onclick: () => { dialog.close(); onpick(item.id); }
      }, h('span', { style: { backgroundImage: `url(${iconFile(item.p)})`, backgroundSize: `${columns * 100}% ${rows * 100}%`, backgroundPosition: `${(at % columns) / (columns - 1) * 100}% ${Math.floor(at / columns) / (rows - 1) * 100}%` } }));
    }));
    // The observer only tells about changes, so it has to look again when the end is still in view
    watch.unobserve(end);
    if (shown < found.length) watch.observe(end);
  }
  const show = () => {
    found = findIcons(icons, search.value);
    shown = 0;
    list.replaceChildren();
    scroller.scrollTop = 0;
    none.hidden = found.length > 0;
    none.textContent = icons.length ? 'No icon with this name. You can also paste the ID of any Roblox picture into the field.' : 'The icons are only there when the app runs on a server. Paste the ID of a Roblox picture into the field instead.';
    more();
  };
  search.addEventListener('input', () => { if (icons.length) show(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') list.firstElementChild?.click(); });
  if (!isTouch()) search.focus();
  icons = await iconLibrary();
  if (dialog.box.isConnected) show();
}
