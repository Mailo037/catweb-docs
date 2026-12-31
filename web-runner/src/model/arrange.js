/**
 * Edits that need more than one step: putting elements into an order, a frame or a layout.
 * All of them return the new document.
 */

import { applyProps, DocumentIndex, editNodes, hasPlace, insertNodes, isModifier, keyOf, newId, removeNodes, replaceNode } from './document.js';
import { MODIFIERS } from './element_schema.js';
import { num, parseUDim2, parseVector2, readSize, sizeChanges, udim2Text } from './geometry.js';
import { isUDim2 } from '../coordinates.js';

/** The list or grid that places the children of an element (or of the page, for `null`). */
export function layoutOf(index, parentKey) {
  return index.childrenOf(parentKey).find((node) => node?.class === 'UIListLayout' || node?.class === 'UIGridLayout') ?? null;
}

/** The layout that decides where an element is. What is in a folder is not part of the layout around it. */
export function placedBy(index, key) {
  const parent = index.places.get(key)?.parent ?? null;
  return parent !== null && index.node(parent)?.class === 'Folder' ? null : layoutOf(index, parent);
}

const orderOf = (node) => Number.parseFloat(node.order) || 0;

/** Children of an element in the order in which a list shows them. */
export function shownOrder(index, parentKey) {
  const layout = layoutOf(index, parentKey);
  const nodes = index.childrenOf(parentKey).filter(hasPlace);
  if (!layout) return nodes;
  if (layout.sort === 'Name') return [...nodes].sort((a, b) => String(a.alias ?? '').localeCompare(String(b.alias ?? '')));
  return nodes.map((node, i) => [node, i]).sort((a, b) => orderOf(a[0]) - orderOf(b[0]) || a[1] - b[1]).map(([node]) => node);
}

/** Gives the children the order of `keys`: number 1, 2, 3 … */
export function renumber(doc, index, keys) {
  const numbers = new Map(keys.map((key, i) => [key, String(i + 1)]));
  return editNodes(doc, keys, (node) => (hasPlace(node) ? applyProps(node, { order: numbers.get(keyOf(node)) }) : node));
}

/**
 * Moves elements inside of a list to place number `position` (as shown, counted before the move).
 * @param {boolean} [arrived] - They have just come into the list and weren't counted
 */
export function reorder(doc, index, parentKey, moving, position, arrived = false) {
  const shown = shownOrder(index, parentKey).map(keyOf).filter((key) => !arrived || !moving.includes(key));
  const before = shown.slice(0, position).filter((key) => !moving.includes(key));
  const after = shown.slice(position).filter((key) => !moving.includes(key));
  return renumber(doc, index, [...before, ...moving, ...after]);
}

/** The element something is drawn in. Folders only sort the layers and draw nothing. */
function drawnIn(index, key) {
  let { parent } = index.places.get(key);
  while (index.node(parent)?.class === 'Folder') ({ parent } = index.places.get(parent));
  return parent;
}

const layerOf = (node) => Number.parseFloat(node.z_index ?? '1') || 0;

/**
 * In front of or behind the others. Elements are drawn by `z_index`, then in the order of the
 * document, so only those get another layer that would be drawn at the wrong place.
 * @param {number[]} keys - Several elements keep their order among each other
 * @param {'front'|'back'|'forward'|'backward'} where
 */
