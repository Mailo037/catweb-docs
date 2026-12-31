/**
 * The stage: the window with the page, zooming, and the layer above it for selecting,
 * moving and resizing elements.
 *
 * "Page pixels" are pixels of the page (1920 × 1080, or another screen), "stage pixels" are what is on screen.
 */

import { getElementNode, getChildHost, measureElement } from '../elements.js';
import { baseClass } from '../properties.js';
import { parseUDim } from '../coordinates.js';
import { asDrawn, layoutOf, placedBy, reorder, shownOrder } from '../model/arrange.js';
import { DocumentIndex, hasPlace, insertNodes, isModifier, isScript, keyOf, moveNodes, nameOf, setProps } from '../model/document.js';
import { classOf, holdsChildren } from '../model/element_schema.js';
import { growAxis, parseUDim2, parseVector2, readSize, sizeChanges, turned, udim2Text } from '../model/geometry.js';
import { enter, h, icon, isPhone, isTouch, isTyping, leave, perFrame, track } from '../ui/dom.js';
import { contextMenu, openMenu } from '../ui/menu.js';
import { openScreenSize } from './dialogs.js';

/** The screens a page can be tried on. "fill" is as large as the space for the page, at 100 %. */
export const SCREENS = [
  { id: 'desktop', label: 'Desktop', icon: 'desktop', width: 1920, height: 1080 },
  { id: 'laptop', label: 'Laptop', icon: 'desktop', width: 1366, height: 768 },
  { id: 'tablet', label: 'Tablet', icon: 'tablet', width: 1024, height: 768 },
  { id: 'phone', label: 'Phone', icon: 'phone', width: 390, height: 844 },
  { id: 'phone-wide', label: 'Phone on its side', icon: 'phone-wide', width: 844, height: 390 }
];
/** Smallest and largest side of a page */
const SIDE = [200, 4096];
/** Height of the bar above the page in stage pixels: it doesn't shrink with the page. */
export const BAR_HEIGHT = 32;
const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const MARGIN = 24;
const SNAP = 6;
/** The two directions, by the names that boxes use for them. */
const WIDE = { start: 'x', length: 'width' };
const HIGH = { start: 'y', length: 'height' };
const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];

export class Stage {
  /** @param {object} studio - The app: store, selection, view, edit, menus */
  constructor(studio) {
    this.studio = studio;
    this.zoom = 'fit';
    this.scale = 1;
    /** The screen the page is drawn for: { id, width, height } */
    this.screen = SCREENS[0];
    this.selecting = false;
    /** While somebody chooses an element for something else */
    this.picking = null;
    this.gesture = 0;
    this._hover = null;
    this._loop = 0;
    this._build();
    this.refresh = perFrame(() => this._draw());
  }

