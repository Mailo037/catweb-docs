/**
 * How blocks look. The editor and the palette draw them with the same functions.
 */

import { classOf } from '../model/element_schema.js';
import { nameOf } from '../model/document.js';
import { findProperty } from '../properties.js';
import { actionsOf, familyOf, MAX_ARGUMENTS, placedTree } from '../scripting/block_edit.js';
import {
  ACTION_BY_ID, categoryOf, COMMENT_ID, countBlocks, EVENT_BY_ID, FUNCTION_ID, isOptional, slotKind
} from '../scripting/blocks.js';
import { paramsOf } from '../scripting/code_printer.js';
import { h, icon } from '../ui/dom.js';

const REFERENCE = /\{((?:[lo]!)?[^{}\s][^{}]*)\}/g;
const MAX_SHOWN = 220;

/** What an empty slot says. */
const EMPTY = {
  object: 'element', variable: 'variable', table: 'table', function: 'function', math: 'function', property: 'property', 'sound-property': 'property', key: 'key',
  text: 'text', number: 'number', color: 'color', image: 'image ID', audio: 'sound ID', url: 'address', entry: 'entry', cookie: 'name', message: 'text', attribute: 'name',
  style: 'style', direction: 'direction', format: 'format', info: 'info', resolution: 'size', comment: 'Write a comment'
};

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
  const hat = h('div.wr-hat', { data: { cat: categoryOf(event, true) } }, parts(event, context, true),
    String(event.id) === FUNCTION_ID && paramsEl(event),
    folded && h('button.wr-hat-count', { 'data-tip': 'Unfold', 'data-act': 'fold' }, `${count} ${count === 1 ? 'block' : 'blocks'}`));
  if (folded) hat.classList.add('is-folded');
  return h('div.wr-stack', null, hat, list, h('span.wr-stack-grip', { 'data-tip': 'Width' }));
}

/** One block with everything inside of it. */
export function nodeEl(node, context) {
  const { action, index } = node;
  const cat = categoryOf(action);
  if (!node.body) {
    const comment = String(action?.id) === COMMENT_ID;
    return h('div.wr-block', { class: comment ? 'is-comment' : '', data: { i: index, last: node.last, cat } }, comment && icon('comment', 14), parts(action, context));
  }
  const body = (nodes, from) => h('div.wr-block-body', { data: { from } }, nodes.map((inner) => nodeEl(inner, context)));
  return h('div.wr-block.is-c', { data: { i: index, last: node.last, cat } },
    h('div.wr-block-head', null, parts(action, context)),
    body(node.body, index + 1),
    node.otherwise && [h('div.wr-block-else', { data: { i: node.elseIndex } }, h('span.wr-word', null, 'else')), body(node.body2, node.elseIndex + 1)],
    h('div.wr-block-foot'));
}

/** The words and slots of a block. */
export function parts(block, context, isEvent = false) {
  const text = Array.isArray(block?.text) ? block.text : [];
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
    const word = String(part ?? '').replace(/\s*\.\.\.$/, '').trim();
    if (!word) continue;
    // The word that makes the difference opens the list of its family
    const turns = family.length > 1 && !turned && (spec?.opens || isEvent ? text.length === 1 || !/^(If|When)$/i.test(word) : true);
    if (turns) turned = true;
    out.push(turns ? h('button.wr-word.is-turning', { tabindex: '-1', 'data-act': 'turn' }, word, icon('chevron-down', 12)) : h('span.wr-word', null, word));
  }
  if (!out.length) out.push(h('span.wr-word', null, spec ? '' : `Block ${block?.id ?? ''}`));
  return out;
}

/** @private */
function tupleEl(block, part, slot, context) {
  const values = Array.isArray(part.value) ? part.value : [];
  return h('span.wr-tuple', { data: { s: slot } },
    values.map((entry, t) => slotEl(block, entry && typeof entry === 'object' ? entry : { value: entry, t: 'string', l: 'any' }, slot, context, t)),
    !context.preview && values.length < MAX_ARGUMENTS && h('button.wr-slot-add', { tabindex: '-1', 'data-act': 'argument', 'data-tip': 'Add a value', 'aria-label': 'Add a value' }, icon('plus', 12)));
}

/** @private */
function paramsEl(event) {
  return h('span.wr-tuple.is-params', null,
    paramsOf(event).map((name, p) => h('button.wr-slot.is-param', { tabindex: '-1', data: { p } }, name || h('i', null, 'name'))),
    h('button.wr-slot-add', { tabindex: '-1', 'data-act': 'param', 'data-tip': 'Add a parameter', 'aria-label': 'Add a parameter' }, icon('plus', 12)));
}

export function slotEl(block, part, slot, context, t = null) {
  const kind = kindOf(block, part, context);
  const value = String(part.value ?? '');
  const el = h('button.wr-slot', { tabindex: '-1', class: `is-${kind} ${value === '' ? 'is-empty' : ''}`, data: { s: slot, kind, ...(t === null ? {} : { t }) } });
  if (value === '') {
    el.append(h('i', null, EMPTY[kind] ?? 'value', isOptional(part) ? '?' : ''));
    if (context.preview && isOptional(part)) el.classList.add('is-optional');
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
    if (scope) el.append(h('small', { 'data-tip': scope === 'l!' ? 'Only in this event' : 'Only in this script' }, scope));
    el.append(name);
    return el;
  }
  if (kind === 'image' || kind === 'audio') el.append(icon(kind === 'audio' ? 'sound' : 'image', 12));
  const shown = value.length > MAX_SHOWN ? `${value.slice(0, MAX_SHOWN)}…` : value;
  let at = 0;
  for (const match of shown.matchAll(REFERENCE)) {
    if (match.index > at) el.append(shown.slice(at, match.index));
    el.append(h('b', null, match[1]));
    at = match.index + match[0].length;
  }
  if (at < shown.length) el.append(shown.slice(at));
  return el;
}

/** @private */
function fillObject(el, value, { index }) {
  const variable = /^\{+([^{}]+)\}+$/.exec(value)?.[1];
  if (variable) {
    el.append(h('b', null, variable));
    return;
  }
  const special = { '(parent)': ['Around the script', 'frame'], Page: ['Page', 'site'] }[value];
  const node = special ? null : index?.byId.get(value);
  if (!special && !node) {
    el.classList.add('is-missing');
    el.append(icon('problems', 12), 'Missing element');
    return;
  }
  el.append(icon(special ? special[1] : classOf(node).icon, 12), special ? special[0] : nameOf(node));
}

/** A value that is a colour, as CSS colour. */
export function colorOf(value) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value).trim());
  return match ? `#${match[1]}` : null;
}
