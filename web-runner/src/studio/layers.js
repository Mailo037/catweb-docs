/**
 * The list of objects: the page and every element of the page as a tree. Only the rows that can be seen
 * exist, so documents with thousands of elements stay quick.
 */

import { isElement, isModifier, isScript, isSite, keyOf, modifiersOf, nameOf } from '../model/document.js';
import { classOf, holdsChildren, MODIFIERS } from '../model/element_schema.js';
import { layoutOf } from '../model/arrange.js';
import { h, icon, isTouch, perFrame, track } from '../ui/dom.js';
import { contextMenu, menuOpen } from '../ui/menu.js';
import { scrollFrame } from '../ui/scroll_frame.js';

/** How much further in a level is, and how much of a row its name should get at least. */
const INDENT = 14;
const NAME = 84;

export class LayersPanel {
  constructor(studio) {
    this.studio = studio;
    this.closed = new Set();
    this.query = '';
    this.rows = [];
    this.search = h('input.wr-input', { type: 'text', placeholder: 'Find an object', 'aria-label': 'Find an object', spellcheck: 'false' });
    this.list = h('div.wr-tree-rows', { role: 'tree', 'aria-label': 'Objects' });
    this.scroller = scrollFrame(h('div.wr-tree', { tabindex: '0', 'aria-label': 'Objects' }, this.list));
    this.empty = h('div.wr-empty', null, icon('layers', 24), h('span', null, 'Nothing here yet'));
    this.page = h('button.wr-row.wr-page-row', { onclick: () => studio.openPage() }, icon('site', 16), h('span.wr-row-label'));
    this.el = h('div.wr-panel-body', null, h('div.wr-search.wr-panel-search', null, icon('search', 16), this.search), this.page, this.scroller, this.empty,
      h('div.wr-panel-foot', null, h('button.wr-btn', { onclick: () => studio.openAdd() }, icon('plus'), 'Add')));
    this.render = perFrame(() => this._render());
    this._drawn = perFrame(() => this._drawRows());

    this.search.addEventListener('input', () => {
      this.query = this.search.value.trim().toLowerCase();
      this.render();
    });
    this.scroller.addEventListener('scroll', this._drawn, { passive: true });
    this.scroller.addEventListener('keydown', (e) => this._key(e));
    this.list.addEventListener('pointerdown', (e) => this._press(e));
    this.list.addEventListener('dblclick', (e) => {
      // The first press drew the rows again, so the event is about the list and not about a row
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const row = target && this._rowAt({ target });
      if (!row || target.closest('button') || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!studio.openLayer(row.key, true)) this.rename(row.key);
    });
    this.list.addEventListener('pointerover', (e) => studio.stage.point(this._rowAt(e)?.key ?? null));
    this.list.addEventListener('pointerleave', () => studio.stage.point(null));
    contextMenu(this.el, (e) => {
      const row = this._rowAt(e);
      if (!row) {
        studio.selection.clear();
        return studio.elementMenu();
      }
      if (!studio.selection.has(row.key)) studio.selection.set([row.key]);
      return studio.elementMenu({ rename: () => this.rename(row.key) });
    });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(this._drawn).observe(this.scroller);
  }

  get rowHeight() {
    return isTouch() ? 44 : 30;
  }

  /** @private Pixels for every level. Deeply nested elements move closer together, so that their names stay readable. */
  get indent() {
    const deepest = this.rows.reduce((most, row) => Math.max(most, row.depth), 1);
    const around = isTouch() ? 116 : 76;
    return Math.max(2, Math.min(INDENT, (this.list.clientWidth - around - NAME) / deepest));
  }

  /** Opens everything around an element and scrolls to it. */
  reveal(key) {
    const { index } = this.studio.store;
    if (key === null || !index.has(key)) return;
    for (const parent of index.ancestors(key)) this.closed.delete(parent);
    this._render();
    const i = this.rows.findIndex((row) => row.key === key);
    if (i < 0) return;
    const top = i * this.rowHeight;
    const { scrollTop, clientHeight } = this.scroller;
    if (top < scrollTop || top + this.rowHeight > scrollTop + clientHeight) this.scroller.scrollTop = Math.max(0, top - clientHeight / 2);
    this._drawn();
  }

  /** Large documents start with only the first levels open. */
  collapseForSize() {
    this.closed.clear();
    const { index } = this.studio.store;
    if (index.places.size < 120) return;
    for (const [key, place] of index.places) if (place.depth >= 1 && Array.isArray(place.node.children) && place.node.children.length) this.closed.add(key);
  }

