/**
 * How blocks look: the way they do in the editor of the game. An event is a card, every block a line as wide as
 * the card, with the icon of its category. The editor and the palette draw them with the same functions.
 */

import { nameOf } from '../model/document.js';
import { findProperty } from '../properties.js';
import { actionsOf, familyOf, MAX_ARGUMENTS, placedTree } from '../scripting/block_edit.js';
import {
  ACTION_BY_ID, CATEGORIES, categoryOf, COMMENT_ID, countBlocks, EVENT_BY_ID, FUNCTION_ID, isOld, slotKind
} from '../scripting/blocks.js';
import { shownText } from '../scripting/block_words.js';
import { paramsOf } from '../scripting/code_printer.js';
import { h, icon } from '../ui/dom.js';

const REFERENCE = /(?<!\\)\{((?:[lo]!)?[^{}\s][^{}]*)\}/g;
const MAX_SHOWN = 220;

/** What an empty slot says: what the game calls it. */
const empty = (part, kind) => (kind === 'comment' ? 'Write a comment' : `<${part.l || part.t || 'any'}>`);

/** The icon at the start of a block. It is grey when the game has a newer version of the block. */
export function markOf(block, isEvent = false) {
  const comment = !isEvent && String(block?.id) === COMMENT_ID;
  const mark = icon(comment ? 'comment' : CATEGORIES[categoryOf(block, isEvent)]?.icon ?? 'blocks', 16);
  mark.classList.add('wr-block-icon');
  if (isOld(block, isEvent)) {
    mark.classList.add('is-old');
    mark.dataset.tip = 'The game has a newer version of this block. This one still works.';
  }
  return mark;
}

/** Kind of a slot, including what the property next to it asks for. */
export function kindOf(block, part, context) {
  const kind = slotKind(block, part);
  if (kind !== 'text' || part.t !== 'any' || !['31', '88'].includes(String(block?.id))) return kind;
  const slots = block.text.filter((other) => other && typeof other === 'object');
  if (part !== slots[2]) return kind;
  const node = context?.index?.byId.get(String(slots[1]?.value)) ?? { class: 'TextButton' };
  const { property } = findProperty(slots[0]?.value, node);
  return { color: 'color', boolean: 'boolean', image: 'image' }[property?.type] ?? 'text';
}

/** @param {object} context - { index, hidden: Set of folded events } */
export function eventEl(event, context) {
  const actions = actionsOf(event);
  const folded = context.folded?.has(context.keyOf(event));
  const count = countBlocks(actions);
  const list = h('div.wr-stack-list', { data: { from: 0 } }, folded ? null : placedTree(actions).map((node) => nodeEl(node, context)));
  const hat = h('div.wr-hat', { data: { cat: categoryOf(event, true) } },
    h('div.wr-hat-title', null, parts(event, context, true),
      folded && h('button.wr-hat-count', { 'data-tip': 'Unfold', 'data-act': 'fold' }, `${count} ${count === 1 ? 'block' : 'blocks'}`)),
    h('div.wr-hat-tools', null, toolEl('duplicate', 'Duplicate'), toolEl('trash', 'Delete')),
    !folded && icon('arrow-down', 16),
    !folded && String(event.id) === FUNCTION_ID && paramsEl(event));
  if (folded) hat.classList.add('is-folded');
  return h('div.wr-stack', null, hat, list, h('span.wr-stack-grip', { 'data-tip': 'Width' }));
}

/** @private */
function toolEl(act, label) {
  return h('button.wr-hat-tool', { tabindex: '-1', 'data-act': act, 'data-tip': label, 'aria-label': label }, icon(act, 16));
}

/** One block with everything inside of it. */
export function nodeEl(node, context) {
  const { action, index } = node;
  const cat = categoryOf(action);
  if (!node.body) {
    const comment = String(action?.id) === COMMENT_ID;
    return h('div.wr-block', { class: comment ? 'is-comment' : '', data: { i: index, last: node.last, cat } }, markOf(action), parts(action, context));
  }
  const body = (nodes, from) => h('div.wr-block-body', { data: { from } }, nodes.map((inner) => nodeEl(inner, context)));
  return h('div.wr-block.is-c', { data: { i: index, last: node.last, cat } },
    h('div.wr-block-head', null, markOf(action), parts(action, context)),
    body(node.body, index + 1),
    node.otherwise && [h('div.wr-block-else', { data: { i: node.elseIndex } }, markOf(action), h('span.wr-word', null, 'else')), body(node.body2, node.elseIndex + 1)]);
}

