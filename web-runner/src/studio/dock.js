/**
 * The dock at the bottom: what scripts print, their variables, and problems of the document.
 */

import { formatValue } from '../script_values.js';
import { canFix } from '../model/repair.js';
import { copyText, enter, h, icon, storage, track } from '../ui/dom.js';
import { contextMenu } from '../ui/menu.js';
import { scrollFrame } from '../ui/scroll_frame.js';

const MAX_ENTRIES = 400;
/** Some scripts print on every frame. */
const RENDER_INTERVAL_MS = 100;
const HEIGHT = 'catweb-runner:dock-height';
const TABS = [['console', 'Console'], ['variables', 'Variables'], ['problems', 'Problems']];

export class Dock {
  constructor(studio) {
    this.studio = studio;
    this.entries = [];
    this.problems = { errors: [], warnings: [] };
    this.tab = 'console';
    this._timer = 0;
    this._logRows = new WeakMap();   // entry -> its row
    this._variableRows = new Map();
    this._problemRows = null;        // the rows of the problems they were made for
    this._openGroups = new Set();
    this.count = h('span.wr-count', { hidden: true });
    this.problemCount = h('span.wr-count', { hidden: true });
    this.tabs = TABS.map(([id, name]) => h('button', { role: 'tab', data: { tab: id }, onclick: () => this.open(id) }, name, id === 'console' ? this.count : id === 'problems' ? this.problemCount : null));
    this.clearButton = h('button.wr-btn.is-quiet', { onclick: () => this.clear() }, 'Clear');
    this.fixButton = h('button.wr-btn', { onclick: () => this.studio.fixProblems() });
    this.tools = h('div.wr-dock-tools', null, this.clearButton, this.fixButton,
      h('button.wr-icon-btn', { 'data-tip': 'Close', 'data-keys': 'C', 'aria-label': 'Close', onclick: () => this.close() }, icon('x', 16)));
    this.body = h('div.wr-dock-body.wr-scrolls', { tabindex: '0', role: 'log', 'aria-live': 'polite' });
    const grip = h('div.wr-dock-grip', { 'aria-hidden': 'true' });
    this.el = h('section.wr-dock.is-closed', { 'aria-label': 'Console' }, grip, h('header', null, scrollFrame(h('div.wr-tabs', { role: 'tablist' }, this.tabs), { sideways: true }), this.tools), scrollFrame(this.body));
    contextMenu(this.body, (e) => this._menu(e.target), 'Console');
    const size = (height) => this.el.style.setProperty('--dock', `${height}px`);
    const height = Number(storage.get(HEIGHT));
    if (height) size(height);
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const start = this.el.offsetHeight;
      this.el.classList.add('is-sizing');
      track(e, {
        move: (event, dx, dy) => size(Math.max(110, Math.min(innerHeight * 0.7, start - dy))),
        end: (event, moved, cancelled) => {
          if (cancelled) size(start);
          else if (moved) storage.set(HEIGHT, String(this.el.offsetHeight));
          this.el.classList.remove('is-sizing');
        }
      });
    });
    // What is being pressed or marked stays where it is, however much a script prints
    this.el.addEventListener('pointerdown', (e) => { this._held = e.button === 0; });
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { this._held = false; }, true);
  }

  get isOpen() {
    return !this.el.classList.contains('is-closed');
  }

  open(tab = this.tab) {
    const switches = this.isOpen && tab !== this.tab;
    this._fresh = !this.isOpen || switches;
    this.tab = tab;
    this.el.classList.remove('is-closed');
    this._draw();
    this._showTab();
    if (switches) enter(this.body);
    this.studio.onDock?.();
  }

  /** @private In a narrow window the tabs scroll, and the open one is in the middle where it can be. */
  _showTab() {
    const tab = this.tabs.find((one) => one.dataset.tab === this.tab);
    const list = tab.parentElement;
    list.scrollLeft = tab.offsetLeft - list.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
  }

  close() {
    const focused = this._focused;
    this.el.classList.add('is-closed');
    this.studio.onDock?.(focused);
  }

  /** @private What has the focus in here, or null */
  get _focused() {
    const el = document.activeElement;
    return this.el.contains(el) ? el : null;
  }

  /** The same key opens a tab and closes it. */
  toggle(tab) {
    if (this.isOpen && this.tab === tab) this.close();
    else this.open(tab);
  }

  /* ---------------- console ---------------- */

  /** @param {{level: string, message: string, time: number, eventName?: string, block?: number}} entry - `block` is the key of the event or block it is about */
  add(entry) {
    const last = this.entries.at(-1);
    if (last && last.level === entry.level && last.message === entry.message && last.block === entry.block) {
      last.repeat = (last.repeat ?? 1) + 1;
      last.time = entry.time;
    } else {
      this.entries.push({ ...entry });
      if (this.entries.length > MAX_ENTRIES) this.entries.shift();
    }
    this._later();
  }

  clear() {
    this.entries = [];
    this.render();
  }

  /** Errors and warnings of the scripts since the last start. */
  get counts() {
    const count = (level) => this.entries.reduce((sum, entry) => sum + (entry.level === level ? entry.repeat ?? 1 : 0), 0);
    return { error: count('error'), warn: count('warn') };
  }

  variablesChanged() {
    if (this.tab === 'variables' && this.isOpen) this._later();
  }

  /** @private */
  _later() {
    this._timer ||= setTimeout(() => {
      this._timer = 0;
      this.render();
    }, RENDER_INTERVAL_MS);
  }

  setProblems(errors, warnings) {
    this.problems = { errors, warnings };
    this.render();
  }

  /* ---------------- drawing ---------------- */

  render() {
    const { error, warn } = this.counts;
    this.count.hidden = !(error + warn);
    this.count.textContent = String(error + warn);
    const problems = this.problems.errors.length;
    this.problemCount.hidden = !problems;
    this.problemCount.textContent = String(problems);
    this.studio.onCounts?.({ error, warn, problems });
    if (!this.isOpen) return;
    if (this._held) this._later();
    else this._draw();
  }

  /** @private Only touches what is new, so a button that has the focus keeps it and marked text stays marked. */
  _draw() {
    for (const button of this.tabs) button.setAttribute('aria-selected', String(button.dataset.tab === this.tab));
    const { body } = this;
    const focused = this._focused;
    const fresh = this._fresh;
    this._fresh = false;
    const stick = fresh || body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
    this.clearButton.hidden = this.tab !== 'console' || !this.entries.length;
    const fixable = this.tab === 'problems' ? this.problems.errors.filter(canFix).length : 0;
    this.fixButton.hidden = !fixable;
    say(this.fixButton, `Fix ${fixable === this.problems.errors.length ? 'all' : fixable}`);
    const rows = this[`_${this.tab}`]();
    const keep = new Set(rows);
    for (const old of [...body.children]) if (!keep.has(old)) old.remove();
    rows.forEach((row, i) => { if (body.children[i] !== row) body.insertBefore(row, body.children[i] ?? null); });
    // "Clear" and "Fix" are gone after they were pressed, and so is a group that was opened
    if (focused && !focused.offsetParent) this.studio.passFocus(body, focused);
    if (this.tab === 'console' && stick) body.scrollTop = body.scrollHeight;
    else if (fresh) body.scrollTop = 0;
  }

  /** @private */
  _console() {
    if (!this.entries.length) return this._empty('terminal', this.studio.view.running ? 'Nothing printed yet' : 'Run the page to see what its scripts print');
    return this.entries.map((entry) => {
      if (!this._logRows.has(entry)) this._logRows.set(entry, this._logRow(entry));
      const row = this._logRows.get(entry);
      const [time, , count] = row.children;
      say(time, new Date(entry.time).toLocaleTimeString('en-GB', { hour12: false }));
      count.hidden = !(entry.repeat > 1);
      say(count, String(entry.repeat ?? 1));
      count.dataset.tip = `${entry.repeat} times`;
      return row;
    });
  }

  /** @private */
  _logRow({ level, message, block, eventName }) {
    return h('div.wr-log', { class: `is-${level}` }, h('time'), h('span.wr-log-text', null, message), h('span.wr-count'),
      block !== undefined && h('button.wr-log-where', { 'data-tip': 'Show the block', onclick: () => this.studio.revealBlock(block) }, eventName || 'Show'));
  }

  /** @private For the line under the pointer. */
  _menu(target) {
    const row = target.closest?.('.wr-log, .wr-var, .wr-problem');
    const entry = this.tab === 'console' && this.entries.find((one) => this._logRows.get(one) === row);
    const text = row && (entry ? entry.message : [...row.querySelectorAll('.wr-var-name, .wr-var-value, b, small')].map((el) => el.textContent).join('\n'));
    return [
      text && { label: 'Copy', icon: 'copy', action: () => copyText(text) },
      entry?.block !== undefined && { label: 'Show the block', icon: 'blocks', action: () => this.studio.revealBlock(entry.block) },
      this.tab === 'console' && this.entries.length > 0 && { label: 'Copy everything', icon: 'copy', action: () => copyText(this.entries.map((one) => one.message).join('\n')) },
      this.tab === 'console' && this.entries.length > 0 && { label: 'Clear', icon: 'trash', action: () => this.clear() },
      (text || this.entries.length > 0) && 'line',
      { label: 'Close', icon: 'x', keys: 'C', action: () => this.close() }
    ];
  }

  /** @private */
  _variables() {
    const list = this.studio.view.runtime?.listVariables() ?? [];
    if (!list.length) return this._empty('variable', this.studio.view.running ? 'No script has set a variable yet' : 'Run the page to see its variables');
    list.sort((a, b) => a.scope.localeCompare(b.scope) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const { index } = this.studio.store;
    const before = this._variableRows;
    this._variableRows = new Map();
    return list.map(({ name, value, scope, script }) => {
      const owner = scope === 'object' && (index.byId.get(String(script))?.alias ?? 'script');
      const id = JSON.stringify([name, script, owner]);
      const row = before.get(id) ?? h('div.wr-var', null, h('span.wr-var-name', null, name), h('span.wr-var-value'), owner !== false && h('span.wr-row-note', null, owner));
      this._variableRows.set(id, row);
      const text = formatValue(value);
      say(row.children[1], text.length > 2000 ? `${text.slice(0, 2000)}…` : text);
      row.children[1].classList.toggle('is-table', Boolean(value) && typeof value === 'object');
      return row;
    });
  }

  /** @private */
  _problems() {
    const { errors, warnings } = this.problems;
    if (!errors.length && !warnings.length) return this._empty('check', 'No problems. CatWeb can import this.');
    if (this._problemRows?.of !== this.problems) this._problemRows = { of: this.problems, rows: this._listProblems(errors, warnings) };
    return this._problemRows.rows;
  }

  /** @private */
  _listProblems(errors, warnings) {
    const row = (problem, kind) => h('button.wr-problem', { class: `is-${kind}`, onclick: () => this.studio.showProblem(problem) },
      icon(kind === 'error' ? 'problems' : 'info', 16),
      h('span', null, h('b', null, problem.message), problem.suggestion && h('small', null, problem.suggestion)),
      h('span.wr-row-note', null, problem.where ?? ''));
    // Hundreds of the same warning would hide everything else
    const groups = new Map();
    for (const warning of warnings) {
      if (!groups.has(warning.code)) groups.set(warning.code, []);
      groups.get(warning.code).push(warning);
    }
    const rows = errors.slice(0, 200).map((problem) => row(problem, 'error'));
    if (errors.length > 200) rows.push(h('p.wr-hint', null, `And ${errors.length - 200} more`));
    for (const [code, list] of groups) {
      const all = () => h('div', null, list.slice(0, 300).map((problem) => row(problem, 'warning')));
      if (list.length <= 3 || this._openGroups.has(code)) {
        rows.push(all());
        continue;
      }
      const at = rows.length;
      const open = () => {
        this._openGroups.add(code);
        rows[at] = all();
        this._draw();
        enter(rows[at]);
      };
      rows.push(h('button.wr-problem.is-warning', { onclick: open }, icon('info', 16), h('span', null, h('b', null, `${list.length} × ${groupName(code)}`), h('small', null, list[0].message)), icon('chevron-down', 16)));
    }
    return rows;
  }

  /** @private Says why there is nothing to see. */
  _empty(name, text) {
    if (this._emptyRow?.textContent !== text) this._emptyRow = h('div.wr-empty', null, icon(name, 22), h('span', null, text));
    return [this._emptyRow];
  }
}

/** The same text again would take away what is marked in it. */
const say = (el, text) => { if (el.textContent !== text) el.textContent = text; };

const groupName = (code) => {
  const text = String(code ?? 'warning').replace(/_/g, ' ').toLowerCase();
  return { 'potential moderation variable': 'variable name that Roblox may hide', 'duplicate alias': 'name used twice', 'missing root key': 'missing detail of the site' }[text] ?? text;
};
