/**
 * The document that is being edited: a full site ({ title, webcontent, … }) or a snippet
 * (an array of elements).
 *
 * Documents are never changed in place. Every edit returns a new document that shares all
 * untouched nodes with the old one, so undo only has to remember the old object, and a view
 * can tell what changed with `===`. A copied node keeps its key (see keyOf), which is what
 * selections and open tree rows refer to. Many exported nodes have no `globalid` or share one.
 */

import { isModifierClass } from '../layout.js';

/* ============================================================
 * KEYS AND IDS
 * ============================================================ */

const keys = new WeakMap();
let nextKey = 1;

/** Number that identifies a node across edits. */
export function keyOf(node) {
  let key = keys.get(node);
  if (key === undefined) {
    key = nextKey++;
    keys.set(node, key);
  }
  return key;
}

/** Shallow copy with changes. It is still the same node, so it keeps the key. */
export function patched(node, changes) {
  const copy = { ...node, ...changes };
  for (const key of Object.keys(copy)) if (copy[key] === undefined) delete copy[key];
  keys.set(copy, keyOf(node));
  return copy;
}

const ID_CHARS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Every `globalid` in the document: elements, events and actions share one namespace. */
export function collectIds(value, ids = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectIds(item, ids);
  } else if (value && typeof value === 'object') {
    if (value.globalid) ids.add(String(value.globalid));
    if (value.webcontent) collectIds(value.webcontent, ids);
    if (value.children) collectIds(value.children, ids);
    if (value.content) collectIds(value.content, ids);
    if (value.actions) collectIds(value.actions, ids);
  }
  return ids;
}

/** A free `globalid`. It is added to `used`. */
export function newId(used) {
  for (let length = 2; ; length++) {
    for (let attempt = 0; attempt < 400; attempt++) {
      let id = '';
      for (let i = 0; i < length; i++) id += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)];
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
  }
}

/* ============================================================
 * READING
 * ============================================================ */

/** Root elements of a site or snippet. */
export function rootsOf(doc) {
  if (Array.isArray(doc)) return doc;
  if (Array.isArray(doc?.webcontent)) return doc.webcontent;
  return doc?.class ? [doc] : [];
}

/** The same document with other root elements. */
export function withRoots(doc, roots) {
  if (Array.isArray(doc)) return roots;
  if (doc?.class) return roots;
  return patched(doc || {}, { webcontent: roots });
}

export const isSite = (doc) => Boolean(doc) && !Array.isArray(doc) && !doc.class;
export const isScript = (node) => node?.class === 'script';
const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
/** What is a block in a list. Broken documents have anything in there. */
const blocksIn = (list) => (!Array.isArray(list) ? [] : list.every(isRecord) ? list : list.filter(isRecord));
/** The events of a script. */
export const eventsOf = (script) => blocksIn(script?.content);
/** The blocks of an event. Use this wherever a place in the list counts, not `event.actions`. */
export const actionsOf = (event) => blocksIn(event?.actions);
export const isModifier = (node) => isModifierClass(String(node?.class ?? ''));
/** Everything in the list of children that isn't one. Broken documents have anything in there, too. */
export const isElement = (node) => isRecord(node) && !isModifier(node);
/** The rounded corners, layouts and so on that an element has. */
export const modifiersOf = (node) => (Array.isArray(node?.children) ? node.children.filter(isModifier) : []);
/** Has it a place, a size and a layer? Folders only hold others, and the import refuses such keys on them. */
export const hasPlace = (node) => Boolean(node) && typeof node === 'object' && !isModifier(node) && !isScript(node) && node.class !== 'Folder';

/** What a list of layers calls an element. */
export function nameOf(node) {
  if (node?.alias) return String(node.alias);
  const text = typeof node?.text === 'string' ? node.text.replace(/<[^>]+>/g, '').trim() : '';
  if (text) return text.length > 32 ? `${text.slice(0, 32)}…` : text;
  return String(node?.class ?? 'Element').split('?')[0];
}

/** Where every node of a document is. Built once per document. */
export class DocumentIndex {
  constructor(doc) {
    this.doc = doc;
    /** key -> { node, parent: key|null, index, depth } */
    this.places = new Map();
    /** globalid -> node; the first one wins, like in the game */
    this.byId = new Map();
    /** alias -> nodes */
    this.byAlias = new Map();
    this.scripts = [];
    const modifiers = [];
    const visit = (nodes, parent, depth) => {
      nodes.forEach((node, index) => {
        if (!node || typeof node !== 'object') return;
        if (node.alias && isModifier(node)) modifiers.push(node);
        this.places.set(keyOf(node), { node, parent, index, depth });
        const id = node.globalid ? String(node.globalid) : '';
        if (id && !this.byId.has(id)) this.byId.set(id, node);
        if (node.alias && !isModifier(node)) {
          const alias = String(node.alias);
          if (!this.byAlias.has(alias)) this.byAlias.set(alias, []);
          this.byAlias.get(alias).push(node);
        }
        if (isScript(node)) this.scripts.push(node);
        if (Array.isArray(node.children)) visit(node.children, keyOf(node), depth + 1);
      });
    };
    visit(rootsOf(doc), null, 0);
    // An outline or a gradient can be called by its name too, unless an element has that name
    const taken = new Set(this.byAlias.keys());
    for (const node of modifiers) {
      const alias = String(node.alias);
      if (!taken.has(alias)) this.byAlias.set(alias, [...this.byAlias.get(alias) ?? [], node]);
    }
  }

