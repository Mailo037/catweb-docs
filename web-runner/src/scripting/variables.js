/**
 * Which variables and functions the scripts of a document use.
 */

import { eventsOf } from '../model/document.js';
import { NAME_KINDS, slotKind, slotsOf } from './blocks.js';
import { paramsOf } from './code_printer.js';

// Positions like {0,20} and {0.5,-10} have braces as well
const REFERENCE = /\{(?!\s*-?[\d.]+\s*,)((?:[lo]!)?[^{}.,\s]+)(?:\.[^{}]*)?\}/g;
const clean = (name) => String(name ?? '').trim().replace(/^\{|\}$/g, '').split('.')[0];

/**
 * @param {object[]} scripts
 * @returns {Map<string, { count: number, table: boolean, set: boolean }>} Name -> how often it
 *   is used, and whether a block changes it
 */
export function variablesOf(scripts) {
  const found = new Map();
  const add = (name, { table = false, set = false } = {}) => {
    if (!name || name === '_') return;
    const entry = found.get(name) ?? { count: 0, table: false, set: false };
    entry.count++;
    entry.table ||= table;
    entry.set ||= set;
    found.set(name, entry);
  };
  const visit = (block) => {
    for (const slot of slotsOf(block)) {
      const kind = slotKind(block, slot);
      if (NAME_KINDS.has(kind)) add(clean(slot.value), { table: kind === 'table', set: true });
      else if (typeof slot?.value === 'string') for (const [, name] of slot.value.matchAll(REFERENCE)) add(name);
      else if (Array.isArray(slot?.value)) for (const part of slot.value) for (const [, name] of String(part?.value ?? '').matchAll(REFERENCE)) add(name);
    }
  };
  for (const script of scripts) {
    for (const event of eventsOf(script)) {
      if (!event || typeof event !== 'object') continue;
      visit(event);
      for (const param of paramsOf(event)) add(`l!${param}`, { set: true });
      for (const action of Array.isArray(event.actions) ? event.actions : []) if (action && typeof action === 'object') visit(action);
    }
  }
  return found;
}

/** What the game fills in by itself, with or without l!. It only exists under these names. */
const GIVEN = new Set(['key', 'messageContent', 'messageSenderId', 'messageSenderName', 'sourceDomain', 'changedProperty', 'clone', 'index', 'value']);
const NUMBERED = /^\d+$/;
const PARTS = /^([lo]!)?(.*)$/su;

/** Do the scripts use names Roblox could censor? */
export function namedVariables(scripts) {
  return [...variablesOf(scripts)].filter(([, { set }]) => set).map(([name]) => name).filter((name) => {
    const [, scope, bare] = PARTS.exec(name);
    return !NUMBERED.test(bare) && !/[{}]/.test(bare) && !(scope !== 'o!' && GIVEN.has(bare));
  });
}

/**
 * The scripts with numbers instead of names: {count} becomes {1}. Roblox filters the names
 * of variables like chat messages, numbers always get through.
 *
 * A name that is put together while the script runs ("item{i}") can't be followed, so it
 * and everything it could mean keep their names.
 * @param {object[]} scripts
 * @returns {{ scripts: object[], names: Map<string, string> }} The new scripts (the old ones
 *   stay as they are) and what became of every name
 */
export function numberVariables(scripts) {
  const used = new Set();
  const built = [];
  for (const name of variablesOf(scripts).keys()) if (NUMBERED.test(PARTS.exec(name)[2])) used.add(PARTS.exec(name)[2]);
  for (const script of scripts) {
    for (const event of eventsOf(script)) {
      for (const block of [event, ...(Array.isArray(event?.actions) ? event.actions : [])]) {
        for (const slot of slotsOf(block)) {
          const kind = slotKind(block, slot);
          // A function must not have the number of a variable
          if (kind === 'function') used.add(String(slot.value ?? ''));
          if (NAME_KINDS.has(kind) && /.\{|\}./.test(String(slot.value ?? ''))) {
            built.push(new RegExp(`^${String(slot.value).split(/\{[^{}]*\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'su'));
          }
        }
      }
    }
  }
  const names = new Map();
  let next = 0;
  for (const name of namedVariables(scripts)) {
    if (built.some((pattern) => pattern.test(name))) continue;
    do next++; while (used.has(String(next)));
    names.set(name, `${PARTS.exec(name)[1] ?? ''}${next}`);
  }
  if (!names.size) return { scripts, names };

  const inText = (text) => text.replace(/\{([^{}.]+)(?=[.}])/g, (match, name) => (names.has(name) ? `{${names.get(name)}` : match));
  const asName = (text) => text.replace(/^(\{?)([^{}.]+)/, (match, brace, name) => (names.has(name.trim()) ? brace + names.get(name.trim()) : match));
  const change = (block) => {
    if (!block || typeof block !== 'object' || !Array.isArray(block.text)) return block;
    return {
      ...block,
      text: block.text.map((slot) => {
        if (!slot || typeof slot !== 'object') return slot;
        if (Array.isArray(slot.value)) return { ...slot, value: slot.value.map((part) => (typeof part?.value === 'string' ? { ...part, value: inText(part.value) } : part)) };
        if (typeof slot.value !== 'string') return slot;
        return { ...slot, value: NAME_KINDS.has(slotKind(block, slot)) && !/.\{|\}./.test(slot.value) ? asName(slot.value) : inText(slot.value) };
      })
    };
  };
  return {
    names,
    scripts: scripts.map((script) => ({
      ...script,
      content: eventsOf(script).map((event) => {
        if (!event || typeof event !== 'object') return event;
        const next = change(event);
        if (Array.isArray(event.actions)) next.actions = event.actions.map(change);
        if (Array.isArray(event.variable_overrides)) {
          next.variable_overrides = event.variable_overrides.map((param) => {
            const name = String((typeof param === 'object' ? param?.value : param) ?? '');
            const number = names.get(`l!${name}`)?.slice(2);
            if (!number) return param;
            return typeof param === 'object' ? { ...param, value: number } : number;
          });
        }
        return next;
      })
    }))
  };
}
