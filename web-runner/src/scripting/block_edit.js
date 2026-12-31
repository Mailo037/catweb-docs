/**
 * Edits of blocks without any interface: moving, wrapping, copying.
 *
 * An event holds a flat list of actions in which If and loops are closed by an "end" block.
 * Everything here takes places in that flat list and never leaves a block half open.
 */

import { MAX_ACTIONS, MAX_EVENTS } from '../allowed_values.js';
import { cloneJson, eventsOf, keyOf, newId, patched } from '../model/document.js';
import {
  ACTION_BY_ID, ELSE_ID, END_ID, isCondition, isElse, isEnd, makeAction, opens, slotsOf, toTree
} from './blocks.js';
import { actionsOf } from './code_printer.js';

export { actionsOf, eventsOf };

/** How many values a function takes. */
export const MAX_ARGUMENTS = 6;

/**
 * Why the game would refuse the events of a script after an edit, or null. Only what grows
 * counts: a script that is too large already can still be changed and made smaller.
 */
export function limitOf(before, after) {
  if (after.length > MAX_EVENTS && after.length > before.length) return `CatWeb allows ${MAX_EVENTS} events in one script. Add another script.`;
  const large = after.filter((event) => actionsOf(event).length > MAX_ACTIONS);
  const grows = (event) => actionsOf(event).length > actionsOf(before.find((old) => old && typeof old === 'object' && keyOf(old) === keyOf(event))).length;
  return large.some(grows) ? `CatWeb allows ${MAX_ACTIONS} blocks in one event. Move some into a function.` : null;
}

/**
 * The tree of toTree() with the place of every block in the flat list:
 * `index` (the block), `last` (behind it and all it holds), `elseIndex` and `endIndex`.
 */
export function placedTree(actions) {
  let i = 0;
  const visit = (nodes) => nodes.map((node) => {
    const out = { action: node.action, index: i++ };
    if (node.body) {
      out.body = visit(node.body);
      if (node.otherwise) {
        out.otherwise = node.otherwise;
        out.elseIndex = i++;
        out.body2 = visit(node.body2);
      }
      out.endIndex = node.end ? i++ : null;
    }
    out.last = i;
    return out;
  });
  return visit(toTree(actions));
}

/** The list of blocks a block is in: `{ nodes, at, holder }`; `holder` is the If or loop around it. */
export function listOf(tree, index, holder = null) {
  for (let at = 0; at < tree.length; at++) {
    const node = tree[at];
    if (index === node.index || index === node.elseIndex || index === node.endIndex) return { nodes: tree, at, holder };
    if (index > node.index && index < node.last) {
      return listOf(node.body2 && index > node.elseIndex ? node.body2 : node.body, index, node);
    }
  }
  return null;
}

/**
 * What is dragged with a block: the block with what it holds, and everything below it in its list.
 * With `single` only the block, with `to` all from one block to another. When these are in
 * different lists, the If or loop that holds both is the smallest thing with whole blocks.
 */
export function rangeOf(actions, index, { single = false, to } = {}) {
  const tree = placedTree(actions);
  let list = listOf(tree, index);
  if (!list) return null;
  if (single) return [list.nodes[list.at].index, list.nodes[list.at].last];
  if (to === undefined) return [list.nodes[list.at].index, list.nodes.at(-1).last];
  const find = () => list.nodes.findIndex((node) => to >= node.index && to < node.last);
  let other = find();
  while (other < 0 && list.holder) {
    list = listOf(tree, list.holder.index);
    other = find();
  }
  if (other < 0) other = list.at;
  return [list.nodes[Math.min(list.at, other)].index, list.nodes[Math.max(list.at, other)].last];
}

/**
 * The place of the block to select after a range is gone, counted without the range: the next
 * one of its list, or the one before. In an emptied If or loop it is a block of the other part,
 * then the If or loop itself, and null in an emptied event.
 */
export function neighborOf(actions, from, to) {
  const { nodes, holder } = listOf(placedTree(actions), from);
  const left = nodes.filter((node) => node.index < from || node.index >= to);
  const other = holder ? [...holder.body, ...(holder.body2 ?? [])].filter((node) => !nodes.includes(node)) : [];
  const next = left.find((node) => node.index >= to) ?? left.at(-1) ?? (from < other[0]?.index ? other[0] : other.at(-1)) ?? holder;
  if (!next) return null;
  return next.index < from ? next.index : next.index - (to - from);
}

/** Closes what is still open, as the game does when a script ends. */
export function closed(actions, used) {
  const missing = [];
  const visit = (nodes) => {
    for (const node of nodes) {
      if (!node.body) continue;
      visit(node.body);
      if (node.body2) visit(node.body2);
      if (!node.end) missing.push(node);
    }
  };
  visit(toTree(actions));
  return missing.length ? [...actions, ...missing.map(() => makeAction(END_ID, newId(used)))] : actions;
}

/** Puts blocks into an event. `index` counts the ends that closed() adds as well. */
export function insertAt(event, index, blocks, used) {
  const actions = closed(actionsOf(event), used);
  return patched(event, { actions: [...actions.slice(0, index), ...closed(blocks, used), ...actions.slice(index)] });
}

export function removeRange(event, from, to) {
  const actions = actionsOf(event);
  return patched(event, { actions: [...actions.slice(0, from), ...actions.slice(to)] });
}

export function replaceBlock(event, index, block) {
  return patched(event, { actions: actionsOf(event).map((action, i) => (i === index ? block : action)) });
}

