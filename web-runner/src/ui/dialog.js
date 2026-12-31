/**
 * Dialogs, which are sheets from the bottom on phones, and short messages.
 */

import { enter, h, icon, isPhone, leave, visibleArea } from './dom.js';
import { scrollFrame } from './scroll_frame.js';
import { pullable } from './sheet.js';

let open = null;

/** True while a dialog covers the page. */
export const dialogOpen = () => Boolean(open);

/**
 * @param {object} options
 * @param {string} options.title
 * @param {Node|Node[]} options.body
 * @param {Array<{ label: string, kind?: 'main'|'danger', action?: () => any, stay?: boolean }>} [options.buttons]
 * @param {number} [options.width]
 * @returns {{ close: Function, box: HTMLElement }}
 */
export function openDialog({ title, body, buttons = [], width = 420, onclose }) {
  open?.close();
  const returnTo = document.activeElement;
  const content = h('div.wr-dialog-body', null, body);
  const box = h('div.wr-dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: { width: `${width}px` } },
    h('header', null, h('h2', null, title), h('button.wr-icon-btn', { 'aria-label': 'Close', onclick: () => dialog.close() }, icon('x'))),
    content,
    buttons.length > 0 && h('footer', null, buttons.map((button) => h('button.wr-btn', {
      class: button.kind ? `is-${button.kind}` : '',
      onclick: () => {
        if (!button.stay) dialog.close();
        button.action?.();
      }
    }, button.label))));
  const shade = h('div.wr-shade.is-dialog', { onpointerdown: (e) => { if (e.target === shade) dialog.close(); } }, box);
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      dialog.close();
    } else if (e.key === 'Tab') {
      // The focus stays inside, and comes back when a click on a text or a toast took it away
      const stops = [...box.querySelectorAll('button, input, textarea, [tabindex="0"], a[href]')].filter((el) => !el.disabled && el.offsetParent);
      const edge = e.shiftKey ? stops[0] : stops.at(-1);
      if (document.activeElement === edge || !box.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
      }
    }
  };
  // A keyboard that lies on top of the window doesn't cover the sheet
  const place = () => shade.style.setProperty('--covered', `${innerHeight - visibleArea().bottom}px`);
  const dialog = {
    box,
    close() {
      if (open !== dialog) return;
      open = null;
      document.removeEventListener('keydown', onKey);
      globalThis.visualViewport?.removeEventListener('resize', place);
      if (isPhone()) leave(box, 'sheet', 180);
      leave(shade, 'fade', isPhone() ? 180 : 140);
      returnTo?.focus?.({ preventScroll: true });
      onclose?.();
    }
  };
  open = dialog;
  // Not on the box: after a click on a text nothing in it has the focus. A menu above it gets the key first
  document.addEventListener('keydown', onKey);
  document.body.append(shade);
  place();
  globalThis.visualViewport?.addEventListener('resize', place);
  pullable(box, { close: () => dialog.close() });
  scrollFrame(content);
  enter(shade, 'fade');
  enter(box, isPhone() ? 'sheet' : 'grow', isPhone() ? 260 : 200);
  (box.querySelector('[data-focus]') ?? box.querySelector('footer .is-main, footer .is-danger') ?? box.querySelector('header button')).focus({ preventScroll: true });
  return dialog;
}

/** Asks before something that can't be taken back. Resolves to true or false. */
export function confirm({ title, text, action = 'Delete', danger = true }) {
  return new Promise((resolve) => {
    let answer = false;
    openDialog({
      title,
      body: h('p', null, text),
      width: 380,
      buttons: [{ label: 'Cancel' }, { label: action, kind: danger ? 'danger' : 'main', action: () => { answer = true; resolve(true); } }],
      onclose: () => setTimeout(() => { if (!answer) resolve(false); })
    });
  });
}

/* ============================================================
 * TOAST
 * ============================================================ */

let toastBox = null;
let toastTimer = 0;

/**
 * @param {string} text
 * @param {{ kind?: 'info'|'problem', action?: { label: string, run: Function } }} [options]
 */
export function toast(text, { kind = 'info', action } = {}) {
  clearTimeout(toastTimer);
  if (toastBox) leave(toastBox, 'fade', 100);
  toastBox = h('div.wr-toast', { role: 'status', class: kind === 'problem' ? 'is-problem' : '' },
    kind === 'problem' && icon('problems'),
    h('span', null, text),
    action && h('button.wr-btn.is-quiet', { onclick: () => { hide(); action.run(); } }, action.label));
  document.body.append(toastBox);
  enter(toastBox, 'rise');
  const box = toastBox;
  const hide = () => {
    if (toastBox !== box) return;
    clearTimeout(toastTimer);
    toastBox = null;
    leave(box, 'rise');
  };
  toastTimer = setTimeout(hide, kind === 'problem' || action ? 6000 : 2600);
}
