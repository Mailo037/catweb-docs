/** The icons and sounds of asset-library/: find one, copy its ID, see what else there is to know. */
import { enter, fill, h, icon, isPhone } from '../../web-runner/src/ui/dom.js';
import { openColorPicker } from '../../web-runner/src/ui/color_picker.js';
import { selectField, swatchField, toggleField } from '../../web-runner/src/ui/fields.js';
import { copy } from './menus.js';
import { placeFind, togglePanel, toTop } from './window.js';

const $ = (id) => document.getElementById(id);
const input = placeFind(document.querySelector('.page-head'));

/** How the pictures lie in previews/icons-00.webp and so on */
const COLUMNS = 20;
const PER_FILE = 400;
/** How many are shown at once */
const STEP = 240;

const ICON_KINDS = {
  navigation: 'Navigation and arrows', actions: 'Actions', status: 'Status and alerts', people: 'People and hands', communication: 'Communication',
  media: 'Media and design', commerce: 'Shop and rewards', files: 'Files, time and data', tech: 'Tech and devices', places: 'Places and transport',
  nature: 'Nature and weather', animals: 'Animals', food: 'Food and drink', gaming: 'Gaming and sports', symbols: 'Symbols and shapes',
  emoji: 'Emoji and faces', brands: 'Brand logos', objects: 'Everyday objects', ui: 'UI parts and key prompts'
};
const SOUND_KINDS = {
  click: 'Click and tap', hover: 'Hover', toggle: 'Toggle and switch', open: 'Open', close: 'Close and cancel', transition: 'Whoosh and transition',
  page: 'Paper and pages', notification: 'Notification', success: 'Success', reward: 'Coins and rewards', error: 'Error',
  warning: 'Warning and alarm', typing: 'Typing', loading: 'Loading and startup', drag: 'Drag, scroll and snap', pop: 'Pop and bounce',
  timer: 'Timer and countdown', magic: 'Sparkle and magic', cinematic: 'Impacts and risers', tech: 'Tech and glitch', retro: 'Retro and 8-bit',
  lock: 'Locks and keys', tools: 'Camera, scissors, trash', fun: 'Fun and reactions', notes: 'Single notes', ambience: 'Ambience loops'
};
const STYLES = { '': 'Any style', tint: 'Takes any color', outline: 'Outline', filled: 'Filled', color: 'Color', cartoon: 'Cartoon', emoji: 'Emoji', '3d': '3D', pixel: 'Pixel', favicon: 'Good as a favicon' };
const LENGTHS = { '': 'Any length', 1: 'Up to 1 s', 3: 'Up to 3 s', 10: 'Up to 10 s' };

const TABS = {
  icons: { name: 'Icons', find: 'Find an icon', kinds: ICON_KINDS, fits: (item) => (!only.preferred || item.preferred) && (!only.style || (only.style === 'tint' ? item.tint : only.style === 'favicon' ? item.favicon : item.style === only.style)) },
  sounds: { name: 'Sounds', find: 'Find a sound', kinds: SOUND_KINDS, fits: (item) => !only.length || item.seconds <= Number(only.length) }
};
const lists = { icons: [], sounds: [] };
const only = { preferred: false, style: '', length: '' };
let tint = null;
let tab = 'icons';
let kind = '';
let shown = STEP;
let selected = null;

/* ============================================================
 * SEARCH
 * ============================================================ */

const words = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** What people type for an icon that has another name */
const SAME = {
  house: 'home', moon: 'crescent-moon', settings: 'gear', close: 'x', delete: 'trash-can', trash: 'trash-can', edit: 'pencil', profile: 'user',
  email: 'mail', chat: 'message-text', cart: 'shopping-cart', flame: 'fire', warning: 'alert-triangle', info: 'info-circle', help: 'question-circle',
  mute: 'volume-off', sound: 'volume-high', language: 'globe', date: 'calendar', time: 'clock'
};

/** Adds the words an item can be found with. */
function prepare(item, more) {
  item.nameWords = item.name.split('-');
  item.tagWords = item.tags.flatMap(words);
  item.otherWords = words(`${item.title} ${more}`);
  item.text = `${item.name} ${item.tags.join(' ')} ${item.title}`.toLowerCase();
}

/** How well an item fits, 0 when a word is missing. */
function rank(item, wanted) {
  let sum = 0;
  for (const word of wanted) {
    const points = item.name === word || item.name === SAME[word] ? 12
      : item.nameWords[0] === word ? 10
        : item.tags[0] === word ? 9
          : item.nameWords.includes(word) || item.tags.includes(word) ? 8
            : item.tagWords.includes(word) ? 5
              : item.nameWords.some((other) => other.startsWith(word)) ? 4
                : item.tagWords.some((other) => other.startsWith(word)) ? 3
                  : item.otherWords.includes(word) ? 1 : 0;
    if (!points) return 0;
    sum += points;
  }
  return item.preferred ? sum + (sum >= 5 * wanted.length ? 6 : 2) : sum;
}