export function restack(doc, index, keys, where) {
  const moving = new Set(index.withPlace(keys));
  const layers = new Map();
  for (const parent of new Set([...moving].map((key) => drawnIn(index, key)))) {
    const nodes = index.withPlace(index.childrenOf(parent).filter(Boolean).map(keyOf)).map((key, at) => ({ key, layer: layerOf(index.node(key)), at }));
    const drawn = [...nodes].sort((a, b) => a.layer - b.layer || a.at - b.at);
    const moves = (item) => moving.has(item.key);
    const up = where === 'front' || where === 'forward';
    let next = drawn;
    if (where === 'front') next = [...drawn.filter((item) => !moves(item)), ...drawn.filter(moves)];
    else if (where === 'back') next = [...drawn.filter(moves), ...drawn.filter((item) => !moves(item))];
    else {
      next = [...drawn];
      const order = next.map((item, i) => i);
      for (const i of up ? order.reverse() : order) {
        const other = up ? i + 1 : i - 1;
        if (next[other] && moves(next[i]) && !moves(next[other])) [next[i], next[other]] = [next[other], next[i]];
      }
    }
    if (next.every((item, i) => item === drawn[i])) continue;
    const list = up ? next : next.reverse();
    const step = up ? 1 : -1;
    list.reduce((last, item) => {
      const later = (item.at - last.at) * step > 0;
      const right = (item.layer - last.layer) * step > 0 || (item.layer === last.layer && later);
      const layer = right ? item.layer : last.layer + (later ? 0 : step);
      if (layer !== item.layer) layers.set(item.key, String(layer));
      return { at: item.at, layer };
    });
  }
  return layers.size ? editNodes(doc, [...layers.keys()], (node) => applyProps(node, { z_index: layers.get(keyOf(node)) })) : doc;
}

/* ============================================================
 * FRAMES AROUND ELEMENTS
 * ============================================================ */

/** The two axes, by the names that boxes and positions use for them. */
const AXES = [
  { start: 'x', length: 'width', scale: 'scaleX', offset: 'offsetX' },
  { start: 'y', length: 'height', scale: 'scaleY', offset: 'offsetY' }
];
const placeOf = (node) => parseUDim2(node.position ?? '{0, 0},{0, 0}');

/** Is it drawn smaller than its size says? */
const isLimited = (node) => Boolean(node.children?.some((child) => child?.class === 'UIAspectRatioConstraint' || child?.class === 'UISizeConstraint'));

/**
 * The canvas of a scroll area is measured by what is around the area, so its numbers change with that.
 * @param {(axis: { scale: number, offset: number }, names: { start: 'x'|'y', length: 'width'|'height' }) => object} convert
 */
function canvasChanges(node, convert) {
  if (node.class !== 'ScrollingFrame' || !isUDim2(node.canvassize)) return {};
  const canvas = parseUDim2(node.canvassize);
  const next = {};
  for (const { start, length, scale, offset } of AXES) {
    const axis = convert({ scale: canvas[scale], offset: canvas[offset] }, { start, length });
    next[scale] = axis.scale;
    next[offset] = axis.offset;
  }
  return { canvassize: udim2Text(next) };
}

/** An axis without its relative part. */
const inPixels = ({ scale, offset }, whole) => ({ scale: 0, offset: Math.round(offset + scale * whole) });

/** Where an element is that isn't drawn, as far as its numbers say. */
function guessBox(node, whole) {
  const size = readSize(node);
  const place = placeOf(node);
  const anchor = parseVector2(node.anchor);
  const box = {};
  for (const axis of AXES) {
    box[axis.length] = size[axis.start].scale * whole[axis.length] + size[axis.start].offset;
    box[axis.start] = place[axis.scale] * whole[axis.length] + place[axis.offset] - anchor[axis.start] * box[axis.length];
  }
  return box;
}

/**
 * Puts elements into a new frame, without moving them on the page. What is relative to the
 * window stays relative: along such an axis the frame is as large as what is around it.
 * @param {number[]} keys - Elements with the same parent
 * @param {object} how
 * @param {Map<number, {x: number, y: number, width: number, height: number}>} how.boxes - Where the
 *   elements are drawn, in pixels of the parent. Hidden ones are missing.
 * @param {{width: number, height: number}} how.whole - Size of the parent
 * @param {string|null} [how.layout] - Class of the layout that arranges them from now on
 */