  /** @private */
  _render() {
    if (!this.el.isConnected) return;
    const { index } = this.studio.store;
    this.rows = [];
    const visit = (nodes) => {
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const key = keyOf(node);
        const depth = index.places.get(key)?.depth ?? 0;
        const inner = Array.isArray(node.children) ? node.children.filter(isElement) : [];
        const modifiers = modifiersOf(node);
        if (this.query) {
          if (!isModifier(node) && `${nameOf(node)} ${classOf(node).name} ${node.globalid ?? ''} ${node.text ?? ''}`.toLowerCase().includes(this.query)) this.rows.push({ key, node, depth: 0, modifiers });
          visit(inner);
          continue;
        }
        const open = !this.closed.has(key);
        this.rows.push({ key, node, depth, opens: inner.length > 0, open, modifiers });
        if (open) visit(inner);
      }
    };
    visit(index.childrenOf(null).filter(isElement));
    const any = this.studio.store.index.places.size > 0;
    this.empty.hidden = any;
    this.scroller.hidden = !any;
    this.list.style.height = `${this.rows.length * this.rowHeight}px`;
    this._drawRows();
  }

  /** @private */
  _drawRows() {
    // While a name is typed the rows have to stay
    if (this._naming?.isConnected) return;
    const { selection, store } = this.studio;
    const isPage = this.studio.mode === 'page' && !selection.size;
    this.page.lastElementChild.textContent = isSite(store.doc) ? 'Page' : 'Snippet';
    this.page.classList.toggle('is-selected', isPage);
    this.page.setAttribute('aria-pressed', String(isPage));
    const height = this.rowHeight;
    const { indent } = this;
    const from = Math.max(0, Math.floor(this.scroller.scrollTop / height) - 6);
    const to = Math.min(this.rows.length, from + Math.ceil(this.scroller.clientHeight / height) + 12);
    const selected = new Set(selection.keys);
    // A selected modifier belongs to the row of its element
    for (const key of selection.keys) if (isModifier(store.index.node(key))) selected.add(store.index.places.get(key).parent);
    this.list.textContent = '';
    for (let i = from; i < to; i++) {
      const { key, node, depth, opens, open, modifiers } = this.rows[i];
      const hidden = node.visible === 'false';
      const off = isScript(node) && node.enabled === 'false';
      const eye = isScript(node) ? (off ? 'Turn on' : 'Turn off') : hidden ? 'Show' : 'Hide';
      const layout = modifiers.find((child) => MODIFIERS[child.class]?.layout);
      const row = h('div.wr-row.wr-tree-row', {
        role: 'treeitem', 'aria-selected': String(selected.has(key)), 'aria-expanded': opens ? String(open) : null,
        class: `${selected.has(key) ? 'is-selected' : ''} ${hidden || off ? 'is-off' : ''}`, data: { key },
        style: { top: `${i * height}px`, paddingLeft: `${6 + Math.round(depth * indent)}px` }
      },
      h('button.wr-tree-arrow', { 'aria-label': open ? 'Close' : 'Open', class: `${opens ? '' : 'is-none'} ${open ? 'is-open' : ''}`, tabindex: '-1' }, icon('chevron-right', 14)),
      icon(classOf(node).icon, 16),
      h('span.wr-row-label', null, nameOf(node)),
      layout && h('span.wr-row-mark', { 'data-tip': MODIFIERS[layout.class].name }, icon(layout.class === 'UIGridLayout' ? 'grid' : layout.direction === 'Horizontal' ? 'row' : 'column', 14)),
      node.class !== 'Folder' && h('button.wr-tree-eye', { 'aria-label': eye, 'data-tip': eye, tabindex: '-1' }, icon(hidden || off ? 'eye-off' : 'eye', 16)));
      this.list.append(row);
    }
    if (this._renaming !== undefined) this._showRename();
  }

  /** @private */
  _rowAt(e) {
    const el = e.target.closest?.('.wr-tree-row');
    return el ? this.rows.find((row) => row.key === Number(el.dataset.key)) : null;
  }

  /** @private */
  _press(e) {
    if (e.button !== 0) return;
    const row = this._rowAt(e);
    if (!row || e.target.closest('input')) return;
    const { selection, edit } = this.studio;
    if (e.target.closest('.wr-tree-arrow') && row.opens) {
      this.toggle(row.key, e.altKey);
      e.preventDefault();
      return;
    }
    if (e.target.closest('.wr-tree-eye')) {
      const eye = e.target.closest('.wr-tree-eye');
      eye.addEventListener('click', () => (isScript(row.node) ? this.studio.toggleScript(row.key) : edit.toggleVisible([row.key])), { once: true });
      return;
    }
    const pick = () => {
      if (e.shiftKey && selection.last !== null) {
        const from = this.rows.findIndex((other) => other.key === selection.last);
        const to = this.rows.indexOf(row);
        if (from >= 0) selection.set([...this.rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((other) => other.key).filter((key) => key !== selection.last), selection.last], 'layers');
      } else if (e.ctrlKey || e.metaKey) selection.toggle(row.key, 'layers');
      else selection.set([row.key], 'layers');
    };
    // A plain press is for working on it, the others put a selection together
    const open = () => { if (!e.shiftKey && !e.ctrlKey && !e.metaKey) this.studio.openLayer(row.key); };
    if (e.pointerType === 'touch') {
      track(e, { threshold: 8, end: (event, moved, cancelled) => {
        // A finger that rested has the menu of the row
        if (moved || cancelled || menuOpen()) return;
        pick();
        open();
      } });
      return;
    }
    const was = selection.has(row.key);
    if (!was) pick();
    this._drag(e, () => {
      if (was) pick();
      open();
    });
  }

  /**
   * @private Dragging rows moves elements in the tree.
   * @param {Function} tap - When it wasn't a drag
   */
  _drag(e, tap) {
    const { store, edit, stage } = this.studio;
    let target = null;
    let line = null;
    let scroll = 0;
    track(e, {
      threshold: 5,
      move: (event) => {
        const rect = this.scroller.getBoundingClientRect();
        const y = event.clientY - rect.top + this.scroller.scrollTop;
        scroll = event.clientY < rect.top + 24 ? -8 : event.clientY > rect.bottom - 24 ? 8 : 0;
        if (scroll) this.scroller.scrollTop += scroll;
        const at = Math.max(0, Math.min(this.rows.length - 1, Math.floor(y / this.rowHeight)));
        const over = this.rows[at];
        const part = (y - at * this.rowHeight) / this.rowHeight;
        const moving = edit.targets;
        const place = store.index.places.get(over.key);
        const inside = holdsChildren(over.node) && part > 0.25 && part < 0.75;
        target = inside ? { parent: over.key, position: null }
          : part >= 0.5 && over.opens && over.open ? { parent: over.key, position: 0 }
            : { parent: place.parent, position: place.index + (part >= 0.5 ? 1 : 0) };
        const wrong = moving.some((key) => key === target.parent || (target.parent !== null && store.index.contains(key, target.parent)));
        if (wrong || this.query) target = null;
        line?.remove();
        line = target && h('div', { class: inside ? 'wr-tree-into' : 'wr-tree-line', style: inside
          ? { top: `${at * this.rowHeight}px`, height: `${this.rowHeight}px` }
          : { top: `${(at + (part >= 0.5 ? 1 : 0)) * this.rowHeight - 1}px`, left: `${20 + (target.parent === over.key ? over.depth + 1 : over.depth) * this.indent}px` } });
        if (line) this.list.append(line);
      },
      end: (event, moved, cancelled) => {
        line?.remove();
        if (!moved) {
          if (!cancelled) tap();
          return;
        }
        if (!target || cancelled) return;
        this._move(edit.targets, target);
        stage.refresh();
      }
    });
  }

  /** @private */
  _move(keys, { parent, position }) {
    const { store, edit, stage } = this.studio;
    const layout = layoutOf(store.index, parent);
    const coming = keys.filter((key) => store.index.places.get(key)?.parent !== parent);
    const numbers = new Map();
    if (!layout) {
      for (const key of store.index.withPlace(coming)) {
        const box = stage.boxOf(key);
        if (box) numbers.set(key, stage.numbersIn(parent, key, box));
      }
    }
    if (parent !== null) this.closed.delete(parent);
    edit.moveInTree(keys, parent, position, numbers);
  }

  toggle(key, all = false) {
    const { index } = this.studio.store;
    const close = !this.closed.has(key);
    const targets = all ? [key, ...[...index.places.keys()].filter((other) => index.contains(key, other))] : [key];
    for (const target of targets) {
      if (close) this.closed.add(target);
      else this.closed.delete(target);
    }
    this._render();
  }

  /** @private */
  _key(e) {
    const { selection, store } = this.studio;
    if (e.target !== this.scroller || e.ctrlKey || e.metaKey) return;
    const i = this.rows.findIndex((row) => row.key === selection.last);
    const row = this.rows[i];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = this.rows[Math.max(0, Math.min(this.rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) selection.set(e.shiftKey ? [...selection.keys, next.key] : [next.key]);
    } else if (e.key === 'ArrowRight' && row?.opens) {
      if (!row.open) this.toggle(row.key);
      else selection.set([this.rows[i + 1].key]);
    } else if (e.key === 'ArrowLeft' && row) {
      if (row.opens && row.open) this.toggle(row.key);
      else if (store.index.places.get(row.key).parent) selection.set([store.index.places.get(row.key).parent]);
    } else if ((e.key === 'Enter' || e.key === 'F2') && row) this.rename(row.key);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  rename(key) {
    this._renaming = key;
    this.reveal(key);
    this._showRename();
  }

  /** @private */
  _showRename() {
    const row = this.list.querySelector(`[data-key="${this._renaming}"]`);
    const label = row?.querySelector('.wr-row-label');
    if (!label) return;
    const key = this._renaming;
    this._renaming = undefined;
    const node = this.studio.store.index.node(key);
    const input = h('input.wr-input', { type: 'text', value: node.alias ?? '', placeholder: nameOf(node), spellcheck: 'false', 'aria-label': 'Name' });
    let done = false;
    const close = (keep) => {
      if (done) return;
      done = true;
      this._naming = null;
      if (keep && input.value.trim() !== (node.alias ?? '')) this.studio.edit.rename(key, input.value);
      this._render();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') close(true);
      if (e.key === 'Escape') close(false);
    });
    input.addEventListener('blur', () => close(true));
    input._take = () => close(true);
    label.replaceWith(input);
    this._naming = input;
    input.focus();
    input.select();
  }
}
