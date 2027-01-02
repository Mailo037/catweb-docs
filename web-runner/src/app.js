/**
 * CatWeb Web Runner: builds, runs and checks CatWeb sites in the browser.
 *
 * This file holds the window together: which panels are open, which document is loaded and
 * whether it runs. What the panels do is in src/studio/.
 */

import { hasUrlPayload, initAiProtocol } from './api_protocol.js';
import { actionsOf, documentName, eventsOf, insertNodes, isModifier, isScript, isSite, keyOf, nameOf, newId, patched, reconcile, replaceNode, rootsOf } from './model/document.js';
import { classOf, holdsChildren, relativesOf } from './model/element_schema.js';
import { findJsonError } from './model/json_errors.js';
import { robloxImage } from './roblox_images.js';
import { nodeAtPath, repair } from './model/repair.js';
import { PRELOADED_SAMPLES } from './model/samples.js';
import { DocumentStore } from './model/store.js';
import { COMPONENTS, ELEMENTS, LAYOUTS } from './model/templates.js';
import { limitOf } from './scripting/block_edit.js';
import { fillWords } from './scripting/block_words.js';
import { makeEvent } from './scripting/blocks.js';
import { freePlace, SourceCache } from './scripting/code_sync.js';
import { namedVariables, variablesOf } from './scripting/variables.js';
import { BlockEditor } from './studio/block_editor.js';
import { BlockPalette } from './studio/block_palette.js';
import { CodeEditor } from './studio/code_editor.js';
import { CodeReference } from './studio/code_reference.js';
import { codeStorage } from './studio/code_storage.js';
import { copyShareLink, exportPicture, openAutomation, openShortcuts, openStart } from './studio/dialogs.js';
import { Dock } from './studio/dock.js';
import { Documents } from './studio/documents.js';
import { Editing } from './studio/editing.js';
import { InsertPanel } from './studio/insert.js';
import { JsonEditor } from './studio/json_editor.js';
import { LayersPanel } from './studio/layers.js';
import { PageView, drawsSomething } from './studio/page_view.js';
import { PropertiesPanel } from './studio/properties.js';
import { Selection } from './studio/selection.js';
import { Stage } from './studio/stage.js';
import { restsIn, takeTyped } from './ui/fields.js';
import { copyText, debounce, enter, h, icon, isNarrow, isPhone, isTyping, perFrame, storage, swapIcon, track } from './ui/dom.js';
import { confirm, dialogOpen, toast } from './ui/dialog.js';
import { closeMenus, contextMenu, menuOpen, openMenu } from './ui/menu.js';
import { divider } from './ui/divider.js';
import { movable } from './ui/hold.js';
import { pullable } from './ui/sheet.js';
import { initTooltips } from './ui/tooltip.js';
import { validateCatWeb } from './validator.js';

export { PRELOADED_SAMPLES };

/** localStorage key of the window. */
const WINDOW = 'catweb-runner:window';
/** Parts of the window that can be made wider: [variable, least, most] */
const WIDTHS = { leftWidth: ['--left', 190, 520], rightWidth: ['--right', 230, 560], previewWidth: ['--preview', 240, 2400], paletteWidth: ['--palette', 190, 520] };
/** Where the templates, the icons and the sounds are when they don't lie next to the app. */
const WEBSITE = 'https://mailo037.github.io/catweb-docs/';

