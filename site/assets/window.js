/**
 * The window around every page: panels, theme, menus and what a page remembers. It works like the
 * one of the Web Runner and is built from its parts. The build turns these paths into `../src/`.
 */
import { h, isNarrow, isPhone, isTyping, keyLabel, storage, swapIcon } from '../../web-runner/src/ui/dom.js';
import { dialogOpen, openDialog } from '../../web-runner/src/ui/dialog.js';
import { closeMenus, contextMenu, menuOpen, openMenu } from '../../web-runner/src/ui/menu.js';
import { scrollFrame } from '../../web-runner/src/ui/scroll_frame.js';
import { pullable } from '../../web-runner/src/ui/sheet.js';
import { initTooltips } from '../../web-runner/src/ui/tooltip.js';
import { pageItems } from './menus.js';

export const root = document.body.dataset.root;
const page = document.documentElement;
const app = document.querySelector('.wr-app');
const area = document.getElementById('content');

/** What scrolls: the page in the window, on phones the whole document. */
export const scroller = () => (isPhone() ? document.scrollingElement : area);

/* ============================================================
 * PANELS
 * ============================================================ */

const PANELS = 'catweb-docs:window';
const read = (key) => {
  try {
    return JSON.parse(storage.get(key)) ?? {};
  } catch {
    return {};
  }
};
const panels = { left: document.getElementById('left'), right: document.getElementById('right') };
/** The one panel beside the page in a narrow window. */
let only = page.dataset.side;

function isOpen(side) {
  if (isPhone()) return app.classList.contains(side === 'left' ? 'has-drawer' : 'has-properties');
  return isNarrow() ? only === side : read(PANELS)[side] !== false;
}

export function togglePanel(side, open = !isOpen(side)) {
  if (!panels[side]) return;
  if (isPhone()) {
    const opener = document.activeElement;
    if (open && !isOpen(side)) panels[side].classList.remove('is-tall');
    app.classList.toggle('has-drawer', side === 'left' && open);
    app.classList.toggle('has-properties', side === 'right' && open);
    // Behind the left sheet only the bar can be reached. The right one leaves the page free
    for (const el of app.children) if (el !== panels.left.parentElement) el.inert = isOpen('left') && !el.matches('.wr-side-shade, .wr-phone-bar');
    for (const el of panels.left.parentElement.children) if (el !== panels.left) el.inert = isOpen('left');
    if (open) {
      panels[side].opener = opener;
      (panels[side].querySelector('[aria-current], .is-selected') ?? panels[side].querySelector('[data-close]'))?.focus({ preventScroll: true });
    } else if (panels[side].contains(opener) || opener === document.body) panels[side].opener?.focus({ preventScroll: true });
  } else if (isNarrow()) only = open ? side : only === side ? null : only;
  else storage.set(PANELS, JSON.stringify({ ...read(PANELS), [side]: open }));
  showPanels();
}

function showPanels() {
  const { left, right } = { left: isOpen('left'), right: isOpen('right') };
  page.classList.toggle('no-sidebar', !left);
  page.classList.toggle('no-properties', !right);
  for (const button of document.querySelectorAll('[data-toggle]')) {
    const open = button.dataset.toggle === 'left' ? left : right;
    if ('pressed' in button.dataset) button.setAttribute('aria-pressed', String(open));
    else {
      button.dataset.tip = `${open ? 'Hide' : 'Show'} ${button.dataset.name}`;
      button.setAttribute('aria-label', button.dataset.tip);
      swapIcon(button, `panel-${button.dataset.toggle}${open ? '-on' : ''}`, button.dataset.toggle === 'left' ? 20 : 18);
    }
  }
}

function closeDrawers() {
  for (const side of ['left', 'right']) if (isPhone() && isOpen(side)) togglePanel(side, false);
}

/* ============================================================
 * THEME
 * ============================================================ */

/** The Web Runner keeps it here, so both always look the same. */
const RUNNER = 'catweb-runner:window';
const light = matchMedia('(prefers-color-scheme: light)');

function showTheme() {
  const { theme } = read(RUNNER);
  page.dataset.theme = theme === 'light' || theme === 'dark' ? theme : light.matches ? 'light' : 'dark';
  swapIcon(document.querySelector('[data-theme-toggle]'), page.dataset.theme === 'light' ? 'sun' : 'moon', 20);
}

function setTheme(theme) {
  storage.set(RUNNER, JSON.stringify({ ...read(RUNNER), theme }));
  showTheme();
}

/* ============================================================
 * MENUS
 * ============================================================ */

const go = (address) => () => { location.href = new URL(address, document.baseURI).href; };

function appMenu() {
  const now = read(RUNNER).theme ?? 'system';
  return [
    { label: 'Theme', icon: page.dataset.theme === 'light' ? 'sun' : 'moon', items: [['system', 'Like the system'], ['dark', 'Dark'], ['light', 'Light']].map(([theme, label]) => ({ label, checked: now === theme, action: () => setTheme(theme) })) },
    !isPhone() && { label: 'Shortcuts', icon: 'keyboard', keys: '?', action: openShortcuts },
    'line',
    { label: 'MCP server', icon: 'terminal', hint: 'The docs in your AI app', action: go(`${root}docs/mcp.html`) },
    { label: 'GitHub', icon: 'external', action: go('https://github.com/Mailo037/catweb-docs') }
  ];
}

function openShortcuts() {
  const rows = [['Search everything', keyLabel('Mod+K')], ['Search here', '/'], ['Show or hide the sidebar', keyLabel('Mod+B')], panels.right && ['Show or hide the right side', keyLabel('Mod+Shift+B')], ['Shortcuts', '?']].filter(Boolean);
  openDialog({ title: 'Shortcuts', width: 360, body: h('div.wr-shortcuts', { style: { columns: '1' } }, h('section', null, rows.map(([what, keys]) => h('div', null, h('span', null, what), h('kbd', null, keys))))) });
}

