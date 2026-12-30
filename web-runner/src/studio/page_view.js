/**
 * The page on the stage: draws a document, runs its scripts and follows every edit.
 *
 * Scripts change what they run on, so the page has a copy of the document ("live"). This
 * module knows which live node belongs to which node of the document and which DOM element.
 */

import { getElementNode, refreshElement, renderCatWebTree, snippetBackground } from '../elements.js';
import { baseClass } from '../properties.js';
import { CatWebRuntime } from '../runtime.js';
import { normalizeCatWeb } from '../parser.js';
import { isModifier, isScript, keyOf, rootsOf } from '../model/document.js';
import { actionsOf } from '../scripting/code_printer.js';

/** Keys that don't change how the page looks. */
const SILENT = new Set(['globalid', 'children', 'content', 'attributes', 'enabled']);

export class PageView {
  /**
   * @param {HTMLElement} canvas - Element the page is drawn in (1920 × 1080)
   * @param {HTMLElement} stage - Element behind it that carries the colour of the page
   * @param {object} hooks - Options of the runtime plus onrender(roots)
   */
  constructor(canvas, stage, hooks = {}) {
    this.canvas = canvas;
    this.stage = stage;
    this.hooks = hooks;
    this.runtime = null;
    this.running = false;
    this.live = null;
    this.audioEnabled = true;
    this.cookies = new Map();
    this._liveOf = new Map();       // key of a document node -> live node
    this._keyOf = new WeakMap();    // live node, event or action -> key of the one in the document
    this._elements = new Map();     // key -> DOM element
    this._events = new WeakMap();   // event of the document -> event of the live copy
    this._drawn = null;
  }

  /**
   * Draws a document from scratch.
   * @param {object|Array} doc
   * @param {object} options
   * @param {boolean} options.run - Start the scripts
   * @param {boolean} [options.valid] - A document with errors is repaired for the preview
   * @param {boolean} [options.keepScroll]
   */
  show(doc, { run, valid = true, keepScroll = false }) {
    const scroll = keepScroll ? this._scrollPositions() : null;
    this.stop();
    let source = doc;
    if (!valid) {
      try {
        source = normalizeCatWeb(doc).normalized;
      } catch {
        source = doc;
      }
    }
    this.repaired = !valid;
    this._drawn = doc;
    this.live = JSON.parse(JSON.stringify(source));
    this._link(doc, this.live);
    this.canvas.innerHTML = '';
    this.canvas.style.backgroundColor = '';
    this._paintStage(doc);
    let roots = [];
    this.failed = false;
    try {
      roots = renderCatWebTree(this.live, this.canvas);
    } catch (err) {
      // The layers, the properties and the JSON still work, so the value can be found
      console.error('[Web Runner] The page could not be drawn:', err);
      this.canvas.innerHTML = '';
      this.failed = true;
    }
    this._collect();
    this.hooks.onrender?.(roots);
    if (scroll) this._restoreScroll(scroll);
    if (run && !this.failed) this.start();
  }

  /** Follows an edit. Returns false when the page has to be drawn again. */
  update(doc) {
    if (!this._drawn || this.repaired || this.failed || Array.isArray(doc) !== Array.isArray(this._drawn)) return false;
    const before = rootsOf(this._drawn);
    const after = rootsOf(doc);
    const work = [];
    if (!this._compare(before, after, work)) return false;
    // Running scripts keep the version they were started with
    if (this.running && work.some((item) => item.script)) return false;
    for (const item of work) {
      if (item.script) {
        this._replaceScript(item.after);
        continue;
      }
      try {
        this._patch(item.before, item.after);
      } catch {
        return false;
      }
    }
    this._drawn = doc;
    this._paintStage(doc);
    return true;
  }

