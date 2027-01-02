/**
 * The properties of what is selected, or of the site when nothing is.
 */

import { layoutKind, layoutOf, placedBy } from '../model/arrange.js';
import { actionsOf, eventsOf, isModifier, isScript, isSite, keyOf, modifiersOf, nameOf, patched, rootsOf, usesOf } from '../model/document.js';
import {
  changesForClass, classOf, fieldOf, FONTS, holdsChildren, imageChanges, keysOf, MODIFIERS, relativesOf, SITE_FIELDS, valueOf
} from '../model/element_schema.js';
import { num, parseUDim, parseUDim2, parseVector2, readSize, sizeChanges, udim2Text, udimText, vectorText } from '../model/geometry.js';
import { baseClass } from '../properties.js';
import { hexToRgb } from '../script_values.js';
import { shownText } from '../scripting/block_words.js';
import { EVENT_BY_ID, labelOf } from '../scripting/blocks.js';
import { parseColorSequence, parseNumberSequence } from '../styling.js';
import { h, icon, perFrame, storage } from '../ui/dom.js';
import { openColorPicker } from '../ui/color_picker.js';
import {
  anchorField, iconToggle, numberField, pickerField, segmentedField, selectField, stopsField, swatchField, textField, toggleField
} from '../ui/fields.js';
import { contextMenu, openMenu } from '../ui/menu.js';
import { scrollFrame } from '../ui/scroll_frame.js';
import { toast } from '../ui/dialog.js';
import { robloxImage } from '../roblox_images.js';
import { openAssetFinder } from './asset_finder.js';
import { PropertyCards } from './property_cards.js';

const FOLDED = 'catweb-runner:folded';
const SECTION_ICONS = {
  Layout: 'ratio', Text: 'text', Image: 'image', Link: 'link', Product: 'coin', Item: 'shirt', Input: 'textbox', Scrolling: 'scroll', Fill: 'brush', More: 'more',
  Content: 'list-layout', Effects: 'shadow', Behavior: 'event', Attributes: 'attribute', 'Other keys': 'json', Script: 'script', Events: 'event', General: 'site', Contents: 'layers'
};
const ALIGNMENTS = [['left', 'align-left'], ['center', 'align-center'], ['right', 'align-right'], ['top', 'align-top'], ['middle', 'align-middle'], ['bottom', 'align-bottom']];
/** How many letters the options of a choice may have together to stand next to each other. */
const SEGMENT_LETTERS = 20;
const SIDES = { left: 'L', right: 'R', top: 'T', bottom: 'B' };
/** Keys that the panel edits in another way than one row each. */
const HANDLED = new Set(['class', 'globalid', 'alias', 'children', 'content', 'visible', 'position', 'size', 'width', 'height', 'anchor', 'image', 'text_transparency']);

const NOWHERE = '{0, 0},{0, 0}';
/** One of the two axes of a position or size, and the same text with another one. */
const axisOf = (text, axis) => { const u = parseUDim2(text); return { scale: u[`scale${axis}`], offset: u[`offset${axis}`] }; };
const withAxis = (text, axis, { scale, offset }) => udim2Text({ ...parseUDim2(text), [`scale${axis}`]: scale, [`offset${axis}`]: offset });

export class PropertiesPanel {
  constructor(studio) {
    this.studio = studio;
    this.folded = new Set(JSON.parse(storage.get(FOLDED) ?? '["More","Attributes"]'));
    this.body = h('div.wr-props');
    this.head = h('header.wr-props-head');
    this.el = h('aside.wr-side.is-right', { 'aria-label': 'Properties' }, this.head, scrollFrame(this.body));
    this.cards = new PropertyCards(this.el, this.body, { show: () => { if (!studio._sides().right) studio.toggleProperties(true); } });
    const menuOf = (e) => {
      const section = e.target.closest('.wr-prop-title')?.parentElement.dataset.name;
      // A finger that holds a title is about to move the section
      if (section) return e.type === 'pointerdown' ? null : this.cards.menu(section);
      // A finger that holds one of these is about to drag it
      if (e.type === 'pointerdown' && e.target.closest('.wr-number-label, .wr-stops')) return null;
      return this.nodes?.length ? studio.elementMenu() : studio.siteMenu();
    };
    for (const el of [this.el, this.cards.layer]) contextMenu(el, menuOf, () => (this.nodes?.length === 1 ? nameOf(this.nodes[0]) : null));
    this._sync = [];
    this._shape = '';
    this.refresh = perFrame(() => this._refresh());
  }

  /** @private The selected nodes; a modifier stands for the element it belongs to. */
  _nodes() {
    const { index } = this.studio.store;
    const keys = this.studio.selection.keys.map((key) => (isModifier(index.node(key)) ? index.places.get(key).parent : key)).filter((key) => key !== null && index.has(key));
    return [...new Set(keys)].map((key) => index.node(key));
  }

  /** @private Builds the panel again only when it needs other fields. */
  _refresh() {
    if (!this.el.isConnected || !this.studio.store.doc) return;
    const { index, doc } = this.studio.store;
    const nodes = this._nodes();
    this.nodes = nodes;
    const shape = nodes.length
      ? nodes.map((node) => {
        const key = keyOf(node);
        const inner = modifiersOf(node);
        const conditional = [node, ...inner].map((item) => keysOf(item.class).filter((k) => comesAndGoes(item, k)).join());
        const extra = Object.keys(node).filter((k) => !HANDLED.has(k) && !keysOf(node.class).includes(k)).join();
        return [key, node.class, extra, conditional, keyOf(placedBy(index, key) ?? node), layoutKind(index, key), readSize(node).x.hug, readSize(node).y.hug, inner.map((child) => keyOf(child)).join(), Array.isArray(node.attributes) ? node.attributes.length : 0, isScript(node) ? eventsOf(node).map((event) => `${eventLabel(event, index)}${actionsOf(event).length}`).join() : usesOf(doc, node.globalid).map((use) => `${use.listens}${use.blocks}${keyOf(use.event)}`).join()].join(':');
      }).join('|')
      : `site:${isSite(doc)}`;
    if (shape !== this._shape) {
      this._shape = shape;
      this._build();
      return;
    }
    for (const sync of this._sync) sync();
  }

