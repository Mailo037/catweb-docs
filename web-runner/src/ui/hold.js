/**
 * Something that is moved by dragging it: at once with a mouse, and with a finger after
 * holding it, because before that the finger scrolls.
 */

/** How long a finger holds it (ms) */
const HOLD = 320;

/**
 * @param {HTMLElement} el
 * @param {object} options
 * @param {(e: PointerEvent) => boolean} [options.when] - Can it be moved by this?
 * @param {(e: PointerEvent, threshold: number) => void} options.begin - Follows the pointer from here on
 */
export function movable(el, { when = () => true, begin }) {
  let held = false;
  // The system would open a menu under the finger that holds it
  el.addEventListener('contextmenu', (e) => { if (held) { e.preventDefault(); e.stopPropagation(); } });
  el.addEventListener('touchmove', (e) => { if (held) e.preventDefault(); }, { passive: false });
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !when(e)) return;
    if (e.pointerType !== 'touch') {
      begin(e, 5);
      return;
    }
    const stop = () => {
      clearTimeout(timer);
      for (const type of ['pointermove', 'pointerup', 'pointercancel']) removeEventListener(type, check);
    };
    const check = (event) => {
      if (event.pointerId === e.pointerId && (event.type !== 'pointermove' || Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) > 8)) stop();
    };
    const timer = setTimeout(() => {
      stop();
      if (!el.isConnected) return;
      held = true;
      navigator.vibrate?.(8);
      begin(e, 0);
      // Letting go without having moved it must not press it
      const swallow = (event) => event.stopImmediatePropagation();
      el.addEventListener('click', swallow, { capture: true });
      const end = () => {
        held = false;
        for (const type of ['pointerup', 'pointercancel']) removeEventListener(type, end);
        const press = () => el.removeEventListener('click', swallow, { capture: true });
        setTimeout(press, 60);
        // The next touch is a new one, however soon it comes
        el.addEventListener('pointerdown', press, { capture: true, once: true });
      };
      for (const type of ['pointerup', 'pointercancel']) addEventListener(type, end);
    }, HOLD);
    for (const type of ['pointermove', 'pointerup', 'pointercancel']) addEventListener(type, check);
  });
}