export function wrap(doc, index, keys, { boxes, whole, layout = null, name = 'group', used }) {
  const targets = index.topmost(keys);
  const place = index.places.get(targets[0]);
  const around = placedBy(index, targets[0]);
  const first = index.node(targets[0]);
  // In a list that sorts by name, another name would be another place
  const frame = { class: 'Frame', globalid: newId(used), alias: around?.sort === 'Name' && first.alias ? first.alias : name };
  let children;
  if (targets.length === 1 && !layout && hasPlace(first)) children = [fillFrame(frame, first, { box: boxes.get(targets[0]), whole, around })];
  else {
    const inside = index.withPlace(targets);
    const drawn = inside.map((key) => boxes.get(key)).filter(Boolean);
    const known = drawn.length ? drawn : inside.map((key) => guessBox(index.node(key), whole));
    const edges = AXES.map((axis) => {
      const { start, length, scale } = axis;
      // In a list only the sizes across it can stay relative, or the frame would take all of its room
      const fixed = Boolean(around) && (around.class === 'UIGridLayout' || (around.direction === 'Horizontal') === (start === 'x'));
      const relative = !fixed && inside.some((key) => {
        const node = index.node(key);
        const size = readSize(node)[start];
        return (!size.hug && size.scale !== 0) || (!layout && !around && placeOf(node)[scale] !== 0);
      });
      const from = known.length && !relative ? Math.round(Math.min(...known.map((box) => box[start]))) : 0;
      const to = known.length ? Math.round(Math.max(...known.map((box) => box[start] + box[length]))) : 200;
      return { ...axis, fixed, relative, from, size: Math.max(1, to - from) };
    });
    const [x, y] = edges;
    const share = (edge) => (edge.relative ? 1 : 0);
    const pixels = (edge) => (edge.relative ? 0 : edge.size);
    frame.position = udim2Text({ scaleX: 0, offsetX: x.from, scaleY: 0, offsetY: y.from });
    frame.size = udim2Text({ scaleX: share(x), offsetX: pixels(x), scaleY: share(y), offsetY: pixels(y) });

    const changesOf = (node) => {
      const changes = {};
      const box = boxes.get(keyOf(node));
      if (around && !layout) {
        changes.position = box ? udim2Text({ scaleX: 0, offsetX: Math.round(box.x - x.from), scaleY: 0, offsetY: Math.round(box.y - y.from) }) : undefined;
        changes.anchor = undefined;
      } else if (!layout && (x.from || y.from)) {
        const at = placeOf(node);
        changes.position = udim2Text({ ...at, offsetX: at.offsetX - x.from, offsetY: at.offsetY - y.from });
      }
      Object.assign(changes, canvasChanges(node, (axis, { start, length }) => (edges.find((edge) => edge.start === start).relative ? axis : inPixels(axis, whole[length]))));
      const size = readSize(node);
      let resized = false;
      for (const edge of edges) {
        const own = size[edge.start];
        if (!edge.fixed || !box || own.hug || (own.scale === 0 && around.class !== 'UIGridLayout')) continue;
        size[edge.start] = { scale: 0, offset: Math.round(box[edge.length]), hug: false };
        resized = true;
      }
      return resized ? { ...changes, ...sizeChanges(size) } : changes;
    };
    children = targets.map((key) => index.node(key));
    if (layout) children = inOrder(children, layout, boxes, Boolean(around) && shownOrder(index, place.parent).map(keyOf));
    children = editNodes(children, inside, (node) => applyProps(node, changesOf(node)));
    if (layout) {
      let order = 0;
      children = children.map((node) => (hasPlace(node) ? applyProps(node, { order: String(++order) }) : node));
      children = [{ class: layout, globalid: newId(used), ...MODIFIERS[layout].make, ...lineUp(layout, inside.map((key) => boxes.get(key)).filter(Boolean)) }, ...children];
    }
  }
  frame.background_transparency = '1';
  const order = around ? targets.map((key) => index.node(key).order).find((value) => value !== undefined) : undefined;
  if (order !== undefined) frame.order = order;
  frame.children = children;
  let at = place.index;
  if (targets.length > 1) {
    // The frame is drawn where the topmost of its elements was
    const top = index.withPlace(targets).reduce((best, key) => (best === null || layerOf(index.node(key)) >= layerOf(index.node(best)) ? key : best), null);
    if (top !== null) {
      if (layerOf(index.node(top)) !== 1) frame.z_index = index.node(top).z_index;
      const last = targets.findIndex((key) => key === top || index.contains(key, top));
      if (!around) at = index.places.get(targets[last]).index - last;
    }
  }
  const without = removeNodes(doc, targets);
  return { doc: insertNodes(without, new DocumentIndex(without), place.parent, at, [frame]), key: keyOf(frame) };
}