  /** @private */
  _build() {
    const scroll = this.body.scrollTop;
    const focus = this._focusPlace();
    this._sync = [];
    this.head.replaceChildren(icon('grip', 16));
    this.body.textContent = '';
    this.cards.clear();
    if (!this.nodes.length) this._site();
    else {
      this._header();
      const [first] = this.nodes;
      if (this.nodes.every(isScript)) this._script(first);
      else if (this.nodes.some(isScript)) this.body.append(h('p.wr-hint', null, 'Scripts and elements have no properties in common.'));
      else this._element();
    }
    this.head.querySelector(':scope > .wr-icon-btn').after(h('button.wr-icon-btn.wr-phone-only', { 'aria-label': 'Close', onclick: () => this.studio.toggleProperties(false) }, icon('x')));
    this.cards.place();
    this.body.scrollTop = scroll;
    if (focus) this._focusAgain(focus);
  }

  /** Is this one of its controls, wherever its section is? */
  holds(el) {
    return this.el.contains(el) || this.cards.layer.contains(el);
  }

  /** @private */
  _all(selector) {
    return [this.el, this.cards.layer].flatMap((part) => [...part.querySelectorAll(selector)]);
  }

  /** @private Controls with this name in a section of the panel, or beside the sections. */
  _controls(name, section) {
    return this._all('button, input, textarea').filter((el) => controlName(el) === name && sectionName(el) === section);
  }

  /** @private Which control has the focus, in words that still fit after the panel was built again. */
  _focusPlace() {
    const el = document.activeElement;
    if (!this.holds(el)) return null;
    const name = controlName(el);
    const section = sectionName(el);
    return { el, name, section, number: this._controls(name, section).indexOf(el) };
  }

  /**
   * @private
   * The same control has the focus again. When it is gone, the title of its section gets it:
   * without the focus, the next key would change the element instead of the panel.
   */
  _focusAgain({ el, name, section, number }) {
    const alike = this._controls(name, section);
    const titles = this._all('.wr-prop-title');
    const next = alike[number] ?? alike.at(-1) ?? titles.find((title) => sectionName(title) === section) ?? titles[0] ?? this.head.querySelector('button');
    this.studio.passFocus(next, el);
  }

  /* ============================================================
   * BUILDING BLOCKS
   * ============================================================ */

  /** Adds a field that follows the document. `read` gets the newest nodes. */
  _bind(field, read) {
    const sync = () => field.set(...[].concat([read()]));
    this._sync.push(sync);
    return field.el;
  }

  /** @private */
  _section(name, ...content) {
    const open = !this.folded.has(name);
    const section = h('section.wr-prop-section', { class: open ? '' : 'is-folded', data: { name } },
      h('button.wr-prop-title', { 'aria-expanded': String(open), onclick: (e) => {
        const folds = section.classList.toggle('is-folded');
        e.currentTarget.setAttribute('aria-expanded', String(!folds));
        if (folds) this.folded.add(name);
        else this.folded.delete(name);
        storage.set(FOLDED, JSON.stringify([...this.folded]));
      } }, icon(SECTION_ICONS[name] ?? 'frame', 16), h('span', null, name), icon('chevron-down', 16)),
      h('div.wr-prop-list', null, content));
    this.cards.add(name, section);
    return section;
  }

  /** @private */
  _row(label, control, { hint, tall = false } = {}) {
    return h('div.wr-prop', { class: tall ? 'is-tall' : '' }, h('span.wr-prop-label', { 'data-tip': hint ?? null }, label), control);
  }

  /** @private Newest version of nodes. */
  _fresh(nodes) {
    const { index } = this.studio.store;
    return nodes.map((node) => index.node(keyOf(node)) ?? node);
  }

  /** @private The value all nodes share, or null. */
  _common(nodes, read) {
    const values = this._fresh(nodes).map(read);
    return values.every((value) => value === values[0]) ? values[0] : null;
  }

  /** @private */
  _set(nodes, changes, label, merge) {
    this.studio.edit.set(changes, { keys: nodes.map(keyOf), label, merge });
  }

  /** @private */
  _done() {
    this.studio.store.endMerge();
  }

