/**
 * CatWeb Web Runner: builds, runs and checks CatWeb sites in the browser.
 *
 * This file holds the window together: which panels are open, which document is loaded and
 * whether it runs. What the panels do is in src/studio/.
 */

import { hasUrlPayload, initAiProtocol, removeUrlPayload } from './api_protocol.js';
import { keepSite } from './model/library.js';
import { DocumentIndex, eventsOf, insertNodes, isModifier, isScript, isSite, keyOf, nameOf, newId, patched, replaceNode, rootsOf } from './model/document.js';
import { classOf, holdsChildren, relativesOf } from './model/element_schema.js';
import { nodeAtPath, repair } from './model/repair.js';
import { PRELOADED_SAMPLES } from './model/samples.js';
import { DocumentStore } from './model/store.js';
import { COMPONENTS, ELEMENTS, LAYOUTS } from './model/templates.js';
import { makeEvent } from './scripting/blocks.js';
import { freePlace, SourceCache } from './scripting/code_sync.js';
import { namedVariables, numberVariables, variablesOf } from './scripting/variables.js';
import { BlockEditor } from './studio/block_editor.js';
import { BlockPalette } from './studio/block_palette.js';
import { CodeEditor } from './studio/code_editor.js';
import { CodeReference } from './studio/code_reference.js';
import { copyShareLink, exportPicture, openAutomation, openShortcuts, openStart } from './studio/dialogs.js';
import { Dock } from './studio/dock.js';
import { Editing, nodesFromText } from './studio/editing.js';
import { InsertPanel } from './studio/insert.js';
import { JsonEditor, locateJsonError } from './studio/json_editor.js';
import { LayersPanel } from './studio/layers.js';
import { PageView, drawsSomething } from './studio/page_view.js';
import { PropertiesPanel } from './studio/properties.js';
import { ScriptsPanel } from './studio/scripts_panel.js';
import { Selection } from './studio/selection.js';
import { Stage } from './studio/stage.js';
import { restsIn } from './ui/fields.js';
import { copyText, debounce, enter, h, icon, isNarrow, isPhone, isTyping, perFrame, saveFile, storage, swapIcon, track } from './ui/dom.js';
import { confirm, dialogOpen, toast } from './ui/dialog.js';
import { closeMenus, contextMenu, openMenu } from './ui/menu.js';
import { initTooltips } from './ui/tooltip.js';
import { validateCatWeb } from './validator.js';

export { PRELOADED_SAMPLES, locateJsonError };

/** localStorage keys: the last document, the window, and how people wrote their code. */
const LAST = 'catweb-runner:last-document';
const WINDOW = 'catweb-runner:window';
const SOURCES = 'catweb-runner:code';

