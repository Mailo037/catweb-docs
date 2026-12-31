/**
 * The list of things to insert. A click puts one next to the selected element, dragging puts
 * it where the pointer is.
 */

import { COMPONENTS, ELEMENTS, LAYOUTS } from '../model/templates.js';
import { h, icon, track } from '../ui/dom.js';
import { scrollFrame } from '../ui/scroll_frame.js';

const GROUPS = [['Elements', ELEMENTS], ['Layouts', LAYOUTS], ['Components', COMPONENTS]];

export class InsertPanel {
  constructor(studio) {
    this.studio = studio;
    const search = h('input.wr-input', { type: 'text', placeholder: 'Find an element', 'aria-label': 'Find an element', spellcheck: 'false' });
    const body = h('div.wr-insert');
    const tiles = [];
    for (const [name, items] of GROUPS) {
      const grid = h('div.wr-tiles', null, items.map((item) => {
        const tile = h('button.wr-tile', { 'data-tip': item.hint, 'data-tip-side': 'right' }, icon(item.icon, 20), h('span', null, item.name));
        tile.addEventListener('pointerdown', (e) => this._press(e, item, tile));
        tile.addEventListener('click', () => this._insert(item));
        tiles.push({ tile, text: `${item.name} ${item.hint}`.toLowerCase() });
        return tile;
      }));
      body.append(h('section', null, h('h3', null, name), grid));
    }
    const none = h('p.wr-empty-line', { hidden: true }, 'Nothing found');
    body.append(none);
    search.addEventListener('input', () => {
      const wanted = search.value.trim().toLowerCase();
      for (const { tile, text } of tiles) tile.hidden = !text.includes(wanted);
      let any = false;
      for (const section of body.querySelectorAll('section')) {
        section.hidden = !section.querySelector('.wr-tile:not([hidden])');
        any ||= !section.hidden;
      }
      none.hidden = any;
    });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') tiles.find(({ tile }) => !tile.hidden)?.tile.click(); });
    this.search = search;
    this.el = h('div.wr-panel-body', null, h('div.wr-search.wr-panel-search', null, icon('search', 16), search), scrollFrame(body));
  }

  /** @private */
  _insert(item) {
    const { studio } = this;
    const nodes = studio.edit.insertTemplate(item);
    studio.afterInsert(nodes);
  }

  /** @private */
  _press(e, item, tile) {
    if (e.button || e.pointerType === 'touch') return;
    const { stage, edit } = this.studio;
    let ghost = null;
    track(e, {
      threshold: 5,
      start: () => {
        ghost = h('div.wr-drag-ghost', null, icon(item.icon), item.name);
        document.body.append(ghost);
        tile.classList.add('is-dragged');
      },
      move: (event) => {
        ghost.style.left = `${event.clientX + 12}px`;
        ghost.style.top = `${event.clientY + 12}px`;
        ghost.classList.toggle('is-off', !stage.dragOver(event.clientX, event.clientY));
      },
      end: (event, moved, cancelled) => {
        ghost?.remove();
        tile.classList.remove('is-dragged');
        if (!moved || cancelled) {
          stage.dragEnd();
          return;
        }
        const nodes = edit.make(item);
        if (stage.dropNew(nodes, event.clientX, event.clientY)) this.studio.afterInsert(nodes);
      }
    });
  }
}