function found() {
  const wanted = words(input.value);
  const items = lists[tab].filter(TABS[tab].fits);
  if (!wanted.length) return kind ? items : [...items.filter((item) => item.preferred), ...items.filter((item) => !item.preferred)];
  const ranked = items.map((item) => [rank(item, wanted), item]).filter(([points]) => points);
  if (!ranked.length) return items.filter((item) => wanted.every((word) => word.length > 2 && item.text.includes(word)));
  return ranked.sort((a, b) => b[0] - a[0] || a[1].nameWords.length - b[1].nameWords.length).map(([, item]) => item);
}

/* ============================================================
 * LIST
 * ============================================================ */

/** One picture out of a file with 400 of them. Icons that take any color are drawn in it. */
function picture(item, size) {
  const place = item.p % PER_FILE;
  const look = {
    Image: `url(previews/icons-${String(Math.floor(item.p / PER_FILE)).padStart(2, '0')}.webp)`,
    Position: `${-(place % COLUMNS) * size}px ${-Math.floor(place / COLUMNS) * size}px`,
    Size: `${COLUMNS * size}px auto`
  };
  const el = h('i.picture', { class: item.tint ? 'is-tinted' : '', style: { '--size': `${size}px` } });
  for (const [name, value] of Object.entries(look)) el.style[`${item.tint ? 'mask' : 'background'}${name}`] = value;
  return item.tone === 'dark' ? h('span.is-ink.is-dark', null, el) : el;
}

const seconds = (item) => (item.seconds ? `${item.seconds} s` : 'Under 1 s');

const tile = (item) => h('button.wr-tile', { class: item.preferred ? 'is-preferred' : '', 'aria-pressed': String(item === selected), 'data-tip': item.name.length > 13 ? item.name : null, onclick: () => pick(item) }, picture(item, 48), h('span', null, item.name));
const line = (item) => h('button.wr-row.is-tall.sound', { 'aria-pressed': String(item === selected), onclick: () => pick(item) }, icon('sound'),
  h('span.wr-row-label', null, item.name, h('small', null, `${item.title ? `${item.title} by ` : 'by '}${item.creator}`)), h('span.wr-row-note', null, seconds(item)));

let drawn = null;
function draw() {
  const { kinds, name } = TABS[tab];
  const all = found();
  const counts = {};
  for (const item of all) counts[item.category] = (counts[item.category] ?? 0) + 1;
  if (kind && !counts[kind] && words(input.value).length) kind = '';
  const items = kind ? all.filter((item) => item.category === kind) : all;
  $('count').textContent = `${items.length.toLocaleString('en')}${kind ? ` in ${kinds[kind]}` : ''}`;
  $('empty').hidden = items.length > 0;
  $('more').hidden = items.length <= shown;

  fill(kindList, [['', `All ${name.toLowerCase()}`, all.length], ...Object.entries(kinds).map(([key, label]) => [key, label, counts[key] ?? 0])]
    .filter(([key, , count]) => count || key === kind || !key)
    .map(([key, label, count]) => h('button.wr-row', { 'aria-pressed': String(key === kind), onclick: () => { kind = key; show(); } }, h('span.wr-row-label', null, label), h('span.wr-row-note', null, count.toLocaleString('en')))));

  // "Show more" adds to what is there, so nothing is drawn again and the focus stays
  const nodes = items.slice(drawn?.key === keyOf() ? drawn.count : 0, shown).map(tab === 'icons' ? tile : line);
  if (drawn?.key === keyOf()) $('items').append(...nodes);
  else fill($('items'), nodes);
  drawn = { key: keyOf(), count: Math.min(items.length, shown), items };
}
const keyOf = () => JSON.stringify([tab, kind, input.value, only]);

/** Draws from the start again. */
function show() {
  shown = STEP;
  drawn = null;
  draw();
  toTop();
}

/* ============================================================
 * PANELS
 * ============================================================ */

const kindList = h('div');
const prop = (label, field, mark) => h('div.wr-prop', null, h('span.wr-prop-label', null, label, mark), field.el);

function drawFilters() {
  const style = selectField({ value: only.style, options: Object.keys(STYLES), names: STYLES, label: 'Style', onchange: (value) => { only.style = value; show(); } });
  const preferred = toggleField({ value: only.preferred, label: 'Only the preferred ones', onchange: (value) => { only.preferred = value; show(); } });
  // Numbers come first in an object, whatever the order in the source
  const length = selectField({ value: only.length, options: ['', '1', '3', '10'], names: LENGTHS, label: 'Length', onchange: (value) => { only.length = value; show(); } });
  fill($('filters'), h('div.filters', null, tab === 'icons' ? [prop('Style', style), prop('Preferred', preferred, h('i.is-preferred'))] : prop('Length', length)), kindList);
}

const store = (item) => `https://create.roblox.com/store/asset/${item.id}`;
const iconJson = (item) => JSON.stringify({
  class: 'ImageLabel', globalid: 'ic', alias: item.name, size: '{0,24},{0,24}', position: '{0,0},{0,0}', image_id: item.id, image: item.image,
  image_color: item.tint ? tint ?? '#ffffff' : '#ffffff', scale_type: 'Fit', background_transparency: '1'
}, null, 2);
const soundJson = (item) => JSON.stringify({ id: '5', globalid: 's1', text: ['Play audio', { value: item.id, t: 'string', l: 'id', assetbrowser: 'audio' }, '→', { value: '', t: 'string', l: 'variable?' }] }, null, 2);

