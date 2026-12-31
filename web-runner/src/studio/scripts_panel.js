/**
 * The scripts of the document.
 */

import { eventsOf, keyOf, nameOf } from '../model/document.js';
import { h, icon, perFrame } from '../ui/dom.js';
import { iconToggle } from '../ui/fields.js';
import { contextMenu } from '../ui/menu.js';
import { scrollFrame } from '../ui/scroll_frame.js';

export class ScriptsPanel {
  constructor(studio) {
    this.studio = studio;
    this.list = h('div.wr-list', { role: 'list' });
    this.el = h('div.wr-panel-body', null, scrollFrame(this.list),
      h('div.wr-panel-foot', null, h('button.wr-btn', { onclick: () => studio.newScript() }, icon('plus'), 'New script')));
    this.render = perFrame(() => this._render());
    // The first press draws the rows again, so a row never sees the second one
    this.list.addEventListener('dblclick', (e) => {
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const key = Number(target?.closest('[data-key]')?.dataset.key);
      if (key && !target.closest('button:not([data-key])')) this.rename(key);
    });
    contextMenu(this.list, (e) => {
      const key = Number(e.target.closest('[data-key]')?.dataset.key);
      return key ? studio.scriptMenu(key, { rename: () => this.rename(key) }) : null;
    });
  }

  /** @private */
  _render() {
    if (!this.el.isConnected || this._renaming) return;
    const { studio } = this;
    const { index } = studio.store;
    const focused = document.activeElement;
    const place = this.list.contains(focused) ? { key: focused.closest('[data-key]').dataset.key, inner: focused.matches('button') } : null;
    this.list.textContent = '';
    if (!index.scripts.length) {
      this.list.append(h('div.wr-empty', null, icon('script', 24), h('span', null, 'Scripts make a page react to clicks, keys and time')));
      return;
    }
    for (const script of index.scripts) {
      const key = keyOf(script);
      const parent = index.parentOf(key);
      const events = eventsOf(script).length;
      const on = script.enabled !== 'false' && script.enabled !== false;
      const active = studio.mode === 'page' ? studio.selection.has(key) : studio.scriptKey === key;
      const enabled = iconToggle({
        value: on, on: 'eye', off: 'eye-off', tip: on ? 'Turn off' : 'Turn on',
        onchange: (next) => studio.edit.set({ enabled: String(next) }, { keys: [key], label: next ? 'Turn the script on' : 'Turn the script off' })
      });
      enabled.el.addEventListener('click', (e) => e.stopPropagation());
      this.list.append(h('div.wr-row.wr-script-row', {
        role: 'listitem', tabindex: '0', data: { key }, class: `${active ? 'is-selected' : ''} ${on ? '' : 'is-off'}`,
        onclick: () => studio.openScript(key),
        onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) studio.openScript(key); if (e.key === 'F2') this.rename(key); }
      }, icon('script', 16), h('span.wr-row-label', null, nameOf(script), parent && h('small', null, `in ${nameOf(parent)}`)),
      h('span.wr-row-note', { 'data-tip': `${events} ${events === 1 ? 'event' : 'events'}` }, String(events)), enabled.el));
    }
    // The keyboard stays where it was
    const row = place && this.list.querySelector(`[data-key="${place.key}"]`);
    (place?.inner ? row?.querySelector('button') : row)?.focus();
  }

  rename(key) {
    const label = this.list.querySelector(`[data-key="${key}"] .wr-row-label`);
    const node = this.studio.store.index.node(key);
    if (!label || !node) return;
    const input = h('input.wr-input', { type: 'text', value: node.alias ?? '', placeholder: 'script', 'aria-label': 'Name of the script', spellcheck: 'false', onclick: (e) => e.stopPropagation() });
    this._renaming = true;
    const close = (keep) => {
      if (!this._renaming) return;
      this._renaming = false;
      if (keep) this.studio.edit.rename(key, input.value);
      this.render();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') close(true);
      if (e.key === 'Escape') close(false);
    });
    input.addEventListener('blur', () => close(true));
    input._take = () => close(true);
    label.replaceWith(input);
    input.focus();
    input.select();
  }
}
