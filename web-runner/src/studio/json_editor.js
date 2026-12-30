/**
 * The document as CatWeb JSON. What is typed becomes the document as soon as it is valid.
 *
 * Text with a mistake stays as a draft. When the document changes somewhere else in the
 * meantime, or the text belongs to another file, nothing is overwritten without a word.
 */

import { reconcile } from '../model/document.js';
import { findJsonError } from '../model/json_errors.js';
import { debounce, h, icon, isTouch, keyLabel } from '../ui/dom.js';
import { TextEditor } from '../ui/text_editor.js';

const DELAY = 450;

export class JsonEditor {
  constructor(studio) {
    this.studio = studio;
    /** The document the text was written for */
    this._doc = undefined;
    /** The first mistake in the text */
    this.error = null;
    /** The text is a file that could not be opened, not the open document */
    this.foreign = false;
    this.editor = new TextEditor({
      label: 'CatWeb JSON', indent: 2, highlight: highlightJson, opens: (line) => /[[{]\s*$/.test(line),
      onchange: () => { this._status('Typing…'); this._apply(); }
    });
    this.status = h('span.wr-editor-status', { role: 'status' });
    this.format = h('button.wr-btn.is-quiet', { onclick: () => this.tidy() }, 'Format');
    this.note = h('div.wr-editor-note', { hidden: true, role: 'alert' },
      h('span', null, 'The site has changed since you wrote this.'),
      h('div', null,
        h('button.wr-btn', { onclick: () => this._keepText() }, 'Keep this text'),
        h('button.wr-btn', { onclick: () => { this.forget(); this.refresh(); } }, 'Show the site')));
    this.el = h('div.wr-editor-pane', null, h('header.wr-editor-head', null, icon('json'), h('h2', null, 'JSON'), this.status, this.format), this.note, this.editor.el);
    this._apply = debounce(() => this.apply(), DELAY);
  }

  /** Text that isn't part of the document yet: { text, foreign }, or null. */
  get draft() {
    return this.error || !this.note.hidden ? { text: this.editor.text, foreign: this.foreign } : null;
  }

  /** Would applying the text change anything? */
  get isDirty() {
    return this._apply.pending() || this.draft !== null;
  }

  /** Shows the newest document. A draft stays. */
  refresh() {
    const { doc } = this.studio.store;
    if (doc === this._doc) return;
    if (this.draft || this._apply.pending()) {
      this.note.hidden = this.foreign;
      return;
    }
    this._show(doc);
  }

  /** Forgets what was typed. */
  forget() {
    this._apply.cancel();
    this._doc = undefined;
    this.foreign = false;
    this.error = null;
    this.note.hidden = true;
  }

  /** @private */
  _show(doc) {
    this._doc = doc;
    this.foreign = false;
    this.error = null;
    this.note.hidden = true;
    this.editor.setText(JSON.stringify(doc, null, 2));
    this.editor.setMarks([]);
    this._status('');
  }

  /** Shows a file with a mistake, so that it can be repaired and opened. */
  showBroken(text) {
    this.restore({ text, foreign: true });
  }

  /** Brings a draft back. */
  restore({ text, foreign = false }) {
    this._apply.cancel();
    this._doc = this.studio.store.doc;
    this.foreign = foreign;
    this.note.hidden = true;
    this.editor.setText(text);
    this.apply();
  }

  /** Applies what was typed before something else happens. */
  flush() {
    if (this._apply.pending()) this.apply();
  }

  /** Makes the text the document. False when it has a mistake or the document is a newer one. */
  apply() {
    this._apply.cancel();
    const { text } = this.editor;
    const { store } = this.studio;
    let doc;
    try {
      doc = JSON.parse(text);
      if (!doc || typeof doc !== 'object') throw new Error('A document starts with { or [');
    } catch (err) {
      this._fail(err);
      return false;
    }
    this.error = null;
    this.editor.setMarks([]);
    this._status('');
    if (this.foreign) {
      if (!this.studio.loadDocument(doc, { edit: true, edited: true, origin: 'json' })) {
        this._fail(new Error('The open site can’t be kept. Save it as a file first.'));
        return false;
      }
      this.foreign = false;
      this._doc = store.doc;
      return true;
    }
    if (store.doc !== this._doc) {
      this.note.hidden = false;
      return false;
    }
    const next = reconcile(store.doc, doc);
    this._doc = next;
    store.commit(next, { label: 'Edit the JSON', origin: 'json' });
    return true;
  }

  /** @private */
  _keepText() {
    this._doc = this.studio.store.doc;
    this.note.hidden = true;
    this.apply();
  }

  /** @private */
  _fail(err) {
    const at = findJsonError(this.editor.text);
    const message = at?.message ?? err.message;
    this.error = { message, position: at?.position ?? 0 };
    this.editor.setMarks(at ? [{ from: at.position, to: at.position + 1, message }] : []);
    this._status(at ? `Line ${at.line}: ${message}` : message, true);
    this.studio.documents.save();
  }

  /** @private */
  _status(text, problem = false) {
    this.status.textContent = '';
    this.status.classList.toggle('is-problem', problem);
    if (problem) this.status.append(h('button', { onclick: () => this.showError() }, icon('problems', 16), h('span', null, text)));
    else this.status.append(text || (isTouch() ? '' : `${keyLabel('Mod+Enter')} applies it at once`));
  }

  /** Puts the caret to the first mistake. */
  showError() {
    this.editor.select(this.error?.position ?? 0);
  }

  tidy() {
    if (this.apply()) this._show(this.studio.store.doc);
    else if (this.error) this.showError();
  }

  /** Scrolls to the text of an element. */
  reveal(id) {
    const at = this.editor.text.indexOf(`"globalid": ${JSON.stringify(String(id))}`);
    if (at >= 0) this.editor.select(at, at, false);
  }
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