  /** @private Finds the changed nodes. False when elements came, went or moved. */
  _compare(before, after, work) {
    if (before === after) return true;
    if (before.length !== after.length) return false;
    for (let i = 0; i < after.length; i++) {
      const a = before[i];
      const b = after[i];
      if (a === b) continue;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || keyOf(a) !== keyOf(b) || a.class !== b.class) return false;
      if (isScript(b)) work.push({ script: true, before: a, after: b });
      else work.push({ before: a, after: b });
      if (!this._compare(a.children ?? [], b.children ?? [], work)) return false;
    }
    return true;
  }

  /** @private */
  _patch(before, after) {
    const live = this._liveOf.get(keyOf(after));
    if (!live) return;
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => before[key] !== after[key] && !SILENT.has(key));
    if (!keys.length) return;
    for (const key of keys) {
      if (after[key] === undefined) delete live[key];
      else live[key] = after[key];
    }
    if (isModifier(after)) {
      const parent = this._parentElement(keyOf(after));
      if (parent) refreshElement(parent, 'modifiers');
      return;
    }
    const el = this._elements.get(keyOf(after));
    if (!el) return;
    if (keys.length > 6) refreshElement(el);
    else for (const key of keys) refreshElement(el, key);
  }

  /** @private */
  _replaceScript(script) {
    const live = this._liveOf.get(keyOf(script));
    if (!live) return;
    const copy = JSON.parse(JSON.stringify(script));
    for (const key of Object.keys(live)) delete live[key];
    Object.assign(live, copy);
    this._linkEvents(script, live);
  }

  /** @private The element a modifier belongs to; at the root that is the page itself. */
  _parentElement(key) {
    const parent = this.parentKeyOf?.(key);
    return parent === null || parent === undefined ? this.canvas : this._elements.get(parent);
  }

  /* ---------------- running ---------------- */

  start() {
    if (this.running || !this.live) return;
    this.running = true;
    this.runtime = new CatWebRuntime(this.live, this.canvas, {
      ...this.hooks.runtime?.(),
      audioEnabled: this.audioEnabled,
      cookies: this.cookies
    });
    this.runtime.start();
  }

  stop() {
    this.running = false;
    this.runtime?.destroy();
    this.runtime = null;
  }

  setAudio(on) {
    this.audioEnabled = on;
    if (!this.runtime) return;
    this.runtime.options.audioEnabled = on;
    this.runtime.audio?.updateVolumes?.();
  }

  /** Runs one event right now, as if it had happened. */
  runEvent(event) {
    this.runtime?.executeEventNode(this._events.get(event) ?? event);
  }

  /* ---------------- places ---------------- */

  /** DOM element of a node (not for modifiers and scripts). */
  elementOf(key) {
    const el = this._elements.get(key);
    if (el?.isConnected) return el;
    // Scripts may have drawn something new since
    if (this.running) {
      this._collect();
      const again = this._elements.get(key);
      return again?.isConnected ? again : null;
    }
    return null;
  }

  /** Key of the document node behind a DOM element; undefined for clones that scripts made. */
  keyAt(el) {
    for (let node = el; node && node !== this.canvas; node = node.parentElement) {
      const live = getElementNode(node);
      if (live) return this._keyOf.get(live);
    }
    return undefined;
  }

  /** Key of the event or action of the document behind one that runs. */
  keyOfBlock(block) {
    if (!block) return undefined;
    const live = this.runtime?.originalOf(block) ?? block;
    return this._keyOf.get(live) ?? keyOf(live);
  }

  liveNode(key) {
    return this._liveOf.get(key);
  }

  /* ---------------- internals ---------------- */

  /** @private Walks both trees side by side; the copy has the same shape. */
  _link(doc, live) {
    this._liveOf = new Map();
    this._keyOf = new WeakMap();
    const visit = (a, b) => {
      if (!Array.isArray(a) || !Array.isArray(b)) return;
      a.forEach((node, i) => {
        if (!node || typeof node !== 'object' || !b[i]) return;
        this._liveOf.set(keyOf(node), b[i]);
        this._keyOf.set(b[i], keyOf(node));
        if (isScript(node)) this._linkEvents(node, b[i]);
        visit(node.children, b[i].children);
      });
    };
    visit(rootsOf(doc), rootsOf(live));
  }

  /** @private Many exported events and blocks have no ID or share one, so they are matched by place. */
  _linkEvents(script, live) {
    if (!Array.isArray(script.content) || !Array.isArray(live.content)) return;
    const link = (block, copy) => {
      if (!block || typeof block !== 'object' || !copy || typeof copy !== 'object') return false;
      this._keyOf.set(copy, keyOf(block));
      return true;
    };
    script.content.forEach((event, i) => {
      if (!link(event, live.content[i])) return;
      this._events.set(event, live.content[i]);
      actionsOf(event).forEach((action, j) => link(action, live.content[i].actions?.[j]));
    });
  }

  /** @private */
  _collect() {
    this._elements = new Map();
    for (const el of this.canvas.querySelectorAll('.cw-node')) {
      const key = this._keyOf.get(getElementNode(el));
      if (key !== undefined) this._elements.set(key, el);
    }
  }

  /** @private */
  _paintStage(doc) {
    const site = !Array.isArray(doc) && !doc?.class;
    const color = site ? doc?.background || '#ffffff' : snippetBackground(rootsOf(doc));
    if (this.stage) this.stage.style.backgroundColor = color;
    if (site && this.canvas.style.backgroundColor) this.canvas.style.backgroundColor = color;
  }

  /** @private */
  _scrollPositions() {
    const out = [];
    for (const [key, el] of this._elements) {
      if (el.scrollTop || el.scrollLeft) out.push([key, el.scrollLeft, el.scrollTop]);
    }
    return out;
  }

  /** @private */
  _restoreScroll(list) {
    for (const [key, left, top] of list) {
      const el = this._elements.get(key);
      if (!el) continue;
      el.scrollLeft = left;
      el.scrollTop = top;
    }
  }
}

/** Does the page show anything, or is it only scripts? */
export function drawsSomething(doc) {
  const visit = (node) => node && typeof node === 'object' && !isScript(node) && !isModifier(node) &&
    (baseClass(node) !== 'Folder' || (Array.isArray(node.children) && node.children.some(visit)));
  return rootsOf(doc).some(visit);
}
