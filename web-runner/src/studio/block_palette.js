/**
 * All blocks to drag into a script, by category, and the variables of the document.
 */

import { ACTIONS, CATEGORIES, EVENTS, labelOf, makeAction, makeEvent } from '../scripting/blocks.js';
import { variablesOf } from '../scripting/variables.js';
import { h, icon, isPhone, perFrame } from '../ui/dom.js';
import { scrollFrame } from '../ui/scroll_frame.js';
import { markOf, parts } from './block_view.js';

/** Milliseconds until a resting finger holds a block */
const HOLD = 260;

export class BlockPalette {
  constructor(studio) {
    this.studio = studio;
    this.search = h('input.wr-input', { type: 'text', placeholder: 'Find a block', 'aria-label': 'Find a block', spellcheck: 'false' });
    this.tabs = h('div.wr-palette-tabs', { role: 'tablist', 'aria-label': 'Categories' });
    this.body = h('div.wr-palette');
    this.none = h('p.wr-empty-line', { hidden: true }, 'Nothing found');
    this.entries = [];
    this.sections = new Map();
    const context = { preview: true };
    const lists = Object.keys(CATEGORIES).map((id) => [id, [
      ...EVENTS.filter((spec) => spec.category === id && !spec.legacy).map((spec) => ({ spec, isEvent: true })),
      ...ACTIONS.filter((spec) => spec.category === id && !spec.legacy && !spec.hidden).flatMap((spec) => (spec.id === '18' ? [{ spec }, { spec, id: '18+else', extra: 'else' }] : [{ spec }]))
    ]]);
    for (const [cat, list] of lists) {
      const section = h('section', { data: { cat } }, h('h3', null, CATEGORIES[cat].name));
      if (cat === 'variables') {
        this.variables = h('div.wr-palette-vars');
        section.append(this.variables);
      }
      for (const { spec, isEvent = false, id = spec.id, extra } of list) {
        const block = isEvent ? makeEvent(spec.id, '') : makeAction(spec.id, '');
        const el = h('button.wr-palette-item', { class: isEvent ? 'is-event' : '', 'data-tip': extra ? 'Runs the first blocks when it is true, the ones below else when not.' : spec.hint, 'data-tip-side': 'right' }, markOf(block, isEvent), parts(block, context, isEvent), extra && h('span.wr-word', null, extra));
        this._takes(el, { id, isEvent });
        section.append(el);
        this.entries.push({ el, section, text: `${labelOf(spec)} ${extra ?? ''} ${spec.hint} ${CATEGORIES[cat].name}`.toLowerCase() });
      }
      this.sections.set(cat, section);
      this.body.append(section);
      this.tabs.append(h('button', { role: 'tab', data: { cat }, 'data-tip': CATEGORIES[cat].name, 'data-tip-side': 'right', 'aria-label': CATEGORIES[cat].name, onclick: () => this.jump(cat) }, icon(CATEGORIES[cat].icon, 16)));
    }
    this.body.append(this.none);
    this.el = h('div.wr-panel-body', null, h('div.wr-search.wr-panel-search', null, icon('search', 16), this.search),
      h('div.wr-palette-main', null, this.tabs, scrollFrame(this.body)),
      h('div.wr-bin', { 'aria-hidden': 'true' }, icon('trash', 28), h('span', null, 'Drop here to delete')));
    this.search.addEventListener('input', () => this._filter());
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.entries.find(({ el }) => !el.hidden)?.el.click();
      }
      if (e.key === 'Escape') { this.search.value = ''; this._filter(); this.search.blur(); }
    });
    // Keeps the browser from scrolling once a finger has lifted a block. It has to be there before the finger comes.
    this.body.addEventListener('touchmove', (e) => { if (this._held) e.preventDefault(); }, { passive: false });
    for (const type of ['touchend', 'touchcancel']) this.body.addEventListener(type, () => { this._held = false; });
    this.body.addEventListener('scroll', perFrame(() => this._mark()), { passive: true });
    this.render = perFrame(() => this._render());
  }

  /** @private Pressing adds the block, dragging puts it somewhere. */
  _takes(el, what) {
    const editor = () => this.studio.editors.blocks;
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      if (e.pointerType === 'touch') {
        this._touch(e, el, what);
        return;
      }
      el._pressed = true;
      editor().carryNew(e, what, el);
    });
    // Keyboard and touch; the mouse has been handled by the press
    el.addEventListener('click', (e) => {
      if (el._pressed && e.detail) {
        el._pressed = false;
        return;
      }
      if (what.variable !== undefined) return;
      editor().add(what.id, what.isEvent);
      if (isPhone()) this.studio.toggleSidebar(false);
    });
  }

  /** @private A finger scrolls the list. Moving sideways takes the block, and so does holding it. */
  _touch(e, el, what) {
    const { clientX, clientY, pointerId } = e;
    this._held = false;
    const hold = setTimeout(() => {
      this._held = true;
      el.classList.add('is-held');
      navigator.vibrate?.(8);
    }, HOLD);
    const stop = () => {
      clearTimeout(hold);
      el.classList.remove('is-held');
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
    };
    const move = (event) => {
      if (event.pointerId !== pointerId) return;
      const dx = event.clientX - clientX;
      const dy = event.clientY - clientY;
      if (Math.hypot(dx, dy) < 10) return;
      stop();
      if (!this._held && Math.abs(dx) < Math.abs(dy) * 1.2) return;
      el.setPointerCapture?.(pointerId);
      this.studio.editors.blocks.carryNew(event, what, el);
      if (this.studio.app.classList.contains('has-drawer')) this.studio.toggleSidebar(false);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  }

  jump(cat) {
    this.search.value = '';
    this._filter();
    this.body.scrollTo({ top: this.sections.get(cat).offsetTop - this.body.offsetTop, behavior: 'smooth' });
  }

  /** @private The category that is in view. */
  _mark() {
    const top = this.body.scrollTop + this.body.offsetTop + 24;
    let current = 'events';
    for (const [cat, section] of this.sections) if (!section.hidden && section.offsetTop <= top) current = cat;
    if (this.body.scrollTop + this.body.clientHeight >= this.body.scrollHeight - 2) current = [...this.sections.keys()].at(-1);
    for (const tab of this.tabs.children) tab.setAttribute('aria-selected', String(tab.dataset.cat === current));
  }

  /** @private */
  _filter() {
    const words = this.search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let any = false;
    const variables = [...this.variables.children].map((el) => ({ el, text: el.textContent.toLowerCase() }));
    for (const { el, text } of [...this.entries, ...variables]) {
      el.hidden = !words.every((word) => text.includes(word));
      any ||= !el.hidden;
    }
    for (const section of this.sections.values()) section.hidden = !section.querySelector('button:not([hidden])');
    this.variables.hidden = variables.every(({ el }) => el.hidden);
    this.none.hidden = any;
    this.body.scrollTop = 0;
    this._mark();
  }

  /** @private The variables that can be dragged into the blocks. */
  _render() {
    if (!this.el.isConnected) return;
    const { index } = this.studio.store;
    if (this._scripts === index.scripts && this._key === this.studio.scriptKey) return this._mark();
    this._scripts = index.scripts;
    this._key = this.studio.scriptKey;
    const own = index.node(this._key);
    const names = new Map([...variablesOf(index.scripts.filter((script) => script !== own))].filter(([name]) => !/^[lo]!/.test(name)));
    for (const [name, info] of variablesOf(own ? [own] : [])) names.set(name, info);
    this.variables.replaceChildren(...[...names.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((name) => {
      const el = h('button.wr-palette-var', { 'data-tip': 'Drag it into a block', 'data-tip-side': 'right' }, name);
      this._takes(el, { variable: name });
      return el;
    }));
    if (this.search.value.trim()) this._filter();
    else this.variables.hidden = !this.variables.children.length;
    this._mark();
    return undefined;
  }
}
