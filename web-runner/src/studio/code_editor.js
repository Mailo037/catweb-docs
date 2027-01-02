/**
 * A script as code. The blocks change with every line that makes sense, and the code changes
 * when the blocks do.
 */

import { eventsOf, keyOf, replaceNode } from '../model/document.js';
import { propertyNames } from '../properties.js';
import { complete } from '../scripting/code_complete.js';
import { highlight } from '../scripting/code_highlight.js';
import { followNames, movedNames, namesIn } from '../scripting/code_source.js';
import { codeToScript, functionNames, functionTable, scriptToCode, updateCode } from '../scripting/code_sync.js';
import { debounce, h, icon } from '../ui/dom.js';
import { TextEditor } from '../ui/text_editor.js';
import { TextHistory } from '../ui/text_history.js';

const DELAY = 300;

/**
 * The text and the blocks change independently of each other: the text runs ahead while it has
 * mistakes, and the blocks change on the other pages of the editor, or with "Undo". So every
 * step of the text remembers the `base`, which is what both had in common, and the events that
 * are `conflicts`. A step that has changed the document also has the documents `before` and `after`.
 */
export class CodeEditor {
  constructor(studio) {
    this.studio = studio;
    this.places = new Map();
    /** The script that is shown, as it was when text and blocks were compared the last time */
    this._open = null;
    /** Scripts that were open before, so that they come back with their text and its steps */
    this._closed = new Map();
    this.editor = new TextEditor({
      label: 'Code', comment: '#', opens: opensBlock,
      highlight: (text) => this._colours(text),
      complete: (text, pos, asked) => complete(text, pos, { ...this._context(), asked }),
      onchange: () => this._typed(),
      onundo: (direction) => this._undo(direction),
      placeholder: 'when loaded:\n    log("Hello")'
    });
    this.status = h('span.wr-editor-status', { role: 'status' });
    this.empty = h('div.wr-blocks-empty', { hidden: true },
      h('span', null, 'Write what should happen when somebody uses the page'),
      h('div', null, h('button.wr-btn.is-main', { onclick: () => studio.newScript() }, icon('plus'), 'New script')));
    this.el = h('div.wr-editor-pane', null, h('header.wr-editor-head', null, studio.scriptHead('code', this.status)), this.editor.el, this.empty);
    this._apply = debounce(() => this.apply(), DELAY);
    this._flashes = new Set();
    /** The text has taken over something from the blocks and isn't saved yet */
    this._merged = false;
    /** During an undo in the text: 'both' when the document goes along with it, otherwise 'text' */
    this._walking = null;
    studio.store.subscribe((change) => {
      const { sources, documents } = studio;
      if (change.type !== 'load') {
        // An example that somebody changes becomes a site, and has to stay a new one after a reload
        if (sources.alone) sources.save();
        return;
      }
      this._apply.cancel();
      if (documents.sampleKey) sources.beginAlone();
      this._open = null;
      this._closed.clear();
    });
  }

  /** The first script with text that can't be applied, and how many problems it has. Null when all is well. */
  get unfinished() {
    const { sources, store: { index } } = this.studio;
    for (const script of index.scripts) {
      const count = sources.draft(script, index)?.count;
      if (count) return { key: keyOf(script), count };
    }
    return null;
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
    return { index, functions, variables: this.studio.variableNames(this._open?.key), propertiesOf: propertyNames };
  }

  /** @private */
  _options() {
    const { index } = this.studio.store;
    return { index, functions: functionNames(index.scripts), cache: this.studio.sources, used: new Set(index.ids) };
  }

  /** @private The step of the text that is shown. */
  get _step() {
    return this.editor.history.step;
  }

  /* ---------------- blocks -> text ---------------- */

  /** Shows the open script. What was typed stays, no matter if it could be applied. */
  refresh() {
    const { store, scriptKey: key } = this.studio;
    const script = key === null ? null : store.index.node(key);
    this.editor.el.hidden = !script;
    this.empty.hidden = Boolean(script);
    if (this._open && this._open.key !== key) this._close();
    if (!script) {
      this._status('');
      return;
    }
    if (this._open && !this._sync()) return;
    if (!this._open) this._show(key, script);
    const result = this._check();
    // The mistake may have been on the other side, and comments may have found another place
    if (this._merged || (result.script && result.script !== this._open.script)) this._apply();
  }

  /** @private */
  _close() {
    this.flush();
    this._closed.set(this._open.key, { open: this._open, view: this.editor.view });
    this._open = null;
  }

