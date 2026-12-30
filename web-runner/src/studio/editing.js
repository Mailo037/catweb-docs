/**
 * Everything that can be done to the selected elements. The keyboard, the menus, the stage
 * and the panels all use these commands, so they behave the same everywhere.
 */

import { layoutOf, placedBy, renumber, reorder, restack, setLayout, shownOrder, unwrap, wrap } from '../model/arrange.js';
import {
  applyProps, cloneForPaste, cloneJson, DocumentIndex, editNodes, findsByName, hasPlace, insertNodes, isModifier, isScript, keyOf, moveNodes, nameOf, newId, removeNodes, replaceNode, rootsOf, setProps
} from '../model/document.js';
import { changesForClass, classOf, holdsChildren, isContainer, MODIFIERS } from '../model/element_schema.js';
import { growAxis, parseUDim2, turned, udim2Text } from '../model/geometry.js';
import { instantiate } from '../model/templates.js';
import { copyText } from '../ui/dom.js';
import { toast } from '../ui/dialog.js';

export class Editing {
  constructor(studio) {
    this.studio = studio;
    this.clipboard = null;
    /** Where the elements came from that were cut last. */
    this._cut = null;
    /** Copies that were pasted last. */
    this._pasted = new Set();
  }

  get store() { return this.studio.store; }
  get index() { return this.studio.store.index; }
  get selection() { return this.studio.selection; }

  /** The selected nodes without those inside of another selected one. */
  get targets() {
    return this.index.topmost(this.selection.keys);
  }

  /** What moves and hides when the selected nodes do: for folders that is what is in them. */
  get placed() {
    return this.index.withPlace(this.targets);
  }

  /* ---------------- properties ---------------- */

  set(changes, { keys = this.selection.keys, label = 'Change', merge } = {}) {
    if (!keys.length) return;
    this.store.commit(setProps(this.store.doc, keys, changes), { label, merge });
  }

  /** Changes of its own for every element. */
  setEach(changesOf, { keys = this.selection.keys, label = 'Change', merge } = {}) {
    let doc = this.store.doc;
    for (const key of keys) {
      const node = this.index.node(key);
      const changes = node && changesOf(node, key);
      if (changes) doc = setProps(doc, [key], changes);
    }
    this.store.commit(doc, { label, merge });
  }

  rename(key, name) {
    const node = this.index.node(key);
    if (!node) return;
    const clean = name.trim();
    this.set({ alias: clean || undefined }, { keys: [key], label: 'Rename' });
  }

  toggleVisible(list = this.targets) {
    const keys = this.index.withPlace(list);
    const hidden = keys.every((key) => this.index.node(key)?.visible === 'false');
    this.set({ visible: hidden ? 'true' : 'false' }, { keys, label: hidden ? 'Show' : 'Hide' });
  }

  turnInto(cls, keys = this.selection.keys) {
    this.setEach((node) => changesForClass(node, cls), { keys, label: `Turn into ${classOf({ class: cls }).name.toLowerCase()}` });
  }

  /** Moves elements by pixels. Relative positions stay relative. */
  nudge(dx, dy) {
    const keys = this.placed.filter((key) => !placedBy(this.index, key));
    if (!keys.length) return;
    const { stage } = this.studio;
    this.setEach((node, key) => ({ position: this.movedBy(node, ...turned(dx, dy, -stage.angleAround(key)), stage.parentSize(key)) }), { keys, label: 'Move', merge: 'nudge' });
  }

  movedBy(node, dx, dy, whole) {
    const at = parseUDim2(node.position ?? '{0, 0},{0, 0}');
    const x = growAxis({ scale: at.scaleX, offset: at.offsetX }, dx, whole.width);
    const y = growAxis({ scale: at.scaleY, offset: at.offsetY }, dy, whole.height);
    return udim2Text({ scaleX: x.scale, offsetX: x.offset, scaleY: y.scale, offsetY: y.offset });
  }

  /** Puts elements to an edge or the middle of what they are in. */
  align(edge) {
    const [axis, value] = { left: ['x', 0], center: ['x', 0.5], right: ['x', 1], top: ['y', 0], middle: ['y', 0.5], bottom: ['y', 1] }[edge];
    const keys = this.placed.filter((key) => !placedBy(this.index, key));
    this.setEach((node) => {
      const at = parseUDim2(node.position ?? '{0, 0},{0, 0}');
      const anchor = String(node.anchor ?? '0, 0').split(',').map((n) => Number(n) || 0);
      if (axis === 'x') return { position: udim2Text({ ...at, scaleX: value, offsetX: 0 }), anchor: `${value}, ${anchor[1] ?? 0}` };
      return { position: udim2Text({ ...at, scaleY: value, offsetY: 0 }), anchor: `${anchor[0]}, ${value}` };
    }, { keys, label: 'Align' });
  }

