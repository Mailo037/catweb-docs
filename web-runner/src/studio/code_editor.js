/**
 * A script as code. The blocks change with every line that makes sense, and the code changes
 * when the blocks do.
 */

import { eventsOf, replaceNode } from '../model/document.js';
import { propertyNames } from '../properties.js';
import { complete } from '../scripting/code_complete.js';
import { highlight } from '../scripting/code_highlight.js';
import { codeToScript, functionNames, functionTable, scriptToCode } from '../scripting/code_sync.js';
import { debounce, h, icon } from '../ui/dom.js';
import { TextEditor } from '../ui/text_editor.js';

const DELAY = 300;

export class CodeEditor {
  constructor(studio) {
    this.studio = studio;
    this.key = null;
    this.places = new Map();
    this._script = null;
    this._broken = false;
    this.editor = new TextEditor({
      label: 'Code', comment: '#', opens: (line) => /:\s*(#.*)?$/.test(line),
      highlight: (text) => this._colours(text),
      complete: (text, pos) => complete(text, pos, this._context()),
      onchange: () => { this._status('', 'busy'); this._apply(); },
      placeholder: 'when loaded:\n    log("Hello")'
    });
    this.status = h('span.wr-editor-status', { role: 'status' });
    this.empty = h('div.wr-blocks-empty', { hidden: true },
      h('span', null, 'Write what should happen when somebody uses the page'),
      h('div', null, h('button.wr-btn.is-main', { onclick: () => studio.newScript() }, icon('plus'), 'New script')));
    this.el = h('div.wr-editor-pane', null, h('header.wr-editor-head', null, studio.scriptPicker(), this.status), this.editor.el, this.empty);
    this._apply = debounce(() => this.apply(), DELAY);
    this._flashes = new Set();
  }

  /** @private The whole text once; the lines on screen ask for a part of it with every scroll. */
  _colours(text) {
    if (this._coloured?.text !== text) this._coloured = { text, spans: highlight(text) };
    return this._coloured.spans;
  }

  /** @private */
  _context() {
    const { index } = this.studio.store;
    const functions = functionTable(index.scripts);
    return { index, functions, variables: this.studio.variableNames(this.key), propertiesOf: propertyNames };
  }

  /** @private */
  _options() {
    const { index } = this.studio.store;
    return { index, functions: functionNames(index.scripts), cache: this.studio.sources, used: new Set(index.ids) };
  }

  /** Shows the open script. Text with mistakes stays until it is repaired or another script is opened. */
  refresh() {
    const key = this.studio.scriptKey;
    const script = key === null ? null : this.studio.store.index.node(key);
    this.editor.el.hidden = !script;
    this.empty.hidden = Boolean(script);
    if (!script) {
      this.key = null;
      this._script = null;
      this._status('');
      return;
    }
    if (key === this.key && script === this._script) return;
    if (key === this.key && (this._broken || this._apply.pending())) return;
    if (key !== this.key) {
      this.flush();
      this._broken = false;
    }
    this.key = key;
    this._script = script;
    const { text, places } = scriptToCode(script, this._options());
    this.places = places;
    this.editor.setText(text);
    this.editor.setMarks([]);
    this._status('');
  }

  /** Applies what was typed before something else happens. */
  flush() {
    if (this._apply.pending()) this.apply();
  }

  apply() {
    this._apply.cancel();
    const { store } = this.studio;
    const script = this.key === null ? null : store.index.node(this.key);
    if (!script) return false;
    const result = codeToScript(this.editor.text, script, this._options());
    const mark = (kind) => ({ from, to, message }) => ({ from, to, message, kind });
    this.editor.setMarks([...result.errors.map(mark('error')), ...result.warnings.map(mark('warning'))]);
    this._broken = !result.script;
    if (!result.script) {
      const [first] = result.errors;
      this._status(result.errors.length > 1 ? `Fix ${result.errors.length} problems to update the script` : 'Fix 1 problem to update the script', 'problem', () => this.editor.select(first.from, first.to));
      return false;
    }
    this.places = result.places;
    this._script = result.script;
    this._status(result.warnings.length ? `${result.warnings.length} ${result.warnings.length > 1 ? 'hints' : 'hint'}` : '', result.warnings.length ? 'problem' : '', () => this.editor.select(result.warnings[0].from, result.warnings[0].to));
    if (result.script !== script) {
      store.commit(replaceNode(store.doc, store.index, this.key, result.script), { label: 'Change the code', merge: `code:${this.key}`, origin: 'code' });
    }
    return true;
  }

  /** @private */
  _status(text, kind = '', action) {
    this.status.textContent = '';
    this.status.className = `wr-editor-status ${kind === 'problem' ? 'is-problem' : ''}`;
    if (!text) return;
    this.status.append(kind === 'problem' ? h('button', { onclick: action }, icon('problems', 16), text) : text);
  }

  /** Puts the caret to an event or a block. */
  reveal(block) {
    const place = this.places.get(block);
    if (place) this.editor.select(place.from, place.from);
  }

  /** Shows which line is running. */
  flash(block) {
    const place = this.places.get(block);
    if (!place) return;
    this._flashes.add(this.editor.position(place.from).line);
    this._frame ||= requestAnimationFrame(() => {
      this._frame = 0;
      for (const line of this._flashes) this.editor.flash(line);
      this._flashes.clear();
    });
  }

  /** The event the caret is in. */
  currentEvent() {
    const at = this.editor.input.selectionStart;
    let best = null;
    for (const event of eventsOf(this._script)) {
      const place = this.places.get(event);
      if (place && place.from <= at) best = event;
    }
    return best;
  }

  insert(text) {
    const at = this.editor.input.selectionStart;
    const line = this.editor.position(at).line;
    const start = this.editor.lineStart(line);
    const end = this.editor.text.indexOf('\n', start);
    const whole = this.editor.text.slice(start, end < 0 ? undefined : end);
    let space = /^ */.exec(whole)[0];
    const top = /^(when|def)\b/.test(text);
    if (!space && !whole.trim()) {
      // An empty line belongs to the event above it
      const above = /(?:^|\n)( *)(\S[^\n]*)\s*$/.exec(this.editor.text.slice(0, start));
      if (above) space = above[1] + (/:\s*$/.test(above[2]) ? '    ' : '');
    }
    const body = top ? text : text.replace(/\n/g, `\n${space}`);
    const caret = body.indexOf('|');
    const clean = body.replace('|', '');
    if (top) {
      const last = this.editor.text.length;
      const gap = this.editor.text.trim() ? (this.editor.text.endsWith('\n') ? '\n' : '\n\n') : '';
      this.editor.replace(last, last, gap + clean, caret < 0 ? undefined : last + gap.length + caret);
      this.editor.reveal(last);
      return;
    }
    if (whole.trim()) {
      const to = end < 0 ? this.editor.text.length : end;
      const inner = /:\s*$/.test(whole) ? '    ' : '';
      this.editor.replace(to, to, `\n${space}${inner}${clean}`, caret < 0 ? undefined : to + 1 + space.length + inner.length + caret);
    } else this.editor.replace(start, start + whole.length, space + clean, caret < 0 ? undefined : start + space.length + caret);
  }
}

