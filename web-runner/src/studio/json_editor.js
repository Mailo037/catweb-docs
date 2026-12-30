/**
 * The document as CatWeb JSON. What is typed becomes the document as soon as it is valid.
 */

import { reconcile } from '../model/document.js';
import { debounce, h, icon, keyLabel } from '../ui/dom.js';
import { TextEditor } from '../ui/text_editor.js';

const DELAY = 450;

export class JsonEditor {
  constructor(studio) {
    this.studio = studio;
    this.shown = null;
    this.error = null;
    this.editor = new TextEditor({
      label: 'CatWeb JSON', indent: 2, highlight: highlightJson, opens: (line) => /[[{]\s*$/.test(line),
      onchange: () => { this._status('Typing…'); this._apply(); }
    });
    this.status = h('span.wr-editor-status', { role: 'status' });
    this.format = h('button.wr-btn.is-quiet', { onclick: () => this.tidy() }, 'Format');
    this.el = h('div.wr-editor-pane', null, h('header.wr-editor-head', null, icon('json'), h('h2', null, 'JSON'), this.status, this.format), this.editor.el);
    this._apply = debounce(() => this.apply(), DELAY);
  }

  /** Text that isn't in the document yet stays. */
  get isDirty() {
    return this.shown === null ? this.editor.text !== '' : this.error !== null || this._apply.pending();
  }

  /** Shows the newest document. */
  refresh() {
    const { doc } = this.studio.store;
    if (doc === this._doc || this.isDirty && this._doc !== undefined && this.error) return;
    this._doc = doc;
    this.show(JSON.stringify(doc, null, 2));
    this._status('');
  }

  show(text) {
    this.shown = text;
    this.error = null;
    this.editor.setText(text);
    this.editor.setMarks([]);
  }

  /** Keeps text that can't be read, so that it can be repaired here. */
  showBroken(text, error) {
    this.editor.setText(text);
    this._doc = this.studio.store.doc;
    this.shown = null;
    this._fail(error);
  }

  apply() {
    this._apply.cancel();
    const text = this.editor.text;
    let doc;
    try {
      doc = JSON.parse(text);
      if (!doc || typeof doc !== 'object') throw new Error('A document starts with { or [');
    } catch (err) {
      this._fail(err);
      return false;
    }
    this.error = null;
    this.shown = text;
    this.editor.setMarks([]);
    this._status('');
    const { store } = this.studio;
    const next = reconcile(store.doc, doc);
    this._doc = next;
    store.commit(next, { label: 'Edit the JSON', origin: 'json' });
    return true;
  }

  /** @private */
  _fail(err) {
    const at = locateJsonError(err, this.editor.text);
    this.error = err;
    this.editor.setMarks(at ? [{ from: at.position, to: at.position + 1, message: friendly(err.message) }] : []);
    this._status(at ? `Line ${at.line}: ${friendly(err.message)}` : friendly(err.message), true);
    this._at = at?.position ?? 0;
  }

  /** @private */
  _status(text, problem = false) {
    this.status.textContent = '';
    this.status.classList.toggle('is-problem', problem);
    if (problem) this.status.append(h('button', { onclick: () => this.editor.select(this._at) }, icon('problems', 16), text));
    else this.status.append(text || `${keyLabel('Mod+Enter')} applies it at once`);
  }

  tidy() {
    if (!this.apply()) {
      this.editor.select(this._at);
      return;
    }
    this.show(JSON.stringify(this.studio.store.doc, null, 2));
    this._doc = this.studio.store.doc;
  }

  /** Scrolls to the text of an element. */
  reveal(id) {
    const at = this.editor.text.indexOf(`"globalid": ${JSON.stringify(String(id))}`);
    if (at >= 0) this.editor.select(at, at, false);
  }
}

function friendly(message) {
  return String(message).replace(/^JSON\.parse: /, '').replace(/ in JSON at position.*$/s, '').replace(/, "?\.{3}.*$/s, '').replace(/ \(line \d+ column \d+\)/, '');
}

/** Colours JSON. Strings never go over the end of a line, so any part can be coloured alone. */
export function highlightJson(text, from, to) {
  const spans = [];
  for (const match of text.slice(from, to).matchAll(/("(?:[^"\\\n]|\\.)*"?)(\s*:)?|\b(?:true|false|null)\b|-?\b\d[\d.eE+-]*/g)) {
    const type = match[1] ? (match[2] ? 'property' : 'string') : /^[tfn]/.test(match[0]) ? 'constant' : 'number';
    spans.push({ from: from + match.index, to: from + match.index + (match[1] ?? match[0]).length, type });
  }
  return spans;
}

/**
 * Finds the character offset, line and column of a JSON.parse error.
 * V8 reports "at position N" and newer versions add "(line L column C)".
 *
 * @returns {{position:number,line:number,column:number}|null}
 */
export function locateJsonError(err, rawText) {
  if (typeof rawText !== 'string') return null;
  const msg = String(err?.message || '');
  let position = null;

  const posMatch = /position (\d+)/.exec(msg);
  if (posMatch) {
    position = parseInt(posMatch[1], 10);
  } else {
    const lcMatch = /line (\d+) column (\d+)/.exec(msg);
    if (lcMatch) {
      const lines = rawText.split('\n');
      const line = parseInt(lcMatch[1], 10);
      position = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + parseInt(lcMatch[2], 10) - 1;
    } else if (/unexpected end/i.test(msg)) {
      position = rawText.length;
    }
  }
  if (position === null || Number.isNaN(position)) return null;

  position = Math.max(0, Math.min(position, rawText.length));
  const before = rawText.slice(0, position);
  const line = before.split('\n').length;
  const column = position - before.lastIndexOf('\n');
  return { position, line, column };
}
