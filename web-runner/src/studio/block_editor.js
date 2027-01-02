/**
 * Scripts as blocks: a free canvas with a stack for every event. Blocks are dragged from the
 * palette, between stacks and inside of each other.
 */

import { cloneJson, editNodes, keyOf, newId, patched, replaceNode } from '../model/document.js';
import {
  actionsOf, closed, copyBlocks, eventsOf, familyOf, insertAt, limitOf, listOf, makeBlocks, MAX_ARGUMENTS, neighborOf, placedTree, findNode, rangeOf, readBlocks, removeRange,
  replaceBlock, takesElse, toggleElse, turnBlock, unwrapBlock, wrapRange
} from '../scripting/block_edit.js';
import { ACTION_BY_ID, countBlocks, ELSE_ID, EVENT_BY_ID, FUNCTION_ID, isCondition, labelOf, makeAction, makeEvent, mapSlots, slotsOf } from '../scripting/blocks.js';
import { paramsOf } from '../scripting/code_printer.js';
import { functionNames } from '../scripting/code_sync.js';
import { bareName, freeNumber, removeParam, renameFunction, renameParam } from '../scripting/variables.js';
import { copyText, h, icon, isTouch, perFrame, track, isPhone } from '../ui/dom.js';
import { toast } from '../ui/dialog.js';
import { closeMenus, contextMenu, openMenu } from '../ui/menu.js';
import { eventEl, nodeEl, slotEl } from './block_view.js';
import { SlotEditor } from './block_slots.js';

const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2];
const MARGIN = 28;
/** So much of the blocks stays in the view */
const IN_SIGHT = 72;
/** How near to the edge the view starts to move while something is dragged, after how long (ms), and how fast (px/s) */
const EDGE = 24;
const EDGE_WAIT = 350;
const EDGE_SPEED = 420;
const GAP = 24;
const WIDTH = 350;
/** How far (in stage pixels) a block may be from a place to snap to it. */
const REACH = { x: 90, y: 34 };

const countOf = (n, what) => `${n} ${n === 1 ? what : `${what}s`}`;
/** The part of a block with its own words, without what is inside of it. */
const headOf = (el) => (el?.classList.contains('is-c') ? el.firstElementChild : el);

export class BlockEditor {
  constructor(studio) {
    this.studio = studio;
    this.key = null;
    /** key of the event -> { event, el, x, y, width, height } */
    this.stacks = new Map();
    this.views = new Map();
    this.selected = null;
    /** Where blocks have just gone away, see _leaveGap() */
    this._gap = null;
    this.folded = new Set();
    this.slots = new SlotEditor(studio, this);
    this._where = new WeakMap();
    this._marks = new Map();
    this._flashes = new Map();
    /** Fingers on the blocks: id of the pointer -> { x, y } */
    this._touches = new Map();
    /** Where the fingers were last, while more than one moves the view */
    this._pinching = null;
    this._build();
  }

