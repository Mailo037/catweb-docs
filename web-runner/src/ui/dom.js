/**
 * Small helpers for building the interface: elements, icons and calm transitions.
 */

import { iconSvg } from './icons.js';

/**
 * Creates an element.
 *
 *   h('button.wr-btn', { title: 'Run', onclick: run }, icon('play'), 'Run')
 *
 * Props starting with "on" are listeners, `data` and `style` take objects, the rest are
 * attributes; `false`, `null` and `undefined` leave them out.
 */
export function h(tag, props = null, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (name === 'button') el.type = 'button';
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = el.className ? `${el.className} ${value}` : value;
    else if (key === 'data') Object.assign(el.dataset, value);
    else if (key === 'style') {
      for (const [prop, v] of Object.entries(value)) {
        if (prop.startsWith('--')) el.style.setProperty(prop, v);
        else el.style[prop] = v;
      }
    } else if (key === 'html') el.innerHTML = value;
    else if (key === 'value') el.value = value;
    else if (key === 'checked' || key === 'disabled' || key === 'hidden') el[key] = Boolean(value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child);
  }
}

/** Replaces everything inside of an element. */
export function fill(el, ...children) {
  el.textContent = '';
  append(el, children);
  return el;
}

export function icon(name, size = 18) {
  const el = document.createElement('span');
  el.className = 'wr-icon';
  el.dataset.icon = name;
  el.innerHTML = iconSvg(name, size);
  return el;
}

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches;
/** Tablets and small windows have space for one panel beside the page. */
export const isNarrow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 1000px)').matches;
export const isTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

/** The top and the bottom of what a keyboard on the screen leaves free. Android makes the window smaller, iOS lies on top of it. */
export function visibleArea() {
  const view = globalThis.visualViewport;
  // While somebody has zoomed in, it is the part they look at
  if (!view || Math.abs(view.scale - 1) > 0.01) return { top: 0, bottom: innerHeight };
  return { top: view.offsetTop, bottom: view.offsetTop + view.height };
}

/** Shortcut as people of this system know it: "Mod+Shift+Z" */
export function keyLabel(keys) {
  const mac = isMac();
  return keys.split('+').map((key) => ({
    Mod: mac ? '⌘' : 'Ctrl', Shift: mac ? '⇧' : 'Shift', Alt: mac ? '⌥' : 'Alt', Delete: mac ? '⌫' : 'Del',
    Up: '↑', Down: '↓', Left: '←', Right: '→', Plus: '+'
  })[key] ?? key).join(mac ? '' : '+');
}

/* ============================================================
 * MOTION
 * ============================================================ */

const EASE = 'cubic-bezier(0.22, 0.8, 0.24, 1)';

const MOVES = {
  fade: [{ opacity: 0 }, { opacity: 1 }],
  rise: [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
  drop: [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }],
  grow: [{ opacity: 0, transform: 'scale(0.97)' }, { opacity: 1, transform: 'none' }],
  sheet: [{ opacity: 0.6, transform: 'translateY(100%)' }, { opacity: 1, transform: 'none' }]
};

/** Plays the entrance of an element that was just added. */
export function enter(el, move = 'fade', duration = 180) {
  if (!el.animate) return el;
  const frames = reducedMotion() ? MOVES.fade : MOVES[move];
  el.animate(frames, { duration: reducedMotion() ? 80 : duration, easing: EASE });
  return el;
}

/** Fades an element out and removes it. Resolves when it is gone. */
export function leave(el, move = 'fade', duration = 140) {
  if (!el?.isConnected) return Promise.resolve();
  if (!el.animate) {
    el.remove();
    return Promise.resolve();
  }
  el.style.pointerEvents = 'none';
  const frames = reducedMotion() ? MOVES.fade : MOVES[move];
  const animation = el.animate(frames, { duration: reducedMotion() ? 60 : duration, easing: 'ease-in', direction: 'reverse', fill: 'forwards' });
  return animation.finished.catch(() => {}).then(() => el.remove());
}

