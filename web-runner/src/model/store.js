/**
 * Holds the current document, its history and everybody who wants to know about changes.
 */

import { DocumentIndex } from './document.js';

const HISTORY_LIMIT = 300;
/** Edits of the same thing within this time are one step for "Undo" (typing, dragging a slider). */
const MERGE_MS = 1200;

export class DocumentStore {
  constructor() {
    this.doc = null;
    this._index = null;
    this._undo = [];
    this._redo = [];
    /** What could be repeated before the last step, for `revert()` */
    this._dropped = [];
    this._listeners = new Set();
    this._lastMerge = null;
    this._lastTime = 0;
  }

  /** Places of all nodes in the current document. */
  get index() {
    if (!this._index || this._index.doc !== this.doc) this._index = new DocumentIndex(this.doc);
    return this._index;
  }

  get canUndo() {
    return this._undo.length > 0;
  }

  get canRedo() {
    return this._redo.length > 0;
  }

  /** The documents "Undo" and "Redo" would bring. */
  get undoDoc() {
    return this._undo.at(-1)?.doc;
  }

  get redoDoc() {
    return this._redo.at(-1)?.doc;
  }

  /** What "Undo" and "Redo" would take back or repeat. */
  get undoLabel() {
    return this._undo.at(-1)?.label ?? '';
  }

  get redoLabel() {
    return this._redo.at(-1)?.label ?? '';
  }

  /** @param {(change: {type: string, before: any, label?: string, origin?: string}) => void} listener */
  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  /** Opens another document. Its history starts empty. */
  load(doc, meta = {}) {
    const before = this.doc;
    this.doc = doc;
    this._undo = [];
    this._redo = [];
    this._lastMerge = null;
    this._emit({ type: 'load', before, ...meta });
  }

  /**
   * Makes an edit the current document.
   * @param {object|Array} next
   * @param {object} [options]
   * @param {string} [options.label] - For the tooltip of "Undo"
   * @param {string} [options.merge] - Edits with the same value shortly after each other are one step
   * @param {boolean} [options.gesture] - Part of one drag: merges no matter how long it takes
   * @param {string} [options.origin] - Who made the edit, so that it can skip its own echo
   * @returns {boolean} False when nothing changed
   */
  commit(next, options = {}) {
    if (next === this.doc) return false;
    const before = this.doc;
    const now = Date.now();
    const merges = options.merge && options.merge === this._lastMerge && (options.gesture || now - this._lastTime < MERGE_MS) && this._undo.length;
    if (!merges) {
      this._undo.push({ doc: before, label: options.label ?? 'Edit' });
      if (this._undo.length > HISTORY_LIMIT) this._undo.shift();
      this._dropped = this._redo;
    }
    this._redo = [];
    this._lastMerge = options.merge ?? null;
    this._lastTime = now;
    this.doc = next;
    this._emit({ type: 'edit', before, label: options.label, origin: options.origin });
    return true;
  }

  /** Ends a series of merged edits; the next one is a step of its own. */
  endMerge() {
    this._lastMerge = null;
  }

  undo() {
    return this._step(this._undo, this._redo, 'undo');
  }

  /** Takes back a drag that was cancelled, as if it had never happened. */
  revert() {
    const redo = this._dropped;
    if (this.undo()) this._redo = redo;
  }

  redo() {
    return this._step(this._redo, this._undo, 'redo');
  }

  /** @private */
  _step(from, to, type) {
    const entry = from.pop();
    if (!entry) return false;
    const before = this.doc;
    to.push({ doc: before, label: entry.label });
    this.doc = entry.doc;
    this._lastMerge = null;
    this._emit({ type, before, label: entry.label });
    return true;
  }

  /** @private */
  _emit(change) {
    for (const listener of [...this._listeners]) listener(change);
  }
}
