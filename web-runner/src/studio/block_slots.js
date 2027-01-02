/**
 * Changing the values in the slots of a block: text right in the block, lists for everything
 * that can be picked.
 */

import { actionsOf, isModifier, isScript, keyOf, nameOf, newId } from '../model/document.js';
import { classOf } from '../model/element_schema.js';
import { baseClass, propertyNames } from '../properties.js';
import {
  ASSET_INFO, AVATAR_RESOLUTIONS, DATE_FORMATS, isOptional, MATH_FUNCTIONS, slotsOf, SOUND_PROPERTIES, TWEEN_DIRECTIONS, TWEEN_STYLES
} from '../scripting/blocks.js';
import { functionTable } from '../scripting/code_sync.js';
import { paramsOf } from '../scripting/code_printer.js';
import { bareName, freeNumber, variablesOf } from '../scripting/variables.js';
import { openColorPicker } from '../ui/color_picker.js';
import { openAssetFinder } from './asset_finder.js';
import { h, icon, isPhone, visibleArea } from '../ui/dom.js';
import { openPicker } from '../ui/menu.js';
import { colorOf, kindOf } from './block_view.js';

const DIGITS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const KEYS = [
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((value) => ({ value, group: 'Letters' })),
  ...['Space', 'Return', 'LeftShift', 'LeftControl', 'LeftAlt', 'Tab', 'Backspace', 'Escape', 'Up', 'Down', 'Left', 'Right'].map((value) => ({ value, group: 'Special keys' })),
  ...DIGITS.map((value, i) => ({ value, label: `${i}`, hint: value, group: 'Digits' })),
  ...['Comma', 'Period', 'Slash', 'BackSlash', 'Semicolon', 'Quote', 'Minus', 'Equals', 'LeftBracket', 'RightBracket', 'Backquote'].map((value) => ({ value, group: 'Characters' }))
];
const plain = (list) => list.map((value) => ({ value }));
const LISTS = {
  key: KEYS, style: plain(TWEEN_STYLES), direction: plain(TWEEN_DIRECTIONS), resolution: plain(AVATAR_RESOLUTIONS), info: plain(ASSET_INFO), math: plain(MATH_FUNCTIONS),
  'sound-property': plain(SOUND_PROPERTIES), boolean: plain(['true', 'false']),
  format: DATE_FORMATS.map((value) => ({ value, hint: { LT: '8:30 PM', LTS: '8:30:25 PM', L: '09/04/2026', LL: 'September 4, 2026', LLL: 'September 4, 2026 8:30 PM', LLLL: 'Friday, September 4, 2026 8:30 PM' }[value] }))
};
/** Values that an event or a loop hands to its blocks. */
const GIVEN = { 16: ['l!key'], 10: ['l!changedProperty'], 9: ['l!messageContent'], 14: ['l!messageContent'], 4: ['messageContent'] };

/**
 * A field turns every line break into "\n", but scripts can split a text by "\r\n". So what is
 * left of the old text gets its own breaks back, and new ones are like those.
 * @param {string} old - The value
 * @param {string} shown - What the field made of it
 * @param {string} typed - What is in the field now
 */
function withBreaks(old, shown, typed) {
  if (typed === shown) return old;
  if (old === shown) return typed;
  let from = 0;
  while (from < typed.length && typed[from] === shown[from]) from++;
  let to = 0;
  while (to < Math.min(typed.length, shown.length) - from && typed.at(-1 - to) === shown.at(-1 - to)) to++;
  const signs = old.match(/\r\n|[^]/g);
  const added = typed.slice(from, typed.length - to);
  return signs.slice(0, from).join('') + (old.includes('\r\n') ? added.replaceAll('\n', '\r\n') : added) + signs.slice(signs.length - to).join('');
}

export class SlotEditor {
  /** @param {object} editor - The block editor: `at(hit)` finds a block, `setSlot(hit, value)` changes it */
  constructor(studio, editor) {
    this.studio = studio;
    this.editor = editor;
    this.input = null;
    /** The color picker, while it changes a slot */
    this.colors = null;
  }

  /** Lets somebody look for the picture or the sound of a slot. */
  find(hit) {
    this.close();
    const block = this.editor.at(hit)?.block;
    const part = block && this._part(block, hit);
    if (!part) return;
    hit = { ...hit, key: keyOf(block) };
    openAssetFinder({
      kind: kindOf(block, part, { index: this.studio.store.index }), value: String(part.value ?? ''),
      onpick: (id) => { this.editor.setSlot(hit, id); this.editor.focus(); }
    });
  }