/** Swaps the icon in a button: the old one blurs out, the new one blurs in. */
export function swapIcon(holder, name, size = 18) {
  const old = holder.querySelector('.wr-icon');
  if (old?.dataset.icon === name) return;
  const next = icon(name, size);
  if (!old) {
    holder.prepend(next);
    return;
  }
  old.replaceWith(next);
  if (!next.animate) return;
  const calm = reducedMotion();
  next.animate([{ opacity: 0, filter: calm ? 'none' : 'blur(3px)' }, { opacity: 1, filter: 'none' }], { duration: calm ? 80 : 200, easing: 'ease-out' });
}

/* ============================================================
 * POINTER
 * ============================================================ */

/**
 * Follows a pointer from its press to its release, also outside of the element.
 * `move(event, dx, dy)` starts after `threshold` pixels; `end(event, moved)` always runs.
 * Until then the keyboard has to wait, or a shortcut would change what is being held. Only
 * Escape gets through: it cancels.
 * @returns {() => void} Cancels too, when it hasn't ended yet
 */
export function track(down, { move, end, start, threshold = 3 }) {
  const { pointerId, clientX, clientY } = down;
  let moved = false;
  let ended = false;
  const onMove = (e) => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - clientX;
    const dy = e.clientY - clientY;
    if (!moved) {
      if (Math.hypot(dx, dy) < threshold) return;
      moved = true;
      start?.(e);
    }
    move?.(e, dx, dy);
  };
  const stop = (e) => {
    if (e.pointerId !== undefined && e.pointerId !== pointerId) return;
    if (e.type === 'keydown') {
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== 'Escape') return;
    }
    finish(e, e.type !== 'pointerup');
  };
  const finish = (e, cancelled) => {
    if (ended) return;
    ended = true;
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    removeEventListener('keydown', stop, true);
    if (moved) swallowClick();
    end?.(e, moved, cancelled);
  };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
  addEventListener('keydown', stop, true);
  return () => finish(down, true);
}

/** The click that follows a drag isn't meant as a click. */
function swallowClick() {
  const stop = (e) => {
    e.stopPropagation();
    e.preventDefault();
  };
  addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', stop, { capture: true }), 0);
}

/** Runs `work` at most once per frame, with the newest arguments. */
export function perFrame(work) {
  let frame = 0;
  let latest = [];
  const run = (...args) => {
    latest = args;
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      work(...latest);
    });
  };
  run.cancel = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  return run;
}

export function debounce(work, ms) {
  let timer = 0;
  const run = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      work(...args);
    }, ms);
  };
  run.cancel = () => {
    clearTimeout(timer);
    timer = 0;
  };
  run.pending = () => timer !== 0;
  return run;
}

/** True while the keyboard belongs to a field. */
export function isTyping(target) {
  if (!target?.closest) return false;
  if (target.isContentEditable) return true;
  const field = target.closest('input, textarea, select');
  return Boolean(field) && !['checkbox', 'radio', 'button', 'range'].includes(field.type);
}

/* ============================================================
 * CLIPBOARD, FILES, STORAGE
 * ============================================================ */

/** Copies text, with a way that also works on file:// and in older browsers. */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Not allowed here: try the old way
  }
  const area = h('textarea', { readonly: true, style: { position: 'fixed', opacity: '0' }, value: text });
  const focused = document.activeElement;
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  focused?.focus?.();
  return ok;
}

export function saveFile(name, content, type) {
  const url = typeof content === 'string' && content.startsWith('data:') ? content : URL.createObjectURL(new Blob([content], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** localStorage that never throws: private windows and file:// may not have it. */
export const storage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing to remove then
    }
  },
  /** All keys that start like this. */
  keys(start) {
    try {
      return Object.keys(localStorage).filter((key) => key.startsWith(start));
    } catch {
      return [];
    }
  }
};
