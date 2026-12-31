/**
 * Menus: under a button, at the pointer (right click), as a sheet on phones, and lists to
 * search and pick from.
 *
 * Item: { label, icon, keys, hint, checked, disabled, danger, action, items } or 'line'.
 */

import { enter, fill, h, icon, isPhone, keyLabel, leave, visibleArea } from './dom.js';
import { scrollFrame } from './scroll_frame.js';
import { pullable } from './sheet.js';

const LONG_PRESS = 480;
/** Until then a finger may only want to tap or scroll. After it, what is held shows that its menu comes */
const HOLD_SHOWS = 140;
const HOLDABLE = '.wr-row, .wr-card, .wr-tile, .wr-doc';
/** What has a menu of the browser that people need: paste, spelling and so on. */
const TEXT = 'input, textarea, [contenteditable="true"]';
let openMenus = [];

/** Is a menu or a popover open? Then plain keys are meant for it. */
export const menuOpen = () => openMenus.length > 0;

/** Closes every open menu. */
export function closeMenus() {
  for (const menu of openMenus.splice(0)) menu.close();
}

/**
 * @param {HTMLElement|{x: number, y: number}} at - Button to open under, or a point
 * @param {Array} items
 * @param {{ title?: string, align?: 'start'|'end', side?: 'below'|'right', width?: number, onclose?: Function, parent?: object }} [options]
 */
export function openMenu(at, items, options = {}) {
  if (!options.parent) {
    const again = openMenus[0]?.at === at && at instanceof Element;
    closeMenus();
    if (again) return null;
  }
  const clean = tidy(items);
  if (!clean.length) return null;
  const list = h('div.wr-menu-list', { role: 'menu' });
  const menu = popup(at, list, options);
  const rows = [];
  for (const item of clean) {
    if (item === 'line') {
      list.append(h('div.wr-menu-line', { role: 'separator' }));
      continue;
    }
    const row = h('button.wr-menu-item', {
      role: item.checked === undefined ? 'menuitem' : 'menuitemcheckbox',
      'aria-checked': item.checked === undefined ? null : String(Boolean(item.checked)),
      class: item.danger ? 'is-danger' : '',
      disabled: item.disabled
    },
    item.swatch ? h('span.wr-dot', { data: { cat: item.swatch } }) : item.icon ? icon(item.icon) : null,
    h('span.wr-menu-label', null, item.label, item.hint && h('small', null, item.hint)),
    item.keys && h('kbd', null, keyLabel(item.keys)),
    item.checked && icon('check', 16),
    item.items && icon('chevron-right', 16));
    row.addEventListener('click', () => {
      if (item.items) {
        submenu(row, item);
        return;
      }
      closeMenus();
      item.action?.();
    });
    row.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      row.focus({ preventScroll: true });
      if (openMenus.at(-1) !== menu) closeAfter(menu);
      if (item.items && !isPhone()) submenu(row, item);
    });
    rows.push(row);
    list.append(row);
  }
  const submenu = (row, item) => {
    if (openMenus.at(-1)?.at === row) return;
    closeAfter(menu);
    openMenu(row, typeof item.items === 'function' ? item.items() : item.items, { side: 'right', parent: menu, title: item.label });
  };
  list.addEventListener('keydown', (e) => {
    const usable = rows.filter((row) => !row.disabled);
    const i = usable.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      usable.at((i + (e.key === 'ArrowDown' ? 1 : -1 + usable.length)) % usable.length)?.focus();
    } else if (e.key === 'ArrowRight') document.activeElement.querySelector('[data-icon="chevron-right"]') && document.activeElement.click();
    else if (e.key === 'ArrowLeft' && options.parent) {
      closeAfter(options.parent);
      at.focus?.();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      const next = [...usable.slice(i + 1), ...usable].find((row) => row.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase()));
      next?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  menu.place();
  if (!options.parent || options.focus) list.querySelector('.wr-menu-item:not(:disabled)')?.focus({ preventScroll: true });
  return menu;
}

function closeAfter(menu) {
  const i = openMenus.indexOf(menu);
  for (const child of openMenus.splice(i + 1)) child.close();
}

/** Lines only between two groups. */
function tidy(items) {
  const out = [];
  for (const item of items.flat()) {
    if (!item) continue;
    if (item === 'line' && (!out.length || out.at(-1) === 'line')) continue;
    out.push(item);
  }
  if (out.at(-1) === 'line') out.pop();
  return out;
}