  /** @private */
  _show(key, script) {
    const { doc, index } = this.studio.store;
    const closed = this._closed.get(key);
    if (closed) {
      this._open = closed.open;
      this.editor.view = closed.view;
      this._sync();
      return;
    }
    this._open = { key, script, doc, index };
    const draft = this.studio.sources.draft(script, index);
    const { text, base } = draft ?? scriptToCode(script, this._options());
    const history = new TextHistory(text);
    history.step.base = base;
    this.editor.view = { history, caret: 0, top: 0, left: 0 };
    if (!draft) return;
    this._rename(draft.names);
    this._merge();
  }

  /** @private Brings the text up to date with the document. False when nothing has changed. */
  _sync() {
    const { doc, index } = this.studio.store;
    const open = this._open;
    const script = index.node(open.key);
    if (!script || doc === open.doc) return false;
    const names = movedNames(open.index, index);
    if (names.length) this._rename(names);
    const changed = script !== open.script;
    if (changed) {
      // "Undo" of the document goes along the steps of the text where it can
      const { history } = this.editor;
      const next = history.steps[history.at + 1];
      open.script = script;
      if (history.at && this._step.after === open.doc && this._step.before === doc) this.editor.go(-1);
      else if (next?.before === open.doc && next.after === doc) this.editor.go(1);
      this._merge();
    }
    open.doc = doc;
    open.index = index;
    return changed || names.length > 0;
  }

  /** @private Writes the new names of elements everywhere. */
  _rename(names) {
    const { index } = this.studio.store;
    const follow = (text) => followNames(text, names, index);
    this.editor.rewrite(follow);
    for (const step of this.editor.history.steps) step.base = step.base.map((entry) => ({ ...entry, text: follow(entry.text), plain: undefined }));
  }

  /** @private Takes over what has changed in the blocks. `prefer` is the answer when both have changed. */
  _merge(prefer) {
    const { doc } = this.studio.store;
    const open = this._open;
    const before = this._step;
    const { text, base, conflicts } = updateCode(this.editor.text, before.base, open.script, { ...this._options(), prefer });
    if (this._walking === 'text' && text !== this.editor.text) {
      // A step of its own would be in the way of the next "Undo"
      before.text = text;
      this.editor.view = { ...this.editor.view };
    }
    if (text !== this.editor.text) this._merged = true;
    this.editor.setText(text, { step: true });
    if (this._step !== before && !this._step.base && doc !== open.doc) Object.assign(this._step, { before: open.doc, after: doc });
    Object.assign(this._step, { base, conflicts });
  }

  /** @private */
  _decide(prefer) {
    this._merge(prefer);
    this.apply();
  }

  /* ---------------- text -> blocks ---------------- */

  /** @private */
  _typed() {
    const { steps, at } = this.editor.history;
    if (!this._step.base) Object.assign(this._step, { base: steps[at - 1].base, conflicts: steps[at - 1].conflicts });
    if (!this._step.conflicts?.length) this._status('');
    this._apply();
  }

  /** Applies what was typed before something else happens. */
  flush() {
    if (this._apply.pending()) this.apply();
  }

  apply() {
    this._apply.cancel();
    this._merged = false;
    const { store, sources, documents } = this.studio;
    const open = this._open;
    if (!open || !store.index.has(open.key)) return false;
    if (!this._sync() && this._step.conflicts?.length) this._merge();
    const step = this._step;
    const conflicts = step.conflicts?.length ?? 0;
    const result = this._check(conflicts ? null : sources);
    const done = Boolean(result.script) && !conflicts;
    const isNew = done && result.script !== open.script;
    if (isNew) this._commit(result.script);
    if (done) step.base = result.base;
    const { text } = this.editor;
    const isLeft = !done || (!result.base.length && text.trim());
    sources.keepDraft(open.script, store.index, isLeft ? {
      text, base: step.base, count: result.errors.length + conflicts,
      names: [text, ...step.base.map((entry) => entry.text)].flatMap((part) => namesIn(part, store.index))
    } : null);
    if (!isNew && !sources.hasNews) return done;
    // Comments and unfinished code are no blocks, but the site has changed with them all the same
    documents.changed();
    // Has another window changed the same site? Then this one moves to an ID of its own first
    if (documents.last.other()) documents.remember();
    // There was no room for that, and somebody knows by now. The other version keeps its texts
    if (documents.last.other()?.id !== documents.id) sources.save();
    return done;
  }

  /** @private One step of the text is one step of the document. */
  _commit(script) {
    const { store } = this.studio;
    const open = this._open;
    const step = this._step;
    const goesOn = step.after === store.doc;
    if (!goesOn) store.endMerge();
    if (!goesOn && !this._walking) step.before = store.doc;
    store.commit(replaceNode(store.doc, store.index, open.key, script), { label: 'Change the code', merge: `code:${open.key}`, gesture: true, origin: 'code' });
    if (this._walking) this._walked = store.doc;
    else step.after = store.doc;
    Object.assign(open, { script, doc: store.doc, index: store.index });
  }

