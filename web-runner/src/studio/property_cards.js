/**
 * Where the sections of the properties are: in the panel, in any order, or somewhere above
 * the page. Their titles are what they are dragged by, with a finger after holding them.
 */

import { enter, h, icon, isPhone, storage, track } from '../ui/dom.js';
import { movable } from '../ui/hold.js';

const KEPT = 'catweb-runner:cards';
/** With a mouse it can be taken everywhere where nothing else is pressed */
const EMPTY = '.wr-prop-section, .wr-prop-list, .wr-prop, .wr-prop-label, .wr-hint';
/** Something of a loose section can always be reached. */
const IN_SIGHT = 80;

/** Both lists in one: the first keeps its order, and what only the second one has stays behind what was before it. */
export function weave(first, second) {
  const all = [...first];
  second.forEach((name, i) => {
    if (!all.includes(name)) all.splice(i ? all.indexOf(second[i - 1]) + 1 : 0, 0, name);
  });
  return all;
}

function read() {
  try {
    const { order, loose } = JSON.parse(storage.get(KEPT)) ?? {};
    const places = Object.entries(loose ?? {}).filter(([, at]) => Number.isFinite(at?.x) && Number.isFinite(at?.y));
    return { order: Array.isArray(order) ? order.map(String) : [], loose: new Map(places) };
  } catch {
    return { order: [], loose: new Map() };
  }
}

export class PropertyCards {
  /**
   * @param {HTMLElement} panel - A section that is dropped here goes into the list
   * @param {HTMLElement} body - The list
   * @param {{ show: () => void }} options - Opens the panel
   */
  constructor(panel, body, { show }) {
    Object.assign(this, { panel, body, show });
    /** The sections above the page. It fills the window, but only they take the pointer. */
    this.layer = h('div.wr-loose', { 'aria-label': 'Loose properties' });
    Object.assign(this, read());
    this.sections = new Map();
  }

  get isChanged() { return this.order.length > 0 || this.loose.size > 0; }

  /** Forgets the sections of the selection before. */
  clear() {
    this.sections.clear();
    this.layer.textContent = '';
  }

  add(name, section) {
    this.sections.set(name, section);
    section.append(h('button.wr-icon-btn.wr-card-dock', { 'data-tip': 'Back into the panel', 'aria-label': 'Back into the panel', onclick: () => this.dock(name) }, icon('panel-right', 16)));
    const title = section.querySelector('.wr-prop-title');
    title.prepend(icon('grip', 16));
    movable(section, {
      when: (e) => title.contains(e.target) || (e.pointerType !== 'touch' && e.target.matches(EMPTY)),
      begin: (e, threshold) => this._drag(e, name, threshold)
    });
  }

  /** Puts every section where it belongs. */
  place() {
    const names = weave(this.order, [...this.sections.keys()]).filter((name) => this.sections.has(name));
    const loose = (name) => !isPhone() && this.loose.has(name);
    const put = (parent, sections) => sections.forEach((section, i) => {
      const before = i ? sections[i - 1].nextElementSibling : parent.querySelector(':scope > .wr-prop-section, :scope > .wr-hint');
      if (section.parentElement !== parent || (before !== section && (i > 0 || before))) parent.insertBefore(section, before);
    });
    put(this.body, names.filter((name) => !loose(name)).map((name) => this.sections.get(name)));
    put(this.layer, names.filter(loose).map((name) => this.sections.get(name)));
    const { clientWidth, clientHeight } = this.layer;
    for (const name of names) {
      const { style, classList } = this.sections.get(name);
      const at = loose(name) ? this.loose.get(name) : null;
      classList.toggle('is-loose', Boolean(at));
      style.left = at ? `${Math.max(0, Math.min((clientWidth || Infinity) - IN_SIGHT, at.x))}px` : '';
      // A long one scrolls inside of what is left below it
      style.maxHeight = at ? `calc(100% - ${Math.max(0, Math.min((clientHeight || Infinity) - IN_SIGHT, at.y))}px)` : '';
      style.top = at ? `${Math.max(0, Math.min((clientHeight || Infinity) - IN_SIGHT, at.y))}px` : '';
    }
  }

  /** Back into the list, where it was before. */
  dock(name) {
    this.loose.delete(name);
    this._keep();
    this.show();
  }

  /** Takes a section out of the panel. @param {{ x: number, y: number }} at - In the layer */
  float(name, at) {
    this.loose.delete(name);
    this.loose.set(name, { x: Math.round(at.x), y: Math.round(at.y) });
    this._keep();
  }