/** A frame around one element takes its place and size, and the element fills it. */
function fillFrame(frame, node, { box, whole, around }) {
  const size = readSize(node);
  // A list counts with the size that is drawn
  const limited = Boolean(box) && around?.class === 'UIListLayout' && isLimited(node);
  const anchor = parseVector2(node.anchor);
  const outer = {};
  const inner = {};
  for (const { start, length } of AXES) {
    const own = size[start];
    // A size that follows the content can't come from the frame
    outer[start] = own.hug || limited ? { scale: 0, offset: Math.max(1, Math.ceil((box?.[length] ?? 100) - 0.01)), hug: false } : own;
    inner[start] = own.hug ? own : { scale: 1, offset: 0, hug: false };
  }
  frame.position = node.position ?? '{0, 0},{0, 0}';
  Object.assign(frame, applyProps({}, sizeChanges(outer)));
  if (node.anchor !== undefined) frame.anchor = node.anchor;
  if (node.z_index !== undefined) frame.z_index = node.z_index;
  const canvas = canvasChanges(node, (axis, { start, length }) => {
    const own = outer[start];
    if (!own.scale || around?.class === 'UIGridLayout') return inPixels(axis, whole[length]);
    return { scale: axis.scale / own.scale, offset: axis.offset - (axis.scale / own.scale) * own.offset };
  });
  return applyProps(node, { position: udim2Text({ scaleX: anchor.x, offsetX: 0, scaleY: anchor.y, offsetY: 0 }), z_index: undefined, ...canvas, ...sizeChanges(inner) });
}

/** Do these boxes lie beside each other rather than below each other? */
const sideBySide = (boxes) => {
  const spread = (start, length) => {
    const middles = boxes.map((box) => box[start] + box[length] / 2);
    return Math.max(...middles) - Math.min(...middles);
  };
  return boxes.length > 1 && spread('x', 'width') > spread('y', 'height');
};

/** Sorts elements the way they lie on the page, so that a list shows them in the same order. */
function inOrder(nodes, layout, boxes, shown) {
  const boxOf = (node) => boxes.get(keyOf(node));
  const beside = layout === 'UIListLayout' && sideBySide(nodes.map(boxOf).filter(Boolean));
  const placed = nodes.filter((node) => hasPlace(node) && boxOf(node)).sort((a, b) => {
    if (shown) return shown.indexOf(keyOf(a)) - shown.indexOf(keyOf(b));
    const [one, two] = [boxOf(a), boxOf(b)];
    const sameRow = layout === 'UIGridLayout' && one.y < two.y + two.height / 2 && two.y < one.y + one.height / 2;
    return beside || sameRow ? one.x - two.x : one.y - two.y;
  });
  return [...placed, ...nodes.filter((node) => !placed.includes(node))];
}

/** Direction and gap of a list that keeps elements about where they are. */
function lineUp(layout, boxes) {
  if (layout !== 'UIListLayout' || boxes.length < 2) return {};
  const beside = sideBySide(boxes);
  const [start, length] = beside ? ['x', 'width'] : ['y', 'height'];
  const line = [...boxes].sort((a, b) => a[start] - b[start]);
  const gaps = line.slice(1).map((box, i) => box[start] - line[i][start] - line[i][length]).sort((a, b) => a - b);
  return { direction: beside ? 'Horizontal' : 'Vertical', padding: `0, ${Math.max(0, Math.round(gaps[gaps.length >> 1]))}` };
}