  get isOpen() {
    return this.input !== null;
  }

  /**
   * @param {object} hit - { event, index, slot, t, p }: which slot of which block
   * @param {object} [options]
   * @param {boolean} [options.color] - Its color was pressed, not the slot
   * @param {HTMLElement} [options.added] - The slot of a value that the block only gets when something is typed
   */
  open(hit, { color = false, added = null } = {}) {
    this.close();
    const place = this.editor.at(hit);
    const el = added ?? this.editor.elementOf(hit);
    if (!place || !el) return;
    this._intoView(el);
    // Until something is picked, other edits can move the block
    hit = { ...hit, key: keyOf(place.block) };
    if (hit.p !== undefined) {
      this._write(el, hit, 'param', paramsOf(place.block)[hit.p] ?? '');
      return;
    }
    const part = this._part(place.block, hit);
    if (!part) return;
    const kind = kindOf(place.block, part, { index: this.studio.store.index });
    const value = String(part.value ?? '');
    const set = (next) => this.editor.setSlot(hit, next);

    if (color || (kind === 'color' && (value === '' || colorOf(value)))) {
      const mark = value.startsWith('#') || (value === '' && String(part.l) !== 'hex') ? '#' : '';
      this.colors = openColorPicker(el, {
        color: colorOf(value) ?? '#ffffff', swatches: this.studio.properties.swatches(),
        oncolor: (next) => this.editor.setSlot(hit, mark + next.replace('#', ''), { merge: `slot-color-${hit.key}-${hit.slot}` }),
        ondone: () => this.studio.store.endMerge(),
        onclose: () => { this.colors = null; },
        other: { label: 'Use a variable', icon: 'variable', starts: '{', run: (text) => this._writeVariable(hit, text) }
      });
      return;
    }
    if (kind === 'object') {
      this._pickObject(el, value, part, hit, set);
      return;
    }
    if (kind === 'variable' || kind === 'table') {
      this._pickVariable(el, value, kind, part, hit, set);
      return;
    }
    if (kind === 'function') {
      this._pickFunction(el, value, hit);
      return;
    }
    if (kind === 'property') {
      const target = slotsOf(place.block).find((other) => other.t === 'object');
      const node = this.studio.store.index.byId.get(String(target?.value));
      const own = node ? propertyNames(node) : [];
      const all = [...new Set(['TextButton', 'TextBox', 'ImageLabel', 'ScrollingFrame'].flatMap((cls) => propertyNames({ class: cls })))].filter((name) => !own.includes(name));
      openPicker(el, { value, custom: true, onpick: set, items: [...own.map((name) => ({ value: name, group: `Of ${nameOf(node)}` })), ...all.map((name) => ({ value: name, group: node ? 'Other elements' : 'Properties' }))] });
      return;
    }
    if (LISTS[kind]) {
      openPicker(el, { value, items: LISTS[kind], top: this._nothing(part, value, set), custom: (text) => [{ value: text, label: `Use “${text}”`, icon: 'edit' }], onpick: set, placeholder: kind === 'key' ? 'Search or type a key' : 'Search' });
      return;
    }
    this._write(el, hit, kind, value, Boolean(added));
  }

  /** @private Blocks are cut off at the edge of their card, so the line moves until the slot can be seen. */
  _intoView(el) {
    const row = el.closest('.wr-block, .wr-block-head');
    if (!row?.offsetWidth) return;
    const line = row.getBoundingClientRect();
    const own = el.getBoundingClientRect();
    const over = Math.min(own.right - line.right, own.left - line.left) * row.offsetWidth / line.width + 12;
    if (own.right > line.right - 8) row.scrollLeft += over;
    this._row = row;
  }

  /** Shows the start of the line again. */
  lineBack() {
    if (this._row) this._row.scrollLeft = 0;
    this._row = null;
  }

  /** @private A variable instead of a color: from the list, or typed. */
  _writeVariable(hit, text) {
    const place = this.editor.at(hit);
    const el = place && this.editor.elementOf(hit);
    if (!el) return;
    this._write(el, hit, 'text', String(this._part(place.block, hit).value ?? ''));
    if (!text) {
      this._insertVariable(this._open.box.querySelector('.wr-slot-var'), hit);
      return;
    }
    this.input.value = text;
    this.input.dispatchEvent(new Event('input'));
  }