/** The floating box of a menu. Closes with Escape or a press outside. */
function popup(at, content, { title, align = 'start', side = 'below', width, onclose, parent, className = '', clear = false } = {}) {
  const sheet = isPhone();
  const returnTo = parent ? null : document.activeElement;
  const box = h('div.wr-menu', { class: `${sheet ? 'is-sheet' : ''} ${className}` }, sheet && title && h('div.wr-menu-title', null, title), content);
  const shade = sheet ? h('div.wr-shade', { class: clear ? 'is-clear' : '' }) : null;
  if (shade) {
    document.body.append(shade);
    enter(shade, 'fade');
  }
  document.body.append(box);
  if (sheet) pullable(box, { close: closeMenus });
  scrollFrame(content);
  if (width) box.style.width = `${width}px`;

  const place = () => {
    if (sheet) box.style.setProperty('--covered', `${innerHeight - visibleArea().bottom}px`);
    else placeBox(box, at, { align, side, width });
  };
  place();
  enter(box, sheet ? 'sheet' : 'drop', sheet ? 240 : 140);

  const menu = { at, box, place, close: null };
  const outside = (e) => {
    if (openMenus.some((open) => open.box.contains(e.target))) return;
    // A press on the button that opened the menu closes it, through its own click
    if (at instanceof Element && at.contains(e.target)) return;
    closeMenus();
  };
  const onKey = (e) => {
    if (e.key !== 'Escape' || openMenus.at(-1) !== menu) return;
    e.preventDefault();
    e.stopPropagation();
    if (parent) closeAfter(parent);
    else closeMenus();
  };
  const windowWidth = innerWidth;
  const onResize = () => {
    if (innerWidth !== windowWidth) {
      closeMenus();
      return;
    }
    // Only the height has changed: that is the keyboard of a phone, and what somebody types into stays in sight
    place();
    if (box.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' });
  };
  menu.close = () => {
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onResize);
    for (const type of ['resize', 'scroll']) globalThis.visualViewport?.removeEventListener(type, onResize);
    if (box.contains(document.activeElement)) returnTo?.focus?.({ preventScroll: true });
    leave(box, sheet ? 'sheet' : 'fade', sheet ? 180 : 100);
    if (shade) leave(shade);
    onclose?.();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', onKey, true);
  addEventListener('resize', onResize);
  for (const type of ['resize', 'scroll']) globalThis.visualViewport?.addEventListener(type, onResize);
  openMenus.push(menu);
  return menu;
}

/** What was used last: the keyboard, or the mouse or a finger */
let cameByKey = false;
globalThis.document?.addEventListener('keydown', () => { cameByKey = true; }, true);
globalThis.document?.addEventListener('pointerdown', () => { cameByKey = false; }, true);

/** A floating box with anything in it, for example the colour picker. The page behind it stays as bright as it is. */
export function openPopover(at, content, options = {}) {
  closeMenus();
  // Somebody who came with the keyboard goes on inside. After a click, the keys still belong to what is selected
  const goesIn = cameByKey && at === document.activeElement;
  const menu = popup(at, content, { ...options, clear: true, className: `wr-popover ${options.className ?? ''}` });
  if (goesIn) content.querySelector('[tabindex="0"], input, button')?.focus({ preventScroll: true });
  return menu;
}

/**
 * Right click, long press and the "…" button open the same menu.
 *
 * @param {HTMLElement} el - Element or list that gets the menu
 * @param {(event: Event) => Array|null} items - Null leaves the event alone
 */
export function contextMenu(el, items, title) {
  let timer = 0;
  let from = null;
  let showing = 0;
  let held = null;
  const letGo = () => {
    clearTimeout(showing);
    held?.classList.remove('is-held');
    held = null;
  };
  const open = (e, x, y) => {
    const list = items(e);
    if (!list?.length) return false;
    // What is held stays marked while its menu is open
    openMenu({ x, y }, list, { title: typeof title === 'function' ? title(e) : title, onclose: letGo });
    return true;
  };
  el.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented || e.target.closest?.(TEXT)) return;
    if (openMenus.length && from) {
      e.preventDefault();
      return;
    }
    if (open(e, e.clientX, e.clientY)) {
      e.preventDefault();
      e.stopPropagation();
    }
  });
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || e.target.closest?.(TEXT)) return;
    from = { x: e.clientX, y: e.clientY };
    clearTimeout(timer);
    letGo();
    const holds = e.target.closest?.(HOLDABLE);
    if (holds && el.contains(holds)) {
      showing = setTimeout(() => {
        // The inner one of two lists was first
        if (document.querySelector('.is-held')) return;
        held = holds;
        held.classList.add('is-held');
      }, HOLD_SHOWS);
    }
    timer = setTimeout(() => {
      // A list in a panel that has a menu too: the inner one was first
      if (!from || openMenus.length || !open(e, from.x, from.y)) return;
      navigator.vibrate?.(8);
      // The finger is still down; letting go must not press what is under it
      addEventListener('click', stopOnce, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', stopOnce, { capture: true }), 700);
    }, LONG_PRESS);
  });
  const cancel = () => {
    clearTimeout(timer);
    from = null;
    if (!openMenus.length) letGo();
  };
  el.addEventListener('pointermove', (e) => {
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) cancel();
  });
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
}

function stopOnce(e) {
  e.preventDefault();
  e.stopPropagation();
}

/* ============================================================
 * PICKERS
 * ============================================================ */

/**
 * A list to search and pick from.
 *
 * @param {HTMLElement} at
 * @param {object} options
 * @param {Array<{ value: string, label?: string, icon?: string, swatch?: string, hint?: string, group?: string, style?: string }>} options.items
 * @param {string} [options.value] - The current one
 * @param {(value: string) => void} options.onpick
 * @param {boolean|((text: string) => Array)} [options.custom] - Whatever is typed can be picked too
 * @param {Array} [options.top] - Items with `run` that are always at the top
 * @param {string} [options.placeholder]
 */