/**
 * Takes a frame away and leaves what was in it, at the same place on the page.
 * @param {Map<number, object>} boxes - Where the elements in it are drawn, in pixels of the frame's parent
 * @param {{ from?: object, to?: object }} [sizes] - How large the frame and its parent are inside
 */
export function unwrap(doc, index, key, boxes, sizes = {}) {
  const { node, parent, index: at } = index.places.get(key) ?? {};
  if (!Array.isArray(node?.children)) return { doc, keys: [] };
  const inner = node.children.filter((child) => child && !isModifier(child));
  let children = inner;
  if (hasPlace(node)) {
    const grid = layoutOf(index, key)?.class === 'UIGridLayout';
    const changesOf = placesTogether(index, key) ? (child) => together(node, child) : (child) => (boxes.has(keyOf(child)) ? asDrawn(child, boxes.get(keyOf(child)), { ...sizes, grid }) : {});
    const inside = index.withPlace(inner.map(keyOf));
    const same = { ...(node.visible === 'false' ? { visible: 'false' } : {}) };
    if (inside.some((child) => layerOf(index.node(child)) !== layerOf(node))) {
      // The others saw all of it as one layer, in which its elements had an order of their own
      const layers = new Map(inner.map((child) => {
        const parts = index.withPlace([keyOf(child)]).map((part) => layerOf(index.node(part)));
        // Scripts and empty folders have no look, so they can be anywhere
        return [child, parts.length ? Math.max(...parts) : 1];
      }));
      children = [...inner].sort((a, b) => layers.get(a) - layers.get(b));
      same.z_index = layerOf(node) === 1 ? undefined : node.z_index;
    }
    children = editNodes(children, inside, (child) => applyProps(child, { ...changesOf(child), ...same }));
  }
  const without = replaceNode(doc, index, key, null);
  let next = insertNodes(without, new DocumentIndex(without), parent, at, children);
  const layout = layoutOf(index, parent);
  if (layout && layout.sort !== 'Name') {
    // The numbers they had in the frame would mix them up with the others
    const own = (layoutOf(index, key) ? shownOrder(index, key) : inOrder(inner, layout.class, boxes)).map(keyOf);
    const others = shownOrder(index, parent).map(keyOf);
    next = renumber(next, new DocumentIndex(next), others.includes(key) ? others.flatMap((other) => (other === key ? own : [other])) : [...others, ...own]);
  }
  return { doc: next, keys: children.map(keyOf) };
}

/** Do the places in a frame only depend on its numbers, so that both can be added up? */
function placesTogether(index, key) {
  const node = index.node(key);
  const size = readSize(node);
  const measured = ['UIListLayout', 'UIGridLayout', 'UIPadding', 'UIAspectRatioConstraint', 'UISizeConstraint'];
  return node.class !== 'ScrollingFrame' && !size.x.hug && !size.y.hug && !Number.parseFloat(node.rotation)
    && placedBy(index, key)?.class !== 'UIGridLayout' && !node.children.some((child) => measured.includes(child?.class));
}

/** Place and size of an element for the parent of the frame it is in. */
function together(frame, node) {
  const outer = { place: placeOf(frame), size: readSize(frame), anchor: parseVector2(frame.anchor) };
  const place = placeOf(node);
  const size = readSize(node);
  const at = {};
  for (const { start, scale, offset } of AXES) {
    const whole = outer.size[start];
    at[scale] = outer.place[scale] - outer.anchor[start] * whole.scale + place[scale] * whole.scale;
    at[offset] = outer.place[offset] - outer.anchor[start] * whole.offset + place[scale] * whole.offset + place[offset];
    if (!size[start].hug) size[start] = { scale: size[start].scale * whole.scale, offset: size[start].scale * whole.offset + size[start].offset, hug: false };
  }
  const canvas = canvasChanges(node, (axis, { start }) => ({ scale: axis.scale * outer.size[start].scale, offset: axis.offset + axis.scale * outer.size[start].offset }));
  return { position: udim2Text(at), ...canvas, ...sizeChanges(size) };
}