  /** @private For slots that may stay empty. */
  _nothing(part, value, set) {
    return isOptional(part) && value ? [{ value: '', label: 'Nothing', icon: 'x', run: () => set('') }] : [];
  }

  /** @private */
  _part(block, { slot, t }) {
    const part = slotsOf(block)[slot];
    if (!part || t === undefined) return part;
    const entry = Array.isArray(part.value) ? part.value[t] : undefined;
    return entry && typeof entry === 'object' ? entry : { value: entry ?? '', t: 'string', l: 'any' };
  }

  /* ---------------- lists ---------------- */

  /** @private */
  _pickObject(el, value, part, hit, set) {
    const { studio } = this;
    const { index } = studio.store;
    const wanted = { button: ['TextButton', 'ImageButton'], input: ['TextBox'], avataritem: ['ImageButton'] }[part.l];
    const items = [];
    for (const { node, parent } of index.places.values()) {
      if (!node.globalid || isScript(node) || index.byId.get(String(node.globalid)) !== node) continue;
      const inner = isModifier(node);
      items.push({
        value: String(node.globalid), icon: classOf(node).icon, label: inner ? `${classOf(node).name} of ${nameOf(index.node(parent))}` : nameOf(node),
        hint: !inner && node.text && node.text !== nameOf(node) ? String(node.text).slice(0, 60) : undefined,
        group: inner ? 'Effects' : wanted && !wanted.includes(baseClass(node)) ? 'Other elements' : wanted ? { button: 'Buttons', input: 'Text boxes', avataritem: 'Avatar items' }[part.l] : 'Elements'
      });
    }
    const order = ['Buttons', 'Text boxes', 'Avatar items', 'Elements', 'Other elements', 'Effects'];
    items.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
    const special = [{ value: 'Page', label: 'Page', icon: 'site', group: 'Special' }, { value: '(parent)', label: 'What the script is in', icon: 'frame', group: 'Special' }];
    const variables = this.names().map(({ name }) => ({ value: `{${name}}`, label: name, icon: 'variable', group: 'Element in a variable' }));
    openPicker(el, {
      value, items: [...items, ...special, ...variables], placeholder: 'Find an element', width: 280,
      top: isPhone() ? [] : [{ value: '', label: 'Pick it on the page', icon: 'target', run: () => this._pickOnPage(hit, set) }],
      custom: (text) => (/^\{.*\}$/.test(text) ? [{ value: text, icon: 'variable' }] : []), onpick: set
    });
  }

  /** @private */
  _pickOnPage(hit, set) {
    const { studio } = this;
    studio.pickElement((key) => {
      const node = studio.store.index.node(key);
      if (!node) return;
      if (node.globalid) {
        set(String(node.globalid));
        return;
      }
      // Scripts can only name what has an ID
      const id = newId(studio.edit.freshIds());
      studio.edit.set({ globalid: id }, { keys: [key], label: 'Give an ID' });
      set(id);
    }, () => this.editor.at(hit) !== null);
  }

  /** @private */
  _pickVariable(el, value, kind, part, hit, set) {
    const names = this.names(hit);
    const table = kind === 'table';
    const free = freeNumber(this.studio.store.index.scripts);
    openPicker(el, {
      value, placeholder: table ? 'Find or name a table' : 'Find or name a variable',
      items: [...names].sort((a, b) => Number(table && b.table) - Number(table && a.table)).map(({ name, group }) => ({ value: name, icon: 'variable', group })),
      top: [
        { value: free, label: `New ${table ? 'table' : 'variable'} ${free}`, icon: 'plus', run: () => set(free) },
        ...this._nothing(part, value, set)
      ],
      custom: (text) => {
        const [, scope = '', name = ''] = /^([lo]!)?(.*)$/s.exec(bareName(text.replace(/\s+/g, '')));
        if (!name) return [];
        const make = (prefix, hint) => ({ value: prefix + name, label: `New “${prefix}${name}”`, hint, icon: 'plus' });
        const all = [make('', 'For all scripts of the page'), make('o!', 'Only in this script'), make('l!', 'Only while this event runs')];
        return scope ? all.filter((item) => item.value.startsWith(scope)) : all;
      },
      onpick: set
    });
  }

