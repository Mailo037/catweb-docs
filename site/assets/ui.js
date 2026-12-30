/** Small parts every page uses: messages, menus, copying, fading edges. */

export const root = document.body.dataset.root;

/** Shows a floating element with a fade and returns a function that hides it again. */
export function show(element) {
  document.body.append(element);
  element.getBoundingClientRect(); // so that the fade has a start
  element.classList.add('is-open');
  return () => hide(element);
}

export function hide(element) {
  element.classList.remove('is-open');
  const done = () => element.remove();
  const time = parseFloat(getComputedStyle(element).transitionDuration) || 0;
  setTimeout(done, time * 1000);
}

let closeToast = null;
export function toast(message) {
  closeToast?.();
  const element = Object.assign(document.createElement('div'), { className: 'toast', textContent: message });
  element.setAttribute('role', 'status');
  const close = show(element);
  const timer = setTimeout(close, 2200);
  closeToast = () => { clearTimeout(timer); close(); closeToast = null; };
}

/**
 * Copies text. A promise is fine too: Safari only allows it when the copying itself starts right
 * after the click, not after the download.
 */
export async function copy(text, message) {
  try {
    if (typeof text === 'string') await navigator.clipboard.writeText(text);
    else await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((value) => new Blob([value], { type: 'text/plain' })) })]);
    toast(message);
  } catch {
    toast('Copying did not work');
  }
}

export async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

/** The tap that closes a menu should not press what is under it as well. */
function skipClick() {
  const stop = (event) => { event.preventDefault(); event.stopPropagation(); };
  const end = () => setTimeout(() => removeEventListener('click', stop, true), 300);
  addEventListener('click', stop, { capture: true, once: true });
  addEventListener('pointerup', end, { capture: true, once: true });
  addEventListener('pointercancel', end, { capture: true, once: true });
}

let closeMenu = null;

/**
 * @param {{ x: number, y: number }} at
 * @param {{ label: string, icon: string, href?: string, run?: () => void }[]} items
 * @param {HTMLElement} [opener] - gets the focus back
 */
export function openMenu(at, items, opener) {
  closeMenu?.();
  const menu = Object.assign(document.createElement('div'), { className: 'menu' });
  menu.setAttribute('role', 'menu');
  for (const { label, icon, href, run } of items) {
    const item = document.createElement(href ? 'a' : 'button');
    if (href) item.href = href;
    item.setAttribute('role', 'menuitem');
    item.innerHTML = icon;
    item.append(label);
    item.addEventListener('click', () => { closeMenu?.(); run?.(); });
    menu.append(item);
  }
  const close = show(menu);
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(at.x, innerWidth - width - 8))}px`;
  menu.style.top = `${at.y + height + 8 > innerHeight ? Math.max(8, at.y - height) : at.y}px`;
  opener?.setAttribute('aria-expanded', 'true');

  const outside = (event) => {
    if (menu.contains(event.target)) return;
    if (event.button === 0) skipClick();
    closeMenu?.();
  };
  const keys = (event) => {
    const all = [...menu.children];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      closeMenu?.();
    }
  };
  closeMenu = () => {
    closeMenu = null;
    removeEventListener('pointerdown', outside, true);
    removeEventListener('keydown', keys, true);
    removeEventListener('scroll', closeOnScroll, true);
    opener?.setAttribute('aria-expanded', 'false');
    if (menu.contains(document.activeElement)) opener?.focus();
    close();
  };
  // The last bit of a scroll may still arrive after the menu has opened
  const from = scrollY;
  const closeOnScroll = () => { if (Math.abs(scrollY - from) > 8) closeMenu?.(); };
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', keys, true);
  addEventListener('scroll', closeOnScroll, true);
  menu.firstElementChild.focus({ preventScroll: true });
}

/** Keeps the fades at the ends of a scroll area up to date. Tables and code can be reached with Tab while they scroll. */
export function fadeEdges(element) {
  const name = element.matches('.table') ? 'Table' : element.matches('pre') ? 'Code' : '';
  const update = () => {
    const across = element.scrollWidth > element.clientWidth + 1;
    const [at, size, length] = across ? [element.scrollLeft, element.clientWidth, element.scrollWidth] : [element.scrollTop, element.clientHeight, element.scrollHeight];
    element.style.setProperty('--fade-a', `${Math.min(at, 24)}px`);
    element.style.setProperty('--fade-b', `${Math.max(0, Math.min(length - size - at, 24))}px`);
    if (!name || across === element.hasAttribute('tabindex')) return;
    for (const [key, value] of [['tabindex', '0'], ['role', 'group'], ['aria-label', name]]) {
      if (across) element.setAttribute(key, value);
      else element.removeAttribute(key);
    }
  };
  element.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(element);
  update();
  return update;
}
