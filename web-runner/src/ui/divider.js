/**
 * The bar between two parts of the window. Dragging it changes the width of one of them, a
 * double click brings the normal width back, and with the focus the arrow keys move it.
 */

import { h, track } from './dom.js';

const STEP = 16;

/**
 * @param {object} options
 * @param {string} options.label - What gets wider or narrower
 * @param {() => 'left'|'right'} options.side - On which side of the bar that is now
 * @param {() => number} options.width - How wide it is now
 * @param {(width: number|null) => void} options.change - Null is the normal width. It keeps to the limits itself
 * @param {() => void} options.done - The new width stays
 */
export function divider({ label, side, width, change, done }) {
  const sign = () => (side() === 'left' ? 1 : -1);
  const el = h('div.wr-divider', { role: 'separator', 'aria-orientation': 'vertical', 'aria-label': label, tabindex: '0' });
  const reset = () => { change(null); done(); };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = width();
    const { classList } = document.documentElement;
    classList.add('is-resizing');
    el.classList.add('is-active');
    track(e, {
      threshold: 2,
      move: (event, dx) => change(start + sign() * dx),
      end: (event, moved, cancelled) => {
        classList.remove('is-resizing');
        el.classList.remove('is-active');
        if (!moved) return;
        if (cancelled) change(start);
        done();
      }
    });
  });
  el.addEventListener('dblclick', reset);
  el.addEventListener('keydown', (e) => {
    const steps = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (steps) change(width() + sign() * steps * STEP);
    else if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (steps) done();
    else reset();
  });
  return el;
}