  /** @private */
  _build() {
    const { studio } = this;
    this.space = h('div.wr-blocks-space');
    this.viewport = h('div.wr-blocks', { tabindex: '0', role: 'application', 'aria-label': 'Blocks' }, this.space);
    this.zoomLabel = h('button.wr-zoom-value', { 'data-tip': 'Zoom', 'data-tip-side': 'top', onclick: () => openMenu(this.zoomLabel, [
      { label: 'Show everything', icon: 'fit', keys: '0', action: () => this.showAll() },
      { label: 'Normal size', icon: 'reset', keys: 'N', action: () => this.showNormal() }, 'line',
      ...[0.5, 0.8, 1, 1.5, 2].map((zoom) => ({ label: `${zoom * 100}%`, checked: this.view.scale === zoom, action: () => this.zoomTo(zoom) }))
    ], { align: 'end', title: 'Zoom' }) });
    const button = (name, tip, keys, onclick) => h('button.wr-icon-btn', { 'data-tip': tip, 'data-keys': keys, 'data-tip-side': 'top', 'aria-label': tip, onclick }, icon(name));
    this.bar = h('div.wr-stage-bar', null, button('minus', 'Zoom out', '-', () => this.step(-1)), this.zoomLabel, button('plus', 'Zoom in', 'Plus', () => this.step(1)),
      button('fit', 'Show everything', '0', () => this.showAll()), button('reset', 'Normal size', 'N', () => this.showNormal()));
    this.empty = h('div.wr-blocks-empty', { hidden: true });
    this.tidy = button('grid', 'Tidy up', null, () => this.tidyUp());
    this.tidy.dataset.tipSide = 'bottom';
    this.el = h('div.wr-editor-pane', null, h('header.wr-editor-head', null, studio.scriptHead('blocks', h('span.wr-editor-status')), this.tidy), this.viewport, this.empty, this.bar);

    this.viewport.addEventListener('pointerdown', (e) => this._finger(e), true);
    this.viewport.addEventListener('pointerdown', (e) => this._down(e));
    this.viewport.addEventListener('dblclick', (e) => { if (!this._hit(document.elementFromPoint(e.clientX, e.clientY) ?? e.target)) this.studio.openPanel('insert'); });
    this.viewport.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    this.viewport.addEventListener('pointerover', (e) => this._over(e));
    this.viewport.addEventListener('pointerleave', () => studio.stage.point(null));
    // The browser scrolls to a focused field by itself; the view moves instead
    this.viewport.addEventListener('scroll', () => this.viewport.scrollTo(0, 0));
    // A page that runs gets the keys it listens for, but not the ones for a selected block
    this.viewport.addEventListener('keydown', (e) => {
      if (!this.selected || e.key.length === 1 || e.ctrlKey || e.metaKey || !this.onKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
    });
    contextMenu(this.viewport, (e) => this._menu(e), 'Block');
    addEventListener('pointermove', (e) => {
      if (!this._touches.has(e.pointerId)) return;
      this._touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pinching) this._pinch();
    }, true);
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => {
      if (this._touches.delete(e.pointerId) && this._pinching) this._pinching = this._spread();
    }, true);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => {
      if (this._waiting) this._firstLook();
      else if (this.key !== null && this.stacks.size) this._keepLook();
    }).observe(this.viewport);
  }

  /* ============================================================
   * THE SCRIPT
   * ============================================================ */

  get script() {
    return this.key === null ? null : this.studio.store.index.node(this.key);
  }

  get view() {
    if (!this.views.has(this.key)) this.views.set(this.key, { x: 0, y: 0, scale: 1, fresh: true });
    return this.views.get(this.key);
  }

  get context() {
    return { index: this.studio.store.index, folded: this.folded, keyOf };
  }

  /** Draws what changed. */
  refresh() {
    const { store, scriptKey } = this.studio;
    const script = scriptKey === null ? null : store.index.node(scriptKey);
    // Names of elements are part of the blocks
    if (this._names?.index !== store.index) {
      let text = '';
      for (const [id, node] of store.index.byId) text += `${id}\n${node.alias ?? ''}\n${node.class}\n`;
      this._names = { index: store.index, text };
    }
    const all = scriptKey !== this.key || this._names.text !== this._drawnNames;
    if (!all && script === this._script) return;
    this.slots.close();
    // A value that was still being typed has changed the script, and that has drawn it already
    if (scriptKey !== null && store.index.node(scriptKey) !== script) {
      this.refresh();
      return;
    }
    // A menu is for the blocks as they were
    if (!this.slots.colors) closeMenus();
    const kept = scriptKey === this.key ? this._selectedKeys() : null;
    const gap = scriptKey === this.key ? this._openGap() : null;
    this.selected = null;
    if (scriptKey !== this.key) {
      for (const { el } of this.stacks.values()) el.remove();
      this.stacks.clear();
    }
    this.key = scriptKey;
    this._script = script;
    this._drawnNames = this._names.text;
    const events = eventsOf(script);
    const keys = new Set(events.map(keyOf));
    for (const [key, stack] of this.stacks) {
      if (keys.has(key)) continue;
      stack.el.remove();
      this.stacks.delete(key);
    }
    for (const event of events) {
      const key = keyOf(event);
      const stack = this.stacks.get(key);
      if (stack && !all && stack.event === event) continue;
      this._drawStack(key, event);
    }
    this._showEmpty(script, events);
    this._arrange();
    // Blocks that are back with Undo or Redo are selected again
    this.selected = (gap && this._placeOf(gap)) ?? (kept && this._placeOf(kept));
    this._gap = null;
    if (!this.selected && (kept?.blocks || gap)) this._leaveGap(kept?.blocks ? kept : gap);
    this._drawSelection();
    this._drawMarks();
    if (this.view.fresh) this._firstLook();
    else this._applyView();
  }

  /** @private */
  _drawStack(key, event) {
    const el = eventEl(event, this.context);
    el.dataset.key = key;
    const old = this.stacks.get(key);
    if (old) old.el.replaceWith(el);
    else this.space.append(el);
    this.stacks.set(key, { ...old, event, el });
    this._where.set(event, { event: key, index: null });
    actionsOf(event).forEach((action, index) => this._where.set(action, { event: key, index }));
  }

  /** @private */
  _showEmpty(script, events) {
    const { studio } = this;
    this.empty.hidden = events.length > 0;
    this.bar.hidden = events.length === 0;
    this.tidy.hidden = events.length < 2;
    if (events.length) return;
    this.empty.replaceChildren(...(script ? [
      h('span', null, 'Every script starts with an event. Drag one here, or begin with'),
      h('div', null,
        h('button.wr-btn', { onclick: () => this.add('0', true) }, icon('event'), 'When website loaded'),
        h('button.wr-btn', { onclick: () => this.add('1', true) }, icon('button'), 'When a button is pressed'))
    ] : [h('span', null, 'Scripts make a page react to clicks, keys and time'), h('button.wr-btn.is-main', { onclick: () => studio.newScript() }, icon('plus'), 'New script')]));
  }

  /**
   * @private
   * Puts the stacks where the script has them. Blocks have another size here than in the
   * game, so a stack that would lie on another one moves below it.
   */
  _arrange() {
    const events = [...this.stacks];
    let next = 0;
    const right = Math.max(0, ...events.map(([, { event }]) => Number(event.x) || 0));
    const wanted = events.map(([key, stack]) => {
      const { event, el } = stack;
      const width = Math.max(200, Number(event.width) || WIDTH);
      el.style.setProperty('--stack', `${width}px`);
      const placed = event.x !== undefined && event.y !== undefined && Number.isFinite(Number(event.x)) && Number.isFinite(Number(event.y));
      return { key, stack, x: placed ? Number(event.x) : right + WIDTH + GAP + next++ * (WIDTH + GAP), y: placed ? Number(event.y) : 5000, width };
    });
    for (const item of wanted) {
      item.height = item.stack.el.offsetHeight;
      item.wide = item.stack.el.offsetWidth;
    }
    wanted.sort((a, b) => Number(b.key === this._moved) - Number(a.key === this._moved) || a.y - b.y || a.x - b.x);
    const done = [];
    for (const item of wanted) {
      for (let tries = 0; tries < 200; tries++) {
        const hit = done.find((other) => item.x < other.x + other.wide && other.x < item.x + item.wide && item.y < other.y + other.height + 12 && other.y < item.y + item.height + 12);
        if (!hit) break;
        item.y = hit.y + hit.height + GAP;
      }
      done.push(item);
      Object.assign(item.stack, { x: item.x, y: item.y, width: item.wide, height: item.height });
      item.stack.el.style.left = `${item.x}px`;
      item.stack.el.style.top = `${item.y}px`;
    }
  }

  /** @private Box around all stacks. */
  _bounds() {
    const list = [...this.stacks.values()];
    if (!list.length) return null;
    const x = Math.min(...list.map((stack) => stack.x));
    const y = Math.min(...list.map((stack) => stack.y));
    return { x, y, width: Math.max(...list.map((stack) => stack.x + stack.width)) - x, height: Math.max(...list.map((stack) => stack.y + stack.height)) - y };
  }

  /* ============================================================
   * VIEW
   * ============================================================ */

  /** @private Starts at the first stacks, or shows all of them when they fit. */
  _firstLook() {
    const box = this._bounds();
    const { clientWidth: width, clientHeight: height } = this.viewport;
    this._waiting = !width;
    if (!box || !width) return;
    const fits = Math.min((width - 2 * MARGIN) / box.width, (height - 2 * MARGIN) / box.height);
    const scale = fits >= 0.8 ? Math.min(1, fits) : isTouch() ? 0.9 : 1;
    const first = [...this.stacks.values()].sort((a, b) => a.y + a.x / 4 - b.y - b.x / 4)[0];
    this.views.set(this.key, fits >= 0.8 ? { x: MARGIN - box.x * scale, y: MARGIN - box.y * scale, scale } : { x: MARGIN - first.x * scale, y: MARGIN - first.y * scale, scale });
    this._applyView();
    this._looksLike('_firstLook');
  }

  /** @private Until somebody moves the view, it goes on showing the same when the window changes. */
  _looksLike(look) {
    const { x, y, scale } = this.view;
    this.view.look = { name: look, x, y, scale };
  }

  /** @private */
  _keepLook() {
    const { look, x, y, scale } = this.view;
    if (this._carrying || !this.viewport.clientWidth) return;
    if (look && look.x === x && look.y === y && look.scale === scale) this[look.name]();
    else this._applyView();
  }

  /** @private */
  _applyView() {
    this._keepInSight();
    const { x, y, scale } = this.view;
    this.space.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) scale(${scale})`;
    this.viewport.style.setProperty('--dots', `${24 * scale}px`);
    this.viewport.style.backgroundPosition = `${x}px ${y}px`;
    this.zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  }

  /** @private The view ends where only a part of the blocks can be seen, so they never get lost. */
  _keepInSight() {
    const box = this._bounds();
    const { clientWidth: width, clientHeight: height } = this.viewport;
    if (!box || !width || !Number.isFinite(box.x + box.y + box.width + box.height)) return;
    const { view } = this;
    const { scale } = view;
    view.x = Math.max(IN_SIGHT - (box.x + box.width) * scale, Math.min(width - IN_SIGHT - box.x * scale, view.x));
    view.y = Math.max(IN_SIGHT - (box.y + box.height) * scale, Math.min(height - IN_SIGHT - box.y * scale, view.y));
  }

  zoomTo(scale, at = null) {
    const view = this.view;
    const rect = this.viewport.getBoundingClientRect();
    const point = at ? { x: at.x - rect.left, y: at.y - rect.top } : { x: rect.width / 2, y: rect.height / 2 };
    const next = Math.max(0.15, Math.min(2.5, scale));
    view.x = point.x - (point.x - view.x) / view.scale * next;
    view.y = point.y - (point.y - view.y) / view.scale * next;
    view.scale = next;
    this._applyView();
  }

  step(direction) {
    const { scale } = this.view;
    const next = direction > 0 ? ZOOMS.find((zoom) => zoom > scale + 0.01) : [...ZOOMS].reverse().find((zoom) => zoom < scale - 0.01);
    if (next) this.zoomTo(next);
  }

  showAll() {
    const box = this._bounds();
    if (!box) return;
    const { clientWidth: width, clientHeight: height } = this.viewport;
    const scale = Math.max(0.15, Math.min(1, (width - 2 * MARGIN) / box.width, (height - 2 * MARGIN) / box.height));
    Object.assign(this.view, { scale, x: (width - box.width * scale) / 2 - box.x * scale, y: MARGIN - box.y * scale });
    this._applyView();
    this._looksLike('showAll');
  }

  /** Back to 100 %, at the block that is selected or at the first ones. */
  showNormal() {
    const [first] = [...this.stacks.values()].sort((a, b) => a.y + a.x / 4 - b.y - b.x / 4);
    if (!first) return;
    Object.assign(this.view, { scale: 1, x: MARGIN - first.x, y: MARGIN - first.y });
    this._applyView();
    const chosen = this.selected && this.elementOf({ event: this.selected.event, index: this.selected.from });
    if (chosen) this.show(chosen);
    else this._looksLike('showNormal');
  }

  /** Moves the view so that an element of a block can be seen. */
  show(el) {
    const rect = el.getBoundingClientRect();
    const frame = this.viewport.getBoundingClientRect();
    const view = this.view;
    let dx = 0;
    let dy = 0;
    if (rect.left < frame.left + 12) dx = frame.left + MARGIN - rect.left;
    else if (rect.right > frame.right - 12) dx = Math.max(frame.left + MARGIN - rect.left, frame.right - MARGIN - rect.right);
    if (rect.top < frame.top + 12) dy = frame.top + MARGIN - rect.top;
    else if (rect.bottom > frame.bottom - 56) dy = Math.max(frame.top + MARGIN - rect.top, frame.bottom - 90 - rect.bottom);
    if (!dx && !dy) return;
    view.x += dx;
    view.y += dy;
    this._applyView();
  }

  /** @private */
  _wheel(e) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      this.zoomTo(this.view.scale * Math.exp(-e.deltaY / (Math.abs(e.deltaY) > 40 ? 500 : 120)), { x: e.clientX, y: e.clientY });
      return;
    }
    const factor = e.deltaMode === 1 ? 24 : 1;
    this.view.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * factor;
    this.view.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * factor;
    this._applyView();
  }

  /** @private */
  _pan(e, tap) {
    const { x, y } = this.view;
    this._track(e, {
      threshold: 3,
      move: (event, dx, dy) => {
        this.view.x = x + dx;
        this.view.y = y + dy;
        this._applyView();
      },
      end: (event, moved, cancelled) => {
        this.viewport.classList.remove('is-panning');
        if (!moved && !cancelled) tap?.();
      }
    });
    this.viewport.classList.add('is-panning');
  }

  /** @private Middle of the first two fingers and how far they are apart. One finger only has a place. */
  _spread() {
    const [a, b = a] = [...this._touches.values()];
    return a ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) } : null;
  }

  /** @private Two fingers move the view and zoom. The one that stays on goes on moving it. */
  _pinch() {
    const last = this._pinching;
    const now = this._spread();
    this.view.x += now.x - last.x;
    this.view.y += now.y - last.y;
    this.zoomTo(this.view.scale * now.distance / last.distance, now);
    this._pinching = now;
  }

  /** @private Follows a finger or the mouse. There is only one at a time, and it can be stopped. */
  _track(e, handlers) {
    this._cancel?.();
    this._cancel = track(e, handlers);
  }

  /* ============================================================
   * FINDING BLOCKS
   * ============================================================ */

  /** @private What is under the pointer: { event, index, slot, t, p, act }. */
  _hit(target) {
    const stackEl = target.closest?.('.wr-stack');
    if (!stackEl || !this.space.contains(stackEl)) return null;
    const hat = target.closest('.wr-hat');
    const blockEl = hat ? null : target.closest('[data-i]');
    if (!hat && !blockEl) return null;
    const slotEl = target.closest('.wr-slot, .wr-slot-less, .wr-tuple');
    const number = (value) => (value === undefined ? undefined : Number(value));
    return {
      event: Number(stackEl.dataset.key), index: hat ? null : Number(blockEl.dataset.i),
      slot: number(slotEl?.dataset.s), t: number(slotEl?.dataset.t), p: number(slotEl?.dataset.p), isSlot: Boolean(target.closest('.wr-slot')),
      act: target.closest('[data-act]')?.dataset.act
    };
  }

  eventOf(key) {
    return eventsOf(this.script).find((event) => keyOf(event) === key) ?? null;
  }

  /**
   * The event and block of a place. With the `key` of the block it is also found when other
   * edits have moved it, and when it is gone there is none.
   */
  at({ event: eventKey, index, key }) {
    const is = (block) => keyOf(block) === key;
    const event = key === undefined || index === null ? this.eventOf(eventKey) : eventsOf(this.script).find((one) => actionsOf(one).some(is));
    if (!event) return null;
    const at = key === undefined || index === null ? index : actionsOf(event).findIndex(is);
    const block = at === null ? event : actionsOf(event)[at];
    return block ? { event, block, index: at } : null;
  }

  /** The DOM element of a slot, or of the whole block. */
  elementOf({ event, index, slot, t, p }) {
    const stack = this.stacks.get(event);
    const block = index === null ? stack?.el.querySelector('.wr-hat') : stack?.el.querySelector(`[data-i="${index}"]`);
    if (p !== undefined) return block?.querySelector(`[data-p="${p}"]`);
    if (slot === undefined) return block;
    return headOf(block)?.querySelector(`.wr-slot[data-s="${slot}"]${t === undefined ? '' : `[data-t="${t}"]`}`);
  }

  /** @private */
  _over(e) {
    if (this._carrying) return;
    const slot = e.target.closest?.('.wr-slot.is-object');
    const hit = slot && this._hit(slot);
    const place = hit && this.at(hit);
    const node = place && this.studio.store.index.byId.get(String(slotsOf(place.block)[hit.slot]?.value));
    this.studio.stage.point(node ? keyOf(node) : null);
  }

  /** Goes to an event or a block. */
  reveal(block) {
    const place = this._where.get(block);
    if (!place || !this.stacks.has(place.event)) return;
    if (this.folded.delete(place.event)) this._redraw(place.event);
    this.select(place.index === null ? { event: place.event, from: null } : { event: place.event, from: place.index });
    const el = this.elementOf(place);
    if (el) requestAnimationFrame(() => this.show(headOf(el)));
  }

  /** @private */
  _redraw(key) {
    this._drawStack(key, this.eventOf(key));
    this._arrange();
    this._drawSelection();
    this._drawMarks();
  }

  /** Shows which block is running. */
  flash(block) {
    const place = this._where.get(block);
    if (!place) return;
    this._flashes.set(`${place.event}:${place.index}`, place);
    this._flashNow ??= perFrame(() => {
      for (const at of this._flashes.values()) {
        const head = headOf(this.elementOf(at));
        if (!head?.animate || performance.now() - (head._flashed ?? 0) < 150) continue;
        head._flashed = performance.now();
        head.animate([{ filter: 'brightness(1.75)' }, { filter: 'brightness(1)' }], { duration: 480, easing: 'ease-out' });
      }
      this._flashes.clear();
    });
    this._flashNow();
  }

  /** @param {Map<object, string>} marks - Block -> what is wrong with it */
  setMarks(marks) {
    this._problems = marks;
    this._drawMarks();
  }

  /**
   * A block that failed while the page was running.
   * @param {number} key - keyOf() the block
   */
  markError(key, message) {
    if (this._marks.get(key) === message) return;
    this._marks.set(key, message);
    this._drawMarks();
  }

  clearErrors() {
    if (!this._marks.size) return;
    this._marks.clear();
    this._drawMarks();
  }

  /** @private */
  _drawMarks() {
    for (const old of this.space.querySelectorAll('.wr-block-mark')) old.remove();
    const add = (block, message) => {
      const place = this._where.get(block);
      const head = place && headOf(this.elementOf(place));
      if (head && !head.querySelector(':scope > .wr-block-mark')) head.append(h('span.wr-block-mark', { 'data-tip': message, 'data-tip-side': 'top' }, icon('problems', 14)));
    };
    for (const [block, message] of this._problems ?? []) add(block, message);
    if (!this._marks.size) return;
    for (const { event } of this.stacks.values()) {
      for (const block of [event, ...actionsOf(event)]) if (this._marks.has(keyOf(block))) add(block, this._marks.get(keyOf(block)));
    }
  }

  /* ============================================================
   * SELECTION
   * ============================================================ */

  /** @param {{ event: number, from: number|null, to?: number }|null} selected - `from: null` is the whole event */
  select(selected) {
    this._gap = null;
    if (selected && selected.from !== null && selected.to === undefined) {
      const range = rangeOf(actionsOf(this.eventOf(selected.event)), selected.from, { single: true });
      this.selected = range && { event: selected.event, from: range[0], to: range[1] };
    } else this.selected = selected;
    this._drawSelection();
  }

  /**
   * @private What is selected, as keys. A selection has places in a list, and any change of the
   * script moves them, also one from the code or from Undo.
   */
  _selectedKeys(selected = this.selected) {
    if (!selected) return null;
    const { event, from, to } = selected;
    if (from === null) return { event, from };
    const list = listOf(placedTree(actionsOf(this.stacks.get(event)?.event)), from);
    return list && { event, from, blocks: new Set(list.nodes.filter(({ index }) => index >= from && index < to).map(({ action }) => keyOf(action))) };
  }

  /** @private Where the blocks with these keys are now: the first one and what still follows it. */
  _placeOf({ event: eventKey, blocks }) {
    if (!blocks) return this.eventOf(eventKey) && { event: eventKey, from: null };
    const has = (action) => blocks.has(keyOf(action));
    for (const [key, { event }] of this.stacks) {
      const from = actionsOf(event).findIndex(has);
      if (from < 0) continue;
      const { nodes, at } = listOf(placedTree(actionsOf(event)), from);
      let last = at;
      while (nodes[last + 1] && has(nodes[last + 1].action)) last++;
      return { event: key, from, to: nodes[last].last };
    }
    return null;
  }

  /**
   * @private What is put in after blocks were deleted, or after Undo took new ones away, belongs
   * where they were. What is selected by then is their neighbor, which can be in another part of
   * an If. The gap counts until something else is selected or changed.
   */
  _leaveGap({ event, from, blocks }) {
    if (this.stacks.has(event)) this._gap = { event, from, blocks, script: this._script, selected: this.selected };
  }

  /** @private */
  _openGap() {
    return this._gap?.script === this._script && this._gap?.selected === this.selected ? this._gap : null;
  }

  /** @private A drag selects what it takes. When it is cancelled, this is as before, too. */
  _selectAgain(before) {
    this.selected = before;
    this._drawSelection();
  }

  /** @private */
  _drawSelection() {
    this.slots.lineBack();
    for (const el of this.space.querySelectorAll('.is-selected')) el.classList.remove('is-selected');
    if (!this.selected) return;
    // Of a folded event nothing but the whole of it can be selected
    if (this.selected.from !== null && this.folded.has(this.selected.event)) this.selected = { event: this.selected.event, from: null };
    const { event, from, to } = this.selected;
    const stack = this.stacks.get(event);
    if (!stack) return;
    if (from === null) stack.el.querySelector('.wr-hat').classList.add('is-selected');
    else for (const el of this._elements(stack.el, from, to)) el.classList.add('is-selected');
  }

  /** @private The blocks of one list between two places. */
  _elements(stackEl, from, to) {
    const first = stackEl.querySelector(`[data-i="${from}"]`);
    if (!first) return [];
    return [...first.parentElement.children].filter((el) => el.dataset.last !== undefined && Number(el.dataset.i) >= from && Number(el.dataset.i) < to);
  }

  focus() {
    this.viewport.focus({ preventScroll: true });
  }

  flush() {
    this.slots.close();
  }

  /* ============================================================
   * CHANGES
   * ============================================================ */

  /** @private Every edit of the blocks. False when nothing changed because the game would refuse it. */
  _commit(events, label, options = {}) {
    const { store } = this.studio;
    const script = this.script;
    if (!script) return false;
    const limit = limitOf(eventsOf(script), events);
    if (limit) {
      toast(limit, { kind: 'problem' });
      return false;
    }
    store.commit(replaceNode(store.doc, store.index, this.key, patched(script, { content: events })), { label, ...options });
    return true;
  }

  /** @private Replaces one event, or takes it out with null. */
  _change(key, next, label, options) {
    return this._commit(eventsOf(this.script).flatMap((event) => (keyOf(event) !== key ? [event] : next ? [next] : [])), label, options);
  }

  /** @private */
  _ids() {
    return this.studio.edit.freshIds();
  }

  /** @private */
  _changeBlock({ event, block, index }, next, label, options) {
    if (next !== block) this._change(keyOf(event), index === null ? next : replaceBlock(event, index, next), label, options);
  }

  /** @param {object} hit - Slot of a block. Behind the last value of a function call, the value is added */
  setSlot(hit, value, options) {
    const place = this.at(hit);
    if (!place) return;
    if (place.index === null && String(place.block.id) === FUNCTION_ID) {
      this._renameFunction(place.event, value.trim());
      return;
    }
    this._changeBlock(place, mapSlots(place.block, (part, i) => {
      if (i !== hit.slot) return part;
      if (hit.t === undefined) return part.value === value ? part : { ...part, value };
      const values = Array.isArray(part.value) ? [...part.value] : [];
      const t = Math.min(hit.t, values.length);
      values[t] = { t: 'string', l: 'any', ...(values[t] && typeof values[t] === 'object' ? values[t] : {}), value };
      return { ...part, value: values };
    }), 'Change a value', options);
  }

  /** @private */
  _removeArgument(hit) {
    const place = this.at(hit);
    if (place) this._changeBlock(place, mapSlots(place.block, (part, i) => (i === hit.slot ? { ...part, value: part.value.filter((_, t) => t !== hit.t) } : part)), 'Remove a value');
  }

  /** @private The calls of a function follow its name, also in other scripts. */
  _renameFunction(event, name) {
    const { contents, calls, lost } = renameFunction(this.studio.store.index.scripts, event, name);
    this._commitScripts(contents, 'Rename a function');
    if (calls) this._tellCalls(calls);
    else if (lost) toast(`${countOf(lost, 'call')} of the function still ${lost === 1 ? 'has' : 'have'} the old name`, { kind: 'problem' });
  }

  /** @private A function and its calls change in one step. `contents` has the new events of every script. */
  _commitScripts(contents, label) {
    if (!contents.size) return;
    const { store } = this.studio;
    const next = new Map([...contents].map(([script, content]) => [keyOf(script), content]));
    store.commit(editNodes(store.doc, [...next.keys()], (script) => patched(script, { content: next.get(keyOf(script)) })), { label });
  }

  /** @private */
  _tellCalls(count) {
    toast(`Changed ${countOf(count, 'call')} of the function too`);
  }

  /** Picks the function a block runs. One that doesn't exist yet is made. */
  setFunction(hit, name, params) {
    const place = this.at(hit);
    if (!place) return;
    const block = mapSlots(place.block, (part, i) => {
      if (i === hit.slot) return { ...part, value: name };
      // A field for every parameter
      if (part.t === 'tuple' && params?.length && !(part.value ?? []).length) return { ...part, value: params.map(() => ({ value: '', t: 'string', l: 'any' })) };
      return part;
    });
    const events = eventsOf(this.script).map((event) => (event === place.event ? replaceBlock(event, place.index, block) : event));
    const isNew = !params && !functionNames(this.studio.store.index.scripts).has(name);
    if (isNew) {
      const stack = this.stacks.get(keyOf(place.event));
      events.push(makeEvent(FUNCTION_ID, newId(this._ids()), [name], { x: stack.x + stack.width + GAP * 2, y: stack.y }));
    }
    if (this._commit(events, 'Pick a function') && isNew) toast(`Made the function ${name}`);
  }

  /** Renames a parameter, or removes it with an empty name, and its values in the calls with it. */
  setParam(hit, text) {
    const event = this.at(hit)?.event;
    if (!event) return;
    const name = bareName(text.replace(/\s/g, '')).replace(/^[lo]!/, '').replace(/[{}]/g, '');
    if (name && paramsOf(event).some((other, p) => p !== hit.p && other === name)) {
      toast(`This function has a parameter called ${name} already`, { kind: 'problem' });
      return;
    }
    if (!name) {
      const { contents, calls, lost } = removeParam(this.studio.store.index.scripts, event, hit.p);
      this._commitScripts(contents, 'Remove a parameter');
      if (lost) toast(`${countOf(lost, 'call')} of the function still ${lost === 1 ? 'has' : 'have'} a value for this parameter`, { kind: 'problem' });
      else if (calls) this._tellCalls(calls);
      return;
    }
    if (name === paramsOf(event)[hit.p]) return;
    const next = renameParam(event, hit.p, name);
    if (next) this._change(keyOf(event), next, 'Rename a parameter');
    else toast(`This function uses l!${name} already`, { kind: 'problem' });
  }

  /** @private */
  _addParam(key) {
    const event = this.eventOf(key);
    const names = paramsOf(event);
    if (names.length >= MAX_ARGUMENTS) {
      toast(`A function takes ${MAX_ARGUMENTS} values at most. Hand over a table for more.`, { kind: 'problem' });
      return;
    }
    let n = names.length + 1;
    while (names.includes(`value${n}`)) n++;
    this._change(key, patched(event, { variable_overrides: [...(Array.isArray(event.variable_overrides) ? event.variable_overrides : []), { value: `value${n}` }] }), 'Add a parameter');
    this.slots.open({ event: key, index: null, p: names.length });
  }

  /** @private Opens a field for another value. The block only gets it when something is typed. */
  _addArgument(hit) {
    const { block } = this.at(hit);
    const t = slotsOf(block)[hit.slot]?.value?.length ?? 0;
    const added = slotEl(block, { value: '', t: 'string', l: 'any' }, hit.slot, this.context, t);
    headOf(this.elementOf({ event: hit.event, index: hit.index })).querySelector(`.wr-tuple[data-s="${hit.slot}"] > .wr-slot-add`).before(added);
    this.slots.open({ event: hit.event, index: hit.index, slot: hit.slot, t }, { added });
  }

  /** Goes on to the next or previous slot with the Tab key. */
  nextSlot(hit, direction) {
    const stack = this.stacks.get(hit.event);
    const all = [...(stack?.el.querySelectorAll('.wr-slot') ?? [])];
    const i = all.indexOf(this.elementOf(hit));
    const next = all[i + direction];
    if (i < 0 || !next) {
      this.focus();
      return;
    }
    const at = this._hit(next);
    this.select(at.index === null ? { event: at.event, from: null } : { event: at.event, from: at.index });
    this.slots.open(at);
  }

  /**
   * Adds a block from the palette below the selected one, or an event.
   * @param {string} id
   * @param {boolean} [isEvent]
   */
  add(id, isEvent = false) {
    if (!this.script) this.studio.newScript();
    const used = this._ids();
    if (isEvent) {
      this._addEvent(this._newEvent(id, used, this._freePlace()));
      return;
    }
    const blocks = makeBlocks(id, used);
    // An else belongs to the If that is selected
    const place = (id === ELSE_ID && this.selected ? null : this._gapPlace(used)) ?? this._selectedPlace(used);
    if (!place) {
      this._addEvent(patched(makeEvent('0', newId(used), [], this._freePlace()), { actions: blocks }));
      return;
    }
    const { key, event, from, to } = place;
    let at = to;
    if (from !== null) {
      const node = findNode(placedTree(event.actions), from);
      const single = node.last === to;
      if (single && id === ELSE_ID && isCondition(node.action)) {
        if (node.otherwise) toast('This If has an else already');
        else this._toggleElse(key, node);
        return;
      }
      // A selected If or loop that is still empty gets the block inside
      if (single && node.body && !node.body.length) at = node.index + 1;
    }
    if (id === ELSE_ID && !takesElse(event.actions, at)) {
      toast('Select an If first. Else belongs inside of it.');
      return;
    }
    if (!this._change(key, insertAt(event, at, blocks, used), 'Add a block')) return;
    this.select({ event: key, from: at });
    const el = this.elementOf({ event: key, index: at });
    if (el) this.show(el);
  }

  /**
   * @private The selected event, or the last one, and the selected blocks in it. Without any,
   * `from` is null and `to` its end. Some old scripts leave an If open until their event ends.
   * Here it is closed, or it would swallow what is put behind it.
   */
  _selectedPlace(used) {
    const key = this.selected?.event ?? [...this.stacks.keys()].at(-1);
    const old = key === undefined ? null : this.eventOf(key);
    if (!old) return null;
    const event = patched(old, { actions: closed(actionsOf(old), used) });
    if (!this.selected || this.selected.from === null) return { key, event, from: null, to: event.actions.length };
    const { from, to } = this.selected;
    const range = rangeOf(event.actions, from, { single: to === from + 1, to: to - 1 });
    return { key, event, from: range[0], to: range[1] };
  }

  /** @private The same for a gap: nothing is selected there. */
  _gapPlace(used) {
    const gap = this._openGap();
    const old = gap && this.eventOf(gap.event);
    if (!old) return null;
    const event = patched(old, { actions: closed(actionsOf(old), used) });
    return { key: gap.event, event, from: null, to: Math.min(gap.from, event.actions.length) };
  }

  /** @private */
  _addEvent(event) {
    this._moved = keyOf(event);
    if (!this._commit([...eventsOf(this.script), event], 'Add an event')) return;
    this.select({ event: keyOf(event), from: null });
    const el = this.elementOf({ event: keyOf(event), index: null });
    if (el) this.show(el);
  }

  /** @private Where a new event fits: next to the others, in the visible part if there is space. */
  _freePlace() {
    if (!this.stacks.size) return { x: 4900, y: 4900 };
    const { x, y, scale } = this.view;
    const { clientWidth, clientHeight } = this.viewport;
    const box = this._bounds();
    const free = (left, top) => ![...this.stacks.values()].some((stack) => left < stack.x + stack.width + GAP && stack.x < left + WIDTH + GAP && top < stack.y + stack.height + GAP && stack.y < top + 160);
    for (let top = (MARGIN - y) / scale; top < (clientHeight - 160 - y) / scale; top += 40) {
      for (let left = (MARGIN - x) / scale; left < (clientWidth - WIDTH * scale - x) / scale; left += 40) if (free(left, top)) return { x: Math.round(left), y: Math.round(top) };
    }
    return { x: Math.round(box.x + box.width + GAP * 2), y: Math.round(box.y) };
  }

  /** @private A new event; a function gets a name nothing else has. */
  _newEvent(id, used, place) {
    return makeEvent(id, newId(used), id === FUNCTION_ID ? [freeNumber(this.studio.store.index.scripts)] : [], place);
  }

  remove(selected = this.selected) {
    if (!selected) return;
    const { event: key, from, to } = selected;
    const event = this.eventOf(key);
    if (from === null) {
      this._change(key, null, 'Delete an event');
      this._tellDeleted(countBlocks(actionsOf(event)) + 1);
      return;
    }
    const next = neighborOf(actionsOf(event), from, to);
    const gap = this._selectedKeys(selected);
    this._change(key, removeRange(event, from, to), to - from > 1 ? 'Delete blocks' : 'Delete a block');
    this.select({ event: key, from: next });
    this._leaveGap(gap);
    this._tellDeleted(countBlocks(actionsOf(event).slice(from, to)));
  }

  /** @private One or two blocks are easy to see, more could have gone by mistake. */
  _tellDeleted(count) {
    if (count > 2) toast(`Deleted ${count} blocks`, { action: { label: 'Undo', run: () => this.studio.undo() } });
  }

  /** @private The blocks that come out are selected. */
  _unwrap(key, index) {
    const event = this.eventOf(key);
    const { last } = findNode(placedTree(actionsOf(event)), index);
    const next = unwrapBlock(event, index);
    const to = last - (actionsOf(event).length - next.actions.length);
    if (this._change(key, next, 'Take out of a block')) this.select(to > index ? { event: key, from: index, to } : null);
  }

  /** @private */
  _toggleElse(key, node) {
    const event = this.eventOf(key);
    if (!this._change(key, toggleElse(event, node.index, this._ids()), node.otherwise ? 'Remove else' : 'Add else')) return;
    if (node.otherwise) this._tellDeleted(countBlocks(actionsOf(event).slice(node.elseIndex, node.last)));
  }

  duplicate() {
    if (!this.selected) return;
    const used = this._ids();
    const { key, event, from, to } = this._selectedPlace(used);
    if (from === null) {
      const stack = this.stacks.get(key);
      const [copy] = copyBlocks([this.eventOf(key)], used);
      this._addEvent({ ...copy, x: String(Math.round(stack.x + 32)), y: String(Math.round(stack.y + stack.height + GAP)) });
      return;
    }
    const blocks = copyBlocks(event.actions.slice(from, to), used);
    if (this._change(key, insertAt(event, to, blocks, used), 'Duplicate')) this.select({ event: key, from: to, to: to + blocks.length });
  }

  copy(selected = this.selected) {
    if (!selected) return;
    const event = this.eventOf(selected.event);
    this.clipboard = JSON.stringify(selected.from === null ? [cloneJson(event)] : actionsOf(event).slice(selected.from, selected.to), null, 1);
    copyText(this.clipboard);
  }

  /** Inserts copied blocks. False when the text holds none. */
  paste(text) {
    const found = readBlocks(text);
    if (!found) return false;
    if (!this.script) this.studio.newScript();
    const used = this._ids();
    if (found.events) {
      const events = eventsOf(this.script);
      const place = this._freePlace();
      const [first] = found.events;
      const copies = copyBlocks(found.events, used).map((event, i) => ({
        ...event, x: String(Math.round(place.x + (Number(found.events[i].x) - Number(first.x) || 0))), y: String(Math.round(place.y + (Number(found.events[i].y) - Number(first.y) || 0)))
      }));
      if (this._commit([...events, ...copies], 'Paste')) this.select({ event: keyOf(copies[0]), from: null });
      return true;
    }
    const blocks = copyBlocks(found.actions, used);
    const gap = this._gapPlace(used);
    const place = gap ?? this._selectedPlace(used);
    if (!place) {
      this._addEvent(patched(makeEvent('0', newId(used), [], this._freePlace()), { actions: blocks }));
      return true;
    }
    const { key, event, from, to } = place;
    const at = !gap && this.selected && from === null ? 0 : to;
    if (this._change(key, insertAt(event, at, blocks, used), 'Paste')) this.select({ event: key, from: at, to: at + blocks.length });
    return true;
  }

  /** Puts all stacks into columns. */
  tidyUp() {
    const stacks = [...this.stacks].sort((a, b) => Math.round(a[1].x / 300) - Math.round(b[1].x / 300) || a[1].y - b[1].y);
    const total = stacks.reduce((sum, [, stack]) => sum + stack.height + GAP, 0);
    const { clientWidth, clientHeight } = this.viewport;
    const columns = Math.max(1, Math.min(stacks.length, Math.round(Math.sqrt(total * clientWidth / Math.max(1, clientHeight) / (WIDTH + GAP * 2)))));
    const limit = total / columns;
    const box = this._bounds();
    let { x } = box;
    let y = box.y;
    let wide = 0;
    const places = new Map();
    for (const [key, stack] of stacks) {
      if (y > box.y && y - box.y + stack.height / 2 > limit) {
        x += wide + GAP * 2;
        y = box.y;
        wide = 0;
      }
      places.set(key, { x: String(Math.round(x)), y: String(Math.round(y)) });
      y += stack.height + GAP;
      wide = Math.max(wide, stack.width);
    }
    this._commit(eventsOf(this.script).map((event) => (places.has(keyOf(event)) ? patched(event, places.get(keyOf(event))) : event)), 'Tidy up');
    this.showAll();
  }

  /** @private Moves a block up or down in its list. */
  _shift(direction) {
    const used = this._ids();
    const { key, event, from, to } = this._selectedPlace(used);
    const { nodes } = listOf(placedTree(event.actions), from);
    const other = direction < 0 ? nodes[nodes.findIndex((node) => node.index === from) - 1] : nodes[nodes.findIndex((node) => node.last === to) + 1];
    if (!other) return;
    const at = direction < 0 ? other.index : other.last - (to - from);
    if (!this._change(key, insertAt(removeRange(event, from, to), at, event.actions.slice(from, to), used), 'Move blocks')) return;
    this.select({ event: key, from: at, to: at + to - from });
    this.show(this.elementOf({ event: key, index: at }));
  }

  /* ============================================================
   * POINTER
   * ============================================================ */

  /** @private Sees every finger first, also one on the open field. The second one starts to zoom, and presses nothing. */
  _finger(e) {
    if (e.pointerType !== 'touch') return;
    // The first finger. Another one that is still known here never told that it was lifted
    if (e.isPrimary) {
      this._touches.clear();
      this._pinching = null;
    }
    this._touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this._touches.size < 2) return;
    e.preventDefault();
    e.stopPropagation();
    this._cancel?.();
    this._pinching = this._spread();
  }

  /** @private */
  _down(e) {
    // Something from the palette is on its way
    if (this._carrying || e.target.closest('.is-editing')) return;
    const grip = e.target.closest('.wr-stack-grip');
    const hit = this._hit(e.target);
    // Keeping a value draws the blocks again, so nothing may point to an element from here on
    const key = grip ? Number(grip.closest('.wr-stack').dataset.key) : null;
    const values = hit ? this._valuesAt(hit) : [];
    this.slots.close();
    // With a parameter that was removed there, its values go away, and those behind them move up
    if (hit && this._valuesAt(hit).length < values.length) {
      const name = hit.p === undefined ? 't' : 'p';
      const at = this._valuesAt(hit).indexOf(values[hit[name]]);
      if (at < 0) Object.assign(hit, { isSlot: false, act: undefined });
      else hit[name] = at;
    }
    if (e.button === 1) {
      e.preventDefault();
      this._pan(e);
      return;
    }
    if (e.button !== 0) return;
    this.focus();
    e.preventDefault();
    if (key !== null) this._widen(e, key);
    else if (!hit || this.panning) this._pan(e, () => this.select(null));
    else if (hit.index === null) this._dragStack(e, hit);
    else this._dragBlocks(e, hit);
  }

  /** @private The parameters of the function or the values of the call that the hit is one of. */
  _valuesAt(hit) {
    const block = this.at(hit)?.block;
    const list = hit.p === undefined ? hit.t !== undefined && slotsOf(block ?? {})[hit.slot]?.value : block?.variable_overrides;
    return Array.isArray(list) ? list : [];
  }

  /** @private A finger that rested until the menu came. It doesn't press or drag anything any more. */
  _hasMenu(e) {
    return this._menuPress === e;
  }

  /** @private A press without moving. */
  _tap(e, hit) {
    if (e.shiftKey && this.selected?.event === hit.event && this.selected.from !== null && hit.index !== null) {
      const range = rangeOf(actionsOf(this.eventOf(hit.event)), this.selected.from, { to: hit.index });
      this.selected = { event: hit.event, from: range[0], to: range[1] };
      this._drawSelection();
      return;
    }
    this.select({ event: hit.event, from: hit.index });
    if (hit.act === 'turn') this._turnMenu(hit);
    else if (hit.act === 'fold') this._fold(hit.event);
    else if (hit.act === 'argument') this._addArgument(hit);
    else if (hit.act === 'param') this._addParam(hit.event);
    else if (hit.act === 'less') hit.p === undefined ? this._removeArgument(hit) : this.setParam(hit, '');
    else if (hit.act === 'duplicate') this.duplicate();
    else if (hit.act === 'trash') this.remove();
    else if (hit.act === 'find') this.slots.find(hit);
    else if (hit.isSlot) this.slots.open(hit, { color: hit.act === 'color' });
  }

  /** @private */
  _fold(key) {
    if (!this.folded.delete(key)) this.folded.add(key);
    this._redraw(key);
  }

  /** @private */
  _turnMenu(hit) {
    const place = this.at(hit);
    const { block } = place;
    const table = hit.index === null ? EVENT_BY_ID : ACTION_BY_ID;
    const el = this.elementOf(hit).querySelector('.is-turning');
    openMenu(el ?? this.elementOf(hit), familyOf(block, hit.index === null).map((id) => ({
      label: labelOf(table.get(id)), checked: String(block.id) === id, action: () => this._changeBlock(place, turnBlock(block, table.get(id)), 'Change a block')
    })), { title: 'Turn into' });
  }

  /** @private */
  _widen(e, key) {
    const { script } = this;
    const stack = this.stacks.get(key);
    const start = Math.max(200, Number(stack.event.width) || WIDTH);
    let width = start;
    this._track(e, {
      threshold: 2,
      move: (event, dx) => {
        width = Math.round(Math.max(200, Math.min(1200, start + dx / this.view.scale)));
        stack.el.style.setProperty('--stack', `${width}px`);
      },
      end: (event, moved, cancelled) => {
        if (moved && !cancelled && this.script === script) {
          this._moved = key;
          this._change(key, patched(stack.event, { width: String(width) }), 'Change the width');
        } else stack.el.style.setProperty('--stack', `${start}px`);
      }
    });
  }

  /** @private */
  _dragStack(e, hit) {
    const { script } = this;
    const stack = this.stacks.get(hit.event);
    const { x, y } = stack;
    const before = this.selected;
    let auto = null;
    this._track(e, {
      threshold: 4,
      start: () => {
        if (this._hasMenu(e)) return;
        this._carrying = true;
        this.select({ event: hit.event, from: null });
        stack.el.classList.add('is-moving');
        this._bin(true);
        auto = this._autoPan();
      },
      move: (event, dx, dy) => {
        if (!auto) return;
        auto.point(event);
        const move = () => {
          stack.el.style.left = `${x + (dx - (this.view.x - auto.x)) / this.view.scale}px`;
          stack.el.style.top = `${y + (dy - (this.view.y - auto.y)) / this.view.scale}px`;
        };
        auto.follow = move;
        move();
        this.studio.app.classList.toggle('is-over-bin', this._overBin(event));
        stack.el.classList.toggle('is-leaving', this._overBin(event));
      },
      end: (event, moved, cancelled) => {
        if (this._hasMenu(e)) return;
        this._carrying = false;
        auto?.stop();
        const bin = moved && this._overBin(event);
        this._bin(false);
        stack.el.classList.remove('is-moving', 'is-leaving');
        if (!moved) {
          if (!cancelled) this._tap(e, hit);
          return;
        }
        const place = { x: String(Math.round(parseFloat(stack.el.style.left))), y: String(Math.round(parseFloat(stack.el.style.top))) };
        stack.el.style.left = `${x}px`;
        stack.el.style.top = `${y}px`;
        if (this.script !== script) return;
        if (cancelled) {
          this._selectAgain(before);
          return;
        }
        if (bin) {
          this.remove({ event: hit.event, from: null });
          return;
        }
        this._moved = hit.event;
        this._change(hit.event, patched(stack.event, place), 'Move an event');
      }
    });
  }

  /** @private */
  _dragBlocks(e, hit) {
    const { event: key } = hit;
    const { script } = this;
    const stack = this.stacks.get(key);
    const actions = actionsOf(stack.event);
    const own = findNode(placedTree(actions), hit.index);
    if (!own) return;
    // Only this block comes along, and what is inside of it. With Shift also everything below
    const below = e.shiftKey || e.altKey;
    const inside = !below && this.selected?.event === key && this.selected.from !== null && own.index >= this.selected.from && own.index < this.selected.to && this.selected.to - this.selected.from > own.last - own.index;
    this._track(e, {
      threshold: 4,
      start: (event) => {
        if (this._hasMenu(e)) return;
        const all = closed(actions, this._ids());
        const range = inside ? [this.selected.from, this.selected.to] : rangeOf(all, own.index, { single: !below });
        const elements = this._elements(stack.el, ...range);
        const rect = elements[0].getBoundingClientRect();
        const before = this.selected;
        this.select({ event: key, from: range[0], to: range[1] });
        this._carry(event, {
          script, before, blocks: all.slice(...range), source: { event: key, from: range[0], to: range[1] }, elements,
          copies: elements.map((el) => el.cloneNode(true)), offset: { x: rect.left - e.clientX, y: rect.top - e.clientY }, width: stack.el.offsetWidth, down: e
        });
      },
      move: (event) => this._carryMove(event),
      end: (event, moved, cancelled) => {
        if (this._hasMenu(e)) return;
        if (moved) this._carryEnd(event, cancelled);
        else if (!cancelled) this._tap(e, hit);
      }
    });
  }

  /** Starts to drag something from the palette. */
  carryNew(e, { id, isEvent, variable }, el) {
    if (this._carrying) return;
    const rect = el.getBoundingClientRect();
    this._track(e, {
      threshold: 4,
      start: (event) => {
        this.slots.close();
        if (variable !== undefined) {
          this._carryVariable(event, variable);
          return;
        }
        const used = this._ids();
        const blocks = isEvent ? null : makeBlocks(id, used);
        const fresh = isEvent ? this._newEvent(id, used, {}) : null;
        const copies = fresh ? [eventEl(fresh, this.context)] : placedTree(blocks).map((node) => nodeEl(node, this.context));
        this._carry(event, { script: this.script, blocks, fresh, source: null, elements: [], copies, offset: { x: Math.max(-90, rect.left - e.clientX), y: rect.top - e.clientY }, width: WIDTH, down: e });
      },
      move: (event) => (variable === undefined ? this._carryMove(event) : this._variableMove(event)),
      end: (event, moved, cancelled) => {
        if (!moved) {
          if (!cancelled && variable === undefined) this.add(id, isEvent);
        } else if (variable === undefined) this._carryEnd(event, cancelled);
        else this._variableEnd(event, cancelled);
      }
    });
  }

  /* ---------------- carrying blocks ---------------- */

  /** @private */
  _carry(e, load) {
    this._carrying = true;
    this.load = load;
    load.ghost = h('div.wr-blocks-ghost.wr-stack', { style: { '--stack': `${load.width}px`, transform: `scale(${this.view.scale})` } }, h('div.wr-stack-list', null, load.copies));
    document.body.append(load.ghost);
    for (const el of load.elements) el.classList.add('is-lifted');
    // The rest of the stack closes up, but everything else stays where it is
    this.marker = h('div.wr-insert-mark', { hidden: true });
    this.space.append(this.marker);
    this._bin(Boolean(load.source));
    load.targets = load.fresh ? [] : this._targets(load);
    load.auto = this._autoPan();
    load.auto.follow = () => this._aim();
    this._carryMove(e);
  }

  /** @private Every place blocks can go to, in canvas pixels. */
  _targets({ blocks }) {
    const targets = [];
    const isElse = blocks.length === 1 && String(blocks[0].id) === ELSE_ID;
    const base = this.space.getBoundingClientRect();
    const { scale } = this.view;
    for (const [key, { el, event }] of this.stacks) {
      // Counted with all ends, as insertAt() does
      const actions = closed(actionsOf(event), new Set());
      const tree = placedTree(actions);
      const add = (index, x, y) => {
        if (isElse && !takesElse(actions, index)) return;
        targets.push({ event: key, index, x: (x - base.left) / scale, y: (y - base.top) / scale });
      };
      if (this.folded.has(key)) {
        const hat = el.querySelector('.wr-hat').getBoundingClientRect();
        add(actions.length, hat.left, hat.bottom);
        continue;
      }
      for (const list of el.querySelectorAll('.wr-stack-list, .wr-block-body')) {
        if (list.closest('.is-lifted')) continue;
        const children = [...list.children].filter((child) => child.dataset.last !== undefined && !child.classList.contains('is-lifted'));
        for (const child of children) {
          const rect = child.getBoundingClientRect();
          add(Number(child.dataset.i), rect.left, rect.top);
        }
        const from = Number(list.dataset.from);
        const holder = from && findNode(tree, from - 1);
        const end = !holder ? actions.length : from - 1 === holder.index ? holder.elseIndex ?? holder.endIndex : holder.endIndex;
        const last = children.at(-1)?.getBoundingClientRect();
        const box = list.getBoundingClientRect();
        if (last) add(end, last.left, last.bottom);
        else add(end, box.left, box.top);
      }
    }
    return targets;
  }

  /** @private */
  _carryMove(e) {
    const { load } = this;
    if (!load) return;
    load.point = { x: e.clientX, y: e.clientY };
    load.ghost.style.left = `${e.clientX + load.offset.x}px`;
    load.ghost.style.top = `${e.clientY + load.offset.y}px`;
    load.auto.point(e);
    this._aim();
  }

  /** @private Finds the place the blocks would go to. */
  _aim() {
    const { load } = this;
    const { x: vx, y: vy, scale } = this.view;
    const frame = this.viewport.getBoundingClientRect();
    const bin = this._overBin({ clientX: load.point.x, clientY: load.point.y });
    this.studio.app.classList.toggle('is-over-bin', bin && Boolean(load.source));
    load.ghost.classList.toggle('is-leaving', bin);
    const inside = load.point.x > frame.left && load.point.x < frame.right && load.point.y > frame.top && load.point.y < frame.bottom;
    load.inside = inside && !bin;
    load.target = null;
    if (load.inside) {
      const own = { x: (load.point.x + load.offset.x - frame.left - vx) / scale, y: (load.point.y + load.offset.y - frame.top - vy) / scale };
      const pointer = { x: (load.point.x - frame.left - vx) / scale, y: (load.point.y - frame.top - vy) / scale };
      let best = Infinity;
      for (const target of load.targets) {
        const dx = Math.abs(target.x - own.x);
        const dy = Math.abs(target.y - own.y);
        // The corner of the block decides; over a stack also the pointer
        const stack = this.stacks.get(target.event);
        const over = pointer.x > stack.x - 12 && pointer.x < stack.x + stack.width + 12 && pointer.y > stack.y && pointer.y < stack.y + stack.height + 40;
        const near = dx < REACH.x / scale && dy < REACH.y / scale;
        if (!near && !over) continue;
        const distance = near ? dy + dx * 0.4 : 1000 + Math.abs(target.y - pointer.y) + Math.abs(target.x - pointer.x) * 0.05;
        if (distance < best) {
          best = distance;
          load.target = target;
        }
      }
    }
    this.marker.hidden = !load.target;
    if (load.target) {
      this.marker.style.left = `${load.target.x}px`;
      this.marker.style.top = `${load.target.y - 2}px`;
    }
  }

  /** @private */
  _carryEnd(e, cancelled) {
    const { load } = this;
    this._carrying = false;
    this.load = null;
    load.auto.stop();
    load.ghost.remove();
    this.marker.remove();
    this._bin(false);
    for (const el of load.elements) el.classList.remove('is-lifted');
    if (this.script !== load.script) return;
    if (cancelled) {
      if (load.source) this._selectAgain(load.before);
      return;
    }
    const { source, target } = load;
    let { blocks, fresh } = load;
    const { x, y, scale } = this.view;
    const frame = this.viewport.getBoundingClientRect();
    const place = { x: Math.round((load.point.x + load.offset.x - frame.left - x) / scale), y: Math.round((load.point.y + load.offset.y - frame.top - y) / scale) };
    if (load.inside && !this.script) {
      this.studio.newScript();
      // It didn't know the IDs of what is dropped, so it can have one of them
      if (fresh) [fresh] = copyBlocks([fresh], this._ids());
      else blocks = copyBlocks(blocks, this._ids());
    }
    if (fresh) {
      if (load.inside) this._addEvent(patched(fresh, { x: String(place.x), y: String(place.y) }));
      return;
    }
    if (target) {
      this._dropInto(source, target, blocks);
      return;
    }
    if (source && this._overBin(e)) {
      this.remove({ ...source });
      return;
    }
    if (!load.inside) return;
    if (blocks.length === 1 && String(blocks[0].id) === ELSE_ID) return;
    // Blocks can't be on their own. New ones start with the page, old ones wait in a function
    const used = this._ids();
    const event = patched(this._newEvent(source ? FUNCTION_ID : '0', used, { x: place.x, y: place.y - 40 }), { actions: closed(blocks, used) });
    this._moved = keyOf(event);
    const own = source && this.eventOf(source.event);
    const events = eventsOf(this.script).map((old) => (old === own ? removeRange(old, source.from, source.to) : old));
    if (this._commit([...events, event], source ? 'Move blocks out' : 'Add a block')) this.select({ event: keyOf(event), from: 0, to: event.actions.length });
  }

  /** @private */
  _dropInto(source, target, moving) {
    const used = this._ids();
    const blocks = closed(moving, used);
    const event = this.eventOf(target.event);
    let at = target.index;
    let done;
    if (source?.event === target.event) {
      if (at >= source.to) at -= moving.length;
      done = at === source.from || this._change(target.event, insertAt(removeRange(event, source.from, source.to), at, blocks, used), 'Move blocks');
    } else {
      const own = source && this.eventOf(source.event);
      done = this._commit(eventsOf(this.script).map((old) => {
        if (old === event) return insertAt(old, at, blocks, used);
        return old === own ? removeRange(old, source.from, source.to) : old;
      }), source ? 'Move blocks' : 'Add a block');
    }
    // A folded event only shows that it has more blocks now
    if (done) this.select({ event: target.event, from: at, to: at + blocks.length });
  }

  /** @private The list of blocks takes blocks to delete them, on phones the bar at the bottom. */
  _bin(on) {
    this.studio.app.classList.toggle('has-bin', on);
    if (!on) this.studio.app.classList.remove('is-over-bin');
  }

  /** @private */
  _overBin(e) {
    const area = isPhone() ? this.studio.phoneBar : this.studio.paletteBox;
    const rect = area.getBoundingClientRect();
    return rect.width > 0 && getComputedStyle(area).visibility !== 'hidden' && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
  }

  /** @private Moves the view while something is held at its edge: after a moment, slowly, and as fast on every screen. */
  _autoPan() {
    let at = null;
    let frame = 0;
    let before = 0;
    let since = null;
    const auto = { x: this.view.x, y: this.view.y, follow: null, point: (e) => { at = { x: e.clientX, y: e.clientY }; }, stop: () => cancelAnimationFrame(frame) };
    const loop = (now) => {
      frame = requestAnimationFrame(loop);
      const passed = Math.min(50, now - before);
      before = now;
      if (!at) return;
      const rect = this.viewport.getBoundingClientRect();
      const outside = at.x < rect.left || at.x > rect.right || at.y < rect.top || at.y > rect.bottom;
      const push = (near) => (outside || near >= EDGE ? 0 : EDGE - near);
      const dx = push(at.x - rect.left) - push(rect.right - at.x);
      const dy = push(at.y - rect.top) - push(rect.bottom - at.y);
      if (!dx && !dy) {
        since = null;
        return;
      }
      // Whatever only passes the edge, on the way in or to a place beside it, moves nothing
      since ??= now;
      if (now - since < EDGE_WAIT) return;
      const pace = Math.min(1, (now - since - EDGE_WAIT) / 400) * EDGE_SPEED * passed / 1000 / EDGE;
      this.view.x += dx * pace;
      this.view.y += dy * pace;
      this._applyView();
      auto.follow?.();
    };
    frame = requestAnimationFrame(loop);
    return auto;
  }

  /* ---------------- carrying a variable ---------------- */

  /** @private */
  _carryVariable(e, name) {
    this._carrying = true;
    this.load = { name, ghost: h('div.wr-drag-ghost', null, icon('variable'), name), slot: null };
    document.body.append(this.load.ghost);
    this.viewport.classList.add('takes-variable');
    this._variableMove(e);
  }

  /** @private */
  _variableMove(e) {
    const { ghost, slot } = this.load;
    ghost.style.left = `${e.clientX + 10}px`;
    ghost.style.top = `${e.clientY + 8}px`;
    const next = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.wr-blocks .wr-slot[data-s]') ?? null;
    if (next === slot) return;
    slot?.classList.remove('is-target');
    next?.classList.add('is-target');
    this.load.slot = next;
    ghost.classList.toggle('is-off', !next);
  }

  /** @private */
  _variableEnd(e, cancelled) {
    const { ghost, slot, name } = this.load;
    this._carrying = false;
    this.load = null;
    ghost.remove();
    this.viewport.classList.remove('takes-variable');
    slot?.classList.remove('is-target');
    const hit = !cancelled && slot && this._hit(slot);
    if (!hit) return;
    this.setSlot(hit, ['variable', 'table'].includes(slot.dataset.kind) ? name : `{${name}}`);
    this.select({ event: hit.event, from: hit.index });
  }

  /* ============================================================
   * MENU AND KEYS
   * ============================================================ */

  /** @private */
  _menu(e) {
    if (this._carrying || this._pinching) return null;
    this._menuPress = e;
    this.slots.close();
    // The press may have kept a value, and then its block has been drawn again since
    const hit = this._hit(e.target.isConnected ? e.target : document.elementFromPoint(e.clientX, e.clientY) ?? e.target);
    if (!hit) {
      return [
        { label: 'Paste', icon: 'paste', keys: 'Mod+V', action: () => this.studio.documents.pasteFromClipboard() },
        { label: 'Add an event', icon: 'event', items: () => [...EVENT_BY_ID.values()].filter((spec) => !spec.legacy).map((spec) => ({ label: labelOf(spec), swatch: spec.category, action: () => this.add(spec.id, true) })) },
        'line',
        { label: 'Tidy up', icon: 'grid', disabled: this.stacks.size < 2, action: () => this.tidyUp() },
        { label: 'Show everything', icon: 'fit', keys: '0', action: () => this.showAll() },
        this.stacks.size > 1 && { label: 'Fold everything', icon: 'chevron-up', action: () => this._foldAll(true) },
        this.folded.size > 0 && { label: 'Unfold everything', icon: 'chevron-down', action: () => this._foldAll(false) }
      ];
    }
    const inside = this.selected?.event === hit.event && (hit.index === null ? this.selected.from === null : this.selected.from !== null && hit.index >= this.selected.from && hit.index < this.selected.to);
    if (!inside) this.select({ event: hit.event, from: hit.index });
    const place = this.at(hit);
    const { event, block } = place;
    const { studio } = this;
    const used = () => this._ids();
    const edit = [
      { label: 'Cut', icon: 'cut', keys: 'Mod+X', action: () => { this.copy(); this.remove(); } },
      { label: 'Copy', icon: 'copy', keys: 'Mod+C', action: () => this.copy() },
      { label: 'Paste', icon: 'paste', keys: 'Mod+V', action: () => studio.documents.pasteFromClipboard() },
      { label: 'Duplicate', icon: 'duplicate', keys: 'Mod+D', action: () => this.duplicate() }
    ];
    const family = familyOf(block, hit.index === null);
    const turn = family.length > 1 && { label: 'Turn into', icon: 'convert', items: () => family.filter((id) => id !== String(block.id)).map((id) => {
      const spec = (hit.index === null ? EVENT_BY_ID : ACTION_BY_ID).get(id);
      return { label: labelOf(spec), swatch: spec.category, action: () => this._changeBlock(place, turnBlock(block, spec), 'Change a block') };
    }) };
    const code = { label: 'Show as code', icon: 'code', action: () => { studio.setMode('code'); studio.editors.code.reveal(block); } };
    if (hit.index === null) {
      return [
        { label: 'Run it now', icon: 'play', action: () => studio.runEvent(event) }, code, 'line', ...edit, 'line',
        { label: this.folded.has(hit.event) ? 'Unfold' : 'Fold', icon: this.folded.has(hit.event) ? 'chevron-down' : 'chevron-up', action: () => this._fold(hit.event) }, turn,
        String(event.id) === FUNCTION_ID && { label: 'Add a parameter', icon: 'plus', action: () => this._addParam(hit.event) },
        'line', { label: 'Delete', icon: 'trash', keys: 'Delete', danger: true, action: () => this.remove() }
      ];
    }
    const { from, to } = this.selected;
    const node = findNode(placedTree(actionsOf(event)), hit.index);
    const single = to - from === node.last - node.index;
    return [
      ...edit, 'line',
      hit.t !== undefined && { label: 'Remove this value', icon: 'minus', action: () => this._removeArgument(hit) },
      single && turn,
      { label: 'Put into', icon: 'blocks', items: () => [['18', 'If'], ['18+else', 'If with else'], ['22', 'Repeat'], ['23', 'Repeat forever']].map(([id, label]) => ({
        label, swatch: ACTION_BY_ID.get(id.split('+')[0]).category, action: () => { if (this._change(hit.event, wrapRange(event, from, to, id, used()), 'Put into a block')) this.select({ event: hit.event, from }); }
      })) },
      single && node.body && { label: 'Take out what is inside', icon: 'fit', action: () => this._unwrap(hit.event, node.index) },
      single && isCondition(node.action) && { label: node.otherwise ? 'Remove else' : 'Add else', icon: node.otherwise ? 'minus' : 'plus', action: () => this._toggleElse(hit.event, node) },
      { label: 'Add a comment above', icon: 'comment', action: () => {
        if (!this._change(hit.event, insertAt(event, from, [makeAction('124', newId(used()))], used()), 'Add a comment')) return;
        this.select({ event: hit.event, from });
        this.slots.open({ event: hit.event, index: from, slot: 0 });
      } },
      code, 'line',
      { label: 'Delete', icon: 'trash', keys: 'Delete', danger: true, action: () => this.remove() }
    ];
  }

  /** @private */
  _foldAll(on) {
    this.folded = new Set(on ? this.stacks.keys() : []);
    for (const [key, { event }] of this.stacks) this._drawStack(key, event);
    this._arrange();
    this._drawSelection();
    this._drawMarks();
  }

  /** @returns {boolean} True when the key did something here */
  onKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (mod) {
      if (key === 'f') {
        this.studio.openPanel('insert');
        this.studio.inserts.blocks.search.focus();
        return true;
      }
      if (!this.selected) return false;
      if (key === 'c') this.copy();
      else if (key === 'x') { if (!e.repeat) { this.copy(); this.remove(); } } else if (key === 'd') this.duplicate();
      else return false;
      return true;
    }
    if (key === '0') this.showAll();
    else if (key === 'n') this.showNormal();
    else if (key === '+' || key === '=') this.step(1);
    else if (key === '-') this.step(-1);
    else if (key === ' ') this.panning = true;
    else if (!this.selected) return false;
    else if (key === 'Delete' || key === 'Backspace') {
      // A key that is held takes block after block, but nothing that holds others
      if (!e.repeat || (this.selected.from !== null && this.selected.to - this.selected.from === 1)) this.remove();
    } else if (key === 'Escape') this.select(null);
    else if ((key === 'ArrowUp' || key === 'ArrowDown') && e.altKey && this.selected.from !== null) this._shift(key === 'ArrowUp' ? -1 : 1);
    else if (key === 'ArrowUp' || key === 'ArrowDown') this._step(key === 'ArrowUp' ? -1 : 1);
    else if (key === 'ArrowLeft' || key === 'ArrowRight') this._sideways(key === 'ArrowLeft' ? -1 : 1);
    else if (key === 'Enter' || key === 'F2') {
      const place = { event: this.selected.event, index: this.selected.from };
      const slot = headOf(this.elementOf(place))?.querySelector('.wr-slot');
      if (slot) this.slots.open(this._hit(slot));
    } else return false;
    return true;
  }

  /** @private Up and down go from block to block. */
  _step(direction) {
    const { event, from } = this.selected;
    const actions = actionsOf(this.eventOf(event));
    const ends = (i) => String(actions[i]?.id) === '25' || String(actions[i]?.id) === ELSE_ID;
    let next = from === null ? (direction > 0 ? 0 : null) : from + direction;
    while (next !== null && next >= 0 && next < actions.length && ends(next)) next += direction;
    if (next === null || next >= actions.length) return;
    this.select({ event, from: next < 0 ? null : next });
    const el = this.elementOf({ event, index: next < 0 ? null : next });
    if (el) this.show(headOf(el));
  }

  /** @private Left and right go from stack to stack. */
  _sideways(direction) {
    const own = this.stacks.get(this.selected.event);
    const others = [...this.stacks].filter(([, stack]) => (direction > 0 ? stack.x > own.x + 20 : stack.x < own.x - 20));
    if (!others.length) return;
    const [key] = others.sort((a, b) => Math.abs(a[1].x - own.x) + Math.abs(a[1].y - own.y) - Math.abs(b[1].x - own.x) - Math.abs(b[1].y - own.y))[0];
    this.select({ event: key, from: null });
    this.show(this.elementOf({ event: key, index: null }));
  }

  onKeyUp(e) {
    if (e.key === ' ') this.panning = false;
  }
}
