/**
 * Input fields. Every one returns { el, set(value) } and takes
 *   value     - the current value; `null` means the selected elements differ
 *   onchange  - called with the new value, also while dragging or typing
 *   ondone    - called when that edit is finished (one step for "Undo")
 */

import { toHexColor, wholeSequence } from '../script_values.js';
import { h, icon, swapIcon, track } from './dom.js';
import { closeMenus, openMenu, openPicker } from './menu.js';

const MIXED = 'Mixed';

/* ============================================================
 * TEXT
 * ============================================================ */

export function textField({ value, placeholder = '', label, onchange, ondone, mono = false, lines = false, clean, type = 'text' }) {
  const input = lines
    ? h('textarea.wr-input', { rows: 1, placeholder, 'aria-label': label, spellcheck: 'false' })
    : h('input.wr-input', { type, placeholder, 'aria-label': label, spellcheck: 'false', autocomplete: 'off' });
  if (mono) input.classList.add('is-mono');
  let before = '';
  const fit = () => {
    if (!lines) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(220, input.scrollHeight + 2)}px`;
  };
  const set = (next) => {
    if (document.activeElement === input && next === input.value) return;
    input.value = next ?? '';
    input.placeholder = next === null ? MIXED : placeholder;
    before = input.value;
    requestAnimationFrame(fit);
  };
  input.addEventListener('focus', () => { before = input.value; });
  input.addEventListener('input', () => {
    if (clean) {
      const at = input.selectionStart;
      const tidy = clean(input.value);
      if (tidy !== input.value) {
        input.value = tidy;
        input.setSelectionRange(Math.min(at, tidy.length), Math.min(at, tidy.length));
      }
    }
    fit();
    onchange(input.value);
  });
  input.addEventListener('blur', () => { if (input.value !== before) ondone?.(input.value); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !lines) input.blur();
    if (e.key === 'Escape') {
      e.stopPropagation();
      input.blur();
    }
  });
  if (!lines) input._rests = () => input.value === before;
  input._take = () => {
    if (input.value === before) return;
    before = input.value;
    ondone?.(input.value);
  };
  set(value);
  return { el: input, input, set };
}

/** True when nothing new has been typed into a field, so that undo belongs to the document. */
export const restsIn = (el) => Boolean(el._rests?.());

/** What is being typed into a field counts, although the field still has the focus. */
export const takeTyped = () => document.activeElement?._take?.();

/* ============================================================
 * NUMBERS
 * ============================================================ */

/** Reads "12", "50%", "1/3" or "100+20*2". */
export function readNumber(text) {
  const clean = String(text).replace(/,/g, '.').replace(/px|%|°|\s/g, '');
  if (!/^[\d.+\-*/()]+$/.test(clean)) return NaN;
  let pos = 0;
  const factor = () => {
    if (clean[pos] === '-') { pos++; return -factor(); }
    if (clean[pos] === '+') { pos++; return factor(); }
    if (clean[pos] === '(') {
      pos++;
      const inner = sum();
      if (clean[pos++] !== ')') return NaN;
      return inner;
    }
    const digits = /^(\d+\.?\d*|\.\d+)/.exec(clean.slice(pos))?.[0];
    if (!digits) return NaN;
    pos += digits.length;
    return Number(digits);
  };
  const product = () => {
    let left = factor();
    while (clean[pos] === '*' || clean[pos] === '/') left = clean[pos++] === '*' ? left * factor() : left / factor();
    return left;
  };
  function sum() {
    let left = product();
    while (clean[pos] === '+' || clean[pos] === '-') left = clean[pos++] === '+' ? left + product() : left - product();
    return left;
  }
  const result = sum();
  return pos === clean.length && Number.isFinite(result) ? result : NaN;
}

/**
 * A number. The label in front of it can be dragged sideways to change it.
 * `factor` turns what is stored into what is shown (100 for percent).
 * A field that stands for different numbers (its value is null) doesn't step from any of them:
 * `onshift` gets how much to add to each, and without it such a step does nothing.
 */
export function numberField({ value, label = '', name, step = 1, min = -Infinity, max = Infinity, unit = '', factor = 1, digits = 2, placeholder = '', onchange, onshift, ondone }) {
  const input = h('input.wr-number-input', { type: 'text', inputmode: 'decimal', 'aria-label': name ?? label, placeholder, autocomplete: 'off', spellcheck: 'false' });
  const grip = h('span.wr-number-label', null, label);
  const el = h('label.wr-number', { class: label ? '' : 'no-label' }, label && grip, input);
  let current = null;
  let mixed = false;
  const show = (n) => (n === null || n === '' || !Number.isFinite(Number(n)) ? '' : `${Number((Number(n) * factor).toFixed(digits))}${unit}`);
  const set = (next) => {
    current = next === '' || next === undefined ? null : next;
    mixed = next === null;
    if (document.activeElement === input) return;
    input.value = show(current);
    input.placeholder = next === null ? MIXED : placeholder;
  };
  const clamp = (n) => Math.max(min, Math.min(max, n));
  const change = (shown) => {
    const next = clamp(Number((shown / factor).toFixed(6)));
    current = next;
    mixed = false;
    onchange(next);
    return next;
  };
  const shift = (shown) => onshift?.(Number((shown / factor).toFixed(6)));
  const take = () => {
    if (input.value.trim() === show(current)) return;
    const n = readNumber(input.value);
    if (Number.isFinite(n)) {
      change(n);
      ondone?.();
    }
  };
  input._rests = () => input.value.trim() === show(current);
  input._take = take;
  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', () => {
    take();
    input.value = show(current);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      take();
      input.value = show(current);
      input.select();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      input.value = show(current);
      input.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const from = readNumber(input.value);
      const by = step * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
      if (mixed && !Number.isFinite(from)) {
        shift(by);
        return;
      }
      input.value = show(change((Number.isFinite(from) ? from : 0) + by));
      input.select();
    }
  });
  grip.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const start = (Number(current) || 0) * factor;
    const each = mixed;
    let shifted = 0;
    const shiftTo = (by) => {
      if (by !== shifted) shift(by - shifted);
      shifted = by;
    };
    track(e, {
      start: () => document.documentElement.classList.add('is-scrubbing'),
      move: (event, dx) => {
        const by = Math.round(dx / 2) * step * (event.shiftKey ? 10 : event.altKey ? 0.1 : 1);
        if (each) shiftTo(by);
        else input.value = show(change(start + by));
      },
      end: (event, moved, cancelled) => {
        document.documentElement.classList.remove('is-scrubbing');
        if (cancelled && moved && each) shiftTo(0);
        else if (cancelled && moved) input.value = show(change(start));
        if (moved) ondone?.();
        else input.focus();
      }
    });
  });
  set(value);
  return { el, input, set };
}

/* ============================================================
 * CHOICES
 * ============================================================ */

export function toggleField({ value, label, onchange }) {
  const el = h('button.wr-toggle', { role: 'switch', 'aria-label': label }, h('span'));
  let on = false;
  const set = (next) => {
    on = next === true || next === 'true';
    el.setAttribute('aria-checked', next === null ? 'mixed' : String(on));
  };
  el.addEventListener('click', () => {
    set(!on);
    onchange(on);
  });
  set(value);
  return { el, set };
}

/** A few options next to each other, with icons or words. */
export function segmentedField({ value, options, icons, names = {}, label, onchange }) {
  const buttons = options.map((option, i) => h('button', {
    'data-tip': icons ? names[option] ?? option : null, 'aria-label': names[option] ?? option,
    onclick: () => { set(option); onchange(option); }
  }, icons ? icon(icons[i]) : names[option] ?? option));
  const el = h('div.wr-segmented', { role: 'group', 'aria-label': label }, buttons);
  const set = (next) => buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(options[i] === next)));
  set(value);
  return { el, set };
}

export function selectField({ value, options, names = {}, label, onchange, title }) {
  const text = h('span');
  const el = h('button.wr-select', { 'aria-label': label, 'aria-haspopup': 'menu' }, text, icon('chevron-down', 16));
  let current = value;
  const set = (next) => {
    current = next;
    text.textContent = next === null ? MIXED : names[next] ?? next;
  };
  el.addEventListener('click', () => openMenu(el, options.map((option) => ({
    label: names[option] ?? option, checked: option === current, action: () => { set(option); onchange(option); }
  })), { title: title ?? label }));
  set(value);
  return { el, set };
}

/** Opens a long list to search in. `items` may be a function. */
export function pickerField({ value, items, label, names = {}, custom = false, placeholder, width, onchange, look }) {
  const text = h('span');
  const el = h('button.wr-select', { 'aria-label': label, 'aria-haspopup': 'listbox' }, text, icon('chevron-down', 16));
  let current = value;
  const set = (next) => {
    current = next;
    text.textContent = next === null ? MIXED : next === '' ? placeholder ?? 'None' : names[next] ?? next;
    text.classList.toggle('is-empty', next === '' || next === null);
    look?.(text, next);
  };
  el.addEventListener('click', () => openPicker(el, {
    items: typeof items === 'function' ? items() : items, value: current, custom, width,
    onpick: (next) => { set(next); onchange(next); }
  }));
  set(value);
  return { el, set };
}

/** The nine points of a box. */
export function anchorField({ value, onchange }) {
  const steps = [0, 0.5, 1];
  const names = [['Top left', 'Top', 'Top right'], ['Left', 'Center', 'Right'], ['Bottom left', 'Bottom', 'Bottom right']];
  const cells = steps.flatMap((y, row) => steps.map((x, column) => {
    const cell = h('button', { 'data-tip': names[row][column], 'aria-label': names[row][column], onclick: () => { set([x, y]); onchange([x, y]); } });
    cell.at = [x, y];
    return cell;
  }));
  const el = h('div.wr-anchor', { role: 'group', 'aria-label': 'Anchor' }, cells);
  const set = (next) => {
    for (const cell of cells) cell.setAttribute('aria-pressed', String(Boolean(next) && cell.at[0] === next[0] && cell.at[1] === next[1]));
  };
  set(value);
  return { el, set };
}

/** Only real colours reach the styles, whatever a file says. */
const paint = (color) => toHexColor(color) ?? 'transparent';

/** Button that shows a colour. */
export function swatchField({ value, label, onclick }) {
  const chip = h('span.wr-swatch-chip');
  const text = h('span');
  const el = h('button.wr-select.is-color', { 'aria-label': label, onclick: () => onclick(el) }, chip, text);
  /** The number beside the field tells the opacity, so here it is only part of the picture. */
  const set = (next, opacity = 1) => {
    chip.style.setProperty('--color', paint(next));
    chip.style.setProperty('--alpha', String(opacity ?? 1));
    text.textContent = next === null ? MIXED : String(next).replace('#', '').toUpperCase();
  };
  set(value);
  return { el, set };
}

/** Icon button that is on or off. */
export function iconToggle({ value, on, off = on, tip, label = tip, onchange }) {
  const el = h('button.wr-icon-btn', { 'data-tip': tip, 'aria-label': label });
  let state = null;
  const set = (next) => {
    if (state === Boolean(next)) return;
    state = Boolean(next);
    el.setAttribute('aria-pressed', String(state));
    swapIcon(el, state ? on : off);
  };
  el.addEventListener('click', () => {
    set(!state);
    onchange(state);
  });
  set(value);
  return { el, set };
}

/* ============================================================
 * GRADIENTS
 * ============================================================ */

/**
 * Stops on a bar. Colours: [[0, "#rrggbb"], …]; fades: [[0, 0.5], …] (transparency).
 * A press on the bar adds a stop, dragging one far away removes it.
 */
export function stopsField({ value, kind, onchange, ondone, pickColor, swatches }) {
  let stops = [];
  let active = 0;
  const bar = h('div.wr-stops-bar');
  const rail = h('div.wr-stops', null, bar);
  const side = h('div.wr-stops-edit');
  const el = h('div.wr-stops-field', null, rail, side);
  const css = (stop) => (kind === 'color' ? paint(stop[1]) : `rgb(255 255 255 / ${1 - stop[1]})`);
  let sent = '';
  const emit = () => {
    const list = wholeSequence(stops);
    sent = JSON.stringify(list);
    onchange(list);
  };

  const draw = ({ focus = false } = {}) => {
    const held = focus || rail.contains(document.activeElement);
    const sorted = [...stops].sort((a, b) => a[0] - b[0]);
    bar.style.setProperty('--stops', `linear-gradient(90deg, ${sorted.map((stop) => `${css(stop)} ${stop[0] * 100}%`).join(', ')})`);
    rail.querySelectorAll('.wr-stop').forEach((knob) => knob.remove());
    stops.forEach((stop, i) => {
      const knob = h('button.wr-stop', { 'aria-label': `Stop ${i + 1}`, 'aria-pressed': String(i === active), style: { left: `${stop[0] * 100}%`, '--color': css(stop) } });
      knob.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        e.stopPropagation();
        active = i;
        const rect = rail.getBoundingClientRect();
        let gone = false;
        track(e, {
          move: (event) => {
            gone = stops.length > 2 && Math.abs(event.clientY - rect.top - rect.height / 2) > 44;
            knob.classList.toggle('is-leaving', gone);
            stop[0] = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
            knob.style.left = `${stop[0] * 100}%`;
            emit();
          },
          end: (event, moved) => {
            if (gone) {
              stops.splice(i, 1);
              active = 0;
            }
            if (moved) {
              stops.sort((a, b) => a[0] - b[0]);
              active = Math.max(0, stops.indexOf(stop));
              emit();
              ondone?.();
            }
            draw({ focus: true });
            if (!moved && kind === 'color') pick(rail.querySelectorAll('.wr-stop')[active]);
          }
        });
      });
      knob.addEventListener('keydown', (e) => {
        const removes = e.key === 'Delete' || e.key === 'Backspace';
        const by = { ArrowLeft: -0.01, ArrowRight: 0.01 }[e.key];
        if (!removes && !by) return;
        // Also with two stops left, or the key would delete the element
        e.preventDefault();
        e.stopPropagation();
        if (removes && stops.length <= 2) return;
        closeMenus();
        if (removes) {
          stops.splice(i, 1);
          active = 0;
        } else {
          stop[0] = Math.max(0, Math.min(1, Number((stop[0] + by * (e.shiftKey ? 10 : 1)).toFixed(4))));
          stops.sort((a, b) => a[0] - b[0]);
          active = stops.indexOf(stop);
        }
        emit();
        if (removes) ondone?.();
        draw({ focus: true });
      });
      rail.append(knob);
      if (held && i === active) knob.focus({ preventScroll: true });
    });
    const stop = stops[active];
    side.textContent = '';
    side.append(numberField({ value: stop[0], label: 'At', factor: 100, unit: '%', min: 0, max: 1, onchange: (n) => { stop[0] = n; emit(); }, ondone: () => { ondone?.(); draw(); } }).el);
    if (kind === 'color') side.append(swatchField({ value: stop[1], label: 'Color of the stop', onclick: pick }).el);
    else side.append(numberField({ value: 1 - stop[1], label: 'Opacity', factor: 100, unit: '%', min: 0, max: 1, onchange: (n) => { stop[1] = Number((1 - n).toFixed(3)); emit(); }, ondone: () => { ondone?.(); draw(); } }).el);
  };
  const pick = (at) => {
    const stop = stops[active];
    pickColor(at, { color: stop[1], swatches, oncolor: (color) => {
      stop[1] = color;
      emit();
      bar.style.setProperty('--stops', `linear-gradient(90deg, ${stops.map((s) => `${css(s)} ${s[0] * 100}%`).join(', ')})`);
    }, ondone, onclose: () => draw() });
  };
  rail.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('.wr-stop') || stops.length >= 20) return;
    const rect = rail.getBoundingClientRect();
    const at = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const next = stops.findIndex((stop) => stop[0] > at);
    const near = stops[next < 0 ? stops.length - 1 : Math.max(0, next - (next > 0 && at - stops[next - 1][0] < stops[next][0] - at ? 1 : 0))];
    const stop = [at, near[1]];
    const index = next < 0 ? stops.length : next;
    stops.splice(index, 0, stop);
    active = index;
    emit();
    ondone?.();
    draw({ focus: true });
  });
  const set = (next) => {
    const list = (next?.length ? next : kind === 'color' ? [[0, '#ffffff'], [1, '#ffffff']] : [[0, 0], [1, 0]])
      .map(([at, v]) => [Number(at) || 0, kind === 'color' ? (String(v).startsWith('#') ? String(v) : `#${v}`) : Number(v) || 0]);
    // The answer to a change made here must not disturb the drag that made it
    if (JSON.stringify(list) === sent) return;
    sent = '';
    if (JSON.stringify(list) === JSON.stringify(stops)) return;
    stops = list;
    active = Math.min(active, stops.length - 1);
    draw();
  };
  set(value);
  return { el, set };
}