  /** @private Undo (-1) and redo (1) with the keyboard, for the text and the blocks together. */
  _undo(direction) {
    this.flush();
    const { store } = this.studio;
    const { history } = this.editor;
    const command = direction < 0 ? 'undo' : 'redo';
    const step = history.steps[direction < 0 ? history.at : history.at + 1];
    if (direction < 0 ? !history.at : !step) {
      const { doc } = store;
      const open = this._open;
      // The last thing done to the document was this undo: another one would bring the text back
      if (direction < 0 && doc === this._walked) return;
      // Nothing left in the text, so it goes on with what was done before
      this.studio[command]();
      if (direction < 0 && store.doc !== doc && this._open === open) this.editor.history.restart();
      return;
    }
    // Both go together where the step of the text is just one of the document. It can also stand for
    // several changes in the blocks. Then the text goes alone, and what it says becomes the blocks.
    const isLast = Boolean(step.before) && (direction < 0
      ? step.after === store.doc && step.before === store.undoDoc
      : step.before === store.doc && step.after === store.redoDoc);
    this.editor.go(direction);
    this._walking = isLast ? 'both' : 'text';
    if (isLast) store[command]();
    this.apply();
    this._walking = null;
  }

  /** @private Reads the text and shows what is wrong with it. With `cache` the text of the events is kept. */
  _check(cache = null) {
    const { editor } = this;
    const { base, conflicts } = this._step;
    const result = codeToScript(editor.text, this._open.script, { ...this._options(), cache, base });
    const { errors, warnings } = result;
    const mark = (kind) => ({ from, to, message }) => ({ from, to, message, kind });
    editor.setMarks([...errors.map(mark('error')), ...warnings.map(mark('warning'))]);
    this.places = result.places;
    const [first] = errors.length ? errors : warnings;
    if (conflicts?.length) this._ask(conflicts);
    else if (errors.length) this._status(`${errors.length > 1 ? `${errors.length} problems, line` : 'Line'} ${editor.position(first.from).line + 1}: ${first.message}`, first);
    else this._status(warnings.length ? `${warnings.length} ${warnings.length > 1 ? 'hints' : 'hint'}` : '', first);
    return result;
  }

  /** @private With a problem, the text leads to it. */
  _status(text, problem) {
    this.status.classList.remove('is-question');
    this.status.replaceChildren(...(problem ? [h('button', { onclick: () => this.editor.select(problem.from, problem.to) }, icon('problems', 16), h('span', null, text))] : text ? [text] : []));
  }

  /** @private Both sides have changed these events. */
  _ask(events) {
    const answer = (label, prefer) => h('button.wr-btn', { onclick: () => this._decide(prefer) }, label);
    this.status.classList.add('is-question');
    this.status.replaceChildren(
      h('span', null, `${events.length > 1 ? `${events.length} events have` : `“${events[0].replace(/:\s*(#.*)?$/, '')}” has`} also changed in the blocks`),
      h('div', null, answer('Keep the code', 'code'), answer('Use the blocks', 'blocks')));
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
    for (const event of eventsOf(this._open?.script)) {
      const place = this.places.get(event);
      if (place && place.from <= at) best = event;
    }
    return best;
  }

  /** Puts a command from the list where the caret is, or an event at the end. */
  insert(text) {
    const { editor } = this;
    if (/^(when|def)\b/.test(text)) {
      const last = editor.text.length;
      const gap = editor.text.trim() ? (editor.text.endsWith('\n') ? '\n' : '\n\n') : '';
      this._put(last, last, gap, text);
      editor.reveal(last);
      return;
    }
    const start = editor.lineStart(editor.position(editor.input.selectionStart).line);
    const end = editor.text.indexOf('\n', start) < 0 ? editor.text.length : editor.text.indexOf('\n', start);
    const line = editor.text.slice(start, end);
    // An empty line belongs to the event above it
    const above = line ? line : /(?:^|\n)( *\S[^\n]*)\s*$/.exec(editor.text.slice(0, start))?.[1] ?? '';
    const space = /^ */.exec(above)[0] + (opensBlock(above) ? editor.indent : '');
    const inside = text.replace(/\n/g, `\n${space}`);
    if (line.trim()) this._put(end, end, `\n${space}`, inside);
    else this._put(start, end, space, inside);
  }

  /** @private `|` in the text is the place for the caret. */
  _put(from, to, before, text) {
    const caret = text.indexOf('|');
    this.editor.replace(from, to, before + text.replace('|', ''), caret < 0 ? undefined : from + before.length + caret);
  }
}

/** Do the lines below this one belong to it? */
function opensBlock(line) {
  return /:\s*(#.*)?$/.test(line);
}