const MODES = { page: 'Page', blocks: 'Blocks', code: 'Code', json: 'JSON' };
const MODE_ICONS = { page: 'page', blocks: 'blocks', code: 'code', json: 'json' };
const PANELS = { insert: ['Insert', 'insert'], layers: ['Layers', 'layers'], scripts: ['Scripts', 'script'] };
const RESTART_DELAY = 500;
const CHECK_DELAY = 250;
/** What takes keys itself when it was reached with the keyboard. The layers and the blocks have shortcuts of their own. */
const CONTROLS = 'button, a[href], [tabindex]:not(.wr-tree, .wr-blocks)';
const CONTROL_KEYS = ['Enter', ' ', 'Delete', 'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

export class CatWebRunnerApp {
  /**
   * @param {HTMLElement} [root] - The app is built inside of it
   * @param {object} [options]
   * @param {string} [options.defaultSample]
   */
  constructor(root = null, options = {}) {
    this.root = root ?? (typeof document === 'undefined' ? null : document.body);
    this.options = { defaultSample: 'interactive_counter', ...options };
    this.store = new DocumentStore();
    this.selection = new Selection();
    this.edit = new Editing(this);
    this.sources = new SourceCache({
      load: () => JSON.parse(storage.get(SOURCES) ?? '[]'),
      save: (entries) => storage.set(SOURCES, JSON.stringify(entries))
    });
    this.mode = 'page';
    /** The panel that is open in each mode. */
    this._panelOf = { page: 'layers', blocks: 'insert', code: 'insert', json: 'layers' };
    this.scriptKey = null;
    this.validationResult = null;
    this.currentFormat = 'site';
    this.audioEnabled = true;
    this._window = { sidebar: true, properties: true, preview: true, theme: 'system', ...readJson(WINDOW) };
    /** The one panel beside the work in a narrow window. */
    this._sideOf = { page: 'right', blocks: 'left', code: 'left', json: 'left' };
    /** Controls that have the focus because they were clicked. */
    this._clicked = new WeakSet();
    this._sampleKey = null;
    this._keepSaved = false;
    this._urlDocument = null;
    this._wantsRun = true;
    this._listeners = [];
    this._pickers = [];
  }

  get panel() { return this._panelOf[this.mode]; }
  set panel(panel) { this._panelOf[this.mode] = panel; }

  /* ---------------- for scripts and tests ---------------- */

  get currentDocument() { return this.store.doc; }
  get previewCanvas() { return this.stage.canvas; }
  get canvasStage() { return this.stage.canvasStage; }
  get browserWindow() { return this.stage.window; }
  get runtime() { return this.view.runtime; }
  get console() { return this.dock; }
  get cookieJar() { return this.view.cookies; }

  /** Builds the window and opens the last document. */
  init() {
    if (!this.root) return;
    this.stage = new Stage(this);
    this.view = new PageView(this.stage.canvas, this.stage.canvasStage, {
      runtime: () => ({
        url: this.stage.url.textContent || 'catweb://site.rbx',
        onLog: (entry) => this._log(entry),
        onAction: (action, event) => this._ran(action, event),
        onVariableChange: () => this.dock.variablesChanged(),
        onPageChange: (key, value) => this._pageChanged(key, value)
      }),
      onrender: () => this._rendered()
    });
    this.view.parentKeyOf = (key) => this.store.index.places.get(key)?.parent ?? null;
    this.dock = new Dock(this);
    this.panels = { layers: new LayersPanel(this), scripts: new ScriptsPanel(this) };
    this.inserts = { page: new InsertPanel(this), blocks: new BlockPalette(this), code: new CodeReference(this) };
    this.properties = new PropertiesPanel(this);
    this.editors = { blocks: new BlockEditor(this), code: new CodeEditor(this), json: new JsonEditor(this) };
    this._build();
    this._applyTheme();
    initTooltips();

    this._save = debounce(() => this._persist(), 400);
    this._check = debounce(() => this._validate(), CHECK_DELAY);
    this._restartSoon = debounce(() => { if (this.view.running) this._show({ run: true }); }, RESTART_DELAY);
    this._chrome = perFrame(() => this._updateChrome());
    this.store.subscribe((change) => this._changed(change));
    this.selection.subscribe((origin) => this._selected(origin));

    this._on(document, 'keydown', (e) => this._key(e));
    this._followFocus();
    this._on(document, 'keyup', (e) => { if (e.key === ' ') this.stage.setPanning(false); this.editors.blocks.onKeyUp(e); });
    this._on(document, 'paste', (e) => this._paste(e));
    this._on(window, 'resize', () => this._resized());
    this._on(matchMedia('(prefers-color-scheme: light)'), 'change', () => this._applyTheme());
    // Lists and the page have menus of their own, further inside
    contextMenu(this.top, (e) => (e.target.closest('.wr-doc') ? this.documentMenu() : this.appMenu()), 'Web Runner');
    contextMenu(this.rail, () => this.appMenu(), 'Web Runner');
    this._on(window, 'pagehide', () => { this.flush(); this._save.cancel(); this._persist(); });
    this._dropFiles();
    this.setMode('page');
    initAiProtocol(this);
    // A document in the address is loaded by the protocol instead
    if (!hasUrlPayload()) this.loadFallbackDocument();
  }

  /** @private */
  _on(target, type, listener, options) {
    target.addEventListener(type, listener, options);
    this._listeners.push(() => target.removeEventListener(type, listener, options));
  }

  destroy() {
    for (const off of this._listeners.splice(0)) off();
    this._save.cancel();
    this._check.cancel();
    this._restartSoon.cancel();
    this.view.stop();
    this.stage.destroy();
    closeMenus();
  }

  /* ============================================================
   * WINDOW
   * ============================================================ */

  /** @private */
  _build() {
    const button = (name, tip, keys, onclick) => h('button.wr-icon-btn', { 'data-tip': tip, 'data-keys': keys, 'aria-label': tip, onclick }, icon(name));
    this.titleButton = h('button.wr-doc', { 'aria-haspopup': 'menu', onclick: () => openMenu(this.titleButton, this.documentMenu(), { title: 'Site' }) }, h('span'), icon('chevron-down', 16));
    this.tabs = Object.entries(MODES).map(([id, name], i) => h('button', {
      role: 'tab', data: { mode: id }, 'data-tip': name, 'data-keys': String(i + 1), onclick: () => this.setMode(id)
    }, icon(MODE_ICONS[id]), h('span', null, name)));
    this.undoButton = button('undo', 'Undo', 'Mod+Z', () => this.undo());
    this.redoButton = button('redo', 'Redo', 'Mod+Shift+Z', () => this.redo());
    this.problemButton = h('button.wr-btn.is-problems', { hidden: true, 'data-tip': 'Problems', 'data-keys': 'D', onclick: () => this.dock.toggle('problems') }, icon('problems'), h('span'));
    this.runButton = h('button.wr-btn.is-main.wr-run', { 'data-keys': 'Mod+Enter', 'data-tip': 'Run', onclick: () => this.toggleRun() }, icon('play'), h('span', null, 'Run'));
    this.moreButton = button('more', 'More', '', () => openMenu(this.moreButton, this.appMenu(), { align: 'end', title: 'Web Runner' }));
    this.sideButton = h('button.wr-icon-btn.wr-side-button', { 'data-keys': 'Mod+Shift+B', onclick: () => this._setSide('right') });
    this.top = h('header.wr-top', null,
      h('div.wr-top-side', null,
        h('span.wr-logo', { role: 'img', 'aria-label': 'CatWeb Web Runner' }, icon('logo', 24)), this.titleButton),
      h('div.wr-tabs.wr-modes', { role: 'tablist' }, this.tabs),
      h('div.wr-top-side.is-end', null, this.undoButton, this.redoButton, this.problemButton, this.runButton, this.sideButton, this.moreButton));

    this.railButtons = Object.entries(PANELS).map(([id, [name, shape]]) => h('button.wr-icon-btn', {
      data: { panel: id }, 'data-tip': name, 'data-tip-side': 'right', 'aria-label': name, onclick: () => this.openPanel(id, true)
    }, icon(shape, 20)));
    this.sidebarButton = h('button.wr-icon-btn', { 'data-keys': 'Mod+B', 'data-tip-side': 'right', onclick: () => this.toggleSidebar() });
    this.consoleButton = h('button.wr-icon-btn', { 'data-tip': 'Console', 'data-keys': 'C', 'data-tip-side': 'right', 'aria-label': 'Console', onclick: () => this.dock.toggle('console') }, icon('terminal', 20), h('span.wr-badge', { hidden: true }));
    this.rail = h('nav.wr-rail', { 'aria-label': 'Panels' }, this.railButtons, h('span.wr-rail-gap'), this.consoleButton,
      h('button.wr-icon-btn', { 'data-tip': 'Shortcuts', 'data-keys': '?', 'data-tip-side': 'right', 'aria-label': 'Shortcuts', onclick: () => openShortcuts() }, icon('help', 20)), this.sidebarButton);

    this.sideTitle = h('h2');
    this.sideBody = h('div.wr-side-content');
    this.sidebar = h('aside.wr-side.is-left', { 'aria-label': 'Sidebar' }, h('header.wr-side-head', null, this.sideTitle,
      h('button.wr-icon-btn.wr-phone-only', { 'aria-label': 'Close', onclick: () => this.toggleSidebar(false) }, icon('x'))), this.sideBody);
    this.editorBox = h('section.wr-editor', { 'aria-label': 'Editor' });
    this.divider = h('div.wr-divider', { role: 'separator', 'aria-label': 'Width of the preview' });
    this.divider.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const start = this.stage.el.offsetWidth;
      track(e, {
        move: (event, dx) => this.main.style.setProperty('--preview', `${Math.max(240, Math.min(this.main.clientWidth - 420, start - dx))}px`),
        end: () => { this._window.previewWidth = this.main.style.getPropertyValue('--preview'); this._saveWindow(); }
      });
    });
    if (this._window.previewWidth) requestAnimationFrame(() => this.main.style.setProperty('--preview', this._window.previewWidth));
    this.main = h('main.wr-main', null, this.rail, this.sidebar, h('div.wr-center', null, h('div.wr-work', null, this.editorBox, this.divider, this.stage.el), this.dock.el), this.properties.el);
    this.phoneBar = h('nav.wr-phone-bar', { 'aria-label': 'Panels' },
      Object.entries(PANELS).map(([id, [name, shape]]) => h('button', { data: { panel: id }, onclick: () => this.openPanel(id, true) }, icon(shape, 20), h('span', null, name))),
      h('button', { data: { panel: 'properties' }, onclick: () => this.toggleProperties() }, icon('edit', 20), h('span', null, 'Edit')),
      h('button', { data: { panel: 'console' }, onclick: () => this.dock.toggle('console') }, icon('terminal', 20), h('span', null, 'Console')),
      h('div.wr-bin', { 'aria-hidden': 'true' }, icon('trash', 20), h('span', null, 'Drop here to delete')));
    this.shade = h('div.wr-side-shade', { onclick: () => this._closeDrawers() });
    this.dropHint = h('div.wr-drop-hint', { hidden: true }, icon('open', 28), h('b', null, 'Drop a CatWeb file here'), h('span', null, 'A whole site or a snippet'));
    this.app = h('div.wr-app', { id: 'appContainer' }, this.top, this.main, this.phoneBar, this.shade, this.dropHint);
    this.root.append(this.app);
  }

  /** @private */
  _saveWindow() {
    storage.set(WINDOW, JSON.stringify(this._window));
  }

  /** @param {'page'|'blocks'|'code'|'json'} mode */
  setMode(mode) {
    if (!MODES[mode]) return;
    this.flush();
    const before = this.mode;
    this.mode = mode;
    this.app.dataset.mode = mode;
    for (const tab of this.tabs) tab.setAttribute('aria-selected', String(tab.dataset.mode === mode));
    const pane = this.editors[mode];
    this.editorBox.replaceChildren(...(pane ? [pane.el] : []));
    if (isPhone()) this.app.classList.remove('has-properties');
    this._showSides();
    if (mode !== before) for (const el of [pane?.el, this.stage.el, this.properties.el]) if (el?.offsetParent) enter(el);
    if ((mode === 'blocks' || mode === 'code') && this.store.doc) this._pickScript(before);
    this._showPanel();
    this._refreshEditor();
    this._syncSelecting();
    this.properties.refresh();
    this.stage.setZoom('fit');
    this._chrome?.();
    if (mode === 'json' && before !== 'json' && this.selection.last !== null) this.editors.json.reveal(this.store.index.node(this.selection.last)?.globalid);
  }

  /** Applies what is still being typed. */
  flush() {
    this.editors.code.flush();
    this.editors.blocks.flush();
  }

  /** @private The script that is open; the selected one or the first when there is none. */
  _pickScript() {
    const { index } = this.store;
    const selected = this.selection.keys.find((key) => isScript(index.node(key)));
    if (selected !== undefined && this.scriptKey !== selected) this.scriptKey = selected;
    if (this.scriptKey === null || !index.has(this.scriptKey)) this.scriptKey = index.scripts.length ? keyOf(index.scripts[0]) : null;
  }

  /** @param {'insert'|'layers'|'scripts'} panel */
  openPanel(panel, toggles = false) {
    if (toggles && this.panel === panel && this._sidebarOpen()) {
      this.toggleSidebar(false);
      return;
    }
    this.panel = panel;
    this.toggleSidebar(true);
    this._showPanel();
    if (panel === 'layers') this.panels.layers.reveal(this.selection.last);
  }

  /** @private */
  _showPanel() {
    const insert = this.inserts[this.mode];
    for (const button of [...this.railButtons, ...this.phoneBar.children]) {
      const id = button.dataset.panel;
      if (id === 'insert') button.hidden = !insert;
      button.setAttribute('aria-pressed', String(id === this.panel && this._sidebarOpen()));
    }
    const panel = this.panel === 'insert' ? insert : this.panels[this.panel];
    this.sideTitle.textContent = this.panel === 'insert' ? { page: 'Insert', blocks: 'Blocks', code: 'Commands' }[this.mode] : PANELS[this.panel][0];
    if (this.sideBody.firstElementChild !== panel.el) {
      this.sideBody.replaceChildren(panel.el);
      enter(panel.el);
    }
    panel.render?.();
    this._shownPanel = panel;
  }

  /**
   * @private
   * Which panels are open beside the work: insert, layers and scripts on the left, the
   * properties or the preview on the right.
   */
  _sides() {
    const { classList } = this.app;
    if (isPhone()) return { left: classList.contains('has-drawer'), right: classList.contains('has-properties') };
    if (isNarrow()) return { left: this._sideOf[this.mode] === 'left', right: this._sideOf[this.mode] === 'right' };
    return { left: this._window.sidebar, right: this._window[this.mode === 'page' ? 'properties' : 'preview'] };
  }

  /** @private @param {'left'|'right'} side */
  _setSide(side, open = !this._sides()[side]) {
    if (isPhone()) {
      this.app.classList.toggle('has-drawer', side === 'left' && open);
      this.app.classList.toggle('has-properties', side === 'right' && open);
    } else if (isNarrow()) {
      // There is only space for one of them
      if (open || this._sides()[side]) this._sideOf[this.mode] = open ? side : null;
    } else {
      this._window[side === 'left' ? 'sidebar' : this.mode === 'page' ? 'properties' : 'preview'] = open;
      this._saveWindow();
    }
    this._showSides();
    this._showPanel();
  }

  /** @private */
  _showSides() {
    const { left, right } = this._sides();
    const page = this.mode === 'page';
    this.app.classList.toggle('no-sidebar', !left);
    this.app.classList.toggle('no-properties', page && !right);
    this.app.classList.toggle('no-preview', !page && !right);
    const show = (button, open, name, shape, size) => {
      button.dataset.tip = `${open ? 'Hide' : 'Show'} the ${name}`;
      button.setAttribute('aria-label', button.dataset.tip);
      swapIcon(button, open ? `${shape}-on` : shape, size);
    };
    show(this.sidebarButton, left, 'sidebar', 'panel-left', 20);
    show(this.sideButton, right, page ? 'properties' : 'preview', 'panel-right', 18);
  }

  _sidebarOpen() {
    return this._sides().left;
  }

  toggleSidebar(open) {
    this._setSide('left', open);
  }

  toggleProperties(open) {
    this._setSide('right', open);
    this.properties.refresh();
  }

  togglePreview(open) {
    this._setSide('right', open);
  }

  /** @private */
  _closeDrawers() {
    this.app.classList.remove('has-drawer', 'has-properties');
    this._showPanel();
  }

  /** @private */
  _resized() {
    this._showSides();
    this._showPanel();
    if (this.stage.zoom === 'fit') this.stage.setZoom('fit');
  }

  /** @private */
  _applyTheme() {
    const { theme } = this._window;
    const light = theme === 'light' || (theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
  }

  setTheme(theme) {
    this._window.theme = theme;
    this._saveWindow();
    this._applyTheme();
  }

  /** @private Title, buttons and badges. */
  _updateChrome() {
    const { doc, index } = this.store;
    if (!doc) return;
    const name = this.documentName();
    this.titleButton.firstElementChild.textContent = name;
    document.title = `${name} – CatWeb Web Runner`;
    this.undoButton.disabled = !this.store.canUndo;
    this.redoButton.disabled = !this.store.canRedo;
    this.undoButton.dataset.tip = this.store.canUndo ? `Undo: ${this.store.undoLabel}` : 'Undo';
    this.redoButton.dataset.tip = this.store.canRedo ? `Redo: ${this.store.redoLabel}` : 'Redo';
    const running = this.view.running;
    this.app.classList.toggle('is-running', running);
    swapIcon(this.runButton, running ? 'stop' : 'play');
    this.runButton.lastElementChild.textContent = running ? 'Stop' : 'Run';
    this.runButton.dataset.tip = running ? 'Stop the scripts' : 'Run the scripts';
    this.stage.reload.hidden = !running;
    void index;
  }

  /** @private */
  _updateWindowBar() {
    const { doc } = this.store;
    if (isSite(doc)) {
      const slug = String(doc.title || 'site').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';
      this.stage.setTitle(doc.title || 'CatWeb site', `catweb://${slug}.rbx`);
    } else this.stage.setTitle('Snippet', 'catweb://snippet.rbx');
  }

  /* ---------------- hooks of the panels ---------------- */

  onCounts({ error, warn, problems }) {
    const badge = this.consoleButton?.querySelector('.wr-badge');
    if (badge) {
      badge.hidden = !(error + warn);
      badge.classList.toggle('is-problem', error + warn > 0);
    }
    this.problemButton.hidden = !problems;
    this.problemButton.lastElementChild.textContent = String(problems);
    this.problemButton.dataset.tip = problems === 1 ? '1 problem' : `${problems} problems`;
  }

  onDock() {
    this.consoleButton.setAttribute('aria-pressed', String(this.dock.isOpen));
  }

  onHover(key) {
    void key;
  }

  /* ============================================================
   * DOCUMENTS
   * ============================================================ */

  /** Opens the last document of this browser, or an example. Does nothing when one is open. */
  loadFallbackDocument() {
    if (this.store.doc) return;
    const saved = storage.get(LAST);
    let failed = false;
    if (saved) {
      try {
        const entry = JSON.parse(saved);
        if (entry?.json !== undefined) {
          if (this.loadDocument(JSON.parse(entry.json), { edit: entry.edit })) return;
        } else if (PRELOADED_SAMPLES[entry?.sampleKey]) {
          this.loadDocument(PRELOADED_SAMPLES[entry.sampleKey], { sampleKey: entry.sampleKey });
          return;
        }
      } catch (err) {
        failed = true;
        console.warn('[Web Runner] The last document could not be read:', err);
      }
    }
    const key = PRELOADED_SAMPLES[this.options.defaultSample] ? this.options.defaultSample : 'interactive_counter';
    // What could not be read stays saved until another document is opened
    this.loadDocument(PRELOADED_SAMPLES[key], { sampleKey: key, keepSaved: failed });
    if (failed) toast('Your last document could not be read', { kind: 'problem' });
  }

  /**
   * Opens a document.
   *
   * @param {string|object|Array} raw - CatWeb JSON
   * @param {object} [meta]
   * @param {string} [meta.sampleKey] - One of PRELOADED_SAMPLES
   * @param {boolean} [meta.fromUrl] - Comes from the page address
   * @param {boolean} [meta.edit] - Open it for editing instead of running it
   * @param {boolean} [meta.isNew] - Made from a template
   * @param {boolean} [meta.keepSaved] - Don't remember it for the next visit
   * @returns {boolean} False when the text is not valid JSON; the page before stays then
   */
  loadDocument(raw, meta = {}) {
    let doc = raw;
    if (typeof raw === 'string') {
      try {
        doc = JSON.parse(raw);
      } catch (err) {
        // Something has to be there while the text is being repaired
        this.loadFallbackDocument();
        if (meta.fromUrl) this._urlDocument = {};
        this._showBroken(raw, err);
        return false;
      }
    }
    if (!doc || typeof doc !== 'object') return false;
    this._archive();
    if (meta.fromUrl) this._urlDocument = doc;
    else this.leaveUrlDocument();
    this._sampleKey = meta.sampleKey ?? null;
    this._keepSaved = Boolean(meta.keepSaved);
    this._edited = Boolean(meta.isNew);
    this._wantsRun = !meta.edit;
    this.scriptKey = null;
    this.selection.keys = [];
    this.view.cookies.clear?.();
    this.dock.clear();
    this.store.load(doc);
    this.panels.layers.collapseForSize();
    if (!this._keepSaved) this._persist();
    return true;
  }

  /** @private The document that makes room stays in the browser when somebody worked on it. */
  _archive() {
    const { doc } = this.store;
    if (!doc || !this._edited || !rootsOf(doc).length) return;
    this.keepSite(this.documentName(), JSON.stringify(doc));
  }

  keepSite(name, json) {
    if (!keepSite({ name, json })) toast('This site is too large to be kept in the browser. Save it as a file.', { kind: 'problem' });
  }

  /** Reloading must not bring back the version from a link once something was changed. */
  leaveUrlDocument() {
    if (!this._urlDocument) return;
    this._urlDocument = null;
    removeUrlPayload();
  }

  /** @private */
  _persist() {
    if (this._keepSaved || !this.store.doc) return;
    try {
      const entry = this._sampleKey ? { sampleKey: this._sampleKey } : { json: JSON.stringify(this.store.doc), edit: !this._wantsRun };
      if (!storage.set(LAST, JSON.stringify(entry)) && !this._warned && !this._sampleKey) {
        this._warned = true;
        toast('This browser has no room to remember the site. Save it as a file.', { kind: 'problem' });
      }
    } catch {
      // Not serialisable: nothing to remember
    }
  }

  /** @private Text that isn't JSON is shown where it can be repaired. */
  _showBroken(text, err) {
    this.setMode('json');
    this.editors.json.showBroken(text, err);
    const at = locateJsonError(err, text);
    this.validationResult = { valid: false, format: 'unknown', errors: [{ code: 'JSON_SYNTAX_ERROR', path: '$', message: err.message, position: at?.position ?? null }], warnings: [] };
    this.dock.setProblems(this.validationResult.errors, []);
  }

  /** @private Everything that follows a change of the document. */
  _changed(change) {
    const { doc, index } = this.store;
    if (change.type !== 'load') {
      this._edited = true;
      this._sampleKey = null;
      this._keepSaved = false;
      this.leaveUrlDocument();
      this._save();
    }
    this.selection.prune(index);
    if (this.scriptKey !== null && !index.has(this.scriptKey)) this.scriptKey = null;
    if ((this.mode === 'blocks' || this.mode === 'code') && this.scriptKey === null) this._pickScript();
    if (change.type === 'load') {
      this._validate();
      this._updateWindowBar();
      this._show({ run: this._wantsRun, first: true });
      this._syncSelecting();
      this.stage.setZoom(this.stage.zoom);
    } else {
      this._check();
      this._updateWindowBar();
      this._follow(change);
    }
    this._refreshEditor(change.origin);
    this._shownPanel?.render?.();
    this.properties.refresh();
    this.stage.refresh();
    this._chrome();
  }

  /** @private The page follows an edit: at once where it can, with a restart where scripts are involved. */
  _follow(change) {
    const before = change.before;
    const redraw = !this.view.repaired && (before?.background !== this.store.doc?.background && rootsOf(this.store.doc).some((node) => isModifier(node)));
    if (!redraw && this.view.update(this.store.doc)) return;
    if (this.view.running) {
      // Elements are drawn right away while editing on the page, scripts wait for a pause in typing
      if (this.mode === 'page') this._show({ run: true });
      else this._restartSoon();
    } else this._show({ run: false });
  }

  /** @private */
  _show({ run, first = false }) {
    this._restartSoon.cancel();
    const valid = this.validationResult?.valid !== false;
    this.editors.blocks.clearErrors();
    this.view.show(this.store.doc, { run, valid, keepScroll: !first });
    this._chrome();
  }

  /** @private */
  _rendered() {
    const { doc } = this.store;
    this.stage.canvas.classList.toggle('cw-inspect-mode', this.stage.selecting);
    if (drawsSomething(doc)) this.stage.setNote();
    else if (this.store.index.scripts.length) this.stage.setNote(h('span', null, 'This document only has scripts, so there is nothing to see.'), h('button.wr-btn', { onclick: () => this.setMode('blocks') }, 'Show the scripts'));
    else this.stage.setNote(h('span', null, 'An empty page'), h('button.wr-btn', { onclick: () => { this.setMode('page'); this.openPanel('insert'); } }, icon('plus'), 'Insert an element'));
    this.stage.refresh();
  }

  /** @private */
  _refreshEditor(origin) {
    const pane = this.editors[this.mode];
    if (!pane || !this.store.doc) return;
    for (const sync of this._pickers) sync();
    if (origin === this.mode) return;
    pane.refresh();
  }

  /** @private */
  _validate() {
    this._check.cancel();
    const { doc } = this.store;
    const result = validateCatWeb(doc);
    const before = this.validationResult;
    this.validationResult = result;
    this.currentFormat = result.format;
    // An empty page is how every site starts
    const warnings = (result.warnings ?? []).filter((warning) => !['EMPTY_WEBCONTENT', 'EMPTY_SNIPPET'].includes(warning.code));
    const errors = (result.errors ?? []).filter((error) => error.code !== 'EMPTY_SNIPPET');
    const marks = new Map();
    for (const problem of [...errors, ...warnings]) {
      const { node, event, action } = nodeAtPath(doc, problem.path);
      problem.where = node ? nameOf(node) : 'Site';
      const block = action ?? event;
      if (block && !marks.has(block) && errors.includes(problem)) marks.set(block, problem.message);
    }
    this.editors.blocks.setMarks(marks);
    this.dock.setProblems(errors, warnings);
    // The preview of a document with errors is a repaired copy, so it has to be drawn again
    if (before && this.view.live && result.valid !== !this.view.repaired) this._show({ run: this.view.running });
  }

  documentName() {
    const { doc } = this.store;
    if (isSite(doc)) return String(doc.title || 'Untitled');
    return rootsOf(doc)[0] ? nameOf(rootsOf(doc)[0]) : 'Snippet';
  }

  /** @private Name for files. */
  _fileName() {
    return this.documentName().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'site';
  }

  pageIsDark() {
    const color = isSite(this.store.doc) ? this.store.doc.background ?? '#ffffff' : '#0f0f11';
    const [, r, g, b] = /^#?(..)(..)(..)/.exec(color) ?? [];
    return r === undefined || 0.299 * parseInt(r, 16) + 0.587 * parseInt(g, 16) + 0.114 * parseInt(b, 16) < 128;
  }

  turnIntoSite() {
    const roots = rootsOf(this.store.doc);
    this.store.commit({ favicon: '16944769468', title: 'My site', background: this.stage.canvasStage.style.backgroundColor === 'rgb(255, 255, 255)' ? '#ffffff' : '#111114', webcontent: roots }, { label: 'Turn into a site' });
  }

  fixProblems() {
    const before = this.validationResult.errors.length;
    this.store.commit(repair(this.store.doc), { label: 'Fix problems' });
    this._validate();
    const left = this.validationResult.errors.length;
    toast(left ? `Fixed ${before - left}. ${left} need your decision.` : 'All problems are fixed', { action: { label: 'Undo', run: () => this.undo() } });
  }

  /** Goes to what a problem is about. */
  showProblem(problem) {
    if (problem.code === 'JSON_SYNTAX_ERROR') {
      this.setMode('json');
      if (problem.position !== null) this.editors.json.editor.select(problem.position);
      return;
    }
    const { node, event, action } = nodeAtPath(this.store.doc, problem.path);
    if (!node) {
      this.setMode('page');
      this.selection.clear();
      return;
    }
    if (event) this.openEvent(keyOf(node), event, action);
    else if (isScript(node)) this.openScript(keyOf(node));
    else {
      this.setMode('page');
      this.selection.set([keyOf(node)]);
    }
  }

  /* ============================================================
   * RUNNING
   * ============================================================ */

  toggleRun(run = !this.view.running) {
    this.flush();
    this._wantsRun = run;
    if (run) {
      this.dock.clear();
      this._show({ run: true });
    } else this._show({ run: false });
    this._syncSelecting();
    this.dock.render();
    this._save();
    this._chrome();
  }

  /** Runs every script from the start. */
  restart() {
    if (!this.store.doc) return;
    this.flush();
    this._wantsRun = true;
    this._show({ run: true });
    this._syncSelecting();
    this._log({ level: 'info', message: 'Started again', time: Date.now() });
  }

  /** @private While a page runs, clicks belong to the page. */
  _syncSelecting() {
    this.setSelecting(this.mode === 'page' && !this.view.running);
  }

  setSelecting(on) {
    this.stage.setSelecting(on);
  }

  /** Runs one event right now, also when the page was stopped. */
  runEvent(event) {
    if (!this.view.running) this.toggleRun(true);
    this.dock.open('console');
    this.view.runEvent(event);
  }

  toggleAudio() {
    this.audioEnabled = !this.audioEnabled;
    this.view.setAudio(this.audioEnabled);
    toast(this.audioEnabled ? 'Sound is on' : 'Sound is off');
  }

  /** @private */
  _log(entry) {
    this.dock.add(entry);
    if (entry.level === 'error' && this.mode === 'blocks') this.editors.blocks.markError(entry.actionGid || entry.eventGid, entry.message);
  }

  /** @private A block has just run. */
  _ran(action, event) {
    const pane = this.editors[this.mode];
    if (!pane?.flash) return;
    const block = this._blockOf(action?.globalid);
    if (block) pane.flash(block);
    void event;
  }

  /** @private Block of the document with this ID. */
  _blockOf(id) {
    if (!id) return null;
    if (this._blocksOf !== this.store.doc) {
      this._blocksOf = this.store.doc;
      this._blocks = new Map();
      for (const script of this.store.index.scripts) {
        for (const event of eventsOf(script)) {
          for (const block of [event, ...(Array.isArray(event?.actions) ? event.actions : [])]) if (block?.globalid && !this._blocks.has(block.globalid)) this._blocks.set(block.globalid, { block, script, event });
        }
      }
    }
    return this._blocks.get(id)?.block ?? null;
  }

  /** @private Scripts can change the title and the background of the page. */
  _pageChanged(key, value) {
    if (key === 'title') this.stage.setTitle(value);
    if (key === 'background_color') this.stage.canvasStage.style.backgroundColor = value;
  }

  /* ============================================================
   * SCRIPTS
   * ============================================================ */

  openScript(key, mode = this.mode === 'code' ? 'code' : 'blocks') {
    this.flush();
    this.scriptKey = key;
    this.selection.set([key], 'script');
    if (this.mode !== mode) this.setMode(mode);
    else this._refreshEditor();
    this.panels.scripts.render();
    if (isPhone()) this._closeDrawers();
  }

  /** Opens the script at an event or one of its blocks. */
  openEvent(key, event, action = null) {
    this.openScript(key);
    this.editors[this.mode].reveal?.(action ?? event);
  }

  revealBlock(id) {
    if (!this._blockOf(id)) return;
    const { block, script, event } = this._blocks.get(id);
    this.openEvent(keyOf(script), event, block === event ? null : block);
  }

  newScript() {
    const used = this.edit.freshIds();
    const script = { class: 'script', globalid: newId(used), alias: this.edit.uniqueName('script'), enabled: 'true', content: [] };
    this.store.commit(insertNodes(this.store.doc, this.store.index, null, undefined, [script]), { label: 'New script' });
    this.openScript(keyOf(script));
    return keyOf(script);
  }

  /** Adds "When this is pressed" to the first script, or makes one. */
  addEventFor(node, id) {
    const { index } = this.store;
    const used = this.edit.freshIds();
    let script = this.scriptKey !== null && index.has(this.scriptKey) ? index.node(this.scriptKey) : index.scripts[0];
    let { doc } = this.store;
    if (!script) {
      script = { class: 'script', globalid: newId(used), alias: 'script', enabled: 'true', content: [] };
      doc = insertNodes(doc, index, null, undefined, [script]);
    }
    const events = eventsOf(script);
    const event = makeEvent(id, newId(used), [node.globalid], {});
    Object.assign(event, freePlace(events));
    const next = patched(script, { content: [...events, event] });
    const place = new index.constructor(doc);
    this.store.commit(replaceNode(doc, place, keyOf(script), next), { label: 'Add an event' });
    this.openEvent(keyOf(next), event);
  }

  /** Names of the variables in all scripts, for suggestions. */
  variableNames(exceptKey = null) {
    return [...variablesOf(this.store.index.scripts.filter((script) => keyOf(script) !== exceptKey)).keys()].filter((name) => !name.startsWith('l!') && !name.startsWith('o!'));
  }

  /** Button that shows the open script and lets another one be picked. */
  scriptPicker() {
    const label = h('span');
    const el = h('button.wr-script-picker', { 'aria-haspopup': 'menu', onclick: () => {
      const { index } = this.store;
      openMenu(el, [
        ...index.scripts.map((script) => ({ label: nameOf(script), icon: 'script', checked: keyOf(script) === this.scriptKey, action: () => this.openScript(keyOf(script)) })),
        'line', { label: 'New script', icon: 'plus', action: () => this.newScript() },
        this.scriptKey !== null && { label: 'More', icon: 'more', items: () => this.scriptMenu(this.scriptKey) }
      ], { title: 'Scripts' });
    } }, icon('script', 16), label, icon('chevron-down', 16));
    this._pickers.push(() => { label.textContent = this.scriptKey === null || !this.store.index.has(this.scriptKey) ? 'No script' : nameOf(this.store.index.node(this.scriptKey)); });
    return el;
  }

  scriptMenu(key, { rename } = {}) {
    const node = this.store.index.node(key);
    if (!node) return null;
    const on = node.enabled !== 'false';
    return [
      { label: 'Open as blocks', icon: 'blocks', action: () => this.openScript(key, 'blocks') },
      { label: 'Open as code', icon: 'code', action: () => this.openScript(key, 'code') },
      'line',
      rename && { label: 'Rename', icon: 'edit', keys: 'F2', action: rename },
      { label: on ? 'Turn off' : 'Turn on', icon: on ? 'eye-off' : 'eye', action: () => this.edit.set({ enabled: on ? 'false' : 'true' }, { keys: [key], label: on ? 'Turn the script off' : 'Turn the script on' }) },
      { label: 'Duplicate', icon: 'duplicate', action: () => { this.selection.set([key]); this.edit.duplicate(); } },
      { label: 'Copy', icon: 'copy', action: () => { this.selection.set([key]); this.edit.copy(); } },
      'line',
      { label: 'Delete', icon: 'trash', danger: true, action: async () => {
        const count = eventsOf(node).length;
        if (count > 2 && !await confirm({ title: `Delete ${nameOf(node)}?`, text: `The script has ${count} events.` })) return;
        this.edit.remove([key]);
      } }
    ];
  }

  /* ============================================================
   * MENUS
   * ============================================================ */

  documentMenu() {
    const site = isSite(this.store.doc);
    return [
      { label: 'New…', icon: 'plus', action: () => openStart(this, 'new') },
      { label: 'Your sites', icon: 'page', action: () => openStart(this, 'mine') },
      { label: 'Examples', icon: 'layers', action: () => openStart(this, 'examples') },
      { label: 'Open a file', icon: 'open', action: () => this.pickFile() },
      'line',
      { label: 'Copy for CatWeb', icon: 'copy', hint: 'Paste it into the import of the game', action: () => this.copyForGame() },
      namedVariables(this.store.index.scripts).length > 0 && { label: 'Copy with numbered variables', icon: 'variable', hint: 'Roblox can censor their names', action: () => this.copyForGame({ numbers: true }) },
      { label: 'Save as a file', icon: 'download', keys: 'Mod+S', action: () => this.saveFile() },
      { label: 'Copy a link', icon: 'share', action: () => copyShareLink(this) },
      { label: 'Save a picture', icon: 'camera', action: () => exportPicture(this, this._fileName()) },
      'line',
      { label: site ? 'Site settings' : 'Snippet', icon: 'site', action: () => { this.setMode('page'); this.selection.clear(); this.toggleProperties(true); } }
    ];
  }

  siteMenu() {
    return [
      { label: 'Copy for CatWeb', icon: 'copy', action: () => this.copyForGame() },
      { label: 'Save as a file', icon: 'download', keys: 'Mod+S', action: () => this.saveFile() },
      { label: 'Copy a link', icon: 'share', action: () => copyShareLink(this) },
      'line',
      { label: 'Paste', icon: 'paste', keys: 'Mod+V', action: () => this.pasteFromClipboard() },
      { label: 'Select everything', icon: 'target', keys: 'Mod+A', action: () => { this.selection.clear(); this.edit.selectAll(); } }
    ];
  }

  appMenu() {
    const { store } = this;
    const preview = this._sides().right;
    return [
      // The bar of a phone has no space for them
      ...(isPhone() ? [
        { label: 'Undo', icon: 'undo', hint: store.undoLabel, disabled: !store.canUndo, action: () => this.undo() },
        { label: 'Redo', icon: 'redo', hint: store.redoLabel, disabled: !store.canRedo, action: () => this.redo() },
        'line'
      ] : []),
      { label: this.audioEnabled ? 'Turn the sound off' : 'Turn the sound on', icon: this.audioEnabled ? 'sound' : 'sound-off', keys: 'M', action: () => this.toggleAudio() },
      { label: 'Run from the start', icon: 'restart', keys: 'R', action: () => this.restart() },
      this.mode !== 'page' && !isPhone() && { label: preview ? 'Hide the preview' : 'Show the preview', icon: 'eye', keys: 'Mod+Shift+B', action: () => this.togglePreview() },
      'line',
      { label: 'Theme', icon: document.documentElement.dataset.theme === 'light' ? 'sun' : 'moon', items: ['system', 'dark', 'light'].map((theme) => ({ label: { system: 'Like the system', dark: 'Dark', light: 'Light' }[theme], checked: this._window.theme === theme, action: () => this.setTheme(theme) })) },
      { label: 'Shortcuts', icon: 'keyboard', keys: '?', action: () => openShortcuts() },
      { label: 'Use it from a script', icon: 'terminal', action: () => openAutomation() },
      { label: 'CatWeb Docs', icon: 'external', action: () => window.open('https://github.com/Mailo037/catweb-docs', '_blank', 'noopener') }
    ];
  }

  /** What can be done to the selected elements. */
  elementMenu({ x, y, rename } = {}) {
    const { edit, selection, store } = this;
    const keys = edit.targets;
    const insertItems = (list) => list.map((item) => ({ label: item.name, icon: item.icon, action: () => this.afterInsert(edit.insertTemplate(item)) }));
    const insert = { label: 'Insert', icon: 'plus', items: () => [...insertItems(ELEMENTS.filter((item) => item.id !== 'folder')), 'line', ...insertItems(LAYOUTS), 'line', ...insertItems(COMPONENTS)] };
    if (!keys.length) return [insert, { label: 'Paste', icon: 'paste', keys: 'Mod+V', action: () => this.pasteFromClipboard() }, { label: 'Select everything', icon: 'target', keys: 'Mod+A', action: () => edit.selectAll() }];
    const nodes = keys.map((key) => store.index.node(key));
    const [node] = nodes;
    const single = nodes.length === 1;
    if (single && isScript(node)) return this.scriptMenu(keys[0], { rename });
    const hidden = nodes.every((item) => item.visible === 'false');
    const kinds = single ? relativesOf(String(node.class)).filter((cls) => cls !== node.class) : [];
    const under = x !== undefined ? this.stage._stack(x, y).map((el) => this.view.keyAt(el)).filter((key, i, all) => key !== undefined && all.indexOf(key) === i) : [];
    return [
      under.length > 1 && { label: 'Select', icon: 'target', items: () => under.slice(0, 14).map((key) => ({ label: nameOf(store.index.node(key)), icon: classOf(store.index.node(key)).icon, checked: selection.has(key), action: () => selection.set([key]) })) },
      single && holdsChildren(node) && insert,
      'line',
      { label: 'Cut', icon: 'cut', keys: 'Mod+X', action: () => edit.cut() },
      { label: 'Copy', icon: 'copy', keys: 'Mod+C', action: () => edit.copy() },
      { label: 'Paste', icon: 'paste', keys: 'Mod+V', action: () => this.pasteFromClipboard() },
      { label: 'Duplicate', icon: 'duplicate', keys: 'Mod+D', action: () => edit.duplicate() },
      'line',
      single && rename && { label: 'Rename', icon: 'edit', keys: 'F2', action: rename },
      { label: hidden ? 'Show' : 'Hide', icon: hidden ? 'eye' : 'eye-off', action: () => edit.toggleVisible(keys) },
      kinds.length > 0 && { label: 'Turn into', icon: 'convert', items: () => kinds.map((cls) => ({ label: classOf({ class: cls }).name, icon: classOf({ class: cls }).icon, action: () => edit.turnInto(cls, keys) })) },
      { label: 'Arrange', icon: 'front', items: () => [
        { label: 'Bring to front', icon: 'front', action: () => edit.restack('front') },
        { label: 'Bring forward', icon: 'arrow-up', keys: ']', action: () => edit.restack('forward') },
        { label: 'Send backward', icon: 'arrow-down', keys: '[', action: () => edit.restack('backward') },
        { label: 'Send to back', icon: 'back', action: () => edit.restack('back') },
        'line',
        { label: 'Fill the space', icon: 'fit', action: () => edit.fillParent() }
      ] },
      { label: 'Put into', icon: 'frame', items: () => [
        { label: 'Frame', icon: 'frame', keys: 'Mod+G', action: () => edit.wrap() },
        { label: 'Row or column', icon: 'list-layout', action: () => edit.wrap('UIListLayout') },
        { label: 'Grid', icon: 'grid-layout', action: () => edit.wrap('UIGridLayout') }
      ] },
      single && Array.isArray(node.children) && node.children.some((child) => child && !isModifier(child)) && { label: 'Take out of the frame', icon: 'fit', keys: 'Mod+Shift+G', action: () => edit.unwrap(keys[0]) },
      single && node.globalid && { label: 'Copy the ID', icon: 'attribute', hint: String(node.globalid), action: async () => { if (await copyText(String(node.globalid))) toast('ID copied'); } },
      'line',
      { label: 'Delete', icon: 'trash', keys: 'Delete', danger: true, action: () => edit.remove(keys) }
    ];
  }

  /** Text elements can be written into right after they were inserted. */
  afterInsert(nodes) {
    const [node] = nodes;
    if (isPhone()) this._closeDrawers();
    if (node?.class === 'script') {
      this.openScript(keyOf(node));
      return;
    }
    if (this.view.running && this.mode === 'page') this.setSelecting(true);
    if (this.panel === 'layers') this.panels.layers.reveal(keyOf(node));
  }

  /** @private */
  _selected(origin) {
    const { index } = this.store;
    if (origin !== 'layers' && this.panel === 'layers' && this.selection.last !== null) this.panels.layers.reveal(this.selection.last);
    else if (this.panel === 'layers') this.panels.layers._drawn();
    if (this.panel === 'scripts') this.panels.scripts.render();
    const script = this.selection.keys.find((key) => isScript(index.node(key)));
    if (script !== undefined && origin !== 'script' && (this.mode === 'blocks' || this.mode === 'code') && this.scriptKey !== script) {
      this.scriptKey = script;
      this._refreshEditor();
    }
    if (this.mode === 'json' && this.selection.last !== null && !isTyping(document.activeElement)) this.editors.json.reveal(index.node(this.selection.last)?.globalid);
    this.properties.refresh();
    this.stage.refresh();
  }

  /* ============================================================
   * FILES AND CLIPBOARD
   * ============================================================ */

  pickFile() {
    const input = h('input', { type: 'file', accept: '.json,.txt,application/json' });
    input.addEventListener('change', () => { if (input.files[0]) this.openFile(input.files[0]); });
    input.click();
  }

  async openFile(file) {
    let text;
    try {
      text = await file.text();
    } catch {
      toast(`${file.name} could not be read`, { kind: 'problem' });
      return;
    }
    if (this.loadDocument(text)) toast(`Opened ${file.name}`);
    else toast(`${file.name} has a mistake in its JSON`, { kind: 'problem' });
  }

  saveFile() {
    this.flush();
    saveFile(`${this._fileName()}.json`, JSON.stringify(this.store.doc, null, 2), 'application/json');
  }

  /**
   * Copies the site so that it can be pasted into the game.
   * @param {boolean} [numbers] - With numbers instead of the names of variables
   */
  async copyForGame({ numbers = false } = {}) {
    this.flush();
    this._validate();
    const errors = this.validationResult.errors.length;
    let { doc } = this.store;
    const { scripts } = this.store.index;
    const named = namedVariables(scripts);
    if (numbers && named.length) numberVariables(scripts).scripts.forEach((script, i) => { doc = replaceNode(doc, new DocumentIndex(doc), keyOf(scripts[i]), patched(scripts[i], { content: script.content })); });
    if (!await copyText(JSON.stringify(doc))) {
      toast('The browser didn’t allow the clipboard. Save it as a file instead.', { kind: 'problem', action: { label: 'Save', run: () => this.saveFile() } });
      return;
    }
    if (errors) toast(`Copied, but CatWeb may refuse it: ${errors === 1 ? '1 problem' : `${errors} problems`}`, { kind: 'problem', action: { label: 'Show', run: () => this.dock.open('problems') } });
    else if (named.length && !numbers) toast(`Copied. Roblox can censor names like “${named[0].replace(/^[lo]!/, '')}”.`, { action: { label: 'Use numbers', run: () => this.copyForGame({ numbers: true }) } });
    else toast(numbers ? 'Copied with numbers as names. Paste it into the import of CatWeb.' : 'Copied. Paste it into the import of CatWeb.');
  }

  /** @private */
  _dropFiles() {
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].some((type) => type === 'Files' || type === 'text/plain');
    this._on(document, 'dragenter', (e) => {
      if (!hasFiles(e)) return;
      depth++;
      this.dropHint.hidden = false;
    });
    this._on(document, 'dragleave', () => { if (--depth <= 0) { depth = 0; this.dropHint.hidden = true; } });
    this._on(document, 'dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    this._on(document, 'drop', (e) => {
      depth = 0;
      this.dropHint.hidden = true;
      if (!hasFiles(e)) return;
      e.preventDefault();
      const file = e.dataTransfer.files?.[0];
      const text = e.dataTransfer.getData?.('text');
      if (file) this.openFile(file);
      else if (/^\s*[[{]/.test(text ?? '')) this._openText(text);
    });
  }

  /** @private */
  _openText(text) {
    if (this.loadDocument(text)) toast('Opened the pasted JSON');
    else toast('The pasted text has a mistake in its JSON', { kind: 'problem' });
  }

  /** @private */
  _paste(e) {
    if (isTyping(e.target) || dialogOpen()) return;
    const text = e.clipboardData?.getData('text') ?? '';
    if (this.mode === 'blocks' && this.editors.blocks.paste(text)) {
      e.preventDefault();
      return;
    }
    if (!/^\s*[[{]/.test(text)) return;
    e.preventDefault();
    this.pasteText(text);
  }

  /** Elements go into the open page, whole sites are opened. */
  pasteText(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      this._openText(text);
      return;
    }
    const nodes = nodesFromText(text);
    if (isSite(parsed) || !nodes.length || (this.view.running && !this.stage.selecting) || !rootsOf(this.store.doc).length && !isSite(this.store.doc)) {
      this._openText(text);
      return;
    }
    this.edit.paste(nodes);
  }

  async pasteFromClipboard() {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      text = this.edit.clipboard ?? '';
    }
    if (/^\s*[[{]/.test(text)) this.pasteText(text);
    else toast('There are no CatWeb elements in the clipboard');
  }

  /* ============================================================
   * KEYBOARD
   * ============================================================ */

  undo() {
    this.flush();
    if (this.store.undo()) this._chrome();
  }

  redo() {
    if (this.store.redo()) this._chrome();
  }

  /**
   * @private
   * Keys belong to the control with the focus, but only when somebody went there with the
   * keyboard. After a click on a button, the keys still move and delete what is selected.
   */
  _followFocus() {
    let pressing = false;
    this._on(document, 'pointerdown', () => { pressing = true; }, true);
    this._on(document, 'keydown', () => { pressing = false; }, true);
    this._on(window, 'click', () => { pressing = false; });
    this._on(document, 'focusin', (e) => {
      if (pressing) this._clicked.add(e.target);
      // A menu gives the focus back to the button that was clicked
      else if (!e.relatedTarget?.closest?.('.wr-menu')) this._clicked.delete(e.target);
    });
  }

  /** @private */
  _key(e) {
    if (e.defaultPrevented || dialogOpen()) return;
    const mod = e.ctrlKey || e.metaKey;
    const typing = isTyping(e.target);
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

    // These work everywhere
    if (mod && !e.altKey) {
      const everywhere = {
        s: () => this.saveFile(), b: () => this._setSide(e.shiftKey ? 'right' : 'left'), Enter: () => (this.mode === 'json' && this.editors.json.isDirty ? this.editors.json.apply() : this.toggleRun())
      }[key];
      if (everywhere) {
        e.preventDefault();
        everywhere();
        return;
      }
    }
    if (typing) {
      if (!mod || !['z', 'y'].includes(key) || !restsIn(e.target)) return;
      e.target.blur();
    }
    const control = e.target.closest?.(CONTROLS);
    if (!mod && control && CONTROL_KEYS.includes(e.key) && !this._clicked.has(control)) return;
    // A page that listens for a key gets it, and not the button that was clicked before
    if (!mod && this.view.running && !this.stage.selecting && this.runtime?.listensForKey?.(e)) {
      if (control) e.preventDefault();
      return;
    }
    if (this.mode === 'blocks' && this.editors.blocks.onKey(e)) {
      e.preventDefault();
      return;
    }
    const command = mod ? this._modCommand(key, e) : e.altKey ? null : this._command(key, e);
    if (command) {
      e.preventDefault();
      command();
    }
  }

  /** @private */
  _modCommand(key, e) {
    const page = this.mode === 'page';
    const some = this.selection.size > 0;
    return {
      z: () => (e.shiftKey ? this.redo() : this.undo()),
      y: () => this.redo(),
      ...(page ? {
        a: () => this.edit.selectAll(),
        ...(some ? {
          c: () => this.edit.copy(), x: () => this.edit.cut(), d: () => this.edit.duplicate(),
          g: () => (e.shiftKey ? this.edit.unwrap() : this.edit.wrap())
        } : {})
      } : {})
    }[key];
  }

  /** @private */
  _command(key, e) {
    const page = this.mode === 'page';
    const step = e.shiftKey ? 10 : 1;
    const moving = page && this.selection.size && !(this.view.running && !this.stage.selecting);
    if (e.code === 'Digit2' && e.shiftKey) return () => this.stage.zoomToSelection();
    return {
      ...(moving ? {
        ArrowLeft: () => this.edit.nudge(-step, 0), ArrowRight: () => this.edit.nudge(step, 0), ArrowUp: () => this.edit.nudge(0, -step), ArrowDown: () => this.edit.nudge(0, step),
        Delete: () => this.edit.remove(), Backspace: () => this.edit.remove(), Escape: () => this.edit.selectParent(),
        ']': () => this.edit.restack('forward'), '[': () => this.edit.restack('backward'),
        Enter: () => { if (this.selection.size === 1) this.stage.editText(this.selection.last); },
        F2: () => { this.openPanel('layers'); this.panels.layers.rename(this.selection.last); }
      } : {}),
      ' ': () => { if (page || this.stage.zoom !== 'fit') this.stage.setPanning(true); },
      1: () => this.setMode('page'), 2: () => this.setMode('blocks'), 3: () => this.setMode('code'), 4: () => this.setMode('json'),
      p: () => this.setMode('page'), b: () => this.setMode('blocks'), k: () => this.setMode('code'), e: () => this.setMode('json'),
      v: () => page && this.setSelecting(!this.stage.selecting), i: () => page && this.setSelecting(!this.stage.selecting),
      c: () => this.dock.toggle('console'), d: () => this.dock.toggle('problems'), r: () => this.restart(), m: () => this.toggleAudio(), s: () => copyShareLink(this),
      0: () => this.stage.setZoom('fit'), '+': () => this.stage.step(1), '=': () => this.stage.step(1), '-': () => this.stage.step(-1), '?': () => openShortcuts()
    }[key];
  }

  /* ---------------- kept for programs that use the app ---------------- */

  setZoom(zoom) { this.stage.setZoom(zoom); }
  showToast(text, kind) { toast(text, { kind: kind === 'error' || kind === 'warning' ? 'problem' : 'info' }); }
  toggleDiagnostics(show = !(this.dock.isOpen && this.dock.tab === 'problems')) { if (show) this.dock.open('problems'); else this.dock.close(); }
  toggleConsole(show = !this.dock.isOpen) { if (show) this.dock.open('console'); else this.dock.close(); }
  copyShareLink() { return copyShareLink(this); }

  /** Selects an element by its `globalid`. */
  selectElement(id) {
    const node = this.store.index.byId.get(String(id));
    if (!node) return false;
    this.selection.set([keyOf(node)]);
    return true;
  }
}

function readJson(key) {
  try {
    return JSON.parse(storage.get(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.body !== undefined) {
  const start = () => {
    if (window.__CATWEB_APP__ || !document.body?.hasAttribute?.('data-web-runner')) return;
    const app = new CatWebRunnerApp(document.body);
    window.__CATWEB_APP__ = app;
    app.init();
  };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start);
  else start();
}
