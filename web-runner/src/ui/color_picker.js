/**
 * Colour picker: a field for saturation and brightness, a strip for the hue, one for the
 * opacity, and the colours the site uses already.
 */

import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../script_values.js';
import { copyText, h, icon, track } from './dom.js';
import { closeMenus, openPopover } from './menu.js';

/**
 * @param {HTMLElement} at
 * @param {object} options
 * @param {string} options.color - "#rrggbb"
 * @param {number|null} [options.opacity] - 0 to 1, or null when there is none
 * @param {string[]} [options.swatches] - Colours to offer
 * @param {(color: string) => void} options.oncolor
 * @param {(opacity: number) => void} [options.onopacity]
 * @param {Function} [options.onclose]
 * @param {{ label: string, icon: string, starts: string, run: (text: string) => void }} [options.other] -
 *   Something that can stand here instead of a color. The button runs it, and so does typing `starts` into the field
 */
export function openColorPicker(at, { color, opacity = null, swatches = [], oncolor, onopacity, ondone, onclose, other }) {
  let [hue, saturation, value] = rgbToHsv(hexToRgb(color) ?? [255, 255, 255]);
  let alpha = opacity;

  const dot = h('span.wr-knob');
  const area = h('div.wr-color-area', { tabindex: '0', role: 'slider', 'aria-label': 'Saturation and brightness' }, dot);
  const hueKnob = h('span.wr-knob');
  const hueStrip = h('div.wr-color-strip.is-hue', { tabindex: '0', role: 'slider', 'aria-label': 'Hue' }, hueKnob);
  const alphaKnob = h('span.wr-knob');
  const alphaStrip = h('div.wr-color-strip.is-alpha', { tabindex: '0', role: 'slider', 'aria-label': 'Opacity' }, alphaKnob);
  const hex = h('input.wr-input.is-mono', { type: 'text', spellcheck: 'false', 'aria-label': 'Color as hex', maxlength: other ? null : 7 });
  const percent = h('input.wr-input', { type: 'text', inputmode: 'numeric', 'aria-label': 'Opacity in percent' });

  const current = () => rgbToHex(hsvToRgb([hue, saturation, value]));
  const draw = (from) => {
    const now = current();
    area.style.setProperty('--hue-color', rgbToHex(hsvToRgb([hue, 1, 1])));
    dot.style.left = `${saturation * 100}%`;
    dot.style.top = `${(1 - value) * 100}%`;
    dot.style.background = now;
    hueKnob.style.left = `${hue * 100}%`;
    hueKnob.style.background = rgbToHex(hsvToRgb([hue, 1, 1]));
    alphaStrip.style.setProperty('--now', now);
    alphaKnob.style.left = `${(alpha ?? 1) * 100}%`;
    alphaKnob.style.background = now;
    if (from !== hex) hex.value = now;
    if (from !== percent) percent.value = `${Math.round((alpha ?? 1) * 100)}%`;
  };
  const colorChanged = (from) => {
    draw(from);
    oncolor(current());
  };
  const alphaChanged = (from) => {
    draw(from);
    onopacity?.(alpha);
  };

  const slide = (el, set, done) => {
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      el.focus({ preventScroll: true });
      const rect = el.getBoundingClientRect();
      const apply = (event) => set(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)));
      apply(e);
      track(e, { move: apply, end: () => done?.(), threshold: 0 });
    });
  };
  slide(area, (x, y) => { saturation = x; value = 1 - y; colorChanged(); }, ondone);
  slide(hueStrip, (x) => { hue = Math.min(x, 0.9999); colorChanged(); }, ondone);
  slide(alphaStrip, (x) => { alpha = Number(x.toFixed(2)); alphaChanged(); }, ondone);
  const keys = (el, step) => el.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!move) return;
    e.preventDefault();
    e.stopPropagation();
    step(move[0] * (e.shiftKey ? 0.1 : 0.01), move[1] * (e.shiftKey ? 0.1 : 0.01));
  });
  const clamp = (n) => Math.max(0, Math.min(1, n));
  keys(area, (dx, dy) => { saturation = clamp(saturation + dx); value = clamp(value + dy); colorChanged(); });
  keys(hueStrip, (dx, dy) => { hue = clamp(hue + dx + dy); colorChanged(); });
  keys(alphaStrip, (dx, dy) => { alpha = clamp((alpha ?? 1) + dx + dy); alphaChanged(); });

  const take = (text, from) => {
    const rgb = hexToRgb(text);
    if (!rgb) return false;
    const next = rgbToHsv(rgb);
    // Grey has no hue and black no saturation: keep the ones that were set
    if (next[1] > 0) hue = next[0];
    if (next[2] > 0) saturation = next[1];
    value = next[2];
    colorChanged(from);
    return true;
  };
  const runOther = (text) => {
    closeMenus();
    other.run(text);
  };
  hex.addEventListener('input', () => {
    if (other && hex.value.includes(other.starts)) {
      runOther(other.starts);
      return;
    }
    if (/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex.value.trim())) take(hex.value, hex);
  });
  hex.addEventListener('change', () => { draw(); ondone?.(); });
  percent.addEventListener('change', () => {
    const n = parseFloat(percent.value);
    if (Number.isFinite(n)) {
      alpha = clamp(n / 100);
      alphaChanged();
    }
    draw();
    ondone?.();
  });

  const dropper = 'EyeDropper' in globalThis && h('button.wr-icon-btn', {
    'data-tip': 'Pick from the screen', 'aria-label': 'Pick from the screen',
    onclick: async () => {
      try {
        const { sRGBHex } = await new globalThis.EyeDropper().open();
        take(sRGBHex);
        ondone?.();
      } catch {
        // Closed without picking
      }
    }
  }, icon('eyedropper'));

  const box = h('div.wr-color', null, area, hueStrip, alpha !== null && alphaStrip,
    h('div.wr-color-row', null, hex, alpha !== null && percent, dropper || null,
      h('button.wr-icon-btn', { 'data-tip': 'Copy', 'aria-label': 'Copy color', onclick: () => copyText(current()) }, icon('copy'))),
    swatches.length > 0 && h('div.wr-swatches', null, swatches.map((color2) => h('button.wr-swatch', {
      style: { '--color': color2 }, 'data-tip': color2, 'aria-label': color2, onclick: () => { take(color2); ondone?.(); }
    }))),
    other && h('button.wr-btn', { onclick: () => runOther('') }, icon(other.icon), other.label));
  draw();
  return openPopover(at, box, { width: 248, onclose: () => { ondone?.(); onclose?.(); }, title: 'Color' });
}