  /** @private */
  _pickFunction(el, value, hit) {
    const { studio } = this;
    const functions = functionTable(studio.store.index.scripts);
    if (hit.index === null) {
      this._write(el, hit, 'function', value);
      return;
    }
    openPicker(el, {
      value, placeholder: 'Find or name a function', items: [...functions].map(([name, params]) => ({ value: name, icon: 'function', hint: params.length ? params.join(', ') : undefined })),
      empty: 'There is no function yet', custom: (name) => [{ value: name, label: `New function “${name}”`, icon: 'plus' }],
      onpick: (name) => this.editor.setFunction(hit, name, functions.get(name) ?? null)
    });
  }

  /**
   * Variables that can be used at a place, the ones closest to it first.
   * @returns {Array<{ name: string, table: boolean, group: string }>}
   */
  names(hit = null) {
    const { studio } = this;
    const { index } = studio.store;
    const script = studio.scriptKey === null ? null : index.node(studio.scriptKey);
    const found = new Map();
    const add = (name, table, group) => { if (name && !found.has(name)) found.set(name, { name, table, group }); };
    if (hit) {
      const event = this.editor.eventOf(hit.event);
      if (event) {
        for (const name of GIVEN[event.id] ?? []) add(name, false, 'From this event');
        for (const param of paramsOf(event)) add(`l!${param}`, false, 'From this event');
        if (actionsOf(event).some((action) => String(action.id) === '113')) for (const name of ['l!index', 'l!value']) add(name, false, 'From this event');
        for (const [name, { table }] of variablesOf([{ content: [event] }])) if (name.startsWith('l!')) add(name, table, 'From this event');
      }
    }
    for (const [name, { table }] of variablesOf(script ? [script] : [])) if (hit ? !name.startsWith('l!') : true) add(name, table, 'In this script');
    for (const [name, { table }] of variablesOf(index.scripts.filter((other) => other !== script))) if (!/^[lo]!/.test(name)) add(name, table, 'In other scripts');
    return [...found.values()];
  }

  /* ---------------- text ---------------- */

  /** @private Turns the slot into a field. */
  _write(el, hit, kind, value, added = false) {
    const input = h('textarea.wr-slot-input', { rows: 1, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', value, 'aria-label': 'Value', inputmode: kind === 'image' || kind === 'audio' ? 'numeric' : null });
    const named = kind === 'param' || kind === 'function';
    const box = h('span.wr-slot.is-editing', { class: `is-${kind}`, data: { text: value } }, input,
      !named && h('button.wr-slot-var', { tabindex: '-1', 'data-tip': 'Insert a variable', 'aria-label': 'Insert a variable', onpointerdown: (e) => { e.preventDefault(); e.stopPropagation(); this._insertVariable(e.currentTarget, hit); } }, icon('variable', 14)),
      (kind === 'image' || kind === 'audio') && h('button.wr-slot-var.is-find', { tabindex: '-1', 'data-tip': kind === 'image' ? 'Find images' : 'Find audio', 'aria-label': kind === 'image' ? 'Find images' : 'Find audio', onpointerdown: (e) => { e.preventDefault(); e.stopPropagation(); }, onclick: () => this.find(hit) }, icon('find', 16)));
    this.input = input;
    this._open = { hit, kind, value, shown: input.value, box, el, added };
    el.replaceWith(box);
    const fit = () => {
      box.dataset.text = `${input.value} `;
      this._intoView(box);
    };
    fit();
    input.addEventListener('input', () => {
      if (kind === 'image' || kind === 'audio') {
        const id = /(\d{5,})/.exec(input.value)?.[1];
        if (id && /\D/.test(input.value) && !input.value.includes('{')) input.value = id;
      }
      fit();
      this._suggest();
    });
    input.addEventListener('blur', () => { if (this.input === input && !this._picking) this.close(); });
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('keydown', (e) => this._key(e));
    input.focus({ preventScroll: true });
    if (kind !== 'comment') input.select();
    this.editor.show(box);
  }

  /** @private */
  _key(e) {
    e.stopPropagation();
    if (this._list && this._listKey(e)) {
      e.preventDefault();
      return;
    }
    const { hit, value } = this._open;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.close();
      this.editor.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.input.value = value;
      this.close();
      this.editor.focus();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const isGone = hit.p !== undefined && value !== '' && !this.input.value.trim();
      this.close();
      // The next parameter has moved to the place of one that was removed
      this.editor.nextSlot(hit, e.shiftKey ? -1 : isGone ? 0 : 1);
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && /^-?\d+(\.\d+)?$/.test(this.input.value.trim())) {
      e.preventDefault();
      const digits = (/\.(\d+)$/.exec(this.input.value.trim())?.[1] ?? '').length;
      const step = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1) * (digits ? 10 ** -digits : 1);
      this.input.value = (Number(this.input.value) + step).toFixed(digits);
      this._open.box.dataset.text = `${this.input.value} `;
    }
  }