  /** Row for one key of the schema. */
  _field(nodes, key) {
    const field = fieldOf(nodes[0], key);
    if (field.when && !nodes.some((node) => field.when(node))) return null;
    // Transparency belongs to the colour next to it
    if (keysOf(nodes[0].class).some((other) => fieldOf(nodes[0], other).alpha === key)) return null;
    const read = () => this._common(nodes, (node) => valueOf(node, key));
    const change = (value, merge = `${key}`) => this._set(nodes, { [key]: value }, `Change ${field.label.toLowerCase()}`, merge);
    const shift = (by, min = -Infinity, max = Infinity) => this._setEach(nodes, (node) => ({ [key]: num(Math.max(min, Math.min(max, (Number(valueOf(node, key)) || 0) + by))) }), `Change ${field.label.toLowerCase()}`, key);
    const ondone = () => this._done();
    const label = field.label;
    const value = read();
    const row = (control, more) => this._row(label, control, { hint: field.hint, ...more });

    switch (field.type) {
      case 'boolean': return row(this._bind(toggleField({ value, label, onchange: (on) => change(String(on)) }), read));
      case 'choice': {
        const options = field.options;
        // Side by side all of them are as wide as the longest one, and a word must not be cut off
        const letters = Math.max(...options.map((option) => (field.names?.[option] ?? option).length)) * options.length;
        if (field.icons || (options.length <= 3 && letters <= SEGMENT_LETTERS)) {
          return row(this._bind(segmentedField({ value, options, icons: field.icons, names: field.names, label, onchange: change }), read));
        }
        return row(this._bind(selectField({ value, options, names: field.names, label, onchange: change }), read));
      }
      case 'number': case 'degrees': {
        const number = numberField({
          value, name: label, label: '', step: field.step ?? 1, min: field.min, max: field.max, unit: field.type === 'degrees' ? '°' : field.unit,
          onchange: (n) => change(String(n)), onshift: (by) => shift(by, field.min, field.max), ondone
        });
        return row(this._bind(number, read));
      }
      case 'percent': return row(this._bind(numberField({
        value, name: label, unit: '%', factor: 100, min: 0, max: 1, onchange: (n) => change(String(n)), onshift: (by) => shift(by, 0, 1), ondone
      }), read));
      case 'color': return this._color(nodes, key, field);
      case 'udim': return row(this._udim(nodes, key, field));
      case 'udim2': return row(this._udim2(nodes, key, field), { tall: true });
      case 'vector2': case 'limits': return row(this._pair(nodes, key, field));
      case 'font': return row(this._bind(pickerField({
        value, label, custom: true, onchange: change, items: () => this._fonts()
      }), read));
      case 'textsize': return row(this._textSize(nodes, key));
      case 'image': return row(this._image(nodes, key));
      case 'canvas': return row(this._canvas(nodes, key), { tall: true });
      case 'gradient': case 'fade': return this._stops(nodes, key, field);
      case 'lines': return h('div.wr-prop.is-wide', null, this._bind(textField({ value, label, lines: true, placeholder: label, onchange: change, ondone }), read));
      default: return row(this._bind(textField({ value, label, placeholder: field.placeholder, onchange: (text) => change(text), ondone }), read));
    }
  }

  /** @private */
  _color(nodes, key, field) {
    const read = () => this._common(nodes, (node) => String(valueOf(node, key)).toLowerCase());
    const alpha = field.alpha;
    const opacity = () => (alpha ? this._common(nodes, (node) => 1 - (Number.parseFloat(alpha === 'font_transparency' ? node.font_transparency ?? node.text_transparency ?? 0 : valueOf(node, alpha)) || 0)) : 1);
    const setOpacity = (n) => this._set(nodes, { [alpha]: String(Number((1 - n).toFixed(3))), ...(alpha === 'font_transparency' ? { text_transparency: undefined } : {}) }, 'Change transparency', alpha);
    const swatch = swatchField({
      value: read(), label: field.label,
      onclick: (at) => openColorPicker(at, {
        color: read() ?? '#ffffff', opacity: alpha ? opacity() ?? 1 : null, swatches: this.swatches(),
        oncolor: (color) => this._set(nodes, { [key]: color }, `Change ${field.label.toLowerCase()}`, key),
        onopacity: setOpacity, ondone: () => this._done()
      })
    });
    if (!alpha) return this._row(field.label, this._bind(swatch, read));
    const show = () => swatch.set(read(), opacity());
    show();
    this._sync.push(show);
    const number = numberField({ value: opacity(), name: `${field.label} opacity`, unit: '%', factor: 100, digits: 0, min: 0, max: 1, onchange: setOpacity, ondone: () => this._done() });
    return this._row(field.label, h('div.wr-prop-split.is-color', null, swatch.el, this._bind(number, opacity)));
  }