  /** Fills the element around it. */
  fillParent() {
    this.set({ position: '{0, 0},{0, 0}', size: '{1, 0},{1, 0}', anchor: undefined, width: undefined, height: undefined }, { keys: this.placed, label: 'Fill the space' });
  }

  restack(where) {
    this.store.commit(restack(this.store.doc, this.index, this.targets, where), { label: { front: 'Bring to front', back: 'Send to back', forward: 'Bring forward', backward: 'Send backward' }[where] });
  }

  /* ---------------- modifiers and layouts ---------------- */

  addModifier(cls, keys = this.targets) {
    let doc = this.store.doc;
    const used = this.freshIds();
    for (const key of keys) {
      const node = { class: cls, globalid: newId(used), ...MODIFIERS[cls].make };
      doc = insertNodes(doc, new DocumentIndex(doc), key, 0, [node]);
    }
    this.store.commit(doc, { label: `Add ${MODIFIERS[cls].name.toLowerCase()}` });
  }

  removeNode(key, label = 'Delete') {
    const { parent } = this.index.places.get(key);
    if (layoutOf(this.index, parent) === this.index.node(key)) this.setLayout('free', parent, label);
    else this.store.commit(replaceNode(this.store.doc, this.index, key, null), { label });
  }

  setLayout(kind, key, label = 'Change layout') {
    const { stage } = this.studio;
    const boxes = stage.boxesIn(this.index.childrenOf(key).filter(hasPlace).map(keyOf), key);
    this.store.commit(setLayout(this.store.doc, this.index, key, kind, this.freshIds(), { boxes, whole: stage.contentOf(key) }), { label });
  }

  /* ---------------- structure ---------------- */

  remove(keys = this.targets) {
    if (!keys.length) return;
    const first = this.index.places.get(keys[0]);
    const nodes = keys.map((key) => this.index.node(key));
    const inside = nodes.reduce((sum, node) => sum + countInside(node), 0);
    if (keys.length === 1) this.removeNode(keys[0], `Delete ${nameOf(nodes[0])}`);
    else this.store.commit(removeNodes(this.store.doc, keys), { label: `Delete ${keys.length} elements` });
    if (first?.parent && this.index.has(first.parent)) this.selection.set([first.parent]);
    else this.selection.clear();
    if (inside > 4) toast(`Deleted ${inside} elements`, { action: { label: 'Undo', run: () => this.store.undo() } });
  }

  duplicate() {
    const keys = this.targets;
    if (!keys.length) return;
    // All at once, so that a copied script uses the button that was copied with it
    const copies = cloneForPaste(keys.map((key) => this.index.node(key)), this.freshIds());
    this.uniqueNames(copies);
    let doc = this.store.doc;
    keys.forEach((key, i) => {
      const { parent } = this.index.places.get(key);
      const index = new DocumentIndex(doc);
      if (!placedBy(this.index, key)) copies[i] = this._shifted(copies[i], 16);
      doc = insertNodes(doc, index, parent, index.places.get(key).index + 1, [copies[i]]);
    });
    this.store.commit(doc, { label: 'Duplicate' });
    this.selection.set(copies.map(keyOf));
  }

  /** @private A copy that doesn't lie exactly on top of the original. */
  _shifted(node, by) {
    const inside = new DocumentIndex([node]).withPlace([keyOf(node)]);
    return editNodes([node], inside, (item) => applyProps(item, { position: this.movedBy(item, by, by, { width: 0, height: 0 }) }))[0];
  }

  /** Copies go to the clipboard as CatWeb JSON, which the game can import as well. */
  async copy({ quiet = false } = {}) {
    const nodes = this.targets.map((key) => this.index.node(key));
    if (!nodes.length) return false;
    this.clipboard = JSON.stringify(cloneJson(nodes), null, 2);
    this._cut = null;
    this._pasted.clear();
    const ok = await copyText(this.clipboard);
    if (!quiet) toast(ok ? `Copied ${nodes.length > 1 ? `${nodes.length} elements` : nameOf(nodes[0])}` : 'Copied inside of the Web Runner. The browser didn’t allow the clipboard.');
    return true;
  }

