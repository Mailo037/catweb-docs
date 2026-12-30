/**
 * Keeps the code of a script and its blocks in step.
 *
 * The blocks are the truth, because they are what CatWeb imports. When code is applied, it
 * is matched with the blocks that were there before: a block that says the same stays the
 * same object, with its ID, its place and every oddity of the original export. Only what
 * really changed is written anew.
 *
 * What blocks can't hold (comments between events, empty lines, `a + b * 2` instead of five
 * blocks) is kept beside them as source text per event, for as long as it still says the
 * same as the blocks.
 */

import { FUNCTION_ID, slotsOf } from './blocks.js';
import { compileCode } from './code_compiler.js';
import { actionKey, actionsOf, eventKey, paramsOf, printEvent } from './code_printer.js';
import { newId, patched } from '../model/document.js';

const COLUMN_GAP = 40;
const MAX_SOURCES = 400;

/** Names of the functions in some scripts. */
export function functionNames(scripts) {
  const names = new Set();
  for (const script of scripts) {
    for (const event of script.content ?? []) {
      if (String(event?.id) !== FUNCTION_ID) continue;
      const name = slotsOf(event)[0]?.value;
      if (name !== undefined && name !== '') names.add(String(name));
    }
  }
  return names;
}

/** Function name -> parameters, for suggestions. */
export function functionTable(scripts) {
  const table = new Map();
  for (const script of scripts) {
    for (const event of script.content ?? []) {
      if (String(event?.id) !== FUNCTION_ID) continue;
      const name = String(slotsOf(event)[0]?.value ?? '');
      if (name && !table.has(name)) table.set(name, paramsOf(event));
    }
  }
  return table;
}

/* ============================================================
 * SOURCE TEXTS
 * ============================================================ */

/** Remembers how somebody wrote an event. Found by what the event does, not by its ID. */
export class SourceCache {
  /** @param {{ load?: () => Array<[string, string]>, save?: (entries: Array<[string, string]>) => void }} [storage] */
  constructor(storage = {}) {
    this.storage = storage;
    this.entries = new Map();
    try {
      for (const [key, text] of storage.load?.() ?? []) this.entries.set(String(key), String(text));
    } catch {
      this.entries.clear();
    }
  }

  get(event) {
    return this.entries.get(hashOf(event)) ?? null;
  }

  /** `text` is null when the event looks the way it would be printed anyway. */
  set(event, text) {
    const key = hashOf(event);
    if (text === null) {
      if (!this.entries.delete(key)) return;
    } else {
      if (this.entries.get(key) === text) return;
      this.entries.delete(key);
      this.entries.set(key, text);
      while (this.entries.size > MAX_SOURCES) this.entries.delete(this.entries.keys().next().value);
    }
    this.storage.save?.([...this.entries]);
  }
}

