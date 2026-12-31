/**
 * Sheets from the bottom of a phone: a grip to pull at. Down closes the sheet, and one that can
 * grow becomes as high as the window when it is pulled up.
 */

import { h, track } from './dom.js';

/** Where a finger can take a sheet: the grip and the title beside it. */
const HANDLE = '.wr-grip, .wr-side-head, .wr-props-head, .wr-menu-title, .wr-dialog > header';
/** What stays free above the highest sheet, as in `.is-tall`. */
const GAP = 12;
/** A flick goes on as far as it would have moved in this time, in ms. */
const FLICK = 160;

/**
 * Gives a sheet its grip. Where the grip is not shown, nothing can be pulled.
 *
 * @param {HTMLElement} el
 * @param {{ close: () => void, grows?: boolean }} options
 */
export function pullable(el, { close, grows = false }) {
  const grip = h('div.wr-grip', { 'aria-hidden': 'true' });
  el.prepend(grip);
  el.addEventListener('pointerdown', (down) => {
    if (down.button || !grip.offsetParent || !down.target.closest?.(HANDLE) || down.target.closest('button, input, a')) return;
    let from = 0;
    let normal = 0;
    let most = 0;
    let last = { y: down.clientY, time: down.timeStamp };
    let speed = 0;
    track(down, {
      start() {
        from = el.offsetHeight;
        el.style.transition = 'none';
        most = grows ? el.getBoundingClientRect().bottom - GAP : from;
        const tall = el.classList.contains('is-tall');
        el.classList.remove('is-tall');
        normal = el.offsetHeight;
        el.classList.toggle('is-tall', tall);
      },
      move(e, dx, dy) {
        const time = e.timeStamp - last.time;
        if (time > 0) speed = (e.clientY - last.y) / time;
        last = { y: e.clientY, time: e.timeStamp };
        const height = Math.min(most, from - dy);
        if (grows) el.style.height = `${Math.max(normal, height)}px`;
        el.style.translate = `0 ${Math.max(0, normal - height)}px`;
      },
      end(e, moved, cancelled) {
        if (!moved) return;
        // A finger that has stopped before it lets go doesn't flick
        if (e.timeStamp - last.time > 80) speed = 0;
        const height = from - (last.y - down.clientY) - speed * FLICK;
        const closes = !cancelled && height < normal * 0.65;
        if (!cancelled) el.classList.toggle('is-tall', grows && height > (normal + most) / 2);
        el.style.transition = '';
        el.style.height = '';
        // What is closed goes on from where it is
        if (closes) close();
        if (!closes || grows) el.style.translate = '';
      }
    });
  });
}

// Safari on iPhones shows :active only on pages that listen to touches
globalThis.document?.addEventListener('touchstart', () => {}, { passive: true });
