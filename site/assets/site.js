/** Runs on every page: the window, copy buttons, the contents of a document and the search. */
import { isPhone } from '../../web-runner/src/ui/dom.js';
import { scrollFrame } from '../../web-runner/src/ui/scroll_frame.js';
import { copy } from './menus.js';
import { openSearch } from './search_box.js';
import { initWindow, scroller } from './window.js';

initWindow({ search: openSearch });

document.addEventListener('click', (e) => {
  const button = e.target.closest?.('[data-copy]');
  if (button) copy(button.parentElement.querySelector('code').textContent.replace(/\n$/, ''), 'Copied');
});

// Tables and code that are wider than the page can be reached with Tab while they scroll
for (const el of document.querySelectorAll('.table, .code pre')) {
  scrollFrame(el, { sideways: true });
  new ResizeObserver(() => {
    const scrolls = el.scrollWidth > el.clientWidth + 1;
    if (scrolls === el.hasAttribute('tabindex')) return;
    for (const [key, value] of [['tabindex', '0'], ['role', 'group'], ['aria-label', el.matches('pre') ? 'Code' : 'Table']]) {
      if (scrolls) el.setAttribute(key, value);
      else el.removeAttribute(key);
    }
  }).observe(el);
}

// Marks the heading that is being read
const toc = document.getElementById('toc');
if (toc) {
  const links = new Map([...toc.querySelectorAll('a')].map((link) => [decodeURIComponent(link.hash.slice(1)), link]));
  const headings = [...links.keys()].map((id) => document.getElementById(id)).filter(Boolean);
  let here = null;
  const update = () => {
    const area = scroller();
    const line = (isPhone() ? 0 : area.getBoundingClientRect().top) + 100;
    let heading = headings.findLast((item) => item.getBoundingClientRect().top < line) ?? headings[0];
    // The last sections can't reach the top
    if (area.scrollTop > 0 && area.clientHeight + area.scrollTop > area.scrollHeight - 2) {
      const target = headings.find((item) => links.get(item.id).hash === location.hash);
      heading = target && target.getBoundingClientRect().top > 0 ? target : headings.at(-1);
    }
    if (heading === here) return;
    const before = links.get(here?.id);
    before?.classList.remove('is-selected');
    before?.removeAttribute('aria-current');
    here = heading;
    const link = links.get(here.id);
    link.classList.add('is-selected');
    link.setAttribute('aria-current', 'true');
    const middle = link.offsetTop - toc.clientHeight / 2;
    if (Math.abs(toc.scrollTop - middle) > toc.clientHeight / 3) toc.scrollTo({ top: middle });
  };
  let waiting = false;
  // From the page in the window and from the document alike
  document.addEventListener('scroll', (e) => {
    if (waiting || (e.target !== document && e.target.id !== 'content')) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; update(); });
  }, { passive: true, capture: true });
  addEventListener('hashchange', update);
  update();
}
