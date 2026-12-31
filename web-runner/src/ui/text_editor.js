/**
 * Text editor for code: a transparent textarea above coloured text. Only the lines that can
 * be seen are drawn, so long texts stay quick. Editing and selecting are the browser's own,
 * undoing is not, see text_history.js.
 */

import { h, isTouch, perFrame, visibleArea } from './dom.js';
import { scrollFrame } from './scroll_frame.js';
import { TextHistory, difference } from './text_history.js';

const PAD_TOP = 12;
const PAD_LEFT = 12;
/** What the browser calls the changes that belong together while somebody types. */
const KINDS = { insertText: 'type', insertCompositionText: 'type', deleteContentBackward: 'delete', deleteContentForward: 'delete' };

export class TextEditor {
  /**
   * @param {object} options
   * @param {string} options.label
   * @param {(text: string) => void} options.onchange
   * @param {(text: string, from: number, to: number) => Array<{from: number, to: number, type: string}>} options.highlight -
   *   Coloured ranges of the part of the text between two offsets
   * @param {(text: string, pos: number, asked: boolean) => object|null} [options.complete] - See scripting/code_complete.js
   * @param {(line: string) => boolean} [options.opens] - Does the next line start further in?
   * @param {string} [options.comment] - What a comment starts with
   * @param {number} [options.indent]
   * @param {(line: number) => void} [options.oncaret]
   * @param {(direction: -1|1) => void} [options.onundo] - Does more than going through the steps of the text
   */
  constructor({ label, onchange, highlight, complete, opens, comment, indent = 4, oncaret, onundo, placeholder = '' }) {
    this.options = { onchange, highlight, complete, opens, comment, oncaret, onundo };
    this.indent = ' '.repeat(indent);
    this.history = new TextHistory();
    this.marks = [];
    this.current = null;
    this.input = h('textarea.wr-code-input', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', wrap: 'off', 'aria-label': label, placeholder });
    this.gutter = h('div.wr-code-gutter', { 'aria-hidden': 'true' });
    this.layer = h('div.wr-code-lines', { 'aria-hidden': 'true' });
    this.ruler = h('span.wr-code-ruler', { 'aria-hidden': 'true' }, 'x'.repeat(50));
    this.content = h('div.wr-code-content', null, this.gutter, this.layer, this.input, this.ruler);
    this.el = scrollFrame(h('div.wr-code', null, this.content));
    this.draw = perFrame(() => this._draw());
    this._starts = [0];

    this.input.addEventListener('beforeinput', (e) => {
      this._before = this.input.selectionStart;
      // The menu of the browser and the keyboard of a phone have an undo too
      if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return;
      e.preventDefault();
      this._undo(e.inputType === 'historyUndo' ? -1 : 1);
    });
    this.input.addEventListener('input', (e) => {
      if (this.input.value.includes('\t')) this._replaceTabs();
      this.history.add(this.input.value, { kind: KINDS[e.inputType], before: this._before, after: this.input.selectionStart, ...this._edit });
      this._changed();
      onchange(this.input.value);
      this._suggest();
    });
    this.input.addEventListener('keydown', (e) => this._key(e));
    this.input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== this.input) this.closeList(); }, 120));
    this.input.addEventListener('pointerdown', () => this.closeList());
    this.el.addEventListener('scroll', () => {
      this.draw();
      this._placeList();
    }, { passive: true });
    this._onSelection = () => { if (document.activeElement === this.input) this._caretMoved(); };
    document.addEventListener('selectionchange', this._onSelection);
    this.input.addEventListener('selectionchange', this._onSelection);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { this._measure(); this.draw(); }).observe(this.el);
  }

  get text() {
    return this.input.value;
  }

  /**
   * Shows another text. The caret stays where it was in what both texts have in common.
   * With `step` it can be undone, otherwise it is a new beginning.
   */
  setText(text, { step = false } = {}) {
    if (this.input.value === text) return;
    if (this.history.steps[this.history.at - 1]?.text === text) this.history.go(-1);
    else if (this.history.steps[this.history.at + 1]?.text === text) this.history.go(1);
    else if (step) this.history.add(text);
    else this.history = new TextHistory(text);
    this._follow(text);
  }

  /** Changes something in the text and in all its steps, such as a name. It is no step of its own. */
  rewrite(change) {
    this.history.rewrite(change);
    this._follow(this.history.step.text);
  }

  /** @private */
  _follow(text) {
    const old = this.input.value;
    if (old === text) return;
    const { from, a, b } = difference(old, text);
    const caret = this.input.selectionStart;
    this._show(text, caret <= from ? caret : caret >= a ? caret + b - a : Math.min(caret, b));
  }

  /** The text with its history and the place somebody looks at, to come back to it later. */
  get view() {
    return { history: this.history, caret: this.input.selectionStart, top: this.el.scrollTop, left: this.el.scrollLeft };
  }

  set view({ history, caret, top, left }) {
    this.history = history;
    this._show(history.step.text, caret);
    this.el.scrollTo(left, top);
  }

  /** Goes one step back (-1) or forward (1) and shows where it was. False when there is none. */
  go(direction) {
    const old = this.input.value;
    if (!this.history.go(direction)) return false;
    const { text } = this.history.step;
    const { b } = difference(old, text);
    this._show(text, b);
    this.reveal(b);
    return true;
  }

  /** @private */
  _undo(direction) {
    if (this.options.onundo) this.options.onundo(direction);
    else if (this.go(direction)) this.options.onchange(this.input.value);
  }

  /** @private */
  _show(text, caret) {
    this.input.value = text;
    this.input.setSelectionRange(caret, caret);
    this._changed();
    this.closeList();
  }

  /** @private */
  _changed() {
    const text = this.input.value;
    this._starts = [0];
    let longest = 0;
    for (let i = text.indexOf('\n'), from = 0; ; i = text.indexOf('\n', from)) {
      const end = i < 0 ? text.length : i;
      longest = Math.max(longest, end - from);
      if (i < 0) break;
      from = i + 1;
      this._starts.push(from);
    }
    this._longest = longest;
    this._layout();
    this._draw();
  }

  /** @private */
  _measure() {
    const rect = this.ruler.getBoundingClientRect();
    this.charWidth = rect.width / 50 || 7.8;
    this.lineHeight = parseFloat(getComputedStyle(this.input).lineHeight) || 20;
    this._layout();
  }

  /** @private */
  _layout() {
    if (!this.charWidth) return;
    const digits = Math.max(2, String(this._starts.length).length);
    this.content.style.setProperty('--gutter', `${Math.ceil((digits + 2) * this.charWidth)}px`);
    this.input.style.height = `${this._starts.length * this.lineHeight + PAD_TOP * 2 + Math.max(0, this.el.clientHeight - 80)}px`;
    this.input.style.width = `${Math.ceil((this._longest + 4) * this.charWidth) + PAD_LEFT * 2}px`;
  }

  /** Line and column (both from 0) of an offset. */
  position(offset) {
    let low = 0;
    let high = this._starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this._starts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return { line: low, column: offset - this._starts[low] };
  }

  lineStart(line) {
    return this._starts[Math.max(0, Math.min(line, this._starts.length - 1))];
  }

  /** @param {Array<{from: number, to: number, message: string, kind?: 'error'|'warning'}>} marks */
  setMarks(marks) {
    this.marks = marks;
    this._draw();
  }

  /** Highlights a line, for example the one that is running. */
  flash(line) {
    const row = this.layer.querySelector(`[data-line="${line}"]`);
    row?.animate?.([{ background: 'var(--accent-soft)' }, { background: 'transparent' }], { duration: 600, easing: 'ease-out' });
  }

  /** @private */
  _draw() {
    if (!this.el.isConnected) return;
    if (!this.charWidth) this._measure();
    const text = this.input.value;
    const first = Math.max(0, Math.floor((this.el.scrollTop - PAD_TOP) / this.lineHeight) - 4);
    const last = Math.min(this._starts.length, first + Math.ceil(this.el.clientHeight / this.lineHeight) + 9);
    const from = this._starts[first] ?? 0;
    const to = last < this._starts.length ? this._starts[last] - 1 : text.length;
    const spans = this.options.highlight(text, from, to).filter((span) => span.to > from && span.from < to);
    const lines = document.createDocumentFragment();
    const numbers = document.createDocumentFragment();
    let next = 0;
    for (let line = first; line < last; line++) {
      const start = this._starts[line];
      const end = line + 1 < this._starts.length ? this._starts[line + 1] - 1 : text.length;
      const row = h('div.wr-code-line', { class: line === this._caretLine ? 'is-current' : '', data: { line } });
      const marks = this.marks.filter((mark) => mark.from <= end && Math.max(mark.to, mark.from + 1) > start);
      while (next > 0 && spans[next - 1]?.to > start) next--;
      while (next < spans.length && spans[next].to <= start) next++;
      let at = start;
      const piece = (a, b, type) => {
        // A mark can start or end in the middle of a piece
        const cuts = [a, b];
        for (const mark of marks) for (const cut of [mark.from, Math.max(mark.to, mark.from + 1)]) if (cut > a && cut < b) cuts.push(cut);
        cuts.sort((x, y) => x - y);
        for (let i = 0; i + 1 < cuts.length; i++) {
          if (cuts[i] === cuts[i + 1]) continue;
          const mark = marks.find((other) => other.from <= cuts[i] && Math.max(other.to, other.from + 1) >= cuts[i + 1]);
          const part = text.slice(cuts[i], cuts[i + 1]);
          row.append(type || mark ? h('span', { class: `${type ? `is-${type}` : ''} ${mark ? `is-${mark.kind ?? 'error'}` : ''}` }, part) : part);
        }
      };
      for (let i = next; i < spans.length && spans[i].from < end; i++) {
        const a = Math.max(spans[i].from, at);
        const b = Math.min(spans[i].to, end);
        if (a > at) piece(at, a);
        if (b > a) piece(a, b, spans[i].type);
        at = Math.max(at, b);
      }
      if (at < end) piece(at, end);
      const own = marks.find((mark) => mark.from >= start && mark.from <= end);
      if (own?.from === end && !row.querySelector('.is-error, .is-warning')) row.append(h('span', { class: `is-${own.kind ?? 'error'} is-end` }, ' '));
      if (own) row.append(h('span.wr-code-note', { class: own.kind === 'warning' ? 'is-note-warning' : '' }, own.message));
      lines.append(row);
      numbers.append(h('div', { class: `${line === this._caretLine ? 'is-current' : ''} ${own ? 'has-mark' : ''}` }, String(line + 1)));
    }
    const top = `translateY(${PAD_TOP + first * this.lineHeight}px)`;
    this.layer.replaceChildren(lines);
    this.gutter.replaceChildren(numbers);
    this.layer.style.transform = top;
    this.gutter.style.transform = top;
  }

  /** @private */
  _caretMoved() {
    const { line } = this.position(this.input.selectionStart);
    if (line !== this._caretLine) {
      this._caretLine = line;
      this.draw();
      this.options.oncaret?.(line);
    }
  }

  /** Puts the caret (and the view) somewhere. */
  select(from, to = from, focus = true) {
    if (focus) this.input.focus({ preventScroll: true });
    this.input.setSelectionRange(from, to);
    this._caretLine = undefined;
    this._caretMoved();
    this.reveal(from);
  }

  reveal(offset) {
    if (!this.lineHeight) this._measure();
    const { line, column } = this.position(offset);
    const y = PAD_TOP + line * this.lineHeight;
    if (y < this.el.scrollTop + this.lineHeight || y > this.el.scrollTop + this.el.clientHeight - 3 * this.lineHeight) this.el.scrollTop = Math.max(0, y - this.el.clientHeight / 3);
    const x = column * this.charWidth;
    if (x < this.el.scrollLeft || x > this.el.scrollLeft + this.el.clientWidth - 120) this.el.scrollLeft = Math.max(0, x - this.el.clientWidth / 2);
    this._draw();
  }

  /* ---------------- typing ---------------- */

  /** Replaces a part of the text as if it was typed. `step` says how it can be undone. */
  replace(from, to, text, caret = from + text.length, step = { kind: null }) {
    this.input.focus({ preventScroll: true });
    this.input.setSelectionRange(from, to);
    this._edit = step;
    let done = false;
    try {
      done = text === '' ? (from === to || document.execCommand('delete')) : document.execCommand('insertText', false, text);
    } catch {
      done = false;
    }
    if (!done) {
      this.input.setRangeText(text, from, to, 'end');
      this.input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    this._edit = null;
    this.input.setSelectionRange(caret, caret);
  }

  /** @private */
  _replaceTabs() {
    const { selectionStart } = this.input;
    const before = this.input.value.slice(0, selectionStart).replace(/\t/g, this.indent);
    this.input.value = before + this.input.value.slice(selectionStart).replace(/\t/g, this.indent);
    this.input.setSelectionRange(before.length, before.length);
  }

  /** @private */
  _key(e) {
    if (this._list && this._listKey(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const { value, selectionStart: from, selectionEnd: to } = this.input;
    const mod = e.ctrlKey || e.metaKey;
    const letter = e.key.toLowerCase();
    if (mod && !e.altKey && (letter === 'z' || letter === 'y')) {
      e.preventDefault();
      this._undo(letter === 'z' && !e.shiftKey ? -1 : 1);
    } else if (e.key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      if (from !== to || e.shiftKey) this._shiftLines(e.shiftKey ? -1 : 1);
      else this.replace(from, from, ' '.repeat(this.indent.length - this.position(from).column % this.indent.length));
    } else if (e.key === 'Enter' && !mod && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      const line = value.slice(this.lineStart(this.position(from).line), from);
      const space = /^ */.exec(line)[0];
      // Every line is a step of its own, together with what is typed into it
      this.replace(from, to, `\n${space}${this.options.opens?.(line) ? this.indent : ''}`, undefined, { kind: 'type', starts: true });
    } else if (e.key === 'Backspace' && from === to && !mod) {
      const line = value.slice(this.lineStart(this.position(from).line), from);
      if (line && /^ +$/.test(line)) {
        e.preventDefault();
        this.replace(from - ((line.length - 1) % this.indent.length + 1), from, '');
      }
    } else if (mod && e.key === '/' && this.options.comment) {
      e.preventDefault();
      this._toggleComment();
    } else if (mod && e.key === ' ') {
      e.preventDefault();
      this._suggest(true);
    } else if (e.key === 'Escape') {
      this.input.blur();
    } else return;
    e.stopPropagation();
  }

  /** @private Offsets of the lines that are touched by the selection. */
  _selectedLines() {
    const { selectionStart, selectionEnd } = this.input;
    const first = this.position(selectionStart).line;
    let last = this.position(selectionEnd).line;
    if (last > first && this._starts[last] === selectionEnd) last--;
    const from = this._starts[first];
    const to = last + 1 < this._starts.length ? this._starts[last + 1] - 1 : this.input.value.length;
    return { from, to, lines: this.input.value.slice(from, to).split('\n') };
  }

  /** @private */
  _rewrite(edit) {
    const { from, to, lines } = this._selectedLines();
    const text = lines.map(edit).join('\n');
    this.replace(from, to, text);
    if (lines.length > 1) this.input.setSelectionRange(from, from + text.length);
  }

  /** @private */
  _shiftLines(direction) {
    this._rewrite((line) => (direction > 0 ? (line.trim() ? this.indent + line : line) : line.replace(new RegExp(`^ {1,${this.indent.length}}`), '')));
  }

  /** @private */
  _toggleComment() {
    const { lines } = this._selectedLines();
    const mark = this.options.comment;
    const filled = lines.filter((line) => line.trim());
    const all = filled.length && filled.every((line) => line.trimStart().startsWith(mark));
    const depth = Math.min(...filled.map((line) => /^ */.exec(line)[0].length));
    this._rewrite((line) => {
      if (!line.trim()) return line;
      return all ? line.replace(new RegExp(`^( *)${mark} ?`), '$1') : `${line.slice(0, depth)}${mark} ${line.slice(depth)}`;
    });
  }

  /* ---------------- suggestions ---------------- */

  /** @private */
  _suggest(asked = false) {
    const { complete } = this.options;
    if (!complete) return;
    const pos = this.input.selectionStart;
    if (pos !== this.input.selectionEnd) return this.closeList();
    const typed = this.input.value[pos - 1] ?? '\n';
    if (!asked && !/[\p{L}\p{N}_.!"({]/u.test(typed)) return this.closeList();
    const found = complete(this.input.value, pos, asked);
    const word = this.input.value.slice(found?.from ?? pos, pos);
    if (!found?.items.length || (!asked && !word && !/[.({"!]/.test(typed))) return this.closeList();
    this._found = found;
    // Without a good match, Enter still starts a new line
    this._active = found.sure ? 0 : -1;
    if (!this._list) {
      this._list = h('div.wr-menu.wr-suggest', { role: 'listbox' });
      document.body.append(this._list);
      this.el.classList.add('is-suggesting');
    }
    this._list.replaceChildren(...found.items.slice(0, 60).map((item, i) => h('button.wr-menu-item', {
      role: 'option', tabindex: '-1', class: i === this._active ? 'is-active' : '',
      onpointerdown: (e) => { e.preventDefault(); this._take(i); }
    }, h('span.wr-menu-label', { class: `is-${item.kind}` }, item.label), h('small', null, item.name && item.name !== item.label ? item.name : item.detail ?? ''))));
    this._placeList();
    return undefined;
  }

  /** @private */
  _placeList() {
    if (!this._list || !this._found) return;
    const { line, column } = this.position(this._found.from);
    const row = this.layer.querySelector(`[data-line="${line}"]`);
    const rect = this.content.getBoundingClientRect();
    const x = rect.left + parseFloat(getComputedStyle(this.input).left || 0) + PAD_LEFT + column * this.charWidth;
    const y = (row?.getBoundingClientRect().top ?? rect.top) + this.lineHeight;
    const size = this._list.getBoundingClientRect();
    const above = y + size.height > visibleArea().bottom - 8;
    this._list.style.left = `${Math.max(8, Math.min(x - 10, innerWidth - size.width - 8))}px`;
    this._list.style.top = `${above ? y - this.lineHeight - size.height - 4 : y + 4}px`;
  }

  /** @private */
  _listKey(e) {
    const count = this._list.children.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      this._list.children[this._active]?.classList.remove('is-active');
      this._active = e.key === 'ArrowDown' ? (this._active + 1) % count : (Math.max(this._active, 0) - 1 + count) % count;
      const row = this._list.children[this._active];
      row.classList.add('is-active');
      row.scrollIntoView({ block: 'nearest' });
      return true;
    }
    if (e.key === 'Tab' || (e.key === 'Enter' && this._active >= 0)) {
      this._take(Math.max(this._active, 0));
      return true;
    }
    if (e.key === 'Escape') {
      this.closeList();
      return true;
    }
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(e.key)) this.closeList();
    return false;
  }

  /** @private */
  _take(i) {
    const { from, to, items } = this._found;
    const item = items[i];
    this.closeList();
    if (!item) return;
    const start = from - (item.cut ?? 0);
    const space = /^ */.exec(this.input.value.slice(this.lineStart(this.position(start).line)))[0];
    const text = item.insert.replace(/\n/g, `\n${space}`);
    const caret = text.indexOf('|');
    this.replace(start, to, text.replace('|', ''), caret < 0 ? undefined : start + caret);
    // Inside of new brackets the next suggestion follows right away
    if (caret > 0 && /[(".]$/.test(text.slice(0, caret))) this._suggest();
  }

  closeList() {
    this._list?.remove();
    this._list = null;
    this.el.classList.remove('is-suggesting');
    this._found = null;
  }

  focus() {
    if (!isTouch()) this.input.focus({ preventScroll: true });
  }
}