  /** @private Colours the document uses, the frequent ones first. */
  swatches() {
    const counts = new Map();
    const visit = (value) => {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          if (key === 'content') continue;
          if (typeof inner === 'string' && (key === 'background' || key.endsWith('color')) && hexToRgb(inner) && !inner.startsWith('[')) {
            const color = inner.toLowerCase();
            counts.set(color, (counts.get(color) ?? 0) + 1);
          } else if (inner && typeof inner === 'object') visit(inner);
        }
      }
    };
    visit(this.studio.store.doc);
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([color]) => color);
  }

  /** @private Changes of its own for each of the nodes. */
  _setEach(nodes, changesOf, label, merge) {
    this.studio.edit.setEach(changesOf, { keys: nodes.map(keyOf), label, merge });
  }

  /**
   * @private
   * One UDim: percent and pixels. The nodes may have one of the two in common and keep the other.
   * @param {(node: object) => { scale: number, offset: number }} how.read
   * @param {(node: object, value: object) => object} how.write - Changes that give the node this value
   */
  _udimPair(nodes, { read, write, name, names = ['', ''], label, merge }) {
    const part = (which, title, look) => {
      const common = () => this._common(nodes, (node) => read(node)[which]);
      const change = (next) => this._setEach(nodes, (node) => write(node, { ...read(node), [which]: next(read(node)[which]) }), label, merge);
      return this._bind(numberField({
        value: common(), name: title, ...look, onchange: (n) => change(() => n), onshift: (by) => change((n) => n + by), ondone: () => this._done()
      }), common);
    };
    return [part('scale', `${name} in percent`, { label: names[0], unit: '%', factor: 100 }), part('offset', `${name} in pixels`, { label: names[1], unit: 'px' })];
  }

  /** @private */
  _udim(nodes, key, field) {
    return h('div.wr-prop-split', null, this._udimPair(nodes, {
      read: (node) => parseUDim(valueOf(node, key)), write: (node, value) => ({ [key]: udimText(value) }), name: field.label, label: `Change ${field.label.toLowerCase()}`, merge: key
    }));
  }

  /** @private */
  _udim2(nodes, key, field) {
    return h('div.wr-prop-grid', null, ['X', 'Y'].map((axis) => this._udimPair(nodes, {
      read: (node) => axisOf(valueOf(node, key), axis), write: (node, value) => ({ [key]: withAxis(valueOf(node, key), axis, value) }),
      name: `${field.label} ${axis}`, names: [axis, ''], label: `Change ${field.label.toLowerCase()}`, merge: key
    })));
  }

  /** @private Two plain numbers; "inf" is shown as an empty field. */
  _pair(nodes, key, field) {
    const limits = field.type === 'limits';
    const parts = (node) => valueOf(node, key).split(',').map((part) => part.trim());
    const read = (i) => () => this._common(nodes, (node) => {
      const part = parts(node)[i] ?? '';
      return part === 'inf' || part === '' ? '' : Number(part) || 0;
    });
    const write = (i, n) => this._setEach(nodes, (node) => ({ [key]: [0, 1].map((j) => (j === i ? (n === null ? 'inf' : String(n)) : parts(node)[j] ?? '0')).join(', ') }), `Change ${field.label.toLowerCase()}`, key);
    const make = (i, label) => {
      const number = numberField({ value: read(i)(), label, name: `${field.label} ${label}`, unit: limits ? 'px' : '', step: limits ? 1 : 0.05, placeholder: limits ? 'Any' : '', onchange: (n) => write(i, n), ondone: () => this._done() });
      if (limits) number.input.addEventListener('change', () => { if (!number.input.value.trim()) write(i, key === 'max_size' ? null : 0); });
      return this._bind(number, read(i));
    };
    return h('div.wr-prop-split', null, make(0, limits ? 'W' : 'X'), make(1, limits ? 'H' : 'Y'));
  }

  /** @private */
  _textSize(nodes, key) {
    const read = () => this._common(nodes, (node) => valueOf(node, key));
    const number = numberField({
      value: read(), name: 'Text size', unit: '', min: 1, max: 200, placeholder: 'Scaled', onchange: (n) => this._set(nodes, { [key]: String(Math.round(n * 100) / 100) }, 'Change the text size', key), ondone: () => this._done()
    });
    const shown = () => { const value = read(); return value === 'scaled' ? '' : value; };
    const fits = iconToggle({
      value: read() === 'scaled', on: 'fit', tip: 'As large as the box allows',
      onchange: (on) => this._set(nodes, { [key]: on ? 'scaled' : '20' }, 'Change the text size')
    });
    return h('div.wr-prop-line', null, this._bind(number, shown), this._bind(fits, () => read() === 'scaled'));
  }

  /** @private */
  _fonts() {
    const used = new Set();
    const visit = (nodes) => { for (const node of nodes) { if (node?.font) used.add(node.font); if (Array.isArray(node?.children)) visit(node.children); } };
    visit(rootsOf(this.studio.store.doc));
    return [...[...used].map((font) => ({ value: font, group: 'On this page' })), ...FONTS.filter((font) => !used.has(font)).map((font) => ({ value: font, group: 'All fonts' }))];
  }

  /** @private */
  _image(nodes, key) {
    const read = () => this._common(nodes, (node) => String(valueOf(node, key)));
    const { field, look } = this._picture('Image ID', read, (text) => this._set(nodes, imageChanges(text, key), 'Change the image', key));
    const open = h('button.wr-icon-btn', { 'data-tip': 'Open on Roblox', 'aria-label': 'Open on Roblox', onclick: () => {
      const id = read();
      if (id) globalThis.open(`https://create.roblox.com/store/asset/${id}`, '_blank', 'noopener');
      else toast('There is no image yet');
    } }, icon('external', 16));
    return h('div.wr-prop-line', null, look, field, open);
  }

  /** @private The picture, and the field with its ID. Both open the list of images. */
  _picture(label, read, set) {
    const field = textField({
      value: read(), label, placeholder: 'Image ID', clean: (text) => text.replace(/^.*?(\d{4,}).*$/s, '$1').replace(/\D/g, ''),
      onchange: set, ondone: () => this._done()
    });
    const find = () => openAssetFinder({ kind: 'image', value: read(), onpick: (id) => { set(id); this._done(); } });
    const look = h('button.wr-picture', { tabindex: '-1', 'data-tip': 'Find images', 'aria-label': 'Find images', onclick: find });
    let last;
    const show = () => {
      const picture = robloxImage(read(), show) || null;
      if (picture === last) return;
      last = picture;
      look.replaceChildren(picture ? h('img', { src: picture, alt: '', draggable: false }) : icon('image', 16));
    };
    show();
    this._sync.push(show);
    return { field: h('div.wr-finding', null, this._bind(field, read), h('button.wr-find', { 'data-tip': 'Find images', 'aria-label': 'Find images', onclick: find }, icon('find', 16))), look };
  }

  /** @private */
  _canvas(nodes, key) {
    const kinds = { auto_y: 'Grows down', auto_x: 'Grows sideways', auto_xy: 'Grows both ways', fixed: 'Fixed size' };
    const read = () => this._common(nodes, (node) => (/^auto/.test(valueOf(node, key)) ? (valueOf(node, key) === 'auto' ? 'auto_xy' : valueOf(node, key)) : 'fixed'));
    const select = selectField({
      value: read(), options: Object.keys(kinds), names: kinds, label: 'Content size',
      onchange: (kind) => this._set(nodes, { [key]: kind === 'fixed' ? '{0, 0},{2, 0}' : kind }, 'Change the content size')
    });
    const el = h('div.wr-prop-stack', null, this._bind(select, read));
    if (read() === 'fixed') el.append(this._udim2(nodes, key, { label: 'Content size' }));
    return el;
  }

  /** @private */
  _stops(nodes, key, field) {
    const kind = field.type === 'gradient' ? 'color' : 'fade';
    const read = () => {
      const text = this._common(nodes, (node) => valueOf(node, key));
      return kind === 'color' ? parseColorSequence(text ?? field.fallback) : parseNumberSequence(text ?? field.fallback);
    };
    const stops = stopsField({
      value: read(), kind, swatches: this.swatches(), pickColor: openColorPicker,
      onchange: (list) => this._set(nodes, { [key]: JSON.stringify(list.map(([at, value]) => [at, kind === 'color' ? value.replace('#', '') : value])) }, `Change ${field.label.toLowerCase()}`, key),
      ondone: () => this._done()
    });
    return h('div.wr-prop.is-wide', null, h('span.wr-prop-label', null, field.label), this._bind(stops, read));
  }

  /* ============================================================
   * ELEMENTS
   * ============================================================ */

  /** @private */
  _header() {
    const { studio, nodes } = this;
    const [first] = nodes;
    if (nodes.length > 1) {
      this.head.append(h('span.wr-props-count', null, `${nodes.length} selected`), this._moreButton());
      return;
    }
    const name = textField({
      value: first.alias ?? '', label: 'Name', placeholder: nameOf(first),
      onchange: () => {}, ondone: (text) => studio.edit.rename(keyOf(first), text)
    });
    name.el.classList.add('wr-props-name');
    this.head.append(icon(classOf(first).icon), this._bind(name, () => this._fresh([first])[0].alias ?? ''), this._moreButton());
    const relatives = relativesOf(String(first.class));
    if (relatives.length) {
      const names = Object.fromEntries(relatives.map((cls) => [cls, classOf({ class: cls }).name]));
      this.head.append(h('div.wr-props-kind', null, this._row('Kind', this._bind(selectField({
        value: String(first.class), options: relatives, names, label: 'Kind',
        onchange: (cls) => studio.edit.setEach((node) => changesForClass(node, cls), { keys: [keyOf(first)], label: 'Change the kind' })
      }), () => String(this._fresh([first])[0].class)))));
    }
  }

  /** @private */
  _moreButton() {
    return h('button.wr-icon-btn', { 'data-tip': 'More', 'aria-label': 'More', onclick: (e) => openMenu(e.currentTarget, this.studio.elementMenu(), { align: 'end' }) }, icon('more'));
  }

  /** @private */
  _element() {
    const { nodes } = this;
    const [first] = nodes;
    const groups = classOf(first).groups;
    // Only what all of them have
    const shared = (keys) => keys.filter((key) => nodes.every((node) => keysOf(node.class).includes(key)));
    const same = nodes.every((node) => node.class === first.class);
    for (const { name, keys } of groups) {
      const usable = shared(keys);
      if (!usable.length) continue;
      if (name === 'Layout') this._layout(usable);
      else if (name === 'Text') this._text(usable);
      else this._section(name, usable.map((key) => this._field(nodes, key)));
      if (name === 'Layout' && nodes.length === 1 && holdsChildren(first) && ['Frame', 'ScrollingFrame'].includes(first.class)) this._arranges(first);
    }
    if (nodes.length === 1) {
      this._effects(first);
      if (first.class === 'Folder') this.body.append(h('p.wr-hint', null, 'A folder only keeps the layers tidy. It has no size and no color.'));
      this._behaviour(first);
      this._attributes(first);
      this._others(first);
    } else if (!same) this.body.append(h('p.wr-hint', null, 'Only what the selected elements have in common is shown.'));
  }

  /** @private Position, size and the rest of the geometry. */
  _layout(keys) {
    const { nodes, studio } = this;
    const { index } = studio.store;
    const placed = nodes.every((node) => placedBy(index, keyOf(node)));
    const free = nodes.every((node) => !placedBy(index, keyOf(node)));
    const parts = [];

    if (free) {
      parts.push(h('div.wr-align', { role: 'group', 'aria-label': 'Align' }, ALIGNMENTS.map(([edge, name]) => h('button.wr-icon-btn', {
        'data-tip': `Align ${{ left: 'left', center: 'center', right: 'right', top: 'top', middle: 'middle', bottom: 'bottom' }[edge]}`, 'aria-label': `Align ${edge}`, onclick: () => studio.edit.align(edge)
      }, icon(name)))));
      const anchorOf = () => {
        const text = this._common(nodes, (node) => String(node.anchor ?? '0, 0').replace(/\s/g, ''));
        return text === null ? null : [parseVector2(text).x, parseVector2(text).y];
      };
      const anchor = anchorField({ value: anchorOf(), onchange: (point) => this._setAnchor(point) });
      parts.push(h('div.wr-prop.is-wide', null, h('span.wr-prop-label', null, 'Position'), h('div.wr-place', null,
        h('div.wr-prop-grid', null, ['X', 'Y'].map((axis) => this._udimPair(nodes, {
          read: (node) => axisOf(node.position ?? NOWHERE, axis), write: (node, value) => ({ position: withAxis(node.position ?? NOWHERE, axis, value) }),
          name: axis, names: [axis, ''], label: 'Move', merge: 'position'
        }))),
        this._bind(anchor, anchorOf))));
    } else if (placed) {
      const layout = placedBy(index, keyOf(nodes[0]));
      parts.push(h('p.wr-hint', null, `The ${layout.class === 'UIGridLayout' ? 'grid' : 'list'} around it decides where it is.`));
      if (layout.sort !== 'Name') parts.push(this._field(nodes, 'order'));
    }

    const inGrid = nodes.every((node) => placedBy(index, keyOf(node))?.class === 'UIGridLayout');
    if (!inGrid) {
      const hugOf = (axis) => () => this._common(nodes, (node) => readSize(node)[axis].hug);
      const line = (axis, label, name) => {
        const hugs = hugOf(axis)();
        const hug = iconToggle({
          value: Boolean(hugs), on: axis === 'x' ? 'limits' : 'text-size', tip: `${name} fits the content`,
          onchange: (on) => studio.edit.setEach((node, key) => {
            const size = readSize(node);
            const box = studio.stage.boxOf(key);
            // What isn't drawn right now can't be measured and keeps the numbers it had
            if (!on && !box && (size[axis].scale || size[axis].offset)) return sizeChanges({ ...size, [axis]: { ...size[axis], hug: false } });
            const px = Math.round((axis === 'x' ? box?.width : box?.height) ?? 100);
            return sizeChanges({ ...size, [axis]: on ? { ...size[axis], hug: true } : { scale: 0, offset: px, hug: false } });
          }, { keys: nodes.map(keyOf), label: 'Resize' })
        });
        hug.el.querySelector('.wr-icon').replaceWith(icon(axis === 'x' ? 'hug-x' : 'hug-y', 16));
        const fields = hugs
          ? [h('span.wr-prop-fits', null, h('b', null, label), 'Fits the content')]
          : this._udimPair(nodes, {
            read: (node) => readSize(node)[axis], write: (node, value) => sizeChanges({ ...readSize(node), [axis]: value }), name, names: [label, ''], label: 'Resize', merge: 'size'
          });
        return [...fields, this._bind({ el: hug.el, set: (on) => hug.el.setAttribute('aria-pressed', String(Boolean(on))) }, hugOf(axis))];
      };
      parts.push(h('div.wr-prop.is-wide', null, h('span.wr-prop-label', null, 'Size'), h('div.wr-size', null, line('x', 'W', 'Width'), line('y', 'H', 'Height'))));
    }
    for (const key of ['rotation', 'z_index', 'canvas']) if (keys.includes(key)) parts.push(this._field(nodes, key));
    this._section('Layout', parts);
  }

  /** @private The element stays where it is when its anchor changes. */
  _setAnchor(point) {
    const { studio, nodes } = this;
    studio.edit.setEach((node, key) => {
      const before = parseVector2(node.anchor);
      const box = studio.stage.boxOf(key);
      const changes = { anchor: point[0] || point[1] ? vectorText(point[0], point[1]) : undefined };
      if (box) changes.position = studio.edit.movedBy(node, Math.round((point[0] - before.x) * box.width), Math.round((point[1] - before.y) * box.height), studio.stage.parentSize(key));
      return changes;
    }, { keys: nodes.map(keyOf), label: 'Change the anchor' });
  }

  /** @private */
  _text(keys) {
    const { nodes } = this;
    const has = (key) => keys.includes(key);
    const align = (key) => {
      const field = fieldOf(nodes[0], key);
      const read = () => this._common(nodes, (node) => valueOf(node, key));
      return this._bind(segmentedField({ value: read(), options: field.options, icons: field.icons, label: field.label, onchange: (value) => this._set(nodes, { [key]: value }, 'Align the text') }), read);
    };
    const rest = ['font_weight', 'font_style', 'line_height', 'wrap', 'truncate', 'rich'];
    this._section('Text',
      has('text') && this._field(nodes, 'text'),
      ['font', 'font_size', 'font_color'].filter(has).map((key) => this._field(nodes, key)),
      this._row('Align', h('div.wr-prop-split', null, align('align_x'), align('align_y'))),
      rest.filter(has).map((key) => this._field(nodes, key)));
  }

  /** @private How the element arranges what is in it. */
  _arranges(node) {
    const { studio } = this;
    const key = keyOf(node);
    const { index } = studio.store;
    const layout = layoutOf(index, key);
    const kind = segmentedField({
      value: layoutKind(index, key), options: ['free', 'list', 'grid'], names: { free: 'Free', list: 'List', grid: 'Grid' }, label: 'Arrangement',
      onchange: (next) => studio.edit.setLayout(next, key)
    });
    const padding = index.childrenOf(key).find((child) => child?.class === 'UIPadding');
    this._section('Content',
      this._row('Arrange', kind.el),
      layout && MODIFIERS[layout.class].keys.map((name) => this._field([layout], name)),
      padding ? [
        h('div.wr-prop-sub', null, h('span', null, 'Padding'), h('button.wr-icon-btn', { 'data-tip': 'Remove', 'aria-label': 'Remove padding', onclick: () => studio.edit.removeNode(keyOf(padding), 'Remove padding') }, icon('x', 16))),
        this._padding(padding)
      ] : this._row('Padding', h('button.wr-btn.is-quiet', { onclick: () => studio.edit.addModifier('UIPadding', [key]) }, icon('plus', 16), 'Add')));
  }

  /** @private Two sides in a row. When one of them has a percentage, every side has a row with both numbers, like the size. */
  _padding(node) {
    const read = (name) => parseUDim(valueOf(this._fresh([node])[0], name));
    const hasPercent = () => Object.keys(SIDES).some((name) => read(name).scale !== 0);
    const both = hasPercent();
    // "Undo" can bring a percentage back
    if (!both) this._sync.push(() => { if (hasPercent()) { this._shape = ''; this.refresh(); } });
    return h('div.wr-prop-grid', null, Object.entries(SIDES).map(([name, letter]) => {
      const [percent, pixels] = this._udimPair([node], {
        read: (padding) => parseUDim(valueOf(padding, name)), write: (padding, value) => ({ [name]: udimText(value) }),
        name: `Padding ${name}`, names: both ? [letter, ''] : ['', letter], label: 'Change padding', merge: `pad-${name}`
      });
      return both ? [percent, pixels] : pixels;
    }));
  }

  /** @private Corners, outlines, shadows and the other modifiers. */
  _effects(node) {
    const { studio } = this;
    const key = keyOf(node);
    const children = modifiersOf(node);
    const arranged = ['Frame', 'ScrollingFrame'].includes(node.class);
    const shown = children.filter((child) => !(arranged && (MODIFIERS[child.class]?.layout || child.class === 'UIPadding')));
    if (node.class === 'Folder') return;
    const add = h('button.wr-btn.is-quiet.wr-prop-add', { onclick: (e) => openMenu(e.currentTarget, Object.entries(MODIFIERS)
      .filter(([cls, spec]) => (spec.many || !children.some((child) => child.class === cls)) && !(arranged && (spec.layout || cls === 'UIPadding')))
      .map(([cls, spec]) => ({ label: spec.name, icon: spec.icon, action: () => studio.edit.addModifier(cls, [key]) })), { title: 'Add an effect' }) }, icon('plus', 16), 'Add an effect');
    this._section('Effects', shown.map((child) => this._effect(child)), add);
  }

  /** @private */
  _effect(node) {
    const spec = MODIFIERS[node.class];
    const { studio } = this;
    const keys = spec?.keys ?? [];
    const corners = keys.filter((name) => fieldOf(node, name).optional);
    const some = corners.some((name) => node[name] !== undefined);
    const more = corners.length > 0 && h('button.wr-icon-btn', {
      'data-tip': 'Every corner on its own', 'aria-label': 'Every corner on its own', 'aria-pressed': String(some),
      onclick: () => studio.edit.set(Object.fromEntries(corners.map((name) => [name, some ? undefined : valueOf(node, 'radius')])), { keys: [keyOf(node)], label: 'Change corners' })
    }, icon('corner', 16));
    return h('div.wr-effect', null,
      h('div.wr-prop-sub', null, icon(spec?.icon ?? 'frame', 16), h('span', null, spec?.name ?? node.class), more || null,
        h('button.wr-icon-btn', { 'data-tip': 'Remove', 'aria-label': `Remove ${spec?.name ?? node.class}`, onclick: () => studio.edit.removeNode(keyOf(node), `Remove ${(spec?.name ?? node.class).toLowerCase()}`) }, icon('x', 16))),
      keys.filter((name) => (corners.includes(name) ? some : true)).map((name) => this._field([node], name)));
  }

  /** @private Opens an event. The row follows when an element in it gets another name. */
  _eventRow(script, event, shape, note) {
    const label = h('span.wr-row-label');
    const name = () => { label.textContent = eventLabel(event, this.studio.store.index); };
    name();
    this._sync.push(name);
    return h('button.wr-row', { onclick: () => this.studio.openEvent(keyOf(script), event) }, icon(shape, 16), label, h('span.wr-row-note', null, note));
  }

  /** @private What scripts do with the element. */
  _behaviour(node) {
    const { studio } = this;
    const uses = usesOf(studio.store.doc, node.globalid);
    const rows = uses.slice(0, 12).map(({ script, event, listens, blocks }) => this._eventRow(script, event, listens ? 'event' : 'blocks', listens ? '' : `${blocks}×`));
    const isButton = ['TextButton', 'ImageButton'].includes(baseClass(node));
    const options = [
      isButton && ['When pressed', '1'], isButton && ['When right clicked', '13'], baseClass(node) === 'TextBox' && ['When submitted with Enter', '8'],
      ['When the mouse is over it', '3'], ['When the mouse leaves', '5'], ['When the mouse button goes down', '11'], ['When the mouse button goes up', '12'], ['When something about it changes', '10']
    ].filter(Boolean).filter(([, id]) => EVENT_BY_ID.has(id));
    this._section('Behavior', rows, h('button.wr-btn.is-quiet.wr-prop-add', { onclick: (e) => openMenu(e.currentTarget, options.map(([label, id]) => ({
      label, icon: 'event', action: () => studio.addEventFor(node, id)
    })), { title: 'Start a script' }) }, icon('plus', 16), 'Add an event'));
  }

  /** @private Names and values that scripts read with "Get attribute". */
  _attributes(node) {
    const { studio } = this;
    const read = () => (Array.isArray(this._fresh([node])[0].attributes) ? this._fresh([node])[0].attributes : []);
    const write = (list, merge) => studio.edit.set({ attributes: list.length ? list : undefined }, { keys: [keyOf(node)], label: 'Change attributes', merge });
    const change = (i, part, value) => write(read().map((entry, at) => (at === i ? { ...entry, [part]: { ...entry?.[part], value } } : entry)), `attribute-${i}-${part}`);
    this._section('Attributes', read().map((entry, i) => h('div.wr-attribute', null,
      this._bind(textField({ value: String(entry?.name?.value ?? ''), label: 'Name', placeholder: 'Name', onchange: (text) => change(i, 'name', text), ondone: () => this._done() }), () => String(read()[i]?.name?.value ?? '')),
      this._bind(textField({ value: String(entry?.value?.value ?? ''), label: 'Value', placeholder: 'Value', onchange: (text) => change(i, 'value', text), ondone: () => this._done() }), () => String(read()[i]?.value?.value ?? '')),
      h('button.wr-icon-btn', { 'data-tip': 'Remove', 'aria-label': 'Remove the attribute', onclick: () => write(read().filter((_, at) => at !== i)) }, icon('x', 16)))),
    h('button.wr-btn.is-quiet.wr-prop-add', { onclick: () => {
      const names = read().map((other) => String(other?.name?.value));
      let n = 1;
      while (names.includes(String(n))) n++;
      write([...read(), { name: { value: String(n) }, value: { value: '' } }]);
    } }, icon('plus', 16), 'Add an attribute'));
  }

  /** @private Keys the editor has no field for. */
  _others(node) {
    const known = new Set([...HANDLED, ...keysOf(node.class)]);
    const keys = Object.keys(node).filter((key) => !known.has(key) && typeof node[key] !== 'object');
    if (keys.length) this._section('Other keys', keys.map((key) => this._field([node], key)));
  }

  /** @private */
  _script(node) {
    const { studio } = this;
    const key = keyOf(node);
    if (this.nodes.length > 1) {
      this._section('Script', this._field(this.nodes, 'enabled'));
      return;
    }
    const events = eventsOf(node);
    this._section('Script', this._field([node], 'enabled'),
      h('div.wr-prop-buttons', null,
        h('button.wr-btn', { onclick: () => studio.openScript(key, 'blocks') }, icon('blocks'), 'Blocks'),
        h('button.wr-btn', { onclick: () => studio.openScript(key, 'code') }, icon('code'), 'Code')));
    if (events.length) {
      this._section('Events', events.slice(0, 80).map((event) => this._eventRow(node, event, String(event.id) === '6' ? 'function' : 'event', String(actionsOf(event).length))));
    }
  }

  /* ============================================================
   * SITE
   * ============================================================ */

  /** @private */
  _site() {
    const { studio } = this;
    const { doc } = studio.store;
    this.head.append(icon('site'), h('span.wr-props-count', null, isSite(doc) ? 'Site' : 'Snippet'),
      h('button.wr-icon-btn', { 'data-tip': 'More', 'aria-label': 'More', onclick: (e) => openMenu(e.currentTarget, studio.siteMenu(), { align: 'end' }) }, icon('more')));
    if (isSite(doc)) {
      const set = (key, value) => {
        const { doc: site } = studio.store;
        const changes = { [key]: value === '' && key !== 'title' ? undefined : value };
        // Exports of the game have the picture twice, as a number and as an address
        if (key === 'thumbnail_id' && site.thumbnail !== undefined) changes.thumbnail = value ? `rbxassetid://${value}` : undefined;
        studio.store.commit(patched(site, changes), { label: `Change ${SITE_FIELDS[key].label.toLowerCase()}`, merge: `site-${key}` });
      };
      const read = (key) => () => String(studio.store.doc?.[key] ?? SITE_FIELDS[key].fallback);
      const id = (key) => {
        const { field, look } = this._picture(SITE_FIELDS[key].label, read(key), (text) => set(key, text));
        return this._row(SITE_FIELDS[key].label, h('div.wr-prop-line', null, look, field));
      };
      const swatch = swatchField({
        value: read('background')(), label: 'Background',
        onclick: (at) => openColorPicker(at, { color: read('background')(), swatches: this.swatches(), oncolor: (color) => set('background', color), ondone: () => this._done() })
      });
      this._sync.push(() => swatch.set(read('background')()));
      this._section('General',
        this._row('Title', this._bind(textField({ value: read('title')(), label: 'Title', placeholder: 'Untitled', onchange: (text) => set('title', text), ondone: () => this._done() }), read('title'))),
        this._row('Background', swatch.el), id('favicon'), id('thumbnail_id'));
    } else {
      this._section('General', h('p.wr-hint', null, 'A snippet has no title and no background. Turn it into a site to publish it on its own.'),
        h('div.wr-prop-buttons', null, h('button.wr-btn', { onclick: () => studio.turnIntoSite() }, icon('site'), 'Turn into a site')));
    }
    const counts = () => {
      let elements = 0;
      let blocks = 0;
      for (const { node } of studio.store.index.places.values()) {
        if (isScript(node)) blocks += eventsOf(node).reduce((sum, event) => sum + 1 + actionsOf(event).length, 0);
        else if (!isModifier(node)) elements++;
      }
      return [elements, studio.store.index.scripts.length, blocks];
    };
    const numbers = h('dl.wr-numbers');
    const draw = () => {
      numbers.textContent = '';
      counts().forEach((n, i) => numbers.append(h('div', null, h('dd', null, n.toLocaleString('en')), h('dt', null, ['Elements', 'Scripts', 'Blocks'][i]))));
    };
    draw();
    this._sync.push(draw);
    this._section('Contents', numbers);
  }
}