  get ids() {
    this._ids ??= collectIds(this.doc);
    return this._ids;
  }

  has(key) {
    return this.places.has(key);
  }

  node(key) {
    return this.places.get(key)?.node ?? null;
  }

  parentOf(key) {
    const parent = this.places.get(key)?.parent;
    return parent ? this.node(parent) : null;
  }

  /** Keys of all elements around a node, from the inside out. */
  ancestors(key) {
    const out = [];
    for (let parent = this.places.get(key)?.parent; parent; parent = this.places.get(parent)?.parent) out.push(parent);
    return out;
  }

  childrenOf(key) {
    if (key === null) return rootsOf(this.doc);
    const children = this.node(key)?.children;
    return Array.isArray(children) ? children : [];
  }

  contains(outer, inner) {
    return this.ancestors(inner).includes(outer);
  }

  /** The elements that have a place. A folder stands for what is in it. */
  withPlace(list) {
    return list.flatMap((key) => {
      const node = this.node(key);
      if (node?.class === 'Folder') return this.withPlace(this.childrenOf(key).filter(isElement).map(keyOf));
      return hasPlace(node) ? [key] : [];
    });
  }

  /** Drops nodes that are inside another one of the list, and sorts the rest as in the document. */
  topmost(list) {
    const wanted = new Set(list.filter((key) => this.has(key)));
    const order = [...this.places.keys()];
    return order.filter((key) => wanted.has(key) && !this.ancestors(key).some((a) => wanted.has(a)));
  }
}

/* ============================================================
 * EDITS
 * ============================================================ */

/** Puts `next` (or nothing) where the node with this key is, and copies the way up to the root. */
export function replaceNode(doc, index, key, next) {
  const place = index.places.get(key);
  if (!place) return doc;
  const siblings = index.childrenOf(place.parent);
  const list = siblings.slice();
  if (next) list[place.index] = next;
  else list.splice(place.index, 1);
  return replaceChildren(doc, index, place.parent, list);
}

/** Gives an element (or the page, for `null`) another list of children. */
export function replaceChildren(doc, index, parentKey, children) {
  if (parentKey === null) return withRoots(doc, children);
  return replaceNode(doc, index, parentKey, withChildren(index.node(parentKey), children));
}

function withChildren(node, children) {
  return patched(node, { children });
}

/** Changes several nodes at once. `edit` gets a node and returns its replacement (or null to delete it). */
export function editNodes(doc, targets, edit) {
  const wanted = new Set(targets);
  const visit = (nodes) => {
    let changed = false;
    const out = [];
    for (const node of nodes) {
      if (!node || typeof node !== 'object') {
        out.push(node);
        continue;
      }
      let next = node;
      if (Array.isArray(node.children) && node.children.length) {
        const children = visit(node.children);
        if (children !== node.children) next = withChildren(node, children);
      }
      if (wanted.has(keyOf(node))) next = edit(next);
      if (next !== node) changed = true;
      if (next) out.push(next);
    }
    return changed ? out : nodes;
  };
  const roots = rootsOf(doc);
  const next = visit(roots);
  return next === roots ? doc : withRoots(doc, next);
}

/** Sets JSON keys of elements; `undefined` removes a key. New keys go in front of the children. */
export function setProps(doc, targets, changes) {
  return editNodes(doc, targets, (node) => applyProps(node, changes));
}

export function applyProps(node, changes) {
  const entries = Object.entries(changes);
  if (entries.every(([key, value]) => node[key] === value)) return node;
  const { children, content, ...rest } = node;
  const tail = {};
  if (children !== undefined) tail.children = children;
  if (content !== undefined) tail.content = content;
  const next = patched({ ...rest, ...changes, ...tail }, {});
  keys.set(next, keyOf(node));
  return next;
}

/** Inserts nodes into an element (or the page, for `null`). */
export function insertNodes(doc, index, parentKey, position, nodes) {
  const children = index.childrenOf(parentKey).slice();
  const at = position === undefined || position === null || position > children.length ? children.length : Math.max(0, position);
  children.splice(at, 0, ...nodes);
  return replaceChildren(doc, index, parentKey, children);
}

export function removeNodes(doc, targets) {
  return editNodes(doc, targets, () => null);
}

/**
 * Moves nodes into an element (or the page, for `null`), in front of its child number
 * `position`, counted before anything is taken out.
 */
