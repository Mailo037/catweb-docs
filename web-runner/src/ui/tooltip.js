/**
 * Tooltips for everything with `data-tip`. `data-keys` adds the shortcut. Text that is cut off
 * tells the rest of it in the same way.
 */

import { enter, h, isTouch, keyLabel, leave } from './dom.js';

const DELAY = 450;
let current = null;
let timer = 0;
let lastClosed = 0;

export function initTooltips(root = document) {
  root.addEventListener('pointerover', (e) => {
    if (isTouch()) return;
    const el = cutText(e.target) ?? e.target.closest?.('[data-tip]');
    if (current?.el === el) return;
    close();
    if (!el) return;
    // The next one opens right away while the pointer moves along a toolbar
    timer = setTimeout(() => open(el), Date.now() - lastClosed < 300 ? 40 : DELAY);
  });
  for (const type of ['pointerdown', 'keydown', 'wheel', 'blur']) root.addEventListener(type, close, { capture: true, passive: true });
}

/** The element if it ends in "…" and has no tip of its own. The page keeps what it cuts off. */
function cutText(el) {
  if (!(el instanceof HTMLElement) || el.dataset.tip || el.scrollWidth <= el.clientWidth || el.closest('.wr-canvas')) return null;
  return getComputedStyle(el).textOverflow === 'ellipsis' ? el : null;
}

function open(el) {
  const text = el.dataset.tip ?? el.textContent;
  if (!el.isConnected || !text) return;
  const box = h('div.wr-tooltip', { role: 'tooltip' }, text, el.dataset.keys && h('kbd', null, keyLabel(el.dataset.keys)));
  document.body.append(box);
  const target = el.getBoundingClientRect();
  const size = box.getBoundingClientRect();
  const side = el.dataset.tipSide;
  let x = target.left + target.width / 2 - size.width / 2;
  let y = target.bottom + 8;
  if (side === 'right') {
    x = target.right + 8;
    y = target.top + target.height / 2 - size.height / 2;
  } else if (side === 'top' || y + size.height > innerHeight - 8) {
    y = target.top - size.height - 8;
  }
  box.style.left = `${Math.round(Math.max(8, Math.min(x, innerWidth - size.width - 8)))}px`;
  box.style.top = `${Math.round(Math.max(8, y))}px`;
  current = { el, box };
  enter(box, 'fade', 120);
}

function close() {
  clearTimeout(timer);
  if (!current) return;
  leave(current.box, 'fade', 90);
  current = null;
  lastClosed = Date.now();
}