const controlName = (el) => el.getAttribute('aria-label') ?? el.textContent;
const sectionName = (el) => el.closest('.wr-prop-section')?.querySelector('.wr-prop-title').textContent;

/** Is this one of the fields that are only there for some values, and does it have one of them? */
function comesAndGoes(node, key) {
  const { type, optional, when } = fieldOf(node, key);
  if (type === 'canvas') return !/^auto/.test(valueOf(node, key));
  return optional ? node[key] !== undefined : Boolean(when?.(node));
}


/** What the blocks call an element. */
function elementName(value, index) {
  if (!value || /^\{.*\}$/.test(value)) return value;
  const node = index.byId.get(value);
  return node ? nameOf(node) : { '(parent)': 'Around the script', Page: 'Page' }[value] ?? 'Missing element';
}

/** "When button pressed" as text, for lists. */
export function eventLabel(event, index) {
  const parts = shownText(event, true);
  const word = (part) => (part?.t === 'object' ? elementName(String(part.value ?? ''), index) : part?.value ?? '');
  const text = parts.map((part) => (typeof part === 'string' ? part : word(part))).join(' ').replace(/\s*\.\.\.$/, '').replace(/\s+/g, ' ').trim();
  if (String(event?.id) === '6') return `Function ${parts.find((part) => part && typeof part === 'object')?.value ?? ''}`.trim();
  return text || (EVENT_BY_ID.has(String(event?.id)) ? labelOf(EVENT_BY_ID.get(String(event.id))) : 'Event');
}
