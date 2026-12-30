/**
 * Edits that need more than one step: putting elements into an order, a frame or a layout.
 * All of them return the new document.
 */

import { DocumentIndex, editNodes, insertNodes, isModifier, isScript, keyOf, newId, removeNodes, replaceNode, setProps } from './document.js';
import { MODIFIERS } from './element_schema.js';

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
const isPlaced = (node) => node && typeof node === 'object' && !isModifier(node) && !isScript(node);

/** Children of an element in the order in which a list shows them. */
export function shownOrder(index, parentKey) {
  const layout = layoutOf(index, parentKey);
  const nodes = index.childrenOf(parentKey).filter(isPlaced);
  if (!layout) return nodes;
  if (layout.sort === 'Name') return [...nodes].sort((a, b) => String(a.alias ?? '').localeCompare(String(b.alias ?? '')));
  return nodes.map((node, i) => [node, i]).sort((a, b) => orderOf(a[0]) - orderOf(b[0]) || a[1] - b[1]).map(([node]) => node);
}

/** Gives the children the order of `keys`: number 1, 2, 3 … */
export function renumber(doc, index, keys) {
  const numbers = new Map(keys.map((key, i) => [key, String(i + 1)]));
  return editNodes(doc, keys, (node) => (node.order === numbers.get(keyOf(node)) ? node : setProp(node, 'order', numbers.get(keyOf(node)))));
}

const setProp = (node, key, value) => setProps([node], [keyOf(node)], { [key]: value })[0];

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

/**
 * In front of or behind the others. Elements are drawn by `z_index`, then in the order of the
 * document.
 * @param {'front'|'back'|'forward'|'backward'} where
 */
export function restack(doc, index, key, where) {
  const place = index.places.get(key);
  if (!place) return doc;
  const siblings = index.childrenOf(place.parent).filter(isPlaced);
  const layer = (node) => Number.parseFloat(node.z_index ?? '1') || 0;
  const drawn = siblings.map((node, i) => [node, i]).sort((a, b) => layer(a[0]) - layer(b[0]) || a[1] - b[1]).map(([node]) => node);
  const at = drawn.findIndex((node) => keyOf(node) === key);
  const to = { front: drawn.length - 1, back: 0, forward: Math.min(at + 1, drawn.length - 1), backward: Math.max(at - 1, 0) }[where];
  if (at === to) return doc;
  const neighbour = drawn[to];
  const next = layer(neighbour) + (to > at ? 1 : -1);
  return setProps(doc, [key], { z_index: String(next) });
}

/**
 * Puts elements into a new frame.
 * @param {{ x: number, y: number, width: number, height: number }} bounds - In pixels of the parent
 * @param {Map<number, {x: number, y: number, width: number, height: number}>} boxes - Where each element is
 */
export function wrap(doc, index, keys, { bounds, boxes, layout = null, name = 'group', used }) {
  const targets = index.topmost(keys);
  const parent = index.places.get(targets[0]).parent;
  const at = index.places.get(targets[0]).index;
  const px = (n) => String(Math.round(n));
  const placed = placedBy(index, targets[0]);
  const children = targets.map((key, i) => {
    const node = index.node(key);
    const box = boxes.get(key);
    if (!box || isScript(node) || isModifier(node)) return node;
    return setProps([node], [key], {
      position: `{0, ${px(box.x - bounds.x)}},{0, ${px(box.y - bounds.y)}}`,
      anchor: undefined,
      size: `{0, ${px(box.width)}},{0, ${px(box.height)}}`,
      width: undefined, height: undefined,
      ...(layout ? { order: String(i + 1) } : {})
    })[0];
  });
  const frame = {
    class: 'Frame', globalid: newId(used), alias: name,
    position: `{0, ${px(bounds.x)}},{0, ${px(bounds.y)}}`, size: `{0, ${px(bounds.width)}},{0, ${px(bounds.height)}}`,
    background_transparency: '1',
    ...(placed ? { order: index.node(targets[0]).order } : {}),
    children: [...(layout ? [{ class: layout, globalid: newId(used), ...MODIFIERS[layout].make }] : []), ...children]
  };
  if (frame.order === undefined) delete frame.order;
  const without = removeNodes(doc, targets);
  return { doc: insertNodes(without, new DocumentIndex(without), parent, at, [frame]), key: keyOf(frame) };
}

/** Takes a frame away and leaves what was in it, at the same place on the page. */
export function unwrap(doc, index, key, boxes, origin) {
  const place = index.places.get(key);
  const node = place?.node;
  if (!Array.isArray(node?.children)) return { doc, keys: [] };
  const px = (n) => String(Math.round(n));
  const inner = node.children.filter((child) => child && !isModifier(child)).map((child) => {
    const box = boxes.get(keyOf(child));
    if (!box || isScript(child)) return child;
    return setProps([child], [keyOf(child)], {
      position: `{0, ${px(box.x - origin.x)}},{0, ${px(box.y - origin.y)}}`, anchor: undefined,
      size: `{0, ${px(box.width)}},{0, ${px(box.height)}}`, width: undefined, height: undefined
    })[0];
  });
  const without = replaceNode(doc, index, key, null);
  return { doc: insertNodes(without, new DocumentIndex(without), place.parent, place.index, inner), keys: inner.map(keyOf) };
}

/** How an element arranges its children: 'free', 'list' or 'grid'. */
export function layoutKind(index, key) {
  const layout = layoutOf(index, key);
  return layout ? (layout.class === 'UIGridLayout' ? 'grid' : 'list') : 'free';
}

/**
 * Changes how an element arranges its children.
 * @param {Set<string>} used
 */
export function setLayout(doc, index, key, kind, used) {
  const current = layoutOf(index, key);
  if (layoutKind(index, key) === kind) return doc;
  let next = current ? replaceNode(doc, index, keyOf(current), null) : doc;
  if (kind === 'free') return next;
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