/** Can an "else" go here? Only directly into an If that has none yet. */
export function takesElse(actions, index) {
  const find = (nodes) => {
    for (const node of nodes) {
      if (index <= node.index || !node.body) continue;
      const end = node.endIndex ?? actions.length;
      if (index > end) continue;
      // Between two blocks of its own body, not inside of one of them
      if (![...node.body, ...(node.body2 ?? [])].some((inner) => index > inner.index && index < inner.last)) return isCondition(node.action) && !node.otherwise;
      return find([...node.body, ...(node.body2 ?? [])]);
    }
    return false;
  };
  return find(placedTree(actions));
}

/** New blocks for an entry of the palette. "18+else" is an If with else. */
export function makeBlocks(id, used, values) {
  const [first, extra] = String(id).split('+');
  const blocks = [makeAction(first, newId(used), values)];
  if (extra === 'else') blocks.push(makeAction(ELSE_ID, newId(used)));
  if (opens(blocks[0])) blocks.push(makeAction(END_ID, newId(used)));
  return blocks;
}

/** Copies with IDs of their own. */
export function copyBlocks(blocks, used) {
  return blocks.map((block) => {
    const copy = { ...cloneJson(block), globalid: newId(used) };
    if (Array.isArray(copy.actions)) copy.actions = copyBlocks(copy.actions, used);
    return copy;
  });
}

/** Puts an If or a loop around some blocks. */
export function wrapRange(event, from, to, id, used) {
  const actions = actionsOf(event);
  const [head, ...rest] = makeBlocks(id, used);
  return patched(event, { actions: [...actions.slice(0, from), head, ...closed(actions.slice(from, to), used), ...rest, ...actions.slice(to)] });
}

/** Takes away an If or a loop, but keeps what is inside. */
export function unwrapBlock(event, index) {
  const node = findNode(placedTree(actionsOf(event)), index);
  if (!node?.body) return event;
  const gone = new Set([node.index, node.elseIndex, node.endIndex]);
  return patched(event, { actions: actionsOf(event).filter((_, i) => !gone.has(i)) });
}

/** Adds an else to an If, or takes it away with what is in it. */
export function toggleElse(event, index, used) {
  const actions = closed(actionsOf(event), used);
  const node = findNode(placedTree(actions), index);
  if (!node?.body || !isCondition(node.action)) return event;
  if (node.otherwise) return removeRange(event, node.elseIndex, Math.min(node.endIndex, actionsOf(event).length));
  return insertAt(event, node.endIndex, [makeAction(ELSE_ID, newId(used))], used);
}

export function findNode(tree, index) {
  const list = listOf(tree, index);
  return list ? list.nodes[list.at] : null;
}

/** Blocks that say nearly the same and can take each other's place. */
const FAMILIES = [
  ['18', '19', '20', '125', '21', '126'], ['37', '38'], ['92', '93'], ['44', '45', '46', '47'], ['12', '13', '14', '15', '40', '41'], ['16', '17', '78'],
  ['9', '8'], ['69', '70'], ['5', '26'], ['79', '81', '80'], ['104', '105', '103'], ['99', '100', '98'], ['101', '102'], ['0', '1', '2'], ['132', '133', '134'],
  ['32', '33'], ['51', '53', '52'], ['68', '116', '83'], ['22', '23'], ['75', '76', '74'], ['85', '84']
];
const EVENT_FAMILIES = [['1', '13', '11', '12', '3', '5'], ['2', '16'], ['9', '14']];

/** IDs a block can turn into, itself included. */
export function familyOf(block, isEvent = false) {
  return (isEvent ? EVENT_FAMILIES : FAMILIES).find((ids) => ids.includes(String(block?.id))) ?? [];
}

/** The same block as another one of its family. Values stay where the slots match. */
export function turnBlock(block, spec) {
  const left = slotsOf(block);
  const wanted = spec.text.filter((part) => typeof part !== 'string');
  const found = new Map();
  const take = (test) => {
    for (const part of wanted) {
      const at = found.has(part) ? -1 : left.findIndex((old) => test(old, part));
      if (at >= 0) found.set(part, left.splice(at, 1)[0].value);
    }
  };
  // Slots for the same thing first, then what can hold the value too. Whether a function worked out is nothing any other slot asks for.
  const alone = (slot) => slot.l === 'success_variable?';
  take((old, part) => old.t === part.t && old.l === part.l);
  take((old, part) => !alone(old) && !alone(part) && (old.t === 'tuple') === (part.t === 'tuple') && (old.t === part.t || part.t !== 'object'));
  const text = spec.text.map((part) => (typeof part === 'string' ? part : { ...part, value: found.get(part) ?? part.value }));
  return patched(block, { id: spec.id, text });
}

/** Problems of a pasted list: an "end" too many, blocks without an ID. Null when it isn't one. */
export function readBlocks(text) {
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(list)) list = [list];
  if (!list.length || !list.every((block) => block && typeof block === 'object' && !block.class && block.id !== undefined && Array.isArray(block.text))) return null;
  const events = list.every((block) => Array.isArray(block.actions));
  if (events) return { events: list, actions: null };
  if (list.some((block) => Array.isArray(block.actions))) return null;
  // Only whole blocks can be pasted
  const out = [];
  const visit = (nodes) => {
    for (const node of nodes) {
      if ((isEnd(node.action) || isElse(node.action)) && !node.body) continue;
      out.push(node.action);
      if (!node.body) continue;
      visit(node.body);
      if (node.otherwise) {
        out.push(node.otherwise);
        visit(node.body2);
      }
      out.push(node.end ?? makeAction(END_ID, ''));
    }
  };
  visit(toTree(list));
  return out.length ? { events: null, actions: out } : null;
}

export const isKnown = (block) => ACTION_BY_ID.has(String(block?.id));