const copyField = (label, value) => prop(label, { el: h('button.wr-select.copy-field', { 'aria-label': `Copy the ${label}: ${value}`, onclick: () => copy(value, `${label} copied`) }, h('span', null, value), icon('copy', 16)) });
const fact = (label, value) => value && h('div.wr-prop', null, h('dt.wr-prop-label', null, label), h('dd', null, value));
const section = (title, ...content) => h('section.wr-prop-section', null, h('h3.wr-prop-title', null, title), h('div.wr-prop-list', null, content));

function tintField() {
  const field = swatchField({ value: tint ?? '#ffffff', label: 'Color', onclick: (el) => openColorPicker(el, { color: tint ?? '#ffffff', oncolor: (next) => {
    tint = next;
    field.set(next);
    document.body.style.setProperty('--tint', next);
  } }) });
  return prop('Color', field);
}

function drawDetails() {
  const item = selected;
  if (!item) {
    fill($('details'), h('div.wr-empty', null, icon(tab === 'icons' ? 'image' : 'sound', 24), h('span', null, tab === 'icons' ? 'Pick an icon to copy its ID' : 'Pick a sound to copy its ID')));
    return;
  }
  const kinds = TABS[tab].kinds;
  const onStore = tab === 'sounds' || item.image.startsWith('rbxasset');
  fill($('details'),
    tab === 'icons' && h('div.preview', null, picture(item, 64)),
    h('p.name', null, item.name),
    h('p.by', null, `by ${item.creator}`),
    section('IDs', tab === 'icons' ? [copyField('Image ID', item.id), copyField('Image', item.image), item.tint && tintField()] : copyField('Sound ID', item.id)),
    h('div.buttons', null,
      h('button.wr-btn', { onclick: () => (tab === 'icons' ? copy(iconJson(item), 'ImageLabel copied') : copy(soundJson(item), 'Play audio block copied')) }, icon('copy'), tab === 'icons' ? 'Copy as ImageLabel' : 'Copy as block'),
      onStore && h('a.wr-btn', { href: store(item), target: '_blank', rel: 'noopener' }, icon('external'), tab === 'icons' ? 'Creator Store' : 'Listen on Roblox')),
    section('General', h('dl.facts', null, tab === 'icons'
      ? [fact('Kind', kinds[item.category]), fact('Style', STYLES[item.style] ?? item.style), fact('Color', item.tint ? 'Takes any' : 'Its own'), item.preferred && fact('Preferred', 'Yes')]
      : [fact('Kind', kinds[item.category]), fact('Length', seconds(item)), fact('Credit', item.credit)],
    fact('Title', item.title), fact('Tags', item.tags.join(', ')))));
  $('details').scrollTop = 0;
}

function pick(item) {
  const list = $('items');
  list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
  selected = item;
  list.children[drawn.items.indexOf(item)]?.setAttribute('aria-pressed', 'true');
  copy(item.id, tab === 'icons' ? 'Image ID copied' : 'Sound ID copied');
  drawDetails();
  enter($('details'));
  if (isPhone()) togglePanel('right', true);
}

/* ============================================================
 * START
 * ============================================================ */

function open(next) {
  tab = next;
  kind = '';
  selected = null;
  const { name, find } = TABS[tab];
  for (const el of document.querySelectorAll('.page-head h1, .wr-doc > span:first-child')) el.textContent = name;
  document.title = `${name} for CatWeb`;
  input.placeholder = find;
  input.setAttribute('aria-label', find);
  for (const link of document.querySelectorAll('.wr-modes a')) {
    if (link.dataset.area === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('items').className = tab === 'icons' ? 'tiles' : 'sounds';
  drawFilters();
  drawDetails();
  show();
  enter($('items'));
}

input.addEventListener('input', show);
$('more').addEventListener('click', () => {
  shown += STEP;
  draw();
});
const tabOf = () => (location.hash === '#sounds' ? 'sounds' : 'icons');
document.querySelector('.wr-modes [data-area="icons"]').addEventListener('click', (e) => {
  // The address without a hash is this page already
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  if (tab === 'icons') return;
  history.pushState(null, '', location.pathname);
  open('icons');
});
for (const type of ['hashchange', 'popstate']) addEventListener(type, () => { if (tabOf() !== tab) open(tabOf()); });

try {
  [lists.icons, lists.sounds] = await Promise.all(['icons.json', 'sounds.json'].map(async (file) => {
    const response = await fetch(file);
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    return response.json();
  }));
  for (const item of lists.icons) prepare(item, `${item.category} ${item.style}`);
  for (const item of lists.sounds) prepare(item, `${item.category} ${item.creator}`);
  open(tabOf());
} catch {
  $('empty').hidden = false;
  $('empty').lastElementChild.textContent = 'The lists could not be loaded. Check your connection and load the page again.';
}