export function moveNodes(doc, index, targets, parentKey, position) {
  const moving = index.topmost(targets).filter((key) => key !== parentKey && !(parentKey !== null && index.contains(key, parentKey)));
  if (!moving.length) return doc;
  const siblings = index.childrenOf(parentKey);
  const at = position === undefined || position === null ? siblings.length : Math.min(position, siblings.length);
  const before = siblings.slice(0, at).filter((node) => moving.includes(keyOf(node))).length;
  const nodes = moving.map((key) => index.node(key));
  const without = removeNodes(doc, moving);
  return insertNodes(without, new DocumentIndex(without), parentKey, at - before, nodes);
}

/**
 * Lines a newly parsed document up with the one before: parts that say the same are the same
 * objects again, and changed elements keep their key. So the selection stays, and the page
 * only redraws what is different.
 */
export function reconcile(before, after) {
  const idOf = (node) => (node?.globalid ? `${node.class ?? node.id}:${node.globalid}` : null);
  const align = (a, b) => {
    if (a === b) return a;
    if (Array.isArray(a) && Array.isArray(b)) {
      const byId = new Map();
      for (const item of a) {
        const id = idOf(item);
        if (id && !byId.has(id)) byId.set(id, item);
      }
      const taken = new Set();
      const next = b.map((item, i) => {
        const id = idOf(item);
        let match = id ? byId.get(id) : undefined;
        if (!match || taken.has(match)) match = idOf(a[i]) === null || (item?.class && a[i]?.class === item.class && !b.some((other) => idOf(other) === idOf(a[i]))) ? a[i] : undefined;
        if (match && typeof match === 'object') {
          if (taken.has(match)) return item;
          taken.add(match);
        }
        return align(match, item);
      });
      return next.length === a.length && next.every((item, i) => item === a[i]) ? a : next;
    }
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
      let same = Object.keys(a).length === Object.keys(b).length;
      const next = {};
      for (const key of Object.keys(b)) {
        next[key] = align(a[key], b[key]);
        if (next[key] !== a[key]) same = false;
      }
      if (same) return a;
      if (b.class !== undefined && a.class === b.class) keys.set(next, keyOf(a));
      return next;
    }
    return b;
  };
  return align(before, after);
}

/* ============================================================
 * COPIES
 * ============================================================ */

/** Copies plain JSON. Nodes in the copy are new ones, with keys of their own. */
export function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

const USABLE_ID = /^[\x20-\x7E]{2,3}$/;

/**
 * Copies nodes for a document in which some IDs are taken. An ID that is free stays, so what
 * was cut and pasted is still found by the scripts. References inside the copied nodes
 * (scripts that use one of the copied elements) point to the copy.
 * @param {object[]} nodes
 * @param {Set<string>} used - IDs that are taken; those of the copies are added
 */
export function cloneForPaste(nodes, used) {
  const copies = cloneJson(nodes);
  const renamed = new Map();
  const rename = (item) => {
    if (!item || typeof item !== 'object') return;
    const old = item.globalid;
    if (typeof old === 'string' && USABLE_ID.test(old) && !used.has(old)) used.add(old);
    else item.globalid = newId(used);
    if (old && !renamed.has(String(old))) renamed.set(String(old), item.globalid);
    for (const list of [item.children, item.content, item.actions]) if (Array.isArray(list)) list.forEach(rename);
  };
  copies.forEach(rename);
  const relink = (item) => {
    if (!item || typeof item !== 'object') return;
    if (Array.isArray(item.text)) {
      for (const slot of item.text) {
        if (slot?.t === 'object' && renamed.has(String(slot.value))) slot.value = renamed.get(String(slot.value));
      }
    }
    for (const list of [item.children, item.content, item.actions]) if (Array.isArray(list)) list.forEach(relink);
  };
  copies.forEach(relink);
  return copies;
}

/** What people see as the name of a document. */
export function documentName(doc) {
  if (isSite(doc)) return String(doc.title || 'Untitled');
  const [first] = rootsOf(doc).filter(Boolean);
  return first ? nameOf(first) : 'Snippet';
}

const FINDS_BY_NAME = new Set(['98', '99', '100']);

/** Does a script look elements up by their names while it runs? Then copies have to keep them. */
export function findsByName(doc) {
  return new DocumentIndex(doc).scripts.some((script) => eventsOf(script).some((event) => actionsOf(event).some((action) => FINDS_BY_NAME.has(String(action.id)))));
}

/** Scripts that mention an element, with the events and number of blocks that do. */
export function usesOf(doc, id) {
  const uses = [];
  if (!id) return uses;
  for (const script of new DocumentIndex(doc).scripts) {
    for (const event of eventsOf(script)) {
      const listens = mentions(event, id);
      const blocks = actionsOf(event).filter((action) => mentions(action, id)).length;
      if (listens || blocks) uses.push({ script, event, listens, blocks });
    }
  }
  return uses;
}

function mentions(block, id) {
  return Array.isArray(block?.text) && block.text.some((slot) => slot?.t === 'object' && String(slot.value) === id);
}
