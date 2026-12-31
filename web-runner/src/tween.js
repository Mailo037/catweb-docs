/**
 * CatWeb Tweens & Frame Clock
 *
 * `FrameClock` wakes waiting scripts and moves tweens once per screen frame, the way the
 * game's heartbeat does: everything that is due changes in the same frame.
 * `ease` and `interpolate` implement Roblox's EasingStyle / EasingDirection for the
 * property types scripts can tween.
 *
 * Zero external dependencies.
 */

import { parseUDim, parseUDim2, parseVector2, isUDim, isUDim2 } from './coordinates.js';
import { hexToRgb, rgbToHex, toHexColor } from './script_values.js';

/* ============================================================
 * EASING
 * ============================================================ */

/** Easing curves in the "In" direction; "Out" and "InOut" are derived from them. */
const EASE_IN = {
  linear: (t) => t,
  sine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  quad: (t) => t ** 2,
  cubic: (t) => t ** 3,
  quart: (t) => t ** 4,
  quint: (t) => t ** 5,
  exponential: (t) => (t === 0 ? 0 : 2 ** (10 * (t - 1))),
  circular: (t) => 1 - Math.sqrt(1 - t * t),
  back: (t) => t * t * (2.70158 * t - 1.70158),
  bounce: (t) => 1 - bounceOut(1 - t),
  elastic: (t) => (t === 0 || t === 1 ? t : -(2 ** (10 * (t - 1))) * Math.sin(((t - 1.075) * 2 * Math.PI) / 0.3))
};

function bounceOut(t) {
  const n = 7.5625;
  if (t < 1 / 2.75) return n * t * t;
  if (t < 2 / 2.75) return n * (t - 1.5 / 2.75) ** 2 + 0.75;
  if (t < 2.5 / 2.75) return n * (t - 2.25 / 2.75) ** 2 + 0.9375;
  return n * (t - 2.625 / 2.75) ** 2 + 0.984375;
}

/** Names in the game are exact: "Quad", not "quad". */
const STYLES = new Set(Object.keys(EASE_IN).map((name) => name[0].toUpperCase() + name.slice(1)));
const DIRECTIONS = new Set(['In', 'Out', 'InOut']);

export const isEasingStyle = (name) => STYLES.has(name);
export const isEasingDirection = (name) => DIRECTIONS.has(name);

/**
 * @param {number} t - Progress, 0 to 1
 * @param {string} [style='Quad']
 * @param {string} [direction='Out']
 */
export function ease(t, style = 'Quad', direction = 'Out') {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const curve = EASE_IN[String(style).trim().toLowerCase()] || EASE_IN.quad;
  const dir = String(direction).trim().toLowerCase();
  if (dir === 'in') return curve(t);
  if (dir === 'inout') return t < 0.5 ? curve(2 * t) / 2 : 1 - curve(2 - 2 * t) / 2;
  return 1 - curve(1 - t);
}

/* ============================================================
 * INTERPOLATION
 * ============================================================ */

const round = (n) => Number(n.toFixed(4));
const mix = (a, b, t) => round(a + (b - a) * t);

/** Per property type: read a value (null = can't be tweened) and mix two of them. */
const TYPES = {
  number: {
    read: (v) => (String(v ?? '').trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null),
    mix: (a, b, t) => String(mix(a, b, t))
  },
  udim2: {
    read: (v) => (isUDim2(v) ? parseUDim2(v) : (Number(v) === 0 && String(v ?? '').trim() !== '' ? parseUDim2('0,0,0,0') : null)),
    mix: (a, b, t) => `{${mix(a.scaleX, b.scaleX, t)}, ${mix(a.offsetX, b.offsetX, t)}},{${mix(a.scaleY, b.scaleY, t)}, ${mix(a.offsetY, b.offsetY, t)}}`
  },
  udim: {
    read: (v) => (isUDim(v) ? parseUDim(v) : null),
    mix: (a, b, t) => `${mix(a.scale, b.scale, t)}, ${mix(a.offset, b.offset, t)}`
  },
  vector2: {
    read: (v) => (isUDim(v) ? parseVector2(v) : null),
    mix: (a, b, t) => `${mix(a.x, b.x, t)}, ${mix(a.y, b.y, t)}`
  },
  color: {
    read: (v) => hexToRgb(toHexColor(v)),
    mix: (a, b, t) => rgbToHex(a.map((c, i) => Math.max(0, Math.min(255, c + (b[i] - c) * t))))
  }
};

/**
 * Prepares the way from one property value to another.
 * @param {string} type - 'number' | 'udim2' | 'udim' | 'vector2' | 'color'
 * @returns {((alpha: number) => string)|null} null when one end can't be read
 */
export function interpolate(type, from, to) {
  const def = TYPES[type];
  const a = def?.read(from);
  const b = def?.read(to);
  if (a === null || a === undefined || b === null || b === undefined) return null;
  return (alpha) => def.mix(a, b, alpha);
}

/* ============================================================
 * FRAME CLOCK
 * ============================================================ */

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** A background tab gets no frames; scripts keep running at this pace instead. */
const HIDDEN_TAB_INTERVAL_MS = 100;

export class FrameClock {
  constructor() {
    this._sleepers = [];
    this._tickers = new Set();
    this._frame = null;
    this._timer = null;
    /** Counts frames, so callers can tell whether they are still in the same one. */
    this.frame = 0;
    this._usesFrames = typeof requestAnimationFrame === 'function' && typeof window !== 'undefined';
  }

  /**
   * Resolves on the first frame after `seconds`, so at the earliest on the next frame.
   * @param {number} seconds
   * @returns {Promise<void>}
   */
  wait(seconds) {
    return new Promise((resolve) => {
      this._sleepers.push({ due: now() + seconds * 1000, resolve });
      this._schedule();
    });
  }

  /** Calls `fn(time)` every frame until it returns false. */
  onFrame(fn) {
    this._tickers.add(fn);
    this._schedule();
    return fn;
  }

  cancel(fn) {
    this._tickers.delete(fn);
  }

  /** Drops every tween and releases every waiting script. */
  stop() {
    if (this._frame !== null) cancelAnimationFrame(this._frame);
    clearTimeout(this._timer);
    this._frame = null;
    this._timer = null;
    this._tickers.clear();
    for (const { resolve } of this._sleepers.splice(0)) resolve();
  }

  /** @private */
  _schedule() {
    if (this._usesFrames) {
      if (this._frame !== null) return;
      const run = () => {
        cancelAnimationFrame(this._frame);
        clearTimeout(this._timer);
        this._frame = null;
        this._tick();
      };
      this._frame = requestAnimationFrame(run);
      this._timer = setTimeout(run, HIDDEN_TAB_INTERVAL_MS);
      return;
    }
    // Without frames (Node): one timer for whatever is due first.
    clearTimeout(this._timer);
    const next = this._tickers.size ? now() + 16 : Math.min(...this._sleepers.map((s) => s.due));
    this._timer = setTimeout(() => this._tick(), Math.max(0, next - now()));
  }

  /** @private */
  _tick() {
    const time = now();
    this.frame++;
    for (const fn of [...this._tickers]) {
      if (this._tickers.has(fn) && fn(time) === false) this._tickers.delete(fn);
    }
    const due = [];
    this._sleepers = this._sleepers.filter((s) => {
      if (s.due > time + 0.5) return true;
      due.push(s);
      return false;
    });
    for (const { resolve } of due) resolve();
    if (this._tickers.size || this._sleepers.length) this._schedule();
  }
}
