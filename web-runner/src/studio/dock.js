/**
 * The dock at the bottom: what scripts print, their variables, and problems of the document.
 */

import { formatValue } from '../script_values.js';
import { canFix } from '../model/repair.js';
import { h, icon, storage, track } from '../ui/dom.js';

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
    this._filter = null;
    this.count = h('span.wr-count', { hidden: true });
    this.problemCount = h('span.wr-count', { hidden: true });
    this.tabs = TABS.map(([id, name]) => h('button', { role: 'tab', data: { tab: id }, onclick: () => this.open(id) }, name, id === 'console' ? this.count : id === 'problems' ? this.problemCount : null));
    this.tools = h('div.wr-dock-tools');
    this.body = h('div.wr-dock-body.wr-scrolls', { tabindex: '0', role: 'log', 'aria-live': 'polite' });
    const grip = h('div.wr-dock-grip', { 'aria-hidden': 'true' });
    this.el = h('section.wr-dock', { hidden: true, 'aria-label': 'Console' }, grip, h('header', null, h('div.wr-tabs', { role: 'tablist' }, this.tabs), this.tools), this.body);
    const height = Number(storage.get(HEIGHT));
    if (height) this.el.style.height = `${height}px`;
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const start = this.el.offsetHeight;
      track(e, {
        move: (event, dx, dy) => { this.el.style.height = `${Math.max(110, Math.min(innerHeight * 0.7, start - dy))}px`; },
        end: () => storage.set(HEIGHT, String(this.el.offsetHeight))
      });
    });
  }

  get isOpen() {
    return !this.el.hidden;
  }

  open(tab = this.tab) {
    this.tab = tab;
    this.el.hidden = false;
    this._filter = null;
    this.render();
    this.studio.onDock?.();
  }

  close() {
    this.el.hidden = true;
    this.studio.onDock?.();
  }

  /** The same key opens a tab and closes it. */
  toggle(tab) {
    if (this.isOpen && this.tab === tab) this.close();
    else this.open(tab);
  }

  /* ---------------- console ---------------- */

  /** @param {{level: string, message: string, time: number, eventGid?: string, actionGid?: string, eventName?: string}} entry */
  add(entry) {
    const last = this.entries.at(-1);
    if (last && last.level === entry.level && last.message === entry.message && last.actionGid === entry.actionGid) {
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
    this._later();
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
    for (const button of this.tabs) button.setAttribute('aria-selected', String(button.dataset.tab === this.tab));
    const stick = this.body.scrollTop + this.body.clientHeight >= this.body.scrollHeight - 24;
    const scroll = this.body.scrollTop;
    this.tools.textContent = '';
    this.body.textContent = '';
    this[`_${this.tab}`]();
    this.tools.append(h('button.wr-icon-btn', { 'data-tip': 'Close', 'data-keys': 'C', 'aria-label': 'Close', onclick: () => this.close() }, icon('x', 16)));
    this.body.scrollTop = this.tab === 'console' && stick ? this.body.scrollHeight : scroll;
  }

  /** @private */
  _console() {
    if (!this.entries.length) {
      this.body.append(empty('terminal', this.studio.view.running ? 'Nothing printed yet' : 'Run the page to see what its scripts print'));
      return;
    }
    this.tools.append(h('button.wr-btn.is-quiet', { onclick: () => this.clear() }, 'Clear'));
    for (const entry of this.entries) {
      const ref = entry.actionGid || entry.eventGid;
      this.body.append(h('div.wr-log', { class: `is-${entry.level}` },
        h('time', null, new Date(entry.time).toLocaleTimeString('en-GB', { hour12: false })),
        h('span.wr-log-text', null, entry.message),
        entry.repeat > 1 && h('span.wr-count', { 'data-tip': `${entry.repeat} times` }, String(entry.repeat)),
        ref && h('button.wr-log-where', { 'data-tip': 'Show the block', onclick: () => this.studio.revealBlock(ref) }, entry.eventName || 'Show')));
    }
  }

  /** @private */
  _variables() {
    const list = this.studio.view.runtime?.listVariables() ?? [];
    if (!list.length) {
      this.body.append(empty('variable', this.studio.view.running ? 'No script has set a variable yet' : 'Run the page to see its variables'));
      return;
    }
    list.sort((a, b) => a.scope.localeCompare(b.scope) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const { index } = this.studio.store;
    for (const { name, value, scope, script } of list) {
      const text = formatValue(value);
      this.body.append(h('div.wr-var', null,
        h('span.wr-var-name', null, name), h('span.wr-var-value', { class: value && typeof value === 'object' ? 'is-table' : '' }, text.length > 2000 ? `${text.slice(0, 2000)}…` : text),
        scope === 'object' && h('span.wr-row-note', null, index.byId.get(String(script))?.alias ?? 'script')));
    }
  }

  /** @private */
  _problems() {
    const { errors, warnings } = this.problems;
    if (!errors.length && !warnings.length) {
      this.body.append(empty('check', 'No problems. CatWeb can import this.'));
      return;
    }
    const fixable = errors.filter(canFix).length;
    if (fixable) this.tools.append(h('button.wr-btn', { onclick: () => this.studio.fixProblems() }, `Fix ${fixable === errors.length ? 'all' : fixable}`));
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
    this.body.append(...errors.slice(0, 200).map((problem) => row(problem, 'error')));
    if (errors.length > 200) this.body.append(h('p.wr-hint', null, `And ${errors.length - 200} more`));
    for (const [code, list] of groups) {
      if (list.length <= 3 || this._openGroup === code) {
        this.body.append(...list.slice(0, 300).map((problem) => row(problem, 'warning')));
        continue;
      }
      this.body.append(h('button.wr-problem.is-warning', { onclick: () => { this._openGroup = code; this.render(); } }, icon('info', 16), h('span', null, h('b', null, `${list.length} × ${groupName(code)}`), h('small', null, list[0].message)), icon('chevron-down', 16)));
    }
  }
}

const groupName = (code) => {
  const text = String(code ?? 'warning').replace(/_/g, ' ').toLowerCase();
  return { 'potential moderation variable': 'variable name that Roblox may hide', 'duplicate alias': 'name used twice', 'missing root key': 'missing detail of the site' }[text] ?? text;
};

const empty = (name, text) => h('div.wr-empty', null, icon(name, 22), h('span', null, text));