function hashOf(event) {
  const text = [eventKey(event), ...actionsOf(event).map(actionKey)].join('\n');
  // cyrb53, short and good enough to tell a few hundred events apart
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/* ============================================================
 * BLOCKS -> CODE
 * ============================================================ */

/**
 * @param {object} script
 * @param {{ index: import('../model/document.js').DocumentIndex, functions?: Set<string>, cache?: SourceCache }} options
 * @returns {{ text: string, places: Map<object, {from: number, to: number}> }} `places` tells
 *   where every event and action is in the text
 */
export function scriptToCode(script, { index, functions, cache }) {
  const events = script.content ?? [];
  const parts = events.map((event) => {
    const source = cache?.get(event);
    if (source && saysTheSame(source, event, { index, functions })) return source;
    return printEvent(event, { index });
  });
  const text = parts.length ? `${parts.join('\n\n')}\n` : '';
  return { text, places: placesOf(compileCode(text, { index, functions }).events, events) };
}

function saysTheSame(source, event, options) {
  const { events, errors } = compileCode(source, options);
  if (errors.length || events.length !== 1 || eventKey(events[0].event) !== eventKey(event)) return false;
  const a = events[0].event.actions;
  const b = actionsOf(event);
  return a.length === b.length && a.every((action, i) => actionKey(action) === actionKey(b[i]));
}

/** Finds the lines of the blocks. `compiled` and `events` are in the same order. */
function placesOf(compiled, events) {
  const places = new Map();
  events.forEach((event, i) => {
    const part = compiled[i];
    if (!part) return;
    places.set(event, { from: part.from, to: part.headTo ?? part.to });
    for (const [a, b] of align(part.event.actions, actionsOf(event), actionKey)) places.set(b, part.lines.get(a));
  });
  return places;
}

/* ============================================================
 * CODE -> BLOCKS
 * ============================================================ */

/**
 * @param {string} text
 * @param {object} script - The script as it is now
 * @param {{ index: object, functions?: Set<string>, cache?: SourceCache, used?: Set<string> }} options
 *   `used` are the IDs that are taken
 * @returns {{ script: object|null, errors: object[], warnings: object[], places: Map }} The
 *   script is null while the code has mistakes, and the same object if nothing changed
 */
export function codeToScript(text, script, options) {
  const { events, errors, warnings } = compileCode(text, options);
  if (errors.length) return { script: null, errors, warnings, places: new Map() };
  const before = script.content ?? [];
  const merged = mergeEvents(before, events.map((entry) => entry.event), options.used ?? new Set());
  const same = merged.length === before.length && merged.every((event, i) => event === before[i]);
  const result = same ? script : patched(script, { content: merged });

  if (options.cache) {
    let start = 0;
    events.forEach((entry, i) => {
      const end = i === events.length - 1 ? text.length : entry.to;
      const source = text.slice(start, end).replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd();
      start = entry.to;
      options.cache.set(merged[i], source === printEvent(merged[i], options) ? null : source);
    });
  }
  return { script: result, errors, warnings, places: placesOf(events, merged) };
}

/** New events in the clothes of the old ones: IDs, places and unchanged blocks are kept. */
export function mergeEvents(before, after, used) {
  const partner = pairEvents(before, after);
  const placed = [...before];
  return after.map((event, i) => {
    const old = partner[i];
    if (!old) {
      const fresh = {
        ...event,
        globalid: newId(used),
        ...freePlace(placed),
        actions: event.actions.map((action) => ({ ...action, globalid: newId(used) }))
      };
      placed.push(fresh);
      return fresh;
    }
    const actions = mergeActions(actionsOf(old), event.actions, used);
    const sameHead = eventKey(old) === eventKey(event);
    if (sameHead && actions === old.actions) return old;
    if (sameHead) return patched(old, { actions });
    return patched(old, { id: event.id, text: event.text, variable_overrides: event.variable_overrides, actions });
  });
}

/** Which old event a new one was. */
function pairEvents(before, after) {
  const partner = after.map(() => null);
  const free = new Set(before);
  const join = (test) => {
    after.forEach((event, i) => {
      if (partner[i]) return;
      for (const old of free) {
        if (!test(old, event, i)) continue;
        partner[i] = old;
        free.delete(old);
        return;
      }
    });
  };
  const body = new Map([...before, ...after].map((event) => [event, actionsOf(event).map(actionKey)]));
  const head = new Map([...before, ...after].map((event) => [event, eventKey(event)]));
  const equalBody = (a, b) => body.get(a).length === body.get(b).length && body.get(a).every((key, i) => key === body.get(b)[i]);
  join((old, event) => head.get(old) === head.get(event) && equalBody(old, event));
  // Several events can have the same head: the most alike ones belong together
  const alike = (old, event) => {
    const keys = new Set(body.get(old));
    const shared = body.get(event).filter((key) => keys.has(key)).length;
    return shared / Math.max(1, body.get(old).length, body.get(event).length);
  };
  const best = (test, minimum) => {
    const pairs = [];
    after.forEach((event, i) => {
      if (partner[i]) return;
      for (const old of free) if (test(old, event)) pairs.push({ i, old, score: alike(old, event) });
    });
    pairs.sort((a, b) => b.score - a.score);
    for (const { i, old, score } of pairs) {
      if (score < minimum || partner[i] || !free.has(old)) continue;
      partner[i] = old;
      free.delete(old);
    }
  };
  best((old, event) => head.get(old) === head.get(event), 0);
  best((old, event) => body.get(old).length > 0 && body.get(event).length > 0, 0.5);
  // A renamed event with nothing or little inside: the one at the same place
  join((old, event, i) => before.indexOf(old) === i && String(old.id) === String(event.id));
  return partner;
}

/** @returns {object[]} `before` itself if nothing changed */
export function mergeActions(before, after, used) {
  const pairs = align(after, before, actionKey);
  const partner = new Map(pairs);
  if (after.length === before.length && after.every((action, i) => partner.get(action) === before[i])) return before;
  const out = [];
  let i = 0;
  let j = 0;
  const gap = (toAfter, toBefore) => {
    // Between two unchanged blocks: a block of the same kind was edited, not replaced
    const rest = before.slice(j, toBefore);
    for (; i < toAfter; i++) {
      const at = rest.findIndex((old) => String(old.id) === String(after[i].id) && old.globalid);
      if (at < 0) {
        out.push({ ...after[i], globalid: newId(used) });
      } else {
        out.push(patched(rest[at], { ...after[i], globalid: rest[at].globalid }));
        rest.splice(0, at + 1);
      }
    }
    j = toBefore;
  };
  for (const [action, old] of pairs) {
    gap(after.indexOf(action, i), before.indexOf(old, j));
    out.push(old);
    i++;
    j++;
  }
  gap(after.length, before.length);
  return out;
}

/** Longest common subsequence as pairs [a, b], in order. */
function align(a, b, keyOf) {
  const x = a.map(keyOf);
  const y = b.map(keyOf);
  const pairs = [];
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) pairs.push([a[start], b[start++]]);
  let endX = x.length;
  let endY = y.length;
  const tail = [];
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) tail.push([a[--endX], b[--endY]]);
  const n = endX - start;
  const m = endY - start;
  if (n && m) {
    const width = m + 1;
    const length = new Uint16Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        length[i * width + j] = x[start + i] === y[start + j]
          ? length[(i + 1) * width + j + 1] + 1
          : Math.max(length[(i + 1) * width + j], length[i * width + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (x[start + i] === y[start + j]) pairs.push([a[start + i++], b[start + j++]]);
      else if (length[(i + 1) * width + j] >= length[i * width + j + 1]) i++;
      else j++;
    }
  }
  return [...pairs, ...tail.reverse()];
}

/** Room for a new event, to the right of the others. */
export function freePlace(events) {
  const placed = events.filter((event) => Number.isFinite(Number(event?.x)) && Number.isFinite(Number(event?.y)));
  if (!placed.length) return { x: '4900', y: '4900', width: '350' };
  const right = Math.max(...placed.map((event) => Number(event.x) + (Number(event.width) || 350)));
  const top = Math.min(...placed.map((event) => Number(event.y)));
  return { x: String(Math.round(Math.min(9600, right + COLUMN_GAP))), y: String(Math.round(top)), width: '350' };
}
