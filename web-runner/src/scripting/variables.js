/**
 * Which variables and functions the scripts of a document use.
 */

import { NAME_KINDS, slotKind, slotsOf } from './blocks.js';
import { paramsOf } from './code_printer.js';

const REFERENCE = /\{((?:[lo]!)?[^{}.\s]+)(?:\.[^{}]*)?\}/g;
const clean = (name) => String(name ?? '').trim().replace(/^\{|\}$/g, '').split('.')[0];

/**
 * @param {object[]} scripts
 * @returns {Map<string, { count: number, table: boolean }>} Name -> how often it is used
 */
export function variablesOf(scripts) {
  const found = new Map();
  const add = (name, table = false) => {
    if (!name || name === '_') return;
    const entry = found.get(name) ?? { count: 0, table: false };
    entry.count++;
    entry.table ||= table;
    found.set(name, entry);
  };
  const visit = (block) => {
    for (const slot of slotsOf(block)) {
      const kind = slotKind(block, slot);
      if (NAME_KINDS.has(kind)) add(clean(slot.value), kind === 'table');
      else if (typeof slot?.value === 'string') for (const [, name] of slot.value.matchAll(REFERENCE)) add(name);
      else if (Array.isArray(slot?.value)) for (const part of slot.value) for (const [, name] of String(part?.value ?? '').matchAll(REFERENCE)) add(name);
    }
  };
  for (const script of scripts) {
    for (const event of script?.content ?? []) {
      if (!event || typeof event !== 'object') continue;
      visit(event);
      for (const param of paramsOf(event)) add(`l!${param}`);
      for (const action of Array.isArray(event.actions) ? event.actions : []) if (action && typeof action === 'object') visit(action);
    }
  }
  return found;
}