/**
 * The numbers an element needs to be drawn somewhere else as it is right now.
 * @param {{ x: number, y: number, width: number, height: number, angle?: number }} box - Where it is
 *   drawn, in pixels of its new parent and as if nothing was rotated
 * @param {object} around
 * @param {{ width: number, height: number }} around.from - Size of the parent it had
 * @param {{ width: number, height: number }} [around.to] - Size of the new one
 * @param {boolean} [around.grid] - A grid has given it its size
 */
export function asDrawn(node, box, { from, to = from, grid = false }) {
  const anchor = parseVector2(node.anchor);
  const size = readSize(node);
  const stays = ({ length }) => Math.abs(from[length] - to[length]) <= 1;
  for (const axis of AXES) {
    const own = size[axis.start];
    if (own.hug) continue;
    // What is relative stays relative where it comes to the same
    const right = isLimited(node) && !grid
      ? own.scale === 0 || stays(axis)
      : Math.abs(Math.max(0, own.scale * to[axis.length] + own.offset) - box[axis.length]) <= 1;
    if (!right) size[axis.start] = { scale: 0, offset: Math.round(box[axis.length]), hug: false };
  }
  const changes = {
    position: udim2Text({ scaleX: 0, offsetX: Math.round(box.x + anchor.x * box.width), scaleY: 0, offsetY: Math.round(box.y + anchor.y * box.height) }),
    ...canvasChanges(node, (axis, names) => (stays(names) ? axis : inPixels(axis, from[names.length]))),
    ...sizeChanges(size)
  };
  const angle = (box.angle ?? 0) % 360;
  if (box.angle !== undefined && Math.abs(angle - (Number.parseFloat(node.rotation) || 0)) > 0.01) changes.rotation = Math.abs(angle) > 0.01 ? num(angle) : undefined;
  return changes;
}

/** How an element arranges its children: 'free', 'list' or 'grid'. */
export function layoutKind(index, key) {
  const layout = layoutOf(index, key);
  return layout ? (layout.class === 'UIGridLayout' ? 'grid' : 'list') : 'free';
}

/**
 * Changes how an element arranges its children.
 * @param {Set<string>} used
 * @param {object} [drawn] - So that they stay where the layout has put them when it goes
 * @param {Map<number, object>} drawn.boxes - Where they are drawn, in pixels of the element
 * @param {{ width: number, height: number }} drawn.whole - Size of the element
 */
export function setLayout(doc, index, key, kind, used, { boxes = new Map(), whole } = {}) {
  const current = layoutOf(index, key);
  if (layoutKind(index, key) === kind) return doc;
  let next = current ? replaceNode(doc, index, keyOf(current), null) : doc;
  if (kind === 'free') {
    const grid = current.class === 'UIGridLayout';
    const children = index.childrenOf(key).filter(hasPlace).map(keyOf).filter((child) => boxes.has(child));
    return editNodes(next, children, (child) => applyProps(child, asDrawn(child, boxes.get(keyOf(child)), { from: whole, grid })));
  }
  const cls = kind === 'grid' ? 'UIGridLayout' : 'UIListLayout';
  const make = { ...MODIFIERS[cls].make };
  if (current) for (const shared of ['alignment_horizontal', 'alignment_vertical', 'padding', 'sort']) if (current[shared] !== undefined) make[shared] = current[shared];
  next = insertNodes(next, new DocumentIndex(next), key, 0, [{ class: cls, globalid: newId(used), ...make }]);
  const after = new DocumentIndex(next);
  // Without numbers every element would have the same place in the order
  const children = shownOrder(after, key);
  if (children.length > 1 && children.every((node) => orderOf(node) === orderOf(children[0]))) next = renumber(next, after, children.map(keyOf));
  return next;
}