const MODES = { page: 'Page', blocks: 'Blocks', code: 'Code', json: 'JSON' };
/** What can be added, in each mode that has such a list: to the page, and to a script */
const LISTS = { page: 'Add', blocks: 'Blocks', code: 'Commands' };
/** The links of the rail: [name, icon, folder of the website] */
const LINKS = [['Templates', 'grid', 'library'], ['Assets', 'image', 'asset-library']];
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
    this.documents = new Documents(this);
    this.sources = new SourceCache(codeStorage(this));
    this.mode = 'page';
    /** The panel that is open in each mode. */
    this._panelOf = { page: 'layers', blocks: 'insert', code: 'insert', json: 'layers' };
    /** Buttons for blocks and code, in the bar of both editors */
    this._switches = [];
    this.scriptKey = null;
    this.validationResult = null;
    this.currentFormat = 'site';
    this.audioEnabled = true;
    this._window = { sidebar: true, blocksList: true, codeList: false, properties: true, preview: true, theme: 'system', ...readJson(WINDOW) };
    /** The one panel beside the work in a narrow window. */
    this._sideOf = { page: 'right', blocks: 'left', code: null, json: null };
    /** Controls that have the focus because they were clicked. */
    this._clicked = new WeakSet();
    /** Should the scripts run? */
    this.wantsRun = true;
    this._listeners = [];
    this._pickers = [];
    /** Where the menu leads to */
    this.links = { docs: 'https://github.com/Mailo037/catweb-docs', library: `${WEBSITE}library/`, 'asset-library': `${WEBSITE}asset-library/` };
  }

  /** The sidebar shows the objects or what can be added. Beside a script there is a list of its own where the window has space. */
  get panel() { return this._hasPalette ? 'layers' : this._panelOf[this.mode]; }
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
        onLog: (entry, block) => this._log(entry, block),
        onAction: (action) => this._ran(action),
        onVariableChange: () => this.dock.variablesChanged(),
        onPageChange: (key, value) => this._pageChanged(key, value)
      }),
      onrender: () => this._rendered()
    });
    this.view.parentKeyOf = (key) => this.store.index.places.get(key)?.parent ?? null;
    this.dock = new Dock(this);
    this.panels = { layers: new LayersPanel(this) };
    this.inserts = { page: new InsertPanel(this), blocks: new BlockPalette(this), code: new CodeReference(this) };
    this.properties = new PropertiesPanel(this);
    this.editors = { blocks: new BlockEditor(this), code: new CodeEditor(this), json: new JsonEditor(this) };
    this._build();
    this._applyTheme();
    initTooltips();

    this._check = debounce(() => this.validate(), CHECK_DELAY);
    this._restartSoon = debounce(() => { if (this.view.running) this._show({ run: true }); }, RESTART_DELAY);
    this._chrome = perFrame(() => this._updateChrome());
    this.store.subscribe((change) => this._changed(change));
    this.selection.subscribe((origin) => this._selected(origin));

    this._on(document, 'keydown', (e) => this._key(e));
    this._followFocus();
    this._on(document, 'keyup', (e) => { if (e.key === ' ') this.stage.setPanning(false); this.editors.blocks.onKeyUp(e); });
    this._on(document, 'paste', (e) => this.documents.onPaste(e));
    this._on(window, 'resize', () => this._resized());
    this._on(window, 'pagehide', () => this.documents.leave());
    this.documents.listenForDrops((type, listener) => this._on(document, type, listener), this.dropHint);
    this._on(matchMedia('(prefers-color-scheme: light)'), 'change', () => this._applyTheme());
    // Lists and the page have menus of their own, further inside
    contextMenu(this.top, (e) => (e.target.closest('.wr-doc') ? this.documentMenu() : this.appMenu()), 'Web Runner');
    contextMenu(this.rail, () => this.appMenu(), 'Web Runner');
    this.setMode('page');
    this.stage.setScreen(this._window.screen);
    this._findPages();
    initAiProtocol(this);
    // A document in the address is loaded by the protocol instead
    if (!hasUrlPayload()) this.loadFallbackDocument();
  }

  /** @private On the web, the docs, the templates, the icons and the sounds are published next to the app. */
  _findPages() {
    if (!/^https?:$/.test(location.protocol)) return;
    for (const name of ['docs', 'library', 'asset-library']) {
      fetch(`${name}/index.html`, { method: 'HEAD' }).then((answer) => {
        if (!answer.ok) return;
        this.links[name] = `${name}/`;
        this.rail.querySelector(`[data-link="${name}"]`)?.setAttribute('href', this.links[name]);
      }, () => {});
    }
  }

  /** @private */
  _on(target, type, listener, options) {
    target.addEventListener(type, listener, options);
    this._listeners.push(() => target.removeEventListener(type, listener, options));
  }

  destroy() {
    for (const off of this._listeners.splice(0)) off();
    this.documents.save.cancel();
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
    this.undoButton = button('undo', 'Undo', 'Mod+Z', () => this.undo());
    this.redoButton = button('redo', 'Redo', 'Mod+Shift+Z', () => this.redo());
    this.problemButton = h('button.wr-btn.is-problems', { hidden: true, 'data-tip': 'Problems', 'data-keys': 'D', onclick: () => this.dock.toggle('problems') }, icon('problems'), h('span'));
    this.runButton = h('button.wr-btn.is-main.wr-run', { 'data-keys': 'Mod+Enter', 'data-tip': 'Run', onclick: () => this.toggleRun() }, icon('play'), h('span', null, 'Run'));
    this.moreButton = button('more', 'More', '', () => openMenu(this.moreButton, this.appMenu(), { align: 'end', title: 'Web Runner' }));
    this.exportButton = h('button.wr-btn.wr-export', { 'data-tip': 'Copy, save or share', 'aria-haspopup': 'menu', onclick: () => openMenu(this.exportButton, this.exportMenu(), { align: 'end', title: 'Export' }) }, icon('upload'), h('span', null, 'Export'));
    this.sideButton = h('button.wr-icon-btn.wr-side-button', { 'data-keys': 'Mod+Shift+B', onclick: () => this._setSide('right') });
    this.top = h('header.wr-top', null,
      h('div.wr-top-side', null,
        h('span.wr-logo', { role: 'img', 'aria-label': 'CatWeb Web Runner' }, icon('logo', 24)), this.titleButton),
      h('div.wr-top-side.is-end', null, this.undoButton, this.redoButton, this.problemButton, this.exportButton, this.runButton, this.sideButton, this.moreButton));

    this.objectsButton = h('button.wr-icon-btn', { data: { panel: 'layers' }, onclick: () => this.openPanel('layers', true) }, icon('layers', 20), h('span', null, 'Objects'));
    this.sidebarButton = h('button.wr-icon-btn', { 'data-keys': 'Mod+B', 'data-tip-side': 'right', onclick: () => this.toggleSidebar() });
    this.consoleButton = h('button.wr-icon-btn', { 'aria-pressed': 'false', 'data-tip': 'What the scripts say', 'data-keys': 'C', 'data-tip-side': 'right', onclick: () => this.dock.toggle('console') }, icon('terminal', 20), h('span', null, 'Logs'), h('span.wr-badge', { hidden: true }));
    const links = LINKS.map(([name, shape, folder]) => h('a.wr-icon-btn', { href: this.links[folder], target: '_blank', rel: 'noopener', data: { link: folder }, 'data-tip': 'Opens in a new tab', 'data-tip-side': 'right' }, icon(shape, 20), h('span', null, name)));
    this.rail = h('nav.wr-rail', { 'aria-label': 'Panels' }, this.objectsButton, this.consoleButton, h('span.wr-rail-line'), links, h('span.wr-rail-gap'), this.sidebarButton);

    this.sideTitle = h('h2');
    this.sideBody = h('div.wr-side-content');
    this.sidebar = h('aside.wr-side.is-left', { 'aria-label': 'Sidebar' }, h('header.wr-side-head', null, icon('grip', 16),
      this.sideBack = h('button.wr-icon-btn.wr-side-back', { 'data-tip': 'Back to the objects', 'aria-label': 'Back to the objects', onclick: () => this.openPanel('layers') }, icon('arrow-left', 16)), this.sideTitle,
      h('button.wr-icon-btn', { 'data-tip': 'Close', 'data-keys': 'Mod+B', 'aria-label': 'Close', onclick: () => this.toggleSidebar(false) }, icon('x'))), this.sideBody);
    this.paletteTitle = h('h2');
    this.paletteBody = h('div.wr-side-content');
    this.paletteBox = h('aside.wr-side.wr-palette-side', { 'aria-label': 'What can be added to the script' }, h('header.wr-side-head', null, icon('grip', 16), this.paletteTitle,
      h('button.wr-icon-btn', { 'data-tip': 'Close', 'aria-label': 'Close', onclick: () => this.togglePalette(false) }, icon('x'))), this.paletteBody);
    this.editorBox = h('section.wr-editor', { 'aria-label': 'Editor' });
    const bar = (part, name, label, el) => divider({
      side: () => this._placeOf(name), label, width: () => el().offsetWidth, change: (width) => this._setWidth(part, width), done: () => this._saveWindow()
    });
    this.dividers = {
      left: bar('leftWidth', 'sidebar', 'Width of the sidebar', () => this.sidebar),
      palette: bar('paletteWidth', 'palette', 'Width of the list of blocks', () => this.paletteBox),
      preview: bar('previewWidth', 'preview', 'Width of the preview', () => this.stage.el),
      right: bar('rightWidth', 'properties', 'Width of the properties', () => this.properties.el)
    };
    this.dividers.left.classList.add('is-left');
    this.dividers.right.classList.add('is-right');
    this.dividers.palette.classList.add('is-palette');
    this.dividers.preview.classList.add('is-preview');
    this.reopenButton = h('button.wr-reopen', { 'data-tip': 'Show the preview', 'data-keys': 'Mod+Shift+B', 'data-tip-side': 'left', 'aria-label': 'Show the preview', onclick: () => this.togglePreview(true) }, icon('panel-right', 16), h('span', null, 'Preview'));
    this.work = h('div.wr-work', null, this.paletteBox, this.dividers.palette, this.editorBox, this.dividers.preview, this.stage.el, this.reopenButton);
    this.main = h('main.wr-main', null, this.rail, this.sidebar, this.dividers.left, h('div.wr-center', null, this.work, this.dock.el), this.dividers.right, this.properties.el, this.properties.cards.layer);
    this.phoneBar = h('nav.wr-phone-bar', { 'aria-label': 'Panels' },
      [['layers', 'Objects', 'layers'], ['insert', 'Add', 'plus']].map(([id, name, shape]) => h('button', { data: { panel: id }, onclick: () => this.openPanel(id, true) }, icon(shape, 20), h('span', null, name))),
      h('button', { data: { panel: 'properties' }, onclick: () => this.toggleProperties() }, icon('edit', 20), h('span', null, 'Edit')),
      this.phoneConsole = h('button', { 'aria-pressed': 'false', data: { panel: 'console' }, onclick: () => this._toggleConsole() }, icon('terminal', 20), h('span', null, 'Logs'), h('span.wr-badge', { hidden: true }), h('span.wr-count', { hidden: true })),
      h('div.wr-bin', { 'aria-hidden': 'true' }, icon('trash', 20), h('span', null, 'Drop here to delete')));
    this.shade = h('div.wr-side-shade', { onclick: () => this._closeDrawers() });
    this.dropHint = h('div.wr-drop-hint', { hidden: true }, icon('open', 28), h('b', null, 'Drop a CatWeb file here'), h('span', null, 'A whole site or a snippet'));
    this.app = h('div.wr-app', { id: 'appContainer' }, this.top, this.main, this.phoneBar, this.shade, this.dropHint);
    this.root.append(this.app);
    const free = (e) => !isPhone() && !e.target.closest('button, input, .wr-select');
    movable(this.sidebar.querySelector('header'), { when: free, begin: (e, threshold) => this._movePanel(e, threshold, 'sidebar') });
    movable(this.paletteBox.querySelector('header'), { when: free, begin: (e, threshold) => this._movePanel(e, threshold, 'palette') });
    movable(this.properties.head, { when: free, begin: (e, threshold) => this._movePanel(e, threshold, 'properties') });
    const windowBar = this.stage.el.querySelector('.wr-window-bar');
    windowBar.prepend(icon('grip', 16));
    movable(windowBar, { when: (e) => free(e) && this.mode !== 'page', begin: (e, threshold) => this._movePanel(e, threshold, 'preview') });
    pullable(this.sidebar, { grows: true, close: () => this.toggleSidebar(false) });
    pullable(this.properties.el, { grows: true, close: () => this.toggleProperties(false) });
  }

  /** @private On which side of the work a panel is: the sidebar and the blocks on the left and the others on the right, until they are moved. */
  _placeOf(panel) {
    return this._window.places?.[panel] ?? (panel === 'sidebar' || panel === 'palette' ? 'left' : 'right');
  }

  /** @param {'sidebar'|'palette'|'properties'|'preview'} panel @param {'left'|'right'} side */
  placePanel(panel, side) {
    this._window.places = { ...this._window.places, [panel]: side };
    this._saveWindow();
    this._resized();
  }

  /** Everything where and as wide as it was in the beginning. */
  resetLayout() {
    for (const key of ['places', ...Object.keys(WIDTHS)]) delete this._window[key];
    this._saveWindow();
    this.properties.cards.reset();
    this._resized();
  }

  /** @private The panel follows the pointer, and the side where it would go is marked. */
  _movePanel(down, threshold, panel) {
    const el = { sidebar: this.sidebar, palette: this.paletteBox, properties: this.properties.el, preview: this.stage.el }[panel];
    const name = { sidebar: this.sideTitle.textContent, palette: this.paletteTitle.textContent, properties: 'Properties', preview: 'Preview' }[panel];
    let ghost = null;
    let mark = null;
    let side = this._placeOf(panel);
    const lift = () => {
      if (ghost) return;
      ghost = h('div.wr-card-ghost.wr-panel-ghost', { style: { left: `${down.clientX - 20}px`, top: `${down.clientY - 16}px` } }, icon('grip', 16), name);
      mark = h('div.wr-panel-mark', { class: `is-${side}`, style: { width: `${el.offsetWidth}px` } });
      document.body.append(ghost);
      this.main.append(mark);
      el.classList.add('is-lifted');
    };
    if (!threshold) lift();
    track(down, {
      threshold,
      start: lift,
      move: (e) => {
        ghost.style.left = `${e.clientX - 20}px`;
        ghost.style.top = `${e.clientY - 16}px`;
        const box = this.main.getBoundingClientRect();
        side = e.clientX < box.left + box.width / 2 ? 'left' : 'right';
        mark.className = `wr-panel-mark is-${side}`;
      },
      end: (e, moved, cancelled) => {
        ghost?.remove();
        mark?.remove();
        el.classList.remove('is-lifted');
        if (moved && !cancelled && side !== this._placeOf(panel)) this.placePanel(panel, side);
      }
    });
  }

  /** @private @param {'leftWidth'|'rightWidth'|'previewWidth'|'paletteWidth'} part */
  _setWidth(part, width) {
    if (width === null) delete this._window[part];
    else this._window[part] = width;
    this._applyWidths();
    // What is kept is what can be seen, so that the bar follows at once when it is dragged back
    if (width !== null) this._window[part] = Number.parseFloat(this.app.style.getPropertyValue(WIDTHS[part][0])) || width;
  }

  /** @private The work in the middle always keeps some space, however wide the panels were in another window. */
  _applyWidths() {
    if (isPhone()) return;
    const beside = { leftWidth: this.properties.el, rightWidth: this.sidebar };
    for (const [part, [name, least, most]] of Object.entries(WIDTHS)) {
      const wanted = Number.parseFloat(this._window[part]);
      const room = part === 'previewWidth' ? this.work.clientWidth - 320 - this.paletteBox.offsetWidth : part === 'paletteWidth' ? this.work.clientWidth - 320 - (this.mode === 'page' ? 0 : this.stage.el.offsetWidth) : this.main.clientWidth - 64 - 340 - beside[part].offsetWidth;
      if (wanted) this.app.style.setProperty(name, `${Math.round(Math.max(least, Math.min(most, room, wanted)))}px`);
      else this.app.style.removeProperty(name);
    }
  }

  /** Shows the page as another screen has it, and remembers that. */
  setScreen(screen) {
    this.stage.setScreen(screen);
    const { id, width, height } = this.stage.screen;
    this._window.screen = id === 'own' ? { id, width, height } : { id };
    this._saveWindow();
  }

  /** @private */
  _saveWindow() {
    storage.set(WINDOW, JSON.stringify(this._window));
  }

  /** @param {'page'|'blocks'|'code'|'json'} mode */
  setMode(mode) {
    if (!MODES[mode]) return;
    // The panels it has opened belong to the mode before
    this.stage.endPick();
    this.flush();
    const before = this.mode;
    this.mode = mode;
    this.app.dataset.mode = mode;
    const focused = document.activeElement;
    const pane = this.editors[mode];
    const switched = this._switches.some(({ buttons }) => buttons.includes(focused));
    const left = mode === 'page' && this.editorBox.contains(focused) && focused.matches('.wr-back');
    this.editorBox.replaceChildren(...(pane ? [pane.el] : []));
    // The bar of the other editor has the same buttons
    if (switched) this.passFocus(this._switches.find((one) => one.mode === mode)?.buttons.find((button) => button.dataset.mode === mode), focused);
    if (isPhone()) this.app.classList.remove('has-properties');
    this._showSides();
    if (mode !== before) for (const el of [pane?.el, this.stage.el, this.properties.el]) if (el?.offsetParent) enter(el);
    if ((mode === 'blocks' || mode === 'code') && this.store.doc) this._pickScript(before);
    this._showPanel();
    if (left && this.panels.layers.page.offsetParent) this.passFocus(this.panels.layers.page, focused);
    this._refreshEditor();
    this._syncSelecting();
    this.properties.refresh();
    this.stage.setZoom('fit');
    this._chrome?.();
    if (mode === 'json' && before !== 'json' && this.selection.last !== null) this.editors.json.reveal(this.store.index.node(this.selection.last)?.globalid);
  }

  /** Applies what is still being typed. */
  flush() {
    takeTyped();
    this.editors.code.flush();
    this.editors.blocks.flush();
    this.editors.json.flush();
  }

  /** What somebody typed that isn't in the document, because of a mistake or an open question: { what, show }, or null. */
  get unfinished() {
    const { json, code } = this.editors;
    if (json.draft) return { what: json.foreign ? 'the text in JSON, which has a mistake and isn’t open yet' : 'your last changes: the JSON isn’t finished', show: () => this.setMode('json') };
    const key = code.unfinished?.key;
    if (key !== undefined && this.store.index.has(key)) return { what: `your last changes: the code of ${nameOf(this.store.index.node(key))} isn’t finished`, show: () => this.openScript(key, 'code') };
    return null;
  }

  /** @private The script that is open; the selected one or the first when there is none. */
  _pickScript() {
    const { index } = this.store;
    const selected = this.selection.keys.find((key) => isScript(index.node(key)));
    if (selected !== undefined && this.scriptKey !== selected) this.scriptKey = selected;
    if (this.scriptKey === null || !index.has(this.scriptKey)) this.scriptKey = index.scripts.length ? keyOf(index.scripts[0]) : null;
  }

  /** @param {'insert'|'layers'} panel - `insert` is what can be added: elements to the page, blocks or commands to a script */
  openPanel(panel, toggles = false) {
    if (panel === 'insert' && this._hasPalette) {
      this.togglePalette(toggles ? undefined : true);
      return;
    }
    if (toggles && this.panel === panel && this._sidebarOpen()) {
      this.toggleSidebar(false);
      return;
    }
    // The JSON has nothing that could be added
    if (panel === 'insert' && !LISTS[this.mode]) this.setMode('page');
    this.panel = panel;
    this.toggleSidebar(true);
    this._showPanel();
    if (panel === 'layers') this.panels.layers.reveal(this.selection.last);
  }

  /** @private */
  _showPanel() {
    const insert = this.inserts[this.mode];
    const adds = this.panel === 'insert';
    const { left, right } = this._sides();
    this.objectsButton.setAttribute('aria-pressed', String(left));
    for (const button of this.phoneBar.children) {
      const id = button.dataset.panel;
      if (id === 'insert') {
        button.hidden = !insert;
        button.lastElementChild.textContent = LISTS[this.mode] ?? '';
        swapIcon(button, this.mode === 'page' ? 'plus' : 'blocks', 20);
      }
      if (id && id !== 'console') button.setAttribute('aria-pressed', String(id === 'properties' ? right : left && id === this.panel));
    }
    const { palette } = this;
    for (const { list } of this._switches) list.setAttribute('aria-pressed', String(this._hasPalette ? palette : left && adds));
    if (palette && this.paletteBody.firstElementChild !== insert.el) this.paletteBody.replaceChildren(insert.el);
    this.paletteTitle.textContent = LISTS[this.mode] ?? '';
    if (palette) insert.render?.();
    const panel = adds ? insert : this.panels.layers;
    this.sideTitle.textContent = adds ? LISTS[this.mode] : 'Objects';
    this.sideBack.hidden = !adds;
    if (this.sideBody.firstElementChild !== panel.el) {
      this.sideBody.replaceChildren(panel.el);
      enter(panel.el);
    }
    panel.render?.();
    this._shownPanel = panel;
  }

  /** @private Is there space for blocks or commands beside the objects? */
  get _hasPalette() {
    return (this.mode === 'blocks' || this.mode === 'code') && matchMedia('(min-width: 1200px)').matches;
  }

  /** Is the list of blocks or commands open beside the script? */
  get palette() {
    return this._hasPalette && this._window[`${this.mode}List`];
  }

  togglePalette(open = !this.palette) {
    if (!this._hasPalette) return;
    this._window[`${this.mode}List`] = open;
    this._saveWindow();
    this._showSides();
    this._showPanel();
  }

  /**
   * @private
   * Which panels are open beside the work: the objects on the left, the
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
      // A sheet opens at its normal height, however high it was before
      if (open && !this._sides()[side]) (side === 'left' ? this.sidebar : this.properties.el).classList.remove('is-tall');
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
    this.app.classList.toggle('has-palette', this.palette);
    this.app.classList.toggle('palette-right', this._placeOf('palette') === 'right');
    this.app.classList.toggle('sidebar-right', this._placeOf('sidebar') === 'right');
    this.app.classList.toggle('properties-left', this._placeOf('properties') === 'left');
    this.app.classList.toggle('preview-left', this._placeOf('preview') === 'left');
    this.app.classList.toggle('no-properties', page && !right);
    this.app.classList.toggle('no-preview', !page && !right);
    const show = (button, open, name, shape, size) => {
      button.dataset.tip = `${open ? 'Hide' : 'Show'} the ${name}`;
      button.setAttribute('aria-label', button.dataset.tip);
      swapIcon(button, open ? `${shape}-on` : shape, size);
    };
    show(this.sidebarButton, left, 'sidebar', `panel-${this._placeOf('sidebar')}`, 20);
    show(this.sideButton, right, page ? 'properties' : 'preview', `panel-${this._placeOf(page ? 'properties' : 'preview')}`, 18);
    this._applyWidths();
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
    const focused = document.activeElement;
    this._setSide('right', open);
    if (focused === this.stage.closeButton) this.passFocus(this.reopenButton, focused);
    else if (focused === this.reopenButton) this.passFocus(this.stage.closeButton, focused);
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
    this.properties.cards.place();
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
    const { doc } = this.store;
    if (!doc) return;
    const name = documentName(doc);
    this.titleButton.firstElementChild.textContent = name;
    this.stage.setFavicon(robloxImage(String(doc.favicon ?? ''), () => this._chrome()));
    document.title = `${name} – CatWeb Web Runner`;
    const focused = document.activeElement;
    this.undoButton.disabled = !this.store.canUndo;
    this.redoButton.disabled = !this.store.canRedo;
    // After the last step back, the button for the other direction is what can still be used
    if (focused === this.undoButton && focused.disabled) this.passFocus(this.redoButton, focused);
    else if (focused === this.redoButton && focused.disabled) this.passFocus(this.undoButton, focused);
    this.undoButton.dataset.tip = this.store.canUndo ? `Undo: ${this.store.undoLabel}` : 'Undo';
    this.redoButton.dataset.tip = this.store.canRedo ? `Redo: ${this.store.redoLabel}` : 'Redo';
    const running = this.view.running;
    this.app.classList.toggle('is-running', running);
    swapIcon(this.runButton, running ? 'stop' : 'play');
    this.runButton.lastElementChild.textContent = running ? 'Stop' : 'Run';
    this.runButton.dataset.tip = running ? 'Stop the scripts' : 'Run the scripts';
    this.stage.reload.hidden = !running;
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
    const text = problems === 1 ? '1 problem' : `${problems} problems`;
    this.consoleButton.querySelector('.wr-badge').hidden = !(error + warn);
    this.problemButton.hidden = !problems;
    this.problemButton.lastElementChild.textContent = String(problems);
    this.problemButton.dataset.tip = text;
    // The title bar of a phone has no room for that button
    const count = this.phoneConsole.querySelector('.wr-count');
    count.hidden = !problems;
    count.textContent = String(problems);
    this.phoneConsole.querySelector('.wr-badge').hidden = Boolean(problems) || !(error + warn);
    this.phoneConsole.setAttribute('aria-label', problems ? `Logs, ${text}` : 'Logs');
  }

  /** @private The button of a phone, which also stands for the problems. */
  _toggleConsole() {
    if (this.dock.isOpen) this.dock.close();
    else this.dock.open(this.dock.problems.errors.length && !this.dock.entries.length ? 'problems' : 'console');
  }

  /** @param {Element|null} [focused] - What had the focus in the dock when it closed */
  onDock(focused = null) {
    const buttons = [this.consoleButton, this.phoneConsole];
    for (const button of buttons) button.setAttribute('aria-pressed', String(this.dock.isOpen));
    if (focused) this.passFocus(buttons.find((button) => button.offsetParent), focused);
  }

  /* ============================================================
   * DOCUMENTS
   * ============================================================ */

  /**
   * Opens a document. See `Documents.open()` for the options.
   * @param {string|object|Array} raw - CatWeb JSON
   */
  loadDocument(raw, meta) {
    return this.documents.open(raw, meta);
  }

  /** Opens the last document of this browser, or an example. Does nothing when one is open. */
  loadFallbackDocument() {
    this.documents.openLast();
  }

  /** Shows a document from the start. Only `documents` calls this. */
  showDocument(doc, { edit, origin } = {}) {
    this.wantsRun = !edit;
    this.scriptKey = null;
    this.selection.keys = [];
    this.view.cookies.clear?.();
    this.dock.clear();
    this.store.load(fillWords(doc), { origin });
    this.panels.layers.collapseForSize();
  }

  /** Text that isn't JSON is shown where it can be repaired. */
  showBroken(text, options) {
    this.setMode('json');
    this.editors.json.showBroken(text, options);
    const { message, position } = findJsonError(text) ?? this.editors.json.error ?? {};
    this.validationResult = { valid: false, format: 'unknown', errors: [{ code: 'JSON_SYNTAX_ERROR', path: '$', message, position }], warnings: [] };
    this.dock.setProblems(this.validationResult.errors, []);
  }

  /** @private Everything that follows a change of the document. */
  _changed(change) {
    const { doc, index } = this.store;
    if (change.type !== 'load') this.documents.changed(change.type === 'undo' || change.type === 'redo');
    else if (change.origin !== 'json') this.editors.json.forget();
    this.selection.prune(index);
    if (this.scriptKey !== null && !index.has(this.scriptKey)) this.scriptKey = null;
    if ((this.mode === 'blocks' || this.mode === 'code') && this.scriptKey === null) this._pickScript();
    if (change.type === 'load') {
      this.validate();
      this._updateWindowBar();
      this._show({ run: this.wantsRun, first: true });
      this._syncSelecting();
      this.stage.setZoom(this.stage.zoom);
    } else {
      this._check();
      this._updateWindowBar();
      this._follow(change);
    }
    this._refreshEditor(change.origin);
    this._shownPanel?.render?.();
    if (this.palette) this.inserts[this.mode].render?.();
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
    this.stage.skipFields();
    if (this.view.failed) this.stage.setNote(h('span', null, 'This page can’t be drawn, because a value in it is not one that CatWeb knows.'), h('button.wr-btn', { onclick: () => this.setMode('json') }, 'Show the JSON'));
    else if (drawsSomething(doc)) this.stage.setNote();
    else if (this.store.index.scripts.length) this.stage.setNote(h('span', null, 'This document only has scripts, so there is nothing to see.'), h('button.wr-btn', { onclick: () => this.setMode('blocks') }, 'Show the scripts'));
    else this.stage.setNote(h('span', null, 'An empty page'), h('button.wr-btn', { onclick: () => { this.setMode('page'); this.openPanel('insert'); } }, icon('plus'), 'Add an element'));
    this.stage.refresh();
  }

  /** @private */
  _refreshEditor(origin) {
    const pane = this.editors[this.mode];
    if (!pane || !this.store.doc) return;
    for (const sync of this._pickers) sync();
    if (origin !== this.mode) pane.refresh();
    if (this.stage.picking?.isWanted() === false) this.stage.endPick();
  }

  validate() {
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
    this.store.commit(reconcile(this.store.doc, repair(this.store.doc)), { label: 'Fix problems' });
    this.validate();
    const left = this.validationResult.errors.length;
    toast(left ? `Fixed ${before - left}. ${left} need your decision.` : 'All problems are fixed', { action: { label: 'Undo', run: () => this.undo() } });
  }

  /** Goes to what a problem is about. */
  showProblem(problem) {
    if (problem.code === 'JSON_SYNTAX_ERROR') {
      this.setMode('json');
      this.editors.json.showError();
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
    this.wantsRun = run;
    if (run) {
      this.dock.clear();
      this._show({ run: true });
    } else this._show({ run: false });
    this._syncSelecting();
    this.dock.render();
    this.documents.save();
    this._chrome();
  }

  /** Runs every script from the start. */
  restart() {
    if (!this.store.doc) return;
    this.flush();
    this.wantsRun = true;
    this._show({ run: true });
    this._syncSelecting();
    this._log({ level: 'info', message: 'Started again', time: Date.now() });
  }

  /** @private While a page runs, clicks belong to the page. */
  _syncSelecting() {
    this.stage.endPick();
    this.setSelecting(this.mode === 'page' && !this.view.running);
  }

  setSelecting(on) {
    this.stage.setSelecting(on);
  }

  /**
   * Lets somebody press an element on the page. When that has to open the preview, the panels
   * are as they were afterwards.
   * @param {(key: number) => void} done - Not called when they changed their mind
   * @param {() => boolean} isWanted - False once what asks for the element is gone
   */
  pickElement(done, isWanted) {
    this.stage.endPick();
    const { left, right } = this._sides();
    if (!right) this.togglePreview(true);
    this.stage.pick({ done, isWanted, onend: () => {
      if (!right) {
        this.togglePreview(false);
        if (left) this.toggleSidebar(true);
      }
      this._syncSelecting();
    } });
  }

  /** Runs one event right now, also when the page was stopped. */
  runEvent(event) {
    // After an edit the page starts again a moment later, which would end the event. So that comes first
    if (this._check.pending()) this.validate();
    if (!this.view.running) this.toggleRun(true);
    else if (this._restartSoon.pending()) this._show({ run: true });
    this.dock.open('console');
    this.view.runEvent(event);
  }

  toggleAudio() {
    this.audioEnabled = !this.audioEnabled;
    this.view.setAudio(this.audioEnabled);
    toast(this.audioEnabled ? 'Sound is on' : 'Sound is off');
  }

  /** @private */
  _log(entry, running) {
    const block = this.view.keyOfBlock(running);
    this.dock.add({ ...entry, block });
    if (entry.level === 'error' && block !== undefined) this.editors.blocks.markError(block, entry.message);
  }

  /** @private A block has just run. */
  _ran(action) {
    const pane = this.editors[this.mode];
    const place = pane?.flash && this._blockOf(this.view.keyOfBlock(action));
    if (place) pane.flash(place.block);
  }

  /** @private Where the document has the event or block with this key: { block, script, event }. */
  _blockOf(key) {
    if (this._blocksOf !== this.store.doc) {
      this._blocksOf = this.store.doc;
      this._blocks = new Map();
      for (const script of this.store.index.scripts) {
        for (const event of eventsOf(script)) {
          for (const block of [event, ...actionsOf(event)]) this._blocks.set(keyOf(block), { block, script, event });
        }
      }
    }
    return this._blocks.get(key) ?? null;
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
    if (isPhone()) this._closeDrawers();
  }

  /**
   * Somebody chose a layer to work on it, so it opens where that is possible: a script as blocks
   * or code, an element on the page with its properties. The layers stay open beside it.
   * @param {boolean} [twice] - A double click: the text can be written right away
   * @returns {boolean} False when a double click has nothing to open
   */
  openLayer(key, twice = false) {
    const node = this.store.index.node(key);
    if (!node) return false;
    const script = isScript(node);
    // The JSON shows every element by itself
    if (this.mode === 'json' && !twice) return true;
    const mode = script ? (this.mode === 'code' ? 'code' : 'blocks') : 'page';
    if (this.mode !== mode) {
      this._panelOf[mode] = 'layers';
      this._sideOf[mode] = 'left';
    }
    if (script) {
      if (this.mode !== mode || this.scriptKey !== key) this.openScript(key, mode);
      return true;
    }
    if (this.mode !== mode) {
      this.setMode(mode);
      this.selection.set([key], 'layers');
    }
    if (isPhone()) {
      if (!twice) this._setSide('right', true);
    } else if (twice && !isNarrow()) this.toggleProperties(true);
    if (!twice) return true;
    if (!this.stage.canWrite(key)) return false;
    this.setSelecting(true);
    return this.stage.editText(key);
  }

  /** Opens the script at an event or one of its blocks. */
  openEvent(key, event, action = null) {
    this.openScript(key);
    this.editors[this.mode].reveal?.(action ?? event);
  }

  /** @param {number} key - keyOf() an event or a block */
  revealBlock(key) {
    this.flush();
    const place = this._blockOf(key);
    if (!place) {
      toast('This block is not there any more');
      return;
    }
    const { block, script, event } = place;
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
    const limit = limitOf(events, [...events, event]);
    if (limit) {
      toast(limit, { kind: 'problem' });
      return;
    }
    const next = patched(script, { content: [...events, event] });
    const place = new index.constructor(doc);
    this.store.commit(replaceNode(doc, place, keyOf(script), next), { label: 'Add an event' });
    this.openEvent(keyOf(next), event);
  }

  /** Names of the variables in all scripts, for suggestions. */
  variableNames(exceptKey = null) {
    return [...variablesOf(this.store.index.scripts.filter((script) => keyOf(script) !== exceptKey)).keys()].filter((name) => !name.startsWith('l!') && !name.startsWith('o!'));
  }

  /** The page itself: back from a script, with the settings of the site. */
  openPage() {
    this.setMode('page');
    this.selection.clear();
    if (isPhone()) this._setSide('right', true);
    else if (!isNarrow()) this.toggleProperties(true);
  }

  /** What can be added to the page. */
  openAdd() {
    this.setMode('page');
    this.openPanel('insert');
  }

  toggleScript(key) {
    const on = this.store.index.node(key)?.enabled !== 'false';
    this.edit.set({ enabled: on ? 'false' : 'true' }, { keys: [key], label: on ? 'Turn the script off' : 'Turn the script on' });
  }

  /** Button that leads from a script or the JSON back to the page. */
  backButton() {
    return h('button.wr-btn.is-quiet.wr-back', { 'data-tip': 'Back to the page', 'data-keys': '1', 'aria-label': 'Back to the page', onclick: () => {
      if (this.selection.keys.some((key) => isScript(this.store.index.node(key)))) this.selection.clear();
      this.setMode('page');
    } }, icon('arrow-left'), h('span', null, 'Page'));
  }

  /**
   * The bar of a script: back to the page, which script, its blocks or its code.
   * @param {'blocks'|'code'} mode @param {HTMLElement} status - What the editor has to say
   */
  scriptHead(mode, status) {
    const list = h('button.wr-icon-btn', { 'data-tip': mode === 'blocks' ? 'List of blocks' : 'List of commands', 'aria-label': mode === 'blocks' ? 'List of blocks' : 'List of commands', onclick: () => this.openPanel('insert', true) }, icon('list'));
    const buttons = ['blocks', 'code'].map((id) => h('button', { data: { mode: id }, 'data-tip': `Show the script as ${id}`, 'data-keys': id === 'blocks' ? '2' : '3', 'aria-pressed': String(id === mode), onclick: () => this.setMode(id) }, icon(id, 16), h('span', null, MODES[id])));
    this._switches.push({ mode, buttons, list });
    return [this.backButton(), this.scriptPicker(), status, h('div.wr-segmented.wr-switch', { role: 'group', 'aria-label': 'Blocks or code' }, buttons), list];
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
      { label: on ? 'Turn off' : 'Turn on', icon: on ? 'eye-off' : 'eye', action: () => this.toggleScript(key) },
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
      { label: 'Open a file', icon: 'open', action: () => this.documents.pickFile() },
      'line',
      { label: site ? 'Site settings' : 'Snippet', icon: 'site', action: () => { this.setMode('page'); this.selection.clear(); this.toggleProperties(true); } }
    ];
  }

  /** Every way out of the app, and the text of the site itself. */
  exportMenu() {
    return [
      { label: 'Copy for CatWeb', icon: 'copy', hint: 'Paste it into the import of the game', action: () => this.documents.copyForGame() },
      namedVariables(this.store.index.scripts).length > 0 && { label: 'Copy with numbered variables', icon: 'variable', hint: 'Roblox can censor their names', action: () => this.documents.copyForGame({ numbers: true }) },
      { label: 'Copy with less text', icon: 'copy', items: () => [
        { label: 'Only the blocks', hint: 'The game adds their words', action: () => this.documents.copyForGame({ small: true }) },
        { label: 'With what can be censored', hint: 'To type it in again', action: () => this.documents.copyForGame({ small: true, values: true }) }
      ] },
      { label: 'Copy as page code', icon: 'code', hint: 'Short text for AI apps', action: () => this.documents.copyPageCode() },
      { label: 'Save as a file', icon: 'download', keys: 'Mod+S', action: () => this.documents.saveFile() },
      { label: 'Copy a link', icon: 'share', action: () => copyShareLink(this) },
      { label: 'Save a picture', icon: 'camera', action: () => exportPicture(this, this.documents.fileName) },
      'line',
      { label: 'Edit the JSON', icon: 'json', keys: '4', action: () => this.setMode('json') }
    ];
  }

  siteMenu() {
    return [
      { label: 'Copy for CatWeb', icon: 'copy', action: () => this.documents.copyForGame() },
      { label: 'Save as a file', icon: 'download', keys: 'Mod+S', action: () => this.documents.saveFile() },
      { label: 'Copy a link', icon: 'share', action: () => copyShareLink(this) },
      'line',
      { label: 'Paste', icon: 'paste', keys: 'Mod+V', action: () => this.documents.pasteFromClipboard() },
      { label: 'Select everything', icon: 'target', keys: 'Mod+A', action: () => { this.selection.clear(); this.edit.selectAll(); } }
    ];
  }

  appMenu() {
    const { store } = this;
    return [
      // The bar of a phone has no space for them
      ...(isPhone() ? [
        { label: 'Undo', icon: 'undo', hint: store.undoLabel, disabled: !store.canUndo, action: () => this.undo() },
        { label: 'Redo', icon: 'redo', hint: store.redoLabel, disabled: !store.canRedo, action: () => this.redo() },
        'line'
      ] : []),
      { label: this.audioEnabled ? 'Turn the sound off' : 'Turn the sound on', icon: this.audioEnabled ? 'sound' : 'sound-off', keys: 'M', action: () => this.toggleAudio() },
      { label: 'Theme', icon: document.documentElement.dataset.theme === 'light' ? 'sun' : 'moon', items: ['system', 'dark', 'light'].map((theme) => ({ label: { system: 'Like the system', dark: 'Dark', light: 'Light' }[theme], checked: this._window.theme === theme, action: () => this.setTheme(theme) })) },
      !isPhone() && (this._window.places || this.properties.cards.isChanged) && { label: 'Everything back in its place', icon: 'reset', action: () => this.resetLayout() },
      { label: 'Shortcuts', icon: 'keyboard', keys: '?', action: () => openShortcuts() },
      { label: 'Help', icon: 'help', items: () => [
        { label: 'CatWeb Docs', icon: 'external', action: () => window.open(this.links.docs, '_blank', 'noopener') },
        { label: 'Template gallery', icon: 'grid', action: () => window.open(this.links.library, '_blank', 'noopener') },
        { label: 'Icons and sounds', icon: 'image', action: () => window.open(this.links['asset-library'], '_blank', 'noopener') },
        { label: 'Use it from a script', icon: 'terminal', action: () => openAutomation() }
      ] }
    ];
  }

  /** What can be done to the selected elements. */
  elementMenu({ x, y, rename } = {}) {
    const { edit, selection, store } = this;
    const keys = edit.targets;
    const insertItems = (list) => list.map((item) => ({ label: item.name, icon: item.icon, action: () => this.afterInsert(edit.insertTemplate(item)) }));
    const insert = { label: 'Insert', icon: 'plus', items: () => [...insertItems(ELEMENTS.filter((item) => item.id !== 'folder')), 'line', ...insertItems(LAYOUTS), 'line', ...insertItems(COMPONENTS)] };
    if (!keys.length) return [insert, { label: 'Paste', icon: 'paste', keys: 'Mod+V', action: () => this.documents.pasteFromClipboard() }, { label: 'Select everything', icon: 'target', keys: 'Mod+A', action: () => edit.selectAll() }];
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
      { label: 'Paste', icon: 'paste', keys: 'Mod+V', action: () => this.documents.pasteFromClipboard() },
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
      keys.some((key) => edit.canUnwrap(key)) && { label: 'Take out of the frame', icon: 'fit', keys: 'Mod+Shift+G', action: () => edit.unwrap(keys) },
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
    this._on(document, 'pointerdown', ({ target }) => {
      pressing = true;
      // It may have the focus already, from the keyboard
      const control = target.closest?.(CONTROLS);
      if (control && control === document.activeElement) this._clicked.add(control);
    }, true);
    this._on(document, 'keydown', () => { pressing = false; }, true);
    this._on(window, 'click', () => { pressing = false; });
    this._on(document, 'focusin', (e) => {
      if (pressing) this._clicked.add(e.target);
      // A menu gives the focus back to the button that was clicked
      else if (!e.relatedTarget?.closest?.('.wr-menu')) this._clicked.delete(e.target);
    });
  }

  /** Gives the focus to another control when the one that had it goes away. Whether it was clicked stays the same. */
  passFocus(to, from) {
    if (!to) return;
    to.focus({ preventScroll: true });
    if (this._clicked.has(from)) this._clicked.add(to);
    else to.scrollIntoView({ block: 'nearest' });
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
        s: () => this.documents.saveFile(), b: () => this._setSide(e.shiftKey ? 'right' : 'left'), Enter: () => (this.mode === 'json' && this.editors.json.isDirty ? this.editors.json.apply() : this.toggleRun())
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
    // In the properties somebody may mean what they have just changed there, and not the whole element
    if (['Delete', 'Backspace'].includes(e.key) && this.properties.holds(control)) return;
    // A page that listens for a key gets it, and not the button that was clicked before
    if (!mod && this.view.running && !this.stage.selecting && this.runtime?.listensForKey?.(e)) {
      if (control) e.preventDefault();
      return;
    }
    // A plain key is meant for the menu or the color picker that is open
    if (!mod && menuOpen()) return;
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