/** The words and slots of a block. */
export function parts(block, context, isEvent = false) {
  const text = shownText(block, isEvent);
  const spec = (isEvent ? EVENT_BY_ID : ACTION_BY_ID).get(String(block?.id));
  const family = context.preview ? [] : familyOf(block, isEvent);
  let slot = -1;
  let turned = false;
  const out = [];
  for (const part of text) {
    if (part && typeof part === 'object') {
      slot++;
      out.push(part.t === 'tuple' ? tupleEl(block, part, slot, context) : slotEl(block, part, slot, context));
      continue;
    }
    const word = String(part ?? '').trim();
    if (!word) continue;
    // The word that makes the difference opens the list of its family
    const turns = family.length > 1 && !turned && (spec?.opens || isEvent ? text.length === 1 || !/^(If|When)$/i.test(word) : true);
    if (turns) turned = true;
    out.push(turns ? h('button.wr-word.is-turning', { tabindex: '-1', 'data-act': 'turn', 'data-tip': context.preview ? null : 'Turn into another block' }, word) : h('span.wr-word', null, word));
  }
  if (!out.length) out.push(h('span.wr-word', null, spec ? '' : `Block ${block?.id ?? ''}`));
  return out;
}

/** @private */
function tupleEl(block, part, slot, context) {
  const values = Array.isArray(part.value) ? part.value : [];
  return h('span.wr-tuple', { data: { s: slot } },
    values.map((entry, t) => [
      slotEl(block, entry && typeof entry === 'object' ? entry : { value: entry, t: 'string', l: 'any' }, slot, context, t),
      !context.preview && lessEl({ s: slot, t }, 'Remove this value')
    ]),
    (context.preview || values.length < MAX_ARGUMENTS) && h('button.wr-slot-add', { tabindex: '-1', 'data-act': 'argument', 'data-tip': 'Add a value', 'aria-label': 'Add a value' }, icon('plus', 12)));
}

/** @private */
function lessEl(data, label) {
  return h('button.wr-slot-less', { tabindex: '-1', data, 'data-act': 'less', 'data-tip': label, 'aria-label': label }, icon('minus', 12));
}

/** @private */
function paramsEl(event) {
  return h('div.wr-params', null,
    h('span', null, 'Parameters change the following local variables:'),
    paramsOf(event).map((name, p) => h('span.wr-param', null, '- {l!',
      h('button.wr-slot.is-param', { tabindex: '-1', data: { p } }, name || h('i', null, '<name>')), '}', lessEl({ p }, 'Remove this parameter'))),
    h('button.wr-slot-add', { tabindex: '-1', 'data-act': 'param', 'data-tip': 'Add a parameter', 'aria-label': 'Add a parameter' }, icon('plus', 12)));
}

export function slotEl(block, part, slot, context, t = null) {
  const kind = kindOf(block, part, context);
  const value = String(part.value ?? '');
  const el = h('button.wr-slot', { tabindex: '-1', class: `is-${kind} ${value === '' ? 'is-empty' : ''}`, data: { s: slot, kind, ...(t === null ? {} : { t }) } });
  const find = !context.preview && (kind === 'image' || kind === 'audio') && h('span.wr-slot-find', { 'data-act': 'find', 'data-tip': kind === 'image' ? 'Find images' : 'Find audio' }, icon('find', 16));
  if (value === '') {
    el.append(h('i', null, empty(part, kind)));
    if (find) el.append(find);
    return el;
  }
  if (kind === 'object') {
    fillObject(el, value, context);
    return el;
  }
  const hex = colorOf(value);
  if (hex && (kind === 'color' || value.startsWith('#'))) el.append(h('span.wr-slot-color', { 'data-act': 'color', style: { '--color': hex } }));
  if (kind === 'variable' || kind === 'table') {
    const [, scope, name] = /^([lo]!)?(.*)$/s.exec(value);
    if (scope) el.append(h('span', { 'data-tip': scope === 'l!' ? 'Only in this event' : 'Only in this script' }, scope));
    el.append(name);
    return el;
  }
  const shown = value.length > MAX_SHOWN ? `${value.slice(0, MAX_SHOWN)}…` : value;
  let at = 0;
  for (const match of shown.matchAll(REFERENCE)) {
    if (match.index > at) el.append(shown.slice(at, match.index));
    el.append(h('b', null, match[0]));
    at = match.index + match[0].length;
  }
  if (at < shown.length) el.append(shown.slice(at));
  if (find) el.append(find);
  return el;
}

/** @private */
function fillObject(el, value, { index }) {
  const variable = /^\{+([^{}]+)\}+$/.exec(value)?.[1];
  if (variable) {
    el.append(h('b', null, `{${variable}}`));
    return;
  }
  const special = { '(parent)': '(parent)', Page: 'Page' }[value];
  const node = special ? null : index?.byId.get(value);
  if (!special && !node) {
    el.classList.add('is-missing');
    el.append(icon('problems', 12), 'Missing element');
    return;
  }
  el.append(special ?? nameOf(node));
}

/** A value that is a colour, as CSS colour. */
export function colorOf(value) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value).trim());
  return match ? `#${match[1]}` : null;
}