export function openPicker(at, { items, value, onpick, custom = false, top = [], placeholder = 'Search', empty = 'Nothing found', width = 260, onclose }) {
  closeMenus();
  const input = h('input.wr-input', { type: 'text', placeholder, spellcheck: 'false', autocomplete: 'off' });
  const list = h('div.wr-menu-list', { role: 'listbox' });
  const wrap = h('div.wr-picker', null, h('div.wr-picker-search', null, icon('search', 16), input), list);
  const menu = popup(at, wrap, { width, onclose, title: null, className: 'wr-popover' });
  wrap.classList.remove('wr-scroll');
  scrollFrame(list);
  let shown = [];
  let active = 0;

  const pick = (item) => {
    closeMenus();
    if (item.run) item.run();
    else onpick(item.value);
  };
  const render = () => {
    const wanted = input.value.trim().toLowerCase();
    shown = [];
    const starts = [];
    const others = [];
    for (const item of items) {
      const text = `${item.label ?? item.value} ${item.hint ?? ''}`.toLowerCase();
      if (!wanted || text.startsWith(wanted)) starts.push(item);
      else if (text.includes(wanted)) others.push(item);
    }
    shown = [...starts, ...others].slice(0, 300);
    if (custom && wanted && !items.some((item) => item.value.toLowerCase() === wanted)) {
      const typed = input.value.trim();
      shown.push(...(typeof custom === 'function' ? custom(typed) : [{ value: typed, label: `Use “${typed}”`, icon: 'edit' }]));
    }
    if (!wanted) shown.unshift(...top);
    active = Math.max(0, wanted ? 0 : shown.findIndex((item) => item.value === value && !item.run));
    let group = null;
    fill(list, shown.map((item, i) => {
      const head = !wanted && item.group && item.group !== group ? h('div.wr-menu-head', null, group = item.group) : null;
      return [head, h('button.wr-menu-item', {
        role: 'option', data: { i }, 'aria-selected': String(item.value === value && !item.run), tabindex: '-1',
        onclick: () => pick(item),
        onpointermove: () => setActive(i, false)
      }, item.swatch ? h('span.wr-dot', { data: { cat: item.swatch } }) : item.icon ? icon(item.icon) : null,
      h('span.wr-menu-label', { style: item.style ? { fontFamily: item.style } : null }, item.label ?? item.value, item.hint && h('small', null, item.hint)),
      item.value === value && !item.run && icon('check', 16))];
    }), !shown.length && h('p.wr-empty-line', null, empty));
    setActive(active);
  };
  const setActive = (i, scroll = true) => {
    list.querySelector('.is-active')?.classList.remove('is-active');
    active = i;
    const row = list.querySelector(`[data-i="${i}"]`);
    row?.classList.add('is-active');
    if (scroll) row?.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (shown.length) setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
    } else if (e.key === 'Enter') {
      if (shown[active]) pick(shown[active]);
      else if (custom) pick({ value: input.value.trim() });
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  render();
  menu.place();
  input.focus({ preventScroll: true });
  return menu;
}

/** Puts a box next to a button or a point, on the side with enough space. */
function placeBox(box, at, { align, side, width }) {
  const button = at instanceof Element;
  // A button that was drawn again leaves the box where it is
  if (button && !at.isConnected) return;
  const { top, bottom } = visibleArea();
  const rect = button ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y, width: 0 };
  Object.assign(box.style, { left: '0', top: '0', bottom: '', maxHeight: '' });
  if (button && rect.width > 120 && !width && side === 'below') box.style.minWidth = `${rect.width}px`;
  // Not the rectangle: the box may still be growing in
  const size = { width: box.offsetWidth, height: box.offsetHeight };
  const gap = button ? 6 : 2;
  let x = side === 'right' ? rect.right + 4 : align === 'end' ? rect.right - size.width : rect.left;
  if (side === 'right' && x + size.width > innerWidth - 8) x = rect.left - size.width - 4;
  box.style.left = `${Math.round(Math.max(8, Math.min(x, innerWidth - size.width - 8)))}px`;
  if (side === 'right') {
    const y = Math.max(top + 8, Math.min(rect.top - 6, bottom - 8 - size.height));
    Object.assign(box.style, { top: `${Math.round(y)}px`, maxHeight: `${Math.round(bottom - 8 - y)}px` });
    return;
  }
  // The button itself may be behind the keyboard
  const end = Math.max(rect.bottom + gap, top + 8);
  const start = Math.min(rect.top - gap, bottom - 8);
  const below = bottom - 8 - end;
  const above = start - 8 - top;
  if (size.height > below && above > below) {
    // Held at the bottom, so it stays at the button when it gets shorter
    Object.assign(box.style, { top: 'auto', bottom: `${Math.round(innerHeight - start)}px`, maxHeight: `${Math.round(above)}px` });
  } else Object.assign(box.style, { top: `${Math.round(end)}px`, maxHeight: `${Math.round(below)}px` });
}