  async cut() {
    const keys = this.targets;
    if (!await this.copy({ quiet: true })) return;
    const places = keys.map((key) => this.index.places.get(key));
    const nodes = keys.map((key) => this.index.node(key));
    this.remove(keys);
    const [{ parent, index }] = places;
    if (places.every((place) => place.parent === parent)) this._cut = { nodes, parent, position: index, selected: this.selection.keys.join() };
  }

  /** Pastes elements next to the selected one, or into it when it holds others. */
  paste(nodes) {
    const list = nodes.filter((node) => node && typeof node === 'object' && node.class);
    if (!list.length) return false;
    const copies = cloneForPaste(list, this.freshIds());
    this.uniqueNames(copies);
    const cut = this._cut;
    this._cut = null;
    const last = this.selection.last;
    const place = last !== null ? this.index.places.get(last) : null;
    const isOne = (node) => list.some((other) => other.class === node.class && other.globalid === node.globalid && other.alias === node.alias);
    // Modifiers belong to what is selected, everything else goes into frames only
    const goesInto = () => !this._pasted.has(last) && !(place.node.globalid && isOne(place.node)) && (isContainer(place.node) || (holdsChildren(place.node) && list.every(isModifier)));
    if (cut && cut.nodes.length === list.length && cut.nodes.every(isOne) && cut.selected === this.selection.keys.join() && (cut.parent === null || this.index.has(cut.parent))) {
      // Back to where it was cut
      this.insert(copies, { parentKey: cut.parent, position: Math.min(cut.position, this.index.childrenOf(cut.parent).length) });
    } else if (place && goesInto()) this.insert(copies, { parentKey: last });
    else if (place) this.insert(copies, { parentKey: place.parent, position: place.index + 1 });
    else this.insert(copies, { parentKey: null });
    this._pasted = new Set(copies.map(keyOf));
    return true;
  }

  /** Inserts finished nodes and selects them. */
  insert(nodes, { parentKey = null, position, label } = {}) {
    let doc = insertNodes(this.store.doc, this.index, parentKey, position, nodes);
    const layout = layoutOf(this.index, parentKey);
    const moving = nodes.filter(hasPlace).map(keyOf);
    if (layout && layout.sort !== 'Name' && moving.length) {
      // A list shows its children by their number
      const shown = shownOrder(this.index, parentKey);
      const before = position === undefined ? null : this.index.childrenOf(parentKey).slice(0, position).filter(hasPlace).at(-1);
      doc = position === undefined
        ? append(doc, shown, moving)
        : reorder(doc, new DocumentIndex(doc), parentKey, moving, before ? shown.indexOf(before) + 1 : 0, true);
    }
    this.store.commit(doc, { label: label ?? `Add ${nodes.length > 1 ? 'elements' : nameOf(nodes[0])}` });
    this.selection.set(nodes.map(keyOf));
  }

  /** Makes elements from a template, with IDs and names of their own. */
  make(template) {
    const dark = this.studio.pageIsDark();
    return instantiate([cloneJson(template.make({ dark }))], { used: this.freshIds(), names: this.names() });
  }

  /** Where a new element goes when nobody said where. */
  insertTemplate(template) {
    const nodes = this.make(template);
    const last = this.selection.last;
    const place = last !== null ? this.index.places.get(last) : null;
    if (nodes[0].class === 'script') {
      this.insert(nodes, { parentKey: null });
      return nodes;
    }
    let parentKey = null;
    if (place) {
      parentKey = isContainer(place.node) ? last : place.parent;
    }
    if (!layoutOf(this.index, parentKey)) this.studio.stage.placeInView(nodes[0], parentKey);
    this.insert(nodes, { parentKey });
    return nodes;
  }

  /**
   * Moves elements in the tree.
   * @param {Map<number, object>} [numbers] - New places and sizes, so that they stay where they are on the page
   */
  moveInTree(keys, parentKey, position, numbers = new Map()) {
    let doc = this.store.doc;
    for (const [key, changes] of numbers) doc = setProps(doc, [key], changes);
    doc = moveNodes(doc, new DocumentIndex(doc), keys, parentKey, position);
    const index = new DocumentIndex(doc);
    const layout = layoutOf(index, parentKey);
    // A list shows its children by their number, so the new place has to be in the numbers too
    if (layout && layout.sort !== 'Name') {
      const children = index.childrenOf(parentKey).filter(hasPlace).map(keyOf);
      const others = shownOrder(index, parentKey).map(keyOf).filter((key) => !keys.includes(key));
      const moved = children.filter((key) => keys.includes(key));
      if (!moved.length) {
        this.store.commit(doc, { label: 'Move' });
        return;
      }
      const before = children.slice(0, children.indexOf(moved[0])).at(-1);
      others.splice(before === undefined ? 0 : others.indexOf(before) + 1, 0, ...moved);
      doc = renumber(doc, index, others);
    }
    this.store.commit(doc, { label: 'Move' });
  }

