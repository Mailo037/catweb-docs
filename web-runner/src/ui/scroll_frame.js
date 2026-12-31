/**
 * Scroll areas fade out at the edges where there is more to see.
 */

import { perFrame } from './dom.js';

const FADE = 20;

/** @param {HTMLElement} el - The element that scrolls */
export function scrollFrame(el, { sideways = false } = {}) {
  el.classList.add('wr-scroll');
  const update = () => {
    const before = sideways ? el.scrollLeft : el.scrollTop;
    const rest = sideways ? el.scrollWidth - el.clientWidth - before : el.scrollHeight - el.clientHeight - before;
    el.style.setProperty('--fade-a', `${Math.max(0, Math.min(FADE, before))}px`);
    el.style.setProperty('--fade-b', `${Math.max(0, Math.min(FADE, rest - 1))}px`);
  };
  if (sideways) el.classList.add('wr-scroll-x');
  const later = perFrame(update);
  el.addEventListener('scroll', later, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(later);
    observer.observe(el);
    // The content decides how much there is to scroll
    const watch = () => {
      for (const child of el.children) observer.observe(child);
      later();
    };
    new MutationObserver(watch).observe(el, { childList: true });
    watch();
  }
  return el;
}