  /** Keeps what was typed and shows the slot again. */
  close() {
    if (!this.input) return;
    const { hit, value, shown, box, el, added } = this._open;
    const next = withBreaks(value, shown, this.input.value);
    this._closeList();
    this.input = null;
    this._open = null;
    if (added && next === '') box.remove();
    else box.replaceWith(el);
    this.lineBack();
    if (next === value) return;
    if (hit.p !== undefined) this.editor.setParam(hit, next.trim());
    else this.editor.setSlot(hit, next);
  }

  /** @private */
  _insertVariable(button, hit) {
    const { input } = this;
    this._picking = true;
    const at = input.selectionStart === 0 && input.selectionEnd === input.value.length ? null : input.selectionStart;
    openPicker(button, {
      items: this.names(hit).map(({ name, group }) => ({ value: name, icon: 'variable', group })), placeholder: 'Find a variable', empty: 'No variables yet', custom: true,
      onpick: (name) => {
        const text = `{${bareName(name)}}`;
        if (at === null) input.value = text;
        else input.setRangeText(text, at, input.selectionEnd, 'end');
        input.dispatchEvent(new Event('input'));
        this._closeList();
      },
      onclose: () => setTimeout(() => {
        this._picking = false;
        if (this.input === input) input.focus({ preventScroll: true });
      })
    });
  }

  /* ---------------- suggestions behind "{" ---------------- */

  /** @private */
  _suggest() {
    const { input } = this;
    const typed = /\{((?:[lo]!)?[^{}\s]*)$/.exec(input.value.slice(0, input.selectionStart))?.[1];
    if (typed === undefined) {
      this._closeList();
      return;
    }
    const wanted = typed.toLowerCase();
    const items = this.names(this._open.hit).filter(({ name }) => name.toLowerCase().includes(wanted))
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(wanted)) - Number(a.name.toLowerCase().startsWith(wanted))).slice(0, 30);
    if (!items.length) {
      this._closeList();
      return;
    }
    this._typed = typed;
    this._active = 0;
    this._list ??= document.body.appendChild(h('div.wr-menu.wr-suggest', { role: 'listbox' }));
    this._list.replaceChildren(...items.map(({ name, group }, i) => h('button.wr-menu-item', {
      role: 'option', tabindex: '-1', class: i === 0 ? 'is-active' : '', data: { name }, onpointerdown: (e) => { e.preventDefault(); this._take(name); }
    }, h('span.wr-menu-label', null, name), h('small', null, group))));
    const rect = this._open.box.getBoundingClientRect();
    const size = this._list.getBoundingClientRect();
    this._list.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - size.width - 8))}px`;
    this._list.style.top = `${rect.bottom + 4 + size.height > visibleArea().bottom - 8 ? rect.top - size.height - 4 : rect.bottom + 4}px`;
  }

  /** @private */
  _take(name) {
    const { input } = this;
    const at = input.selectionStart;
    const rest = input.value.slice(at).startsWith('}') ? at + 1 : at;
    input.setRangeText(`${name}}`, at - this._typed.length, rest, 'end');
    input.dispatchEvent(new Event('input'));
    this._closeList();
  }

  /** @private */
  _listKey(e) {
    const rows = [...this._list.children];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      rows[this._active]?.classList.remove('is-active');
      this._active = (this._active + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      rows[this._active].classList.add('is-active');
      rows[this._active].scrollIntoView({ block: 'nearest' });
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      this._take(rows[this._active].dataset.name);
      return true;
    }
    if (e.key === 'Escape') {
      this._closeList();
      return true;
    }
    return false;
  }

  /** @private */
  _closeList() {
    this._list?.remove();
    this._list = null;
  }
}