  /** @private */
  _build() {
    this.favicon = h('span.wr-window-icon', null, icon('site', 16));
    this.title = h('span.wr-window-title');
    this.url = h('span.wr-window-url');
    this.reload = h('button.wr-icon-btn', { 'data-tip': 'Run from the start', 'data-keys': 'R', 'aria-label': 'Run from the start', onclick: () => this.studio.restart() }, icon('restart', 16));
    this.canvas = h('div', { id: 'previewCanvas', style: { width: '100%', height: '100%', position: 'relative' } });
    this.canvasStage = h('div.wr-canvas', { id: 'canvasStage' }, this.canvas);
    this.screenIcon = h('span.wr-screen-icon', null, icon('desktop', 16));
    this.screenLabel = h('span.wr-screen-size');
    this.screenButton = h('button.wr-screen', { 'aria-haspopup': 'menu', 'data-tip': 'Size of the screen', onclick: () => this._screenMenu() }, this.screenIcon, this.screenLabel, icon('chevron-down', 14));
    this.closeButton = h('button.wr-icon-btn.wr-stage-close', { 'data-tip': 'Hide the preview', 'data-keys': 'Mod+Shift+B', 'aria-label': 'Hide the preview', onclick: () => this.studio.togglePreview(false) }, icon('x', 16));
    this.window = h('div.wr-window', { id: 'browserWindow' }, h('div.wr-window-bar', null, this.favicon, this.title, this.url, this.screenButton, this.reload, this.closeButton), h('div.wr-canvas-box', null, this.canvasStage));
    this.overlay = h('div.wr-overlay', { hidden: true });
    this.marks = h('div.wr-marks');
    this.wrapper = h('div.wr-page', null, this.window, this.marks, this.overlay);
    this.area = h('div.wr-stage-area.wr-scrolls', { id: 'viewportArea' }, this.wrapper);
    this.zoomLabel = h('button.wr-zoom-value', { 'data-tip': 'Zoom', 'data-tip-side': 'top', onclick: () => this._zoomMenu() });
    this.selectButton = h('button.wr-icon-btn', {
      'data-tip': 'Select elements', 'data-keys': 'V', 'data-tip-side': 'top', 'aria-label': 'Select elements', onclick: () => this.studio.setSelecting(!this.selecting)
    }, icon('target'));
    this.bar = h('div.wr-stage-bar', null, this.selectButton,
      h('button.wr-icon-btn', { 'data-tip': 'Zoom out', 'data-keys': '-', 'data-tip-side': 'top', 'aria-label': 'Zoom out', onclick: () => this.step(-1) }, icon('minus')),
      this.zoomLabel,
      h('button.wr-icon-btn', { 'data-tip': 'Zoom in', 'data-keys': 'Plus', 'data-tip-side': 'top', 'aria-label': 'Zoom in', onclick: () => this.step(1) }, icon('plus')),
      h('button.wr-icon-btn', { 'data-tip': 'Fit the window', 'data-keys': '0', 'data-tip-side': 'top', 'aria-label': 'Fit the window', onclick: () => this.setZoom('fit') }, icon('fit')));
    this.note = h('div.wr-stage-note', { hidden: true });
    this.el = h('section.wr-stage', { 'aria-label': 'Page' }, this.area, this.note, this.bar);

    this.overlay.addEventListener('pointerdown', (e) => this._down(e));
    this.overlay.addEventListener('pointermove', (e) => { if (!this.busy && e.pointerType !== 'touch') this._hoverAt(e); });
    this.overlay.addEventListener('pointerleave', () => this._setHover(null));
    this.overlay.addEventListener('dblclick', (e) => {
      const key = this.keyAt(e.clientX, e.clientY);
      if (key !== null) this.editText(key);
    });
    this.overlay.addEventListener('wheel', (e) => this._wheelOnPage(e), { passive: false });
    this.area.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      this.setZoom(Math.max(0.05, Math.min(6, this.scale * Math.exp(-e.deltaY / (Math.abs(e.deltaY) > 40 ? 500 : 120)))), { x: e.clientX, y: e.clientY });
    }, { passive: false });
    this.area.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || (e.button === 0 && this.panning)) this._pan(e);
      else if (e.button === 0 && e.target === this.area && this.selecting) this.studio.selection.clear();
    });
    this.canvas.addEventListener('scroll', () => this.refresh(), { capture: true, passive: true });
    contextMenu(this.overlay, (e) => {
      const key = this.keyAt(e.clientX, e.clientY);
      if (key !== null && !this.studio.selection.has(key)) this.studio.selection.set([key]);
      if (key === null) this.studio.selection.clear();
      return this.studio.elementMenu({ x: e.clientX, y: e.clientY });
    });
    if (typeof ResizeObserver !== 'undefined') {
      this._observer = new ResizeObserver(() => {
        if (this.zoom === 'fit') this.setZoom('fit');
        else this.refresh();
      });
      this._observer.observe(this.area);
    }
  }

  destroy() {
    this._observer?.disconnect();
    cancelAnimationFrame(this._loop);
    this.refresh.cancel();
  }

  /* ============================================================
   * ZOOM
   * ============================================================ */

  /** @param {'fit'|number|string} zoom */
  setZoom(zoom, at = null) {
    // The field for writing on the page has the size of the text it covers
    this._text?.blur();
    const before = this.scale;
    const width = this.area.clientWidth || 1000;
    const height = this.area.clientHeight || 700;
    this.zoom = zoom === 'fit' ? 'fit' : parseFloat(zoom) || 1;
    const margin = Math.min(MARGIN, width * 0.03);
    // Above the sheet of a phone the page gets smaller, but stays the same
    const covered = isPhone() && this.studio.app?.classList.contains('has-properties');
    if (this.screen.id === 'fill' && this.area.clientWidth && !covered) this._sizePage(width - 2 * margin, height - 2 * margin - BAR_HEIGHT);
    const page = this.screen;
    this.scale = this.zoom === 'fit' ? Math.max(0.05, Math.min((width - 2 * margin) / page.width, (height - 2 * margin - BAR_HEIGHT) / page.height)) : this.zoom;
    // Its size is a whole number, so it could be off by a hair
    if (this.zoom === 'fit' && page.id === 'fill' && Math.abs(this.scale - 1) < 0.02) this.scale = 1;

    // The point under the pointer stays where it is
    const rect = this.area.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    const point = at ?? { x: rect.left + width / 2, y: rect.top + height / 2 };
    const old = this.canvas.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    const inPage = { x: (point.x - old.left) / before, y: (point.y - old.top) / before };

    this.area.classList.toggle('is-fit', this.zoom === 'fit');
    this.wrapper.style.width = `${Math.round(page.width * this.scale)}px`;
    this.wrapper.style.height = `${Math.round(page.height * this.scale) + BAR_HEIGHT}px`;
    this.canvasStage.style.transform = `scale(${this.scale})`;
    this.zoomLabel.textContent = `${Math.round(this.scale * 100)}%`;
    if (this.zoom !== 'fit' && before !== this.scale) {
      const now = this.canvas.getBoundingClientRect?.() ?? { left: 0, top: 0 };
      this.area.scrollLeft += now.left + inPage.x * this.scale - point.x;
      this.area.scrollTop += now.top + inPage.y * this.scale - point.y;
    }
    this.refresh();
  }

  /** @private */
  _sizePage(width, height) {
    const side = (value) => Math.round(Math.max(SIDE[0], Math.min(SIDE[1], value)));
    this.screen = { ...this.screen, width: side(width), height: side(height) };
    Object.assign(this.canvasStage.style, { width: `${this.screen.width}px`, height: `${this.screen.height}px` });
    this.screenLabel.textContent = `${this.screen.width} × ${this.screen.height}`;
  }

  /**
   * Draws the page for another screen. That is only about looking at it: the document stays as it is.
   * @param {{ id: string, width?: number, height?: number }|null} screen - One of SCREENS, "fill", or "own" with a size
   */
  setScreen(screen) {
    const known = SCREENS.find(({ id }) => id === screen?.id);
    const own = screen?.id === 'own' && screen.width > 0 && screen.height > 0;
    this.screen = known ?? (own ? { id: 'own', width: screen.width, height: screen.height } : { id: 'fill', width: this.screen.width, height: this.screen.height });
    this._sizePage(this.screen.width, this.screen.height);
    this.screenIcon.replaceChildren(icon(this.screen.id === 'fill' ? 'fit' : this.screen.icon ?? 'desktop', 16));
    this.setZoom('fit');
  }

  /** @private */
  _screenMenu() {
    const { studio, screen } = this;
    openMenu(this.screenButton, [
      { label: 'Fill this window', icon: 'fit', hint: 'As large as the space here', checked: screen.id === 'fill', action: () => studio.setScreen({ id: 'fill' }) },
      'line',
      ...SCREENS.map(({ id, label, icon: shape, width, height }) => ({ label, icon: shape, hint: `${width} × ${height}`, checked: screen.id === id, action: () => studio.setScreen({ id }) })),
      'line',
      { label: 'Own size…', icon: 'edit', checked: screen.id === 'own', action: () => openScreenSize(screen, ({ width, height }) => studio.setScreen({ id: 'own', width, height })) }
    ], { align: 'end', title: 'Size of the screen' });
  }

  step(direction) {
    const next = direction > 0 ? ZOOMS.find((zoom) => zoom > this.scale + 0.005) : [...ZOOMS].reverse().find((zoom) => zoom < this.scale - 0.005);
    if (next) this.setZoom(next);
  }

  /** @private */
  _zoomMenu() {
    openMenu(this.zoomLabel, [
      { label: 'Fit the window', keys: '0', checked: this.zoom === 'fit', action: () => this.setZoom('fit') },
      { label: 'Fit the selection', keys: 'Shift+2', disabled: !this.studio.selection.size, action: () => this.zoomToSelection() },
      'line',
      ...[0.25, 0.5, 0.75, 1, 1.5, 2, 4].map((zoom) => ({ label: `${zoom * 100}%`, checked: this.zoom === zoom, action: () => this.setZoom(zoom) }))
    ], { align: 'end', title: 'Zoom' });
  }

  zoomToSelection() {
    const boxes = this.studio.selection.keys.map((key) => this.boxOf(key)).filter(Boolean);
    if (!boxes.length) return;
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    const width = this.area.clientWidth;
    const height = this.area.clientHeight;
    this.setZoom(Math.max(0.05, Math.min(3, 0.7 * width / Math.max(1, right - left), 0.7 * height / Math.max(1, bottom - top))));
    this.area.scrollLeft = this.wrapper.offsetLeft + (left + right) / 2 * this.scale - width / 2;
    this.area.scrollTop = this.wrapper.offsetTop + BAR_HEIGHT + (top + bottom) / 2 * this.scale - height / 2;
  }

  /** @private */
  _pan(e) {
    e.preventDefault();
    const { scrollLeft, scrollTop } = this.area;
    this.area.classList.add('is-panning');
    track(e, {
      threshold: 0,
      move: (event, dx, dy) => {
        this.area.scrollLeft = scrollLeft - dx;
        this.area.scrollTop = scrollTop - dy;
      },
      end: () => this.area.classList.remove('is-panning')
    });
  }

  /** @private The page scrolls below the layer for selecting, like it does without it. */
  _wheelOnPage(e) {
    if (e.ctrlKey || e.metaKey) return;
    const factor = e.deltaMode === 1 ? 32 : 1;
    if (this.scrollPage(e.clientX, e.clientY, e.deltaX * factor / this.scale, (e.shiftKey ? 0 : e.deltaY) * factor / this.scale + 0, e.shiftKey ? e.deltaY * factor / this.scale : 0)) e.preventDefault();
  }

  scrollPage(x, y, dx, dy, sideways = 0) {
    for (const el of this._stack(x, y)) {
      if (!el.classList.contains('cw-scrollingframe')) continue;
      const { scrollLeft, scrollTop } = el;
      el.scrollLeft += dx + sideways;
      el.scrollTop += dy;
      if (el.scrollLeft !== scrollLeft || el.scrollTop !== scrollTop) return true;
    }
    return false;
  }

  /* ============================================================
   * WINDOW
   * ============================================================ */

  setTitle(title, url) {
    this.title.textContent = title;
    if (url !== undefined) this.url.textContent = url;
  }

  /** @param {string|null|undefined} picture - A data URL */
  setFavicon(picture = null) {
    if (picture === this._favicon) return;
    this._favicon = picture;
    this.favicon.replaceChildren(picture ? h('img', { src: picture, alt: '', width: 16, height: 16, draggable: false }) : icon('site', 16));
  }

  setNote(...content) {
    this.note.textContent = '';
    this.note.hidden = content.length === 0;
    this.note.append(...content);
  }

  /** Clicks select elements instead of using the page. */
  setSelecting(on) {
    this.selecting = on;
    this.overlay.hidden = !on;
    this.canvas.classList.toggle('cw-inspect-mode', on);
    this.selectButton.setAttribute('aria-pressed', String(on));
    if (!on) this._setHover(null);
    this.skipFields();
    this.refresh();
  }

  /** While the page is edited, the Tab key goes past its text boxes. */
  skipFields() {
    for (const field of this.canvas.querySelectorAll('input, textarea')) field.tabIndex = this.selecting ? -1 : 0;
  }

  /* ============================================================
   * PLACES
   * ============================================================ */

  /** @private Elements of the page at a point, from front to back. */
  _stack(x, y) {
    const list = document.elementsFromPoint?.(x, y) ?? [];
    return list.filter((el) => el !== this.canvas && this.canvas.contains(el));
  }

  /** Key of the element at a point, or null. */
  keyAt(x, y, skip = null) {
    for (const el of this._stack(x, y)) {
      const node = el.closest('.cw-node');
      if (!node) continue;
      const key = this.studio.view.keyAt(node);
      if (key !== undefined && !skip?.(key)) return key;
    }
    return null;
  }

  /** Box of an element in page pixels, as if nothing was rotated. Null for what isn't drawn. */
  boxOf(key) {
    const el = this.studio.view.elementOf(key);
    if (!el) return null;
    if (baseClass(getElementNode(el)) === 'Folder') {
      const boxes = this.studio.store.index.withPlace([key]).map((inside) => this.boxOf(inside)).filter(Boolean);
      return boxes.length ? { ...around(boxes), angle: 0 } : null;
    }
    if (!el.getClientRects().length) return null;
    const rect = el.getBoundingClientRect();
    const page = this.canvas.getBoundingClientRect();
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    let angle = 0;
    for (let node = el; node && node !== this.canvas; node = node.parentElement) angle += Number.parseFloat(getElementNode(node)?.rotation) || 0;
    if (!angle) return { x: (rect.left - page.left) / this.scale, y: (rect.top - page.top) / this.scale, width: rect.width / this.scale, height: rect.height / this.scale, angle };
    return {
      x: ((rect.left + rect.right) / 2 - page.left) / this.scale - width / 2, y: ((rect.top + rect.bottom) / 2 - page.top) / this.scale - height / 2,
      width, height, angle
    };
  }

  /**
   * Where the content of an element starts and how large it is: what positions and scales refer
   * to. In something rotated, `angle` and `middle` say what everything in it is turned around.
   */
  contentOf(parentKey) {
    let key = parentKey;
    const { index } = this.studio.store;
    while (key !== null && index.node(key)?.class === 'Folder') key = index.places.get(key).parent;
    const el = key === null ? this.canvas : this.studio.view.elementOf(key);
    if (!el) return { x: 0, y: 0, width: this.screen.width, height: this.screen.height, angle: 0 };
    const host = key === null ? el : getChildHost(el);
    const box = measureElement(host, this.canvas);
    const width = host.clientWidth || box.width;
    const height = host.clientHeight || box.height;
    const padding = index.childrenOf(key).find((node) => node?.class === 'UIPadding');
    const side = (name, whole) => {
      const u = parseUDim(padding?.[name] ?? '0, 0');
      return u.scale * whole + u.offset;
    };
    const left = side('left', width);
    const top = side('top', height);
    const outer = key === null ? null : this.boxOf(key);
    const start = outer?.angle
      ? { x: outer.x - (el.scrollLeft || 0), y: outer.y - (el.scrollTop || 0) }
      : { x: box.x - (host === el ? el.scrollLeft || 0 : 0), y: box.y - (host === el ? el.scrollTop || 0 : 0) };
    return {
      x: start.x + left,
      y: start.y + top,
      width: Math.max(0, width - left - side('right', width)),
      height: Math.max(0, height - top - side('bottom', height)),
      angle: outer?.angle ?? 0,
      middle: outer && { x: outer.x + outer.width / 2, y: outer.y + outer.height / 2 }
    };
  }

  /** Size that a scale of 1 stands for. */
  parentSize(key) {
    return this.contentOf(this.studio.store.index.places.get(key)?.parent ?? null);
  }

  /** Boxes of elements, as positions in another one have them. */
  boxesIn(keys, parentKey) {
    const content = this.contentOf(parentKey);
    const out = new Map();
    for (const key of keys) {
      const box = this.boxOf(key);
      if (box) out.set(key, boxInside(content, box));
    }
    return out;
  }

  /**
   * The numbers an element needs in another parent to look the same.
   * @param {object} box - Where it should be, in page pixels
   */
  numbersIn(parentKey, key, box) {
    const { index } = this.studio.store;
    const to = this.contentOf(parentKey);
    return asDrawn(index.node(key), boxInside(to, box), { from: this.parentSize(key), to, grid: placedBy(index, key)?.class === 'UIGridLayout' });
  }

  /** Puts a new element into the middle of what can be seen of its parent. */
  placeInView(node, parentKey) {
    if (!hasPlace(node)) return;
    const size = parseUDim2(node.size);
    if (size.scaleX >= 1) return;
    const parent = this.contentOf(parentKey);
    const width = size.scaleX * parent.width + size.offsetX;
    const height = size.scaleY * parent.height + size.offsetY;
    const top = Math.max(0, -parent.y);
    const visible = Math.min(parent.height, this.screen.height) || this.screen.height;
    let x = Math.max(0, (parent.width - width) / 2);
    let y = Math.max(0, top + (visible - height) / 2);
    const taken = new Set(this.studio.store.index.childrenOf(parentKey).map((other) => other?.position));
    const text = () => `{0, ${Math.round(x)}},{0, ${Math.round(y)}}`;
    while (taken.has(text())) {
      x += 16;
      y += 16;
    }
    node.position = text();
  }

  /** @private Box of an element on screen, relative to the layer above the page. */
  _toStage(box) {
    return { x: box.x * this.scale, y: box.y * this.scale, width: box.width * this.scale, height: box.height * this.scale, angle: box.angle ?? 0 };
  }

  /** @private */
  _point(e) {
    const page = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - page.left) / this.scale, y: (e.clientY - page.top) / this.scale };
  }

  /* ============================================================
   * DRAWING
   * ============================================================ */

  /** @private */
  _draw() {
    const { selection, store } = this.studio;
    this.marks.textContent = '';
    if (!store.doc) return;
    if (this._hover !== null && !selection.has(this._hover) && store.index.has(this._hover)) {
      const box = this.boxOf(this._hover);
      if (box) this.marks.append(this._frame(box, 'is-hover', nameOf(store.index.node(this._hover))));
    }
    const boxes = selection.keys.map((key) => {
      const node = store.index.node(key);
      // A modifier is shown by the element it belongs to
      const shown = isModifier(node) ? store.index.places.get(key).parent : key;
      return shown === null ? null : { key: shown, box: isScript(node) ? null : this.boxOf(shown) };
    }).filter((entry) => entry?.box);
    for (const { key, box } of boxes) {
      const single = boxes.length === 1;
      const el = this._frame(box, 'is-selected', single && !this.busy ? nameOf(store.index.node(key)) : '');
      if (single && this.selecting && !isModifier(store.index.node(selection.keys[0])) && this._canResize(key)) {
        // Around something small there is only space for the corners, a little outside
        const room = isTouch() ? 64 : 28;
        const tight = { x: box.width * this.scale < room, y: box.height * this.scale < room };
        const out = isTouch() ? 9 : 4;
        for (const [x, y] of HANDLES) {
          if ((x === 0 && tight.x) || (y === 0 && tight.y)) continue;
          el.append(h('span.wr-handle', { data: { x, y }, style: {
            left: `calc(${(x + 1) * 50}% + ${tight.x ? x * out : 0}px)`, top: `calc(${(y + 1) * 50}% + ${tight.y ? y * out : 0}px)`, cursor: cursorFor(x, y, box.angle)
          } }));
        }
      }
      this.marks.append(el);
    }
    if (this._extra) this._extra();
    if (this._drop) this._drawDrop(this._drop);
    cancelAnimationFrame(this._loop);
    // Scripts may move what is selected
    if (this.studio.view.running && boxes.length) this._loop = requestAnimationFrame(() => this._draw());
  }

  /** @private */
  _canResize(key) {
    return classOf(this.studio.store.index.node(key)).icon !== 'folder';
  }

  /** @private */
  _frame(box, cls, label) {
    const at = this._toStage(box);
    return h('div.wr-mark', {
      class: cls,
      style: { left: `${at.x}px`, top: `${at.y}px`, width: `${at.width}px`, height: `${at.height}px`, transform: at.angle ? `rotate(${at.angle}deg)` : '' }
    }, label && h('span.wr-mark-name', { class: at.y < 20 ? 'is-inside' : '' }, label));
  }

  /** @private */
  _setHover(key) {
    if (this._hover === key) return;
    this._hover = key;
    this.refresh();
  }

  /** Shows which element is meant while the pointer is in a list. */
  point(key) {
    this._hover = key;
    this.refresh();
  }

  /** @private */
  _hoverAt(e) {
    const handle = this._handleAt(e);
    this.overlay.style.cursor = handle ? handle.style.cursor : '';
    this._setHover(handle ? null : this.keyAt(e.clientX, e.clientY));
  }

  /** @private The marks lie below the layer that takes the pointer, so handles are found by hand. */
  _handleAt(e) {
    const reach = e.pointerType === 'touch' ? 22 : 8;
    let best = null;
    let distance = reach;
    for (const handle of this.marks.querySelectorAll('.wr-handle')) {
      const rect = handle.getBoundingClientRect();
      let d = Math.hypot(rect.left + rect.width / 2 - e.clientX, rect.top + rect.height / 2 - e.clientY);
      // Inside of the element it is more likely meant as moving
      const around = handle.parentElement.getBoundingClientRect();
      if (e.clientX > around.left && e.clientX < around.right && e.clientY > around.top && e.clientY < around.bottom) d *= 2;
      if (d < distance) {
        best = handle;
        distance = d;
      }
    }
    return best;
  }

  /* ============================================================
   * SELECTING
   * ============================================================ */

  /**
   * Lets somebody choose an element with one press, for example for a block.
   * @param {object} options
   * @param {(key: number) => void} options.done - Not called when they press Escape or beside the page
   * @param {() => boolean} options.isWanted - Is what asks for the element still there?
   * @param {() => void} options.onend - Called in any case, before `done`
   */
  pick(options) {
    const hint = h('div.wr-pick-hint', null, 'Press the element you mean');
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      this.endPick();
    };
    this.picking = { ...options, onKey, hint };
    addEventListener('keydown', onKey, true);
    this.setSelecting(true);
    this.el.classList.add('is-picking');
    this.el.append(hint);
    enter(hint, 'drop');
  }

  /** Whoever goes on with something else doesn't choose any more. */
  endPick() {
    if (!this.picking) return;
    const { onend, onKey, hint } = this.picking;
    this.picking = null;
    removeEventListener('keydown', onKey, true);
    this.el.classList.remove('is-picking');
    leave(hint);
    onend();
  }

  /** @private */
  _down(e) {
    if (this.picking) {
      e.preventDefault();
      const key = this.keyAt(e.clientX, e.clientY);
      const { done } = this.picking;
      this.endPick();
      if (key !== null) done(key);
      return;
    }
    if (e.button === 1 || (e.button === 0 && this.panning)) {
      this._pan(e);
      return;
    }
    if (e.button !== 0 || this._text) return;
    e.preventDefault();
    document.activeElement?.blur?.();
    const { selection, store } = this.studio;
    const handle = this._handleAt(e);
    if (handle) {
      this._resize(e, Number(handle.dataset.x), Number(handle.dataset.y));
      return;
    }
    const key = this.keyAt(e.clientX, e.clientY);
    const inSelection = key !== null && selection.keys.find((selected) => selected === key || store.index.contains(selected, key));
    if (e.shiftKey) {
      if (key === null) this._marquee(e);
      else track(e, { move: () => {}, end: (event, moved) => { if (!moved) selection.toggle(key); } });
      return;
    }
    if (e.pointerType === 'touch' && inSelection === undefined) {
      this._touchScroll(e, () => (key === null ? selection.clear() : selection.set([key])));
      return;
    }
    if (inSelection) {
      this._move(e, () => selection.set([key]));
      return;
    }
    if (key === null || this._fillsParent(key)) {
      this._marquee(e, () => (key === null ? selection.clear() : selection.set([key])));
      return;
    }
    this._move(e, () => selection.set([key]), () => selection.set([key]));
  }

  /** @private Dragging starts a selection on elements that are as large as what they are in. */
  _fillsParent(key) {
    const box = this.boxOf(key);
    const parent = this.parentSize(key);
    return box && box.width >= parent.width * 0.98 && box.height >= parent.height * 0.98;
  }

  /** @private One finger scrolls the page as long as nothing is selected below it. */
  _touchScroll(e, tap) {
    let last = { x: e.clientX, y: e.clientY };
    track(e, {
      threshold: 8,
      move: (event) => {
        const dx = last.x - event.clientX;
        const dy = last.y - event.clientY;
        last = { x: event.clientX, y: event.clientY };
        if (!this.scrollPage(e.clientX, e.clientY, dx / this.scale, dy / this.scale)) {
          this.area.scrollLeft += dx;
          this.area.scrollTop += dy;
        }
      },
      end: (event, moved, cancelled) => { if (!moved && !cancelled) tap(); }
    });
  }

  /** @private */
  _marquee(e, tap) {
    const { selection, store } = this.studio;
    const from = this._point(e);
    const before = e.shiftKey ? [...selection.keys] : [];
    let rect = null;
    this._extra = () => { if (rect) this.marks.append(this._frame(rect, 'is-marquee')); };
    track(e, {
      start: () => { this.busy = true; this._setHover(null); },
      move: (event) => {
        const to = this._point(event);
        rect = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
        const hit = [];
        for (const [key, place] of store.index.places) {
          if (isModifier(place.node) || isScript(place.node) || classOf(place.node).icon === 'folder' || place.node.visible === 'false') continue;
          const box = this.boxOf(key);
          // What is only partly inside counts too, unless it is around the whole selection
          if (box && box.width && overlaps(box, rect) && !surrounds(box, rect)) hit.push(key);
        }
        selection.set([...before, ...store.index.topmost(hit)]);
        this.refresh();
      },
      end: (event, moved, cancelled) => {
        this.busy = false;
        this._extra = null;
        if (!moved && !cancelled) tap?.();
        this.refresh();
      }
    });
  }

  /* ============================================================
   * MOVING
   * ============================================================ */

  /** @private */
  _move(e, tap, start) {
    const { store, selection, edit } = this.studio;
    const merge = `move:${++this.gesture}`;
    let items = [];
    let lines = null;
    let bounds = null;
    let target = null;
    let origin = null;
    let by = [0, 0];
    track(e, {
      start: () => {
        start?.();
        this.busy = true;
        this._setHover(null);
        const keys = edit.targets.filter((key) => !isScript(store.index.node(key)) && !isModifier(store.index.node(key)));
        items = keys.map((key) => ({
          key, parts: store.index.withPlace([key]).map((part) => ({ key: part, node: store.index.node(part), box: this.boxOf(part) })), box: this.boxOf(key),
          parent: store.index.places.get(key).parent, whole: this.parentSize(key), placed: Boolean(placedBy(store.index, key)), turn: this.angleAround(key)
        })).filter((item) => item.box);
        origin = store.doc;
        const free = items.filter((item) => !item.placed);
        if (free.length) {
          bounds = around(free.map((item) => item.box));
          lines = this._snapLines(free[0].parent, items.map((item) => item.key));
        }
      },
      move: (event, sx, sy) => {
        if (!items.length) return;
        let dx = sx / this.scale;
        let dy = sy / this.scale;
        by = [dx, dy];
        const free = items.filter((item) => !item.placed);
        this._guides = [];
        // Ctrl puts the elements into the frame below the pointer; what is in a list always moves like that
        const point = this._point(event);
        const deeper = event.ctrlKey || event.metaKey;
        const leaves = !free.length || deeper;
        target = leaves ? this._dropTarget(event.clientX, event.clientY, items.map((item) => item.key), items[0].parent, !deeper) : null;
        if (free.length) {
          if (event.shiftKey) {
            if (Math.abs(dx) > Math.abs(dy)) dy = 0;
            else dx = 0;
          }
          if (!event.altKey && !leaves) [dx, dy] = this._snap(bounds, dx, dy, lines, event.shiftKey);
          let doc = store.doc;
          for (const item of free) {
            const [x, y] = turned(dx, dy, -item.turn);
            for (const { key, node } of item.parts) doc = setProps(doc, [key], { position: edit.movedBy(node, Math.round(x), Math.round(y), item.whole) });
          }
          store.commit(doc, { label: 'Move', merge, gesture: true });
        }
        this._drop = target;
        this._extra = () => {
          this._drawGuides();
          if (!free.length) for (const item of items) this.marks.append(this._frame({ ...item.box, x: item.box.x + dx, y: item.box.y + dy }, 'is-ghost'));
          if (free.length === 1 && !target) {
            const at = boxInside(this.contentOf(free[0].parent), { ...free[0].box, x: free[0].box.x + dx, y: free[0].box.y + dy });
            this._drawValue(point, `${Math.round(at.x)}, ${Math.round(at.y)}`);
          }
        };
        this.refresh();
      },
      end: (event, moved, cancelled) => {
        this.busy = false;
        this._extra = null;
        this._drop = null;
        if (!moved) {
          if (!cancelled) tap?.();
        } else if (cancelled) {
          if (store.doc !== origin) store.revert();
        } else if (target) {
          this._dropInto(items, target, merge, by);
        }
        store.endMerge();
        this.refresh();
      }
    });
  }

  /** Rotation of everything around an element. */
  angleAround(key) {
    return this.studio.store.index.ancestors(key).reduce((sum, parent) => sum + (Number.parseFloat(this.studio.store.index.node(parent).rotation) || 0), 0);
  }

  /** @private `by` is how far they were dragged, which the elements of a list don't show yet. */
  _dropInto(items, target, merge, by) {
    const { store } = this.studio;
    const keys = items.map((item) => item.key);
    const sameParent = items.every((item) => item.parent === target.parentKey);
    const { index } = store;
    if (sameParent && target.position === undefined) return;
    if (sameParent) {
      store.commit(reorder(store.doc, index, target.parentKey, keys, target.position), { label: 'Change the order', merge, gesture: true });
      return;
    }
    let doc = store.doc;
    if (target.position !== undefined) {
      // The list decides from now on, so the way there doesn't need to be kept
      for (const { key, node } of items.flatMap((item) => item.parts)) doc = setProps(doc, [key], { position: node.position });
    } else {
      // It stays where it is on the page
      for (const { key, box: before, placed } of items.flatMap((item) => item.parts.map((part) => ({ ...part, placed: item.placed })))) {
        const box = placed ? before && { ...before, x: before.x + by[0], y: before.y + by[1] } : this.boxOf(key);
        if (box) doc = setProps(doc, [key], this.numbersIn(target.parentKey, key, box));
      }
    }
    doc = moveNodes(doc, new DocumentIndex(doc), keys, target.parentKey, undefined);
    if (target.position !== undefined) doc = reorder(doc, new DocumentIndex(doc), target.parentKey, keys, target.position, true);
    store.commit(doc, { label: 'Move', merge, gesture: true });
    this.studio.selection.set(keys);
  }

  /**
   * @private
   * Where something would go at this point: { parentKey, position } — with a position only
   * when the element there arranges its content.
   * @param {number[]} moving - What is being dragged
   * @param {number|null} home - Where it comes from
   * @param {boolean} sorts - Inside of its home it only changes its place there
   */
  _dropTarget(x, y, moving = [], home = null, sorts = false) {
    const { index } = this.studio.store;
    const inside = (key) => moving.some((other) => other === key || index.contains(other, key));
    let parentKey = this.keyAt(x, y, inside);
    if (sorts && parentKey !== null && (home === null || index.contains(home, parentKey))) parentKey = home;
    // Only frames take others; a picture or text next to it means the frame around both
    while (parentKey !== null && !(['Frame', 'ScrollingFrame'].includes(index.node(parentKey)?.class) || (parentKey === home && holdsChildren(index.node(parentKey))))) parentKey = index.places.get(parentKey).parent;
    const layout = layoutOf(index, parentKey);
    if (!layout) return { parentKey };
    if (layout.sort === 'Name') return { parentKey };
    const content = this.contentOf(parentKey);
    const page = this.canvas.getBoundingClientRect();
    const point = boxInside(content, { x: (x - page.left) / this.scale, y: (y - page.top) / this.scale, width: 0, height: 0 });
    const shown = shownOrder(index, parentKey).map(keyOf);
    const grid = layout.class === 'UIGridLayout';
    const [along, across] = grid || layout.direction === 'Horizontal' ? [WIDE, HIGH] : [HIGH, WIDE];
    // What doesn't fit goes on in a new line, which starts at the front again
    const lines = [];
    for (const [key, box] of this.boxesIn(shown, parentKey)) {
      const before = lines.at(-1)?.at(-1);
      if (!before || ((grid || String(layout.wrap_list) === 'true') && box[along.start] < before[along.start] + before[along.length] - 1)) lines.push([]);
      lines.at(-1).push({ ...box, key });
    }
    const near = lines.find((boxes) => Math.max(...boxes.map((box) => box[across.start] + box[across.length])) > point[across.start]) ?? lines.at(-1) ?? [];
    const next = near.find((box) => point[along.start] < box[along.start] + box[along.length] / 2);
    const last = next ? near[near.indexOf(next) - 1] : near.at(-1);
    // Hidden elements have a number in the list as well
    const position = next ? shown.indexOf(next.key) : last ? shown.indexOf(last.key) + 1 : 0;
    const beside = next ?? last;
    if (!beside) return { parentKey, position, line: null };
    const end = last && last[along.start] + last[along.length];
    const at = !last ? next[along.start] - 4 : next ? (end + next[along.start]) / 2 : end + 4;
    const line = { [along.start]: at - 1, [along.length]: 2, [across.start]: beside[across.start], [across.length]: beside[across.length] };
    return { parentKey, position, line: boxOutside(content, line) };
  }

  /** @private */
  _drawDrop({ parentKey, line }) {
    const box = parentKey === null ? { x: 0, y: 0, width: this.screen.width, height: this.screen.height } : this.boxOf(parentKey);
    if (box) this.marks.append(this._frame(box, 'is-target'));
    if (line) {
      const at = this._toStage(line);
      const flat = at.width > at.height;
      this.marks.append(h('div.wr-drop-line', { style: {
        left: `${at.x}px`, top: `${at.y}px`, width: flat ? `${at.width}px` : '2px', height: flat ? '2px' : `${at.height}px`, transform: at.angle ? `rotate(${at.angle}deg)` : ''
      } }));
    }
  }

  /* ---------------- dropping new elements ---------------- */

  /** Shows where something from the list of elements would go. False outside of the page. */
  dragOver(x, y) {
    const area = this.area.getBoundingClientRect();
    const page = this.canvas.getBoundingClientRect();
    const inside = x > Math.max(area.left, page.left) && x < Math.min(area.right, page.right) && y > Math.max(area.top, page.top) && y < Math.min(area.bottom, page.bottom);
    this.canvas.classList.add('cw-inspect-mode');
    this._drop = inside ? this._dropTarget(x, y) : null;
    this.canvas.classList.toggle('cw-inspect-mode', this.selecting);
    this.refresh();
    return Boolean(this._drop);
  }

  dragEnd() {
    this._drop = null;
    this.refresh();
  }

  /** Inserts new nodes at a point. */
  dropNew(nodes, x, y) {
    const target = this._drop;
    this.dragEnd();
    if (!target) return false;
    const { store, edit, selection } = this.studio;
    const [node] = nodes;
    if (target.position !== undefined && nodes.some(hasPlace)) {
      let doc = insertNodes(store.doc, store.index, target.parentKey, undefined, nodes);
      doc = reorder(doc, new DocumentIndex(doc), target.parentKey, nodes.map(keyOf), target.position, true);
      store.commit(doc, { label: `Add ${nameOf(node)}` });
      selection.set(nodes.map(keyOf));
      return true;
    }
    if (hasPlace(node)) {
      const origin = this.contentOf(target.parentKey);
      const page = this.canvas.getBoundingClientRect();
      const size = parseUDim2(node.size);
      const width = size.scaleX * origin.width + size.offsetX;
      const height = size.scaleY * origin.height + size.offsetY;
      const at = boxInside(origin, { x: (x - page.left) / this.scale - width / 2, y: (y - page.top) / this.scale - height / 2, width, height });
      node.position = `{0, ${size.scaleX >= 1 ? 0 : Math.round(at.x)}},{0, ${size.scaleY >= 1 ? 0 : Math.round(at.y)}}`;
      delete node.anchor;
    }
    edit.insert(nodes, { parentKey: isScript(node) ? null : target.parentKey });
    return true;
  }

  /* ============================================================
   * RESIZING
   * ============================================================ */

  /** @private */
  _resize(e, hx, hy) {
    const { store, selection } = this.studio;
    const key = selection.last;
    const node = store.index.node(key);
    const box = this.boxOf(key);
    if (!node || !box) return;
    const merge = `resize:${++this.gesture}`;
    const whole = this.parentSize(key);
    const size = readSize(node);
    const at = parseUDim2(node.position ?? '{0, 0},{0, 0}');
    const anchor = parseVector2(node.anchor);
    const placed = Boolean(placedBy(store.index, key));
    const own = Number.parseFloat(node.rotation) || 0;
    const origin = store.doc;
    const lines = box.angle ? null : this._snapLines(store.index.places.get(key).parent, [key]);
    const ratio = box.width / Math.max(1, box.height);
    const fixedRatio = store.index.childrenOf(key).some((child) => child?.class === 'UIAspectRatioConstraint');
    this.busy = true;
    this.overlay.style.cursor = cursorFor(hx, hy, box.angle);
    track(e, {
      threshold: 2,
      move: (event, sx, sy) => {
        let [dx, dy] = turned(sx / this.scale, sy / this.scale, -box.angle);
        this._guides = [];
        if (lines && !event.altKey) {
          const edge = { x: hx < 0 ? box.x : box.x + box.width, y: hy < 0 ? box.y : box.y + box.height, width: 0, height: 0 };
          [dx, dy] = this._snap(edge, dx, dy, { x: hx ? lines.x : [], y: hy ? lines.y : [] });
        }
        const both = event.ctrlKey || event.metaKey ? 2 : 1;
        let width = Math.max(1, Math.round(box.width + hx * dx * both));
        let height = Math.max(1, Math.round(box.height + hy * dy * both));
        const keep = event.shiftKey || fixedRatio;
        if (keep) {
          if (!hx) width = Math.round(height * ratio);
          else if (!hy) height = Math.round(width / ratio);
          else if (width / height > ratio) height = Math.max(1, Math.round(width / ratio));
          else width = Math.max(1, Math.round(height * ratio));
        }
        const growX = width - box.width;
        const growY = height - box.height;
        const next = {
          x: hx || keep ? grown(size.x, growX, whole.width, width) : size.x,
          y: hy || keep ? grown(size.y, growY, whole.height, height) : size.y
        };
        const changes = sizeChanges(next);
        if (!placed) {
          // The edge on the other side stays where it is
          const [cx, cy] = turned(both === 2 ? 0 : hx * growX / 2, both === 2 ? 0 : hy * growY / 2, own);
          const x = growAxis({ scale: at.scaleX, offset: at.offsetX }, cx - (0.5 - anchor.x) * growX, whole.width);
          const y = growAxis({ scale: at.scaleY, offset: at.offsetY }, cy - (0.5 - anchor.y) * growY, whole.height);
          const moved = udim2Text({ scaleX: x.scale, offsetX: x.offset, scaleY: y.scale, offsetY: y.offset });
          if (moved !== udim2Text(at)) changes.position = moved;
          else if (node.position !== undefined) changes.position = node.position;
        }
        store.commit(setProps(store.doc, [key], changes), { label: 'Resize', merge, gesture: true });
        const point = this._point(event);
        this._extra = () => {
          this._drawGuides();
          this._drawValue(point, `${width} × ${height}`);
        };
        this.refresh();
      },
      end: (event, moved, cancelled) => {
        this.busy = false;
        this._extra = null;
        this.overlay.style.cursor = '';
        if (moved && cancelled && store.doc !== origin) store.revert();
        store.endMerge();
        this.refresh();
      }
    });
  }

  /* ============================================================
   * SNAPPING
   * ============================================================ */

  /** @private Edges and middles of the parent and of the elements next to it, in page pixels. */
  _snapLines(parentKey, except) {
    const { index } = this.studio.store;
    const lines = { x: [], y: [] };
    const add = (box) => {
      lines.x.push({ at: box.x, box }, { at: box.x + box.width / 2, box }, { at: box.x + box.width, box });
      lines.y.push({ at: box.y, box }, { at: box.y + box.height / 2, box }, { at: box.y + box.height, box });
    };
    add(this.contentOf(parentKey));
    for (const node of index.childrenOf(parentKey)) {
      if (!node || isModifier(node) || isScript(node) || node.visible === 'false' || except.includes(keyOf(node))) continue;
      const box = this.boxOf(keyOf(node));
      if (box && box.width) add(box);
    }
    return lines;
  }

  /** @private Pulls a box that is moved by dx, dy to the nearest lines. */
  _snap(box, dx, dy, lines, straight = false) {
    const reach = SNAP / this.scale;
    const pull = (from, size, move, list, axis) => {
      if (straight && !move) return move;
      let best = null;
      for (const own of size ? [from, from + size / 2, from + size] : [from]) {
        for (const line of list) {
          const off = line.at - (own + move);
          if (Math.abs(off) < reach && (!best || Math.abs(off) < Math.abs(best.off))) best = { off, line };
        }
      }
      if (!best) return move;
      this._guides.push({ axis, at: best.line.at, box: best.line.box });
      return move + best.off;
    };
    const x = pull(box.x, box.width, dx, lines.x, 'x');
    const y = pull(box.y, box.height, dy, lines.y, 'y');
    this._moved = { x: box.x + x, y: box.y + y, width: box.width, height: box.height };
    return [x, y];
  }

  /** @private */
  _drawGuides() {
    for (const { axis, at, box } of this._guides ?? []) {
      const own = this._moved;
      const s = this.scale;
      if (axis === 'x') {
        const from = Math.min(box.y, own.y);
        const to = Math.max(box.y + box.height, own.y + own.height);
        this.marks.append(h('div.wr-guide', { style: { left: `${at * s}px`, top: `${from * s}px`, width: '1px', height: `${(to - from) * s}px` } }));
      } else {
        const from = Math.min(box.x, own.x);
        const to = Math.max(box.x + box.width, own.x + own.width);
        this.marks.append(h('div.wr-guide', { style: { left: `${from * s}px`, top: `${at * s}px`, width: `${(to - from) * s}px`, height: '1px' } }));
      }
    }
  }

  /** @private */
  _drawValue(point, text) {
    this.marks.append(h('div.wr-value', { style: { left: `${point.x * this.scale + 14}px`, top: `${point.y * this.scale + 14}px` } }, text));
  }

  /** Does it have a text that can be written on the page? */
  canWrite(key) {
    const node = this.studio.store.index.node(key);
    return Boolean(node && this.studio.view.elementOf(key)?.getClientRects().length) && ['TextLabel', 'TextButton', 'TextBox'].includes(baseClass(node));
  }

  /* ============================================================
   * TEXT
   * ============================================================ */

  /** Lets text be written right on the page. */
  editText(key) {
    const { store, selection } = this.studio;
    const node = store.index.node(key);
    if (!this.canWrite(key)) return false;
    selection.set([key]);
    const el = this.studio.view.elementOf(key);
    if (!el) return false;
    const property = baseClass(node) === 'TextBox' && !node.text ? 'placeholder' : 'text';
    const look = getComputedStyle(el.querySelector('.cw-text, .cw-text-input') ?? el);
    const box = this._toStage(this.boxOf(key));
    const alignX = String(node.align_x ?? 'Center').toLowerCase();
    const area = h('textarea.wr-text-edit', {
      spellcheck: 'false', 'aria-label': 'Text', value: node[property] ?? '',
      style: {
        left: `${box.x}px`, top: `${box.y}px`, width: `${Math.max(box.width, 60)}px`, minHeight: `${Math.max(box.height, 24)}px`,
        font: `${look.fontStyle} ${look.fontWeight} ${Math.max(9, parseFloat(look.fontSize) * this.scale)}px/${1.22} ${look.fontFamily}`, color: look.color, textAlign: alignX
      }
    });
    const merge = `text:${++this.gesture}`;
    const fit = () => {
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight}px`;
      const align = node.align_y ?? 'Center';
      const free = Math.max(0, box.height - area.scrollHeight);
      area.style.paddingTop = `${align === 'Top' ? 0 : align === 'Bottom' ? free : free / 2}px`;
    };
    el.classList.add('wr-editing-text');
    this._text = area;
    let open = true;
    const close = (keep) => {
      if (!open) return;
      open = false;
      this._text = null;
      this.studio.view.elementOf(key)?.classList.remove('wr-editing-text');
      area.remove();
      if (!keep && store.index.node(key)?.[property] !== node[property]) store.revert();
      store.endMerge();
      this.refresh();
    };
    area.addEventListener('input', () => {
      area.style.paddingTop = '0';
      store.commit(setProps(store.doc, [key], { [property]: area.value }), { label: 'Change the text', merge, gesture: true });
      this.studio.view.elementOf(key)?.classList.add('wr-editing-text');
      fit();
    });
    area.addEventListener('blur', () => close(true));
    area.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) close(true);
    });
    area.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.overlay.append(area);
    fit();
    area.focus();
    area.select();
    return true;
  }

  /** Space bar: the hand moves the stage while it is held. */
  setPanning(on) {
    if (this.panning === on) return;
    this.panning = on;
    this.area.classList.toggle('is-hand', on);
  }

  isTypingOnPage() {
    return Boolean(this._text) || isTyping(document.activeElement);
  }
}

/* ============================================================
 * HELPERS
 * ============================================================ */

/** A size that is dragged is no longer "as large as the content". */
function grown(axis, px, whole, result) {
  if (axis.hug) return { scale: 0, offset: result, hug: false };
  return { ...growAxis(axis, px, whole), hug: false };
}

/** A box on the page, as positions in an element have it. */
function boxInside(content, box) {
  if (!content.angle) return { ...box, x: box.x - content.x, y: box.y - content.y };
  const [x, y] = turned(box.x + box.width / 2 - content.middle.x, box.y + box.height / 2 - content.middle.y, -content.angle);
  return { ...box, x: x + content.middle.x - box.width / 2 - content.x, y: y + content.middle.y - box.height / 2 - content.y, angle: (box.angle ?? 0) - content.angle };
}

/** The way back. */
function boxOutside(content, box) {
  if (!content.angle) return { ...box, x: box.x + content.x, y: box.y + content.y };
  const [x, y] = turned(box.x + content.x + box.width / 2 - content.middle.x, box.y + content.y + box.height / 2 - content.middle.y, content.angle);
  return { ...box, x: x + content.middle.x - box.width / 2, y: y + content.middle.y - box.height / 2, angle: (box.angle ?? 0) + content.angle };
}

function around(boxes) {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}

const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const surrounds = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;

function cursorFor(x, y, angle) {
  const cursors = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
  const own = Math.round(Math.atan2(y, x) * 180 / Math.PI + angle);
  return cursors[((Math.round(own / 45) % 4) + 4) % 4];
}