  /** @param {string|null} before - The section it goes in front of, or null for the end */
  move(name, before) {
    this.loose.delete(name);
    const shown = weave(this.order, [...this.sections.keys()]).filter((one) => this.sections.has(one));
    const next = shown.filter((one) => one !== name);
    next.splice(before === null ? next.length : next.indexOf(before), 0, name);
    this.order = weave(next, this.order);
    this._keep();
  }

  reset() {
    this.order = [];
    this.loose.clear();
    this._keep();
    this.show();
  }

  /** @private */
  _keep() {
    storage.set(KEPT, JSON.stringify({ order: this.order, loose: Object.fromEntries(this.loose) }));
    this.place();
  }

  /** What can be done with a section. */
  menu(name) {
    const docked = [...this.body.querySelectorAll(':scope > .wr-prop-section')].map((el) => el.dataset.name);
    const at = docked.indexOf(name);
    const rect = this.sections.get(name)?.getBoundingClientRect();
    const base = this.layer.getBoundingClientRect();
    return [
      at > 0 && { label: 'Move up', icon: 'arrow-up', action: () => this.move(name, docked[at - 1]) },
      at >= 0 && at < docked.length - 1 && { label: 'Move down', icon: 'arrow-down', action: () => this.move(name, docked[at + 2] ?? null) },
      at >= 0 && !isPhone() && { label: 'Put it over the page', icon: 'front', action: () => this.float(name, { x: rect.left - base.left > rect.width + 16 ? rect.left - base.left - rect.width - 16 : rect.right - base.left + 16, y: rect.top - base.top }) },
      at < 0 && { label: 'Back into the panel', icon: 'panel-right', action: () => this.dock(name) },
      'line',
      { label: 'Everything as it was', icon: 'reset', disabled: !this.isChanged, action: () => this.reset() }
    ];
  }

  /* ---------------- dragging ---------------- */

  /** @private */
  _drag(down, name, threshold) {
    const section = () => this.sections.get(name);
    const rect = section().getBoundingClientRect();
    const grab = { x: down.clientX - rect.left, y: down.clientY - rect.top };
    let ghost = null;
    let line = null;
    let target;
    const lift = () => {
      if (ghost) return;
      ghost = h('div.wr-card-ghost', { style: { width: `${rect.width}px`, left: `${rect.left}px`, top: `${rect.top}px` } }, section().querySelector('.wr-prop-title').cloneNode(true));
      line = h('div.wr-card-line', { hidden: true });
      document.body.append(ghost);
      this.body.append(line);
      section().classList.add('is-lifted');
    };
    if (!threshold) lift();
    track(down, {
      threshold,
      start: lift,
      move: (e) => {
        ghost.style.left = `${e.clientX - grab.x}px`;
        ghost.style.top = `${e.clientY - grab.y}px`;
        target = this._target(e, name);
        line.hidden = target?.before === undefined;
        if (!line.hidden) line.style.top = `${target.y}px`;
      },
      end: (e, moved, cancelled) => {
        ghost?.remove();
        line?.remove();
        section()?.classList.remove('is-lifted');
        if (!moved || cancelled || !target || !section()) return;
        if (target.before !== undefined) this.move(name, target.before);
        else {
          const base = this.layer.getBoundingClientRect();
          this.float(name, { x: e.clientX - grab.x - base.left, y: e.clientY - grab.y - base.top });
        }
        enter(section());
      }
    });
  }

  /** @private Between which sections it would go, or a free place above the page. */
  _target(e, name) {
    const panel = this.panel.getBoundingClientRect();
    const over = panel.width > 0 && e.clientX > panel.left - 12 && e.clientX < panel.right + 12;
    if (!over && !isPhone()) return {};
    const frame = this.body.getBoundingClientRect();
    if (e.clientY < frame.top + 28) this.body.scrollTop -= 8;
    else if (e.clientY > frame.bottom - 28) this.body.scrollTop += 8;
    const inList = (y) => y - frame.top + this.body.scrollTop;
    const docked = [...this.body.querySelectorAll(':scope > .wr-prop-section')];
    const next = docked.find((el) => { const box = el.getBoundingClientRect(); return e.clientY < box.top + box.height / 2; });
    const last = docked.at(-1)?.getBoundingClientRect();
    const y = next ? inList(next.getBoundingClientRect().top) - 5 : last ? inList(last.bottom) + 3 : 0;
    // In front of itself is where it is already
    return { before: next ? (next.dataset.name === name ? docked[docked.indexOf(next) + 1]?.dataset.name ?? null : next.dataset.name) : null, y };
  }
}