/* ============================================================
 * SCROLLING
 * ============================================================ */

/** The browser only remembers how far a whole document was scrolled, so the window does it for its page. */
function rememberScroll() {
  if (!isPhone()) history.replaceState({ ...history.state, top: area.scrollTop }, '');
}

const SCROLL_KEYS = { ArrowDown: 60, ArrowUp: -60, PageDown: 0.9, PageUp: -0.9, Home: -Infinity, End: Infinity, ' ': 0.9 };

/** Before something in the page was clicked, the browser doesn't know that the keys are meant for it. */
function scrollByKey(e) {
  if (isPhone() || document.activeElement !== document.body || e.ctrlKey || e.metaKey || e.altKey || !(e.key in SCROLL_KEYS)) return false;
  const step = SCROLL_KEYS[e.key] * (e.key === ' ' && e.shiftKey ? -1 : 1);
  area.focus({ preventScroll: true });
  if (Number.isFinite(step)) area.scrollBy({ top: Math.abs(step) < 1 ? step * area.clientHeight : step });
  else area.scrollTop = step > 0 ? area.scrollHeight : 0;
  return true;
}

/* ============================================================
 * START
 * ============================================================ */

/** @param {{ search: () => void }} options - `search` opens the search over everything */
export function initWindow({ search }) {
  initTooltips();
  showPanels();
  showTheme();
  for (const [side, el] of Object.entries(panels)) if (el) pullable(el, { grows: true, close: () => togglePanel(side, false) });
  for (const el of document.querySelectorAll('[data-fade]')) scrollFrame(el);
  if (!isPhone()) scrollFrame(area);

  document.addEventListener('click', (e) => {
    const hit = (selector) => e.target.closest?.(selector);
    let el = hit('[data-toggle]');
    if (el) togglePanel(el.dataset.toggle);
    else if ((el = hit('[data-close]'))) togglePanel(el.dataset.close, false);
    else if (hit('.wr-side-shade')) closeDrawers();
    else if (hit('[data-search]')) {
      closeDrawers();
      search();
    } else if (hit('[data-theme-toggle]')) setTheme(page.dataset.theme === 'light' ? 'dark' : 'light');
    else if (hit('[data-shortcuts]')) openShortcuts();
    else if ((el = hit('[data-page]'))) openMenu(el, pageItems(el.dataset, location.href), { title: 'Page' });
    else if ((el = hit('[data-app]'))) openMenu(el, appMenu(), { align: 'end', title: 'CatWeb Docs' });
    // A link inside of a panel on a phone: the page is what comes next
    else if (hit('.wr-side a[href^="#"]')) closeDrawers();
  });
  contextMenu(document.querySelector('.wr-rail'), appMenu);

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'k' && !dialogOpen()) search();
    else if (dialogOpen() || menuOpen()) return;
    else if (mod && key === 'b' && !e.altKey) togglePanel(e.shiftKey ? 'right' : 'left');
    else if (e.key === 'Escape' && isPhone() && (isOpen('left') || isOpen('right'))) closeDrawers();
    else if (mod || e.altKey || isTyping(e.target)) return;
    else if (e.key === '/') {
      const field = document.querySelector('#find input');
      if (field) {
        if (!isPhone()) togglePanel('left', true);
        field.focus();
        field.select();
      } else search();
    } else if (e.key === '?') openShortcuts();
    else if (!scrollByKey(e)) return;
    e.preventDefault();
  });

  if (!isPhone()) {
    if (history.state?.top !== undefined) area.scrollTop = history.state.top;
    for (const list of document.querySelectorAll('.wr-side .list')) {
      const row = list.querySelector('[aria-current]');
      if (row && row.offsetTop + row.offsetHeight > list.clientHeight) list.scrollTop = row.offsetTop - list.clientHeight / 2;
    }
  }
  addEventListener('pagehide', () => { closeMenus(); rememberScroll(); });
  document.addEventListener('click', (e) => { if (e.target.closest?.('a[href^="#"]')) rememberScroll(); }, true);
  addEventListener('popstate', ({ state }) => {
    if (isPhone()) return;
    if (state?.top !== undefined) area.scrollTop = state.top;
    else if (!location.hash) area.scrollTop = 0;
  });

  light.addEventListener('change', showTheme);
  // Paper is white
  addEventListener('beforeprint', () => { page.dataset.theme = 'light'; });
  addEventListener('afterprint', showTheme);
  // Another page or the Web Runner may have changed them meanwhile
  addEventListener('storage', () => { showTheme(); showPanels(); });
  addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return;
    closeDrawers();
    showTheme();
    showPanels();
  });
  for (const query of ['(max-width: 760px)', '(max-width: 1000px)']) {
    matchMedia(query).addEventListener('change', () => {
      closeMenus();
      app.classList.remove('has-drawer', 'has-properties');
      for (const el of document.querySelectorAll('.wr-app [inert]')) el.inert = false;
      showPanels();
    });
  }
}

/** Moves the search field of a panel into the page on phones, so that what it finds can be seen. */
export function placeFind(head) {
  const find = document.getElementById('find');
  const place = () => {
    if (isPhone()) head.append(find);
    else panels.left.querySelector('.wr-side-content').prepend(find);
  };
  place();
  matchMedia('(max-width: 760px)').addEventListener('change', place);
  return find.querySelector('input');
}

/** Something else is shown now: it begins at its top. */
export function toTop() {
  if (isPhone()) document.scrollingElement.scrollTop = 0;
  else area.scrollTop = 0;
}
