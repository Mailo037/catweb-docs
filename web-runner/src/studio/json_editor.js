/**
 * The document as CatWeb JSON. What is typed becomes the document as soon as it is valid.
 *
 * Text with a mistake stays as a draft. When the document changes somewhere else in the
 * meantime, or the text belongs to another file, nothing is overwritten without a word.
 */

import { reconcile, rootsOf } from '../model/document.js';
import { findJsonError } from '../model/json_errors.js';
import { toast } from '../ui/dialog.js';
import { debounce, h, icon, isTouch, keyLabel } from '../ui/dom.js';
import { TextEditor } from '../ui/text_editor.js';

const DELAY = 450;
/** An element with this much text is hardly on two sites by chance */
const SAYS_MUCH = 80;

export class JsonEditor {
  constructor(studio) {
    this.studio = studio;
    /** The document the text was written for */
    this._doc = undefined;
    /** The first mistake in the text */
    this.error = null;
    /** The document has changed since the text was written, so somebody has to say which one counts */
    this.asks = false;
    /** The text is a file that could not be opened, not the open document */
    this.foreign = false;
    /** What was being written for the open document when such a file came: a draft, or null */
    this._own = null;
    /** The document this was written for */
    this._ownDoc = undefined;
    /** The text of a link with a mistake. The address has it too, until somebody changes it */
    this._linked = null;
    this.editor = new TextEditor({
      label: 'CatWeb JSON', indent: 2, highlight: highlightJson, opens: (line) => /[[{]\s*$/.test(line),
      onchange: () => { this._status('Typing…'); this._apply(); }
    });
    this.status = h('span.wr-editor-status', { role: 'status' });
    this.format = h('button.wr-btn.is-quiet', { onclick: () => this.tidy() }, 'Format');
    this.note = h('div.wr-editor-note', { hidden: true, role: 'alert' });
    this.el = h('div.wr-editor-pane', null, h('header.wr-editor-head', null, studio.backButton(), icon('json'), h('h2', null, 'JSON'), this.status, this.format), this.note, this.editor.el);
    this._apply = debounce(() => this.apply(), DELAY);
  }

  /**
   * Text that isn't part of the document yet, or null.
   * @returns {{ text: string, foreign?: boolean, current?: boolean, own?: object|null }|null} `current`: it
   *   was written for the document as it is now
   */
  get draft() {
    if (!this.error && !this.asks) return null;
    const { text } = this.editor;
    return this.foreign ? { text, foreign: true, own: this._ownDraft() } : { text, current: this.studio.store.doc === this._doc };
  }

  /** @private The document can change while the text of a file is here instead. */
  _ownDraft() {
    return this._own && { ...this._own, current: this.studio.store.doc === this._ownDoc };
  }

  /** Is the text just what the address has? */
  get isLink() {
    return this.foreign && this.editor.text === this._linked;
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
      this.asks = !this.foreign;
      this._note();
      return;
    }
    this._show(doc);
  }

  /** @private Says which text this is when it isn't the open document. */
  _note() {
    const show = h('button.wr-btn', { onclick: () => this._leaveText() }, 'Show the site');
    this.note.hidden = !this.foreign && !this.asks;
    if (this.foreign) this.note.replaceChildren(h('span', null, 'This text has a mistake and isn’t open yet.'), show);
    else if (this.asks) this.note.replaceChildren(h('span', null, 'The site has changed since you wrote this.'), h('div', null, h('button.wr-btn', { onclick: () => this._keepText() }, 'Keep this text'), show));
  }

  /** Forgets what was typed. */
  forget() {
    this._apply.cancel();
    this._doc = undefined;
    this._inSync();
  }

  /** @private The text is the open document. */
  _inSync() {
    this.asks = false;
    this.foreign = false;
    this._own = null;
    this.error = null;
    this._note();
  }

  /** @private */
  _show(doc) {
    this._doc = doc;
    this._inSync();
    this.editor.setText(JSON.stringify(doc, null, 2));
    this.editor.setMarks([]);
    this._status('');
  }

  /** Shows a file or a link with a mistake, so that it can be repaired and opened. */
  showBroken(text, { isLink = false } = {}) {
    this.flush();
    this._linked = isLink ? text : null;
    this.restore({ text, foreign: true, own: this.foreign ? this._ownDraft() : this.draft });
  }

  /** Brings a draft back. */
  restore({ text, foreign = false, current = true, own = null }) {
    this._apply.cancel();
    this._doc = foreign || current ? this.studio.store.doc : undefined;
    this.asks = false;
    this.foreign = foreign;
    this._own = own;
    this._ownDoc = own && own.current !== false ? this.studio.store.doc : undefined;
    this.editor.setText(text);
    this.apply();
    this._note();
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
    const { documents } = this.studio;
    if (this.foreign) {
      if (!documents.open(doc, { edit: true, edited: true, origin: 'json', leaves: this._ownDraft() })) return this._refuse();
      this._doc = store.doc;
      this._inSync();
      return true;
    }
    if (store.doc !== this._doc && JSON.stringify(store.doc) !== JSON.stringify(doc)) {
      this.asks = true;
      this._note();
      documents.changed();
      return false;
    }
    const pasted = isAnother(store.doc, doc);
    const step = pasted ? documents.becomeAnother(doc) : null;
    if (pasted && !step) return this._refuse();
    this._doc = pasted ? step.doc : reconcile(store.doc, doc);
    this.asks = false;
    this._note();
    store.commit(this._doc, { label: pasted ? 'Paste another site' : 'Edit the JSON', origin: 'json' });
    if (step?.kept) toast('Opened the pasted site. The one before is in “Your sites”.');
    return true;
  }

  /** @private */
  _refuse() {
    this._fail(new Error('The open site can’t be kept. Save it as a file first.'));
    return false;
  }

  /** @private */
  _keepText() {
    this._doc = this.studio.store.doc;
    this.apply();
  }

  /** @private Gives the text up for the site, or for what was being written for it. */
  _leaveText() {
    const own = this._ownDraft();
    this.forget();
    if (own) this.restore(own);
    else this.refresh();
    // The problems were those of the file
    this.studio.validate();
    this.studio.documents.save();
  }

  /** @private */
  _fail(err) {
    const at = findJsonError(this.editor.text);
    const message = at?.message ?? err.message;
    this.error = { message, position: at?.position ?? 0 };
    this.editor.setMarks(at ? [{ from: at.position, to: at.position + 1, message }] : []);
    this._status(at ? `Line ${at.line}: ${message}` : message, true);
    const { documents } = this.studio;
    if (!this.foreign) documents.changed();
    else if (!this.isLink) documents.changedText();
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

/** The elements of a document: what CatWeb knows each one by, and what else it says about it. */
function elementsOf(doc) {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    const { globalid, children, ...rest } = node;
    found.push({ id: `${node.class}:${globalid}`, rest: JSON.stringify(rest) });
    if (Array.isArray(children)) children.forEach(visit);
  };
  rootsOf(doc).forEach(visit);
  return found;
}

/** Is this text a whole other site, and not the same one with changes? */
function isAnother(before, after) {
  const [old, next] = [elementsOf(before), elementsOf(after)];
  const isIn = (list) => {
    const [ids, rests] = ['id', 'rest'].map((key) => new Set(list.map((element) => element[key])));
    // Someone may give all elements new IDs. Rounded corners and folders are the same on many sites
    return ({ id, rest }) => ids.has(id) || (rest.length > SAYS_MUCH && rests.has(rest));
  };
  if (!old.length || !next.length || old.filter(isIn(next)).length * 2 >= old.length || next.filter(isIn(old)).length * 2 >= next.length) return false;
  // On a page with only a few elements one change can be enough to get here, but not in much of the text
  const [a, b] = [JSON.stringify(before), JSON.stringify(after)];
  const least = Math.min(a.length, b.length);
  let start = 0;
  while (start < least && a[start] === b[start]) start++;
  let end = 0;
  while (end < least - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return (start + end) * 2 < a.length;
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