  /** Puts the selected elements into a frame of their own. */
  wrap(layout = null) {
    const keys = this.targets.filter((key) => !isModifier(this.index.node(key)));
    if (!keys.length) return;
    const parent = this.index.places.get(keys[0]).parent;
    if (keys.some((key) => this.index.places.get(key).parent !== parent)) {
      toast('Select elements that are in the same frame');
      return;
    }
    const { stage } = this.studio;
    const result = wrap(this.store.doc, this.index, keys, {
      boxes: stage.boxesIn(this.index.withPlace(keys), parent), whole: stage.contentOf(parent), layout, name: this.uniqueName('group'), used: this.freshIds()
    });
    this.store.commit(result.doc, { label: 'Put into a frame' });
    this.selection.set([result.key]);
  }

  /** Is there a frame to take away, with something in it that stays? */
  canUnwrap(key) {
    const node = this.index.node(key);
    return Boolean(node) && isContainer(node) && this.index.childrenOf(key).some((child) => child && !isModifier(child));
  }

  unwrap(keys = this.targets) {
    const { stage } = this.studio;
    // All are measured before the first one goes
    const frames = keys.filter((key) => this.canUnwrap(key)).map((key) => {
      const { parent } = this.index.places.get(key);
      return { key, boxes: stage.boxesIn(this.index.withPlace(this.index.childrenOf(key).filter(Boolean).map(keyOf)), parent), sizes: { from: stage.contentOf(key), to: stage.contentOf(parent) } };
    });
    if (!frames.length) return;
    let doc = this.store.doc;
    const out = [];
    for (const { key, boxes, sizes } of frames) {
      const result = unwrap(doc, new DocumentIndex(doc), key, boxes, sizes);
      doc = result.doc;
      out.push(...result.keys);
    }
    this.store.commit(doc, { label: 'Take out of the frame' });
    this.selection.set(out);
  }

  selectParent() {
    const parent = this.selection.last === null ? null : this.index.places.get(this.selection.last)?.parent;
    if (parent) this.selection.set([parent]);
    else this.selection.clear();
  }

  selectAll() {
    const parent = this.selection.last === null ? null : this.index.places.get(this.selection.last)?.parent ?? null;
    this.selection.set(this.index.childrenOf(parent).filter((node) => node && !isModifier(node) && !isScript(node)).map(keyOf));
  }

  /* ---------------- names and IDs ---------------- */

  /** IDs that are taken. A copy, because the caller adds the new ones. */
  freshIds() {
    return new Set(this.index.ids);
  }

  names() {
    return [...this.index.byAlias.keys()];
  }

  uniqueName(base) {
    const taken = this.index.byAlias;
    if (!taken.has(base)) return base;
    let n = 2;
    while (taken.has(`${base}${n}`)) n++;
    return `${base}${n}`;
  }

  /**
   * Copies get a number, because code tells elements apart by their names. What is inside of
   * a copy keeps its name when a script may look for it.
   */
  uniqueNames(nodes) {
    const taken = new Set(this.index.byAlias.keys());
    const inside = !findsByName(this.store.doc) && !findsByName(nodes);
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (node.alias && !isModifier(node)) {
        const base = String(node.alias);
        const [, stem, digits] = /^(.*?)(\d*)$/s.exec(base);
        for (let n = (Number(digits) || 1) + 1; taken.has(node.alias); n++) node.alias = `${stem}${n}`;
        taken.add(node.alias);
      }
      if (inside && Array.isArray(node.children)) node.children.forEach(visit);
    };
    nodes.forEach(visit);
  }
}

function countInside(node) {
  return 1 + (Array.isArray(node?.children) ? node.children.reduce((sum, child) => sum + (child && !isModifier(child) ? countInside(child) : 0), 0) : 0);
}

/** Numbers new elements of a list behind the ones that are there, and leaves those alone. */
function append(doc, shown, moving) {
  let next = Math.max(0, ...shown.map((node) => Number.parseFloat(node.order) || 0));
  return editNodes(doc, moving, (node) => applyProps(node, { order: String(++next) }));
}

/** Elements in pasted text: a snippet, a single element or the content of a whole site. */
export function nodesFromText(text) {
  try {
    const parsed = JSON.parse(text);
    return rootsOf(parsed).filter((node) => node && typeof node === 'object' && typeof node.class === 'string');
  } catch {
    return [];
  }
}
