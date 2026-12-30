/**
 * What can be written in the code of a script. One press puts it into the code.
 */

import { highlight } from '../scripting/code_highlight.js';
import { guide } from '../scripting/code_guide.js';
import { h, icon, isPhone } from '../ui/dom.js';
import { scrollFrame } from '../ui/scroll_frame.js';

/** Coloured code that can't be edited. */
function codeEl(text) {
  const el = h('code.wr-ref-code');
  let at = 0;
  for (const { from, to, type } of highlight(text)) {
    if (from > at) el.append(text.slice(at, from));
    el.append(h(`span.is-${type}`, null, text.slice(from, to)));
    at = to;
  }
  el.append(text.slice(at));
  return el;
}

export class CodeReference {
  constructor(studio) {
    this.studio = studio;
    this.search = h('input.wr-input', { type: 'text', placeholder: 'Find a command', 'aria-label': 'Find a command', spellcheck: 'false' });
    this.body = h('div.wr-ref');
    this.none = h('p.wr-empty-line', { hidden: true }, 'Nothing found');
    this.el = h('div.wr-panel-body', null, h('div.wr-search.wr-panel-search', null, icon('search', 16), this.search), this.none, scrollFrame(this.body));
    this.search.addEventListener('input', () => this._filter());
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.search.value = ''; this._filter(); this.search.blur(); }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      this.entries.find(({ el }) => !el.hidden && !el.parentElement.hidden)?.el.click();
    });
    this.body.addEventListener('click', (e) => {
      const el = e.target.closest('.wr-ref-item');
      if (el) this._insert(this.entries[Number(el.dataset.n)].insert);
    });
    this.entries = null;
  }

  /** The list is only made once somebody looks at it. */
  render() {
    if (this.entries) return;
    this.entries = [];
    for (const section of guide()) {
      this.body.append(h('section', null, h('h3', null, section.name), section.entries.map(({ code, insert, detail }) => {
        const el = h('button.wr-ref-item', { 'data-n': this.entries.length }, codeEl(code), detail && h('small', null, detail));
        this.entries.push({ el, insert, words: `${code} ${detail} ${section.name}`.toLowerCase() });
        return el;
      })));
    }
  }

  /** @private */
  _insert(code) {
    if (this.studio.scriptKey === null) this.studio.newScript();
    this.studio.editors.code.insert(code);
    if (isPhone()) this.studio.toggleSidebar(false);
  }

  /** @private */
  _filter() {
    this.render();
    const words = this.search.value.trim().toLowerCase().split(/\s+/);
    let found = 0;
    for (const entry of this.entries) {
      entry.el.hidden = !words.every((word) => entry.words.includes(word));
      if (!entry.el.hidden) found += 1;
    }
    for (const section of this.body.children) section.hidden = ![...section.querySelectorAll('.wr-ref-item')].some((el) => !el.hidden);
    this.none.hidden = found > 0;
  }
}
