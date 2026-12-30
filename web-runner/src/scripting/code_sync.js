/**
 * Keeps the code of a script and its blocks in step.
 *
 * The blocks are the truth, because they are what CatWeb imports. When code is applied, it
 * is matched with the blocks that were there before: a block that says the same stays the
 * same object, with its ID, its place and every oddity of the original export. Only what
 * really changed is written anew.
 *
 * The other way round only the lines of changed blocks are written again (code_patch.js). What
 * somebody wrote is kept beside the blocks (code_source.js), and text that isn't blocks yet
 * is merged with changes in the blocks event by event.
 */

import { FUNCTION_ID, slotsOf } from './blocks.js';
import { compileCode } from './code_compiler.js';
import { parseCode } from './code_parser.js';
import { align, patchSource, says } from './code_patch.js';
import { actionKey, actionsOf, eventKey, paramsOf, printEvent } from './code_printer.js';
import { SourceCache, cutEvents, followNames, hashOf, namesIn, sourceOf } from './code_source.js';
import { eventsOf, newId, patched } from '../model/document.js';

export { SourceCache };

const COLUMN_GAP = 40;
/** Between two events */
const GAP = '\n\n';

/** Names of the functions in some scripts. */
export function functionNames(scripts) {
  const names = new Set();
  for (const script of scripts) {
    for (const event of eventsOf(script)) {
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
    for (const event of eventsOf(script)) {
      if (String(event?.id) !== FUNCTION_ID) continue;
      const name = String(slotsOf(event)[0]?.value ?? '');
      if (name && !table.has(name)) table.set(name, paramsOf(event));
    }
  }
  return table;
}

/* ============================================================
 * BLOCKS -> CODE
 * ============================================================ */

/**
 * @param {object} script
 * @param {{ index: import('../model/document.js').DocumentIndex, functions?: Set<string>, cache?: SourceCache }} options
 * @returns {{ text: string, base: object[] }} `base` has the text of every event together with
 *   what its blocks do, see updateCode()
 */
export function scriptToCode(script, options) {
  const events = eventsOf(script);
  const keys = options.cache?.keysOf(script, events, options.index);
  const base = events.map((event, i) => sourceOf(textOf(event, options.cache?.find(keys[i], event), options), event));
  return { text: base.length ? `${base.map((entry) => entry.text).join(GAP)}\n` : '', base };
}

/** An event as code, with everything from `source` that still fits. */
function textOf(event, source, options) {
  const text = source && patchSource(followNames(source.text, source.names ?? [], options.index), event, source.ids, options);
  return text ?? printEvent(event, options);
}

/** Where the blocks are in the text. `events` has the event of the script for every compiled one, or null. */
function placesOf(compiled, events) {
  const places = new Map();
  compiled.forEach((part, i) => {
    const event = events[i];
    if (!event) return;
    places.set(event, { from: part.from, to: part.headTo ?? part.to });
    for (const [a, b] of align(part.event.actions, actionsOf(event), actionKey)) places.set(b, part.lines.get(a));
  });
  return places;
}

/**
 * Brings a text up to date after its blocks have changed. The text can hold changes of its
 * own that aren't blocks yet, also with mistakes in them.
 * @param {string} text
 * @param {object[]} base - What text and blocks had in common the last time, see scriptToCode()
 * @param {object} script - The script as it is now
 * @param {object} options - Like in codeToScript(), and
 * @param {'code'|'blocks'} [options.prefer] - What to take when both have changed the same event
 * @returns {{ text: string, base: object[], conflicts: string[] }} `conflicts` are the first
 *   lines of the events that both have changed. They stay until somebody decides with `prefer`
 */
export function updateCode(text, base, script, options) {
  const events = eventsOf(script);
  const { pieces, rest } = piecesOf(text);
  const entryOf = pairUp(base.map((entry) => shapeOf(entry.text)), pieces.map((piece) => shapeOf(piece.text)));
  const eventOf = eventsBehind(base, events);
  pieces.forEach((piece, i) => { piece.event = eventOf.get(base[entryOf[i]]) ?? null; });
  /** Events that are only in the text */
  const typed = pieces.filter((_, i) => entryOf[i] < 0);
  const entries = new Map();
  const undecided = [];
  const conflicts = [];

  base.forEach((entry, i) => {
    const piece = pieces[entryOf.indexOf(i)];
    const event = eventOf.get(entry) ?? null;
    const merged = mergeTexts(entry, piece?.text ?? null, event, options);
    if (!merged) {
      conflicts.push(shapeOf(entry.text).head);
      if (!event) undecided.push(entry);
    }
    if (event) entries.set(event, merged ? merged.entry : entry);
    if (!merged || merged.text === (piece?.text ?? null)) return;
    if (!piece) insertPiece(pieces, merged.text, event, events);
    else if (merged.text === null) pieces.splice(pieces.indexOf(piece), 1);
    else Object.assign(piece, { text: merged.text, tail: '' });
  });
  if (entries.size < events.length) {
    // New on both sides
    for (const piece of typed) {
      const { events: [now], errors } = compileCode(piece.text, options);
      const twin = now && !errors.length && events.find((event) => !entries.has(event) && says(now, event));
      if (!twin) continue;
      piece.event = twin;
      entries.set(twin, sourceOf(piece.text, twin));
    }
  }
  const keys = options.cache?.keysOf(script, events, options.index);
  events.forEach((event, i) => {
    if (entries.has(event)) return;
    const added = textOf(event, options.cache?.find(keys[i], event), options);
    entries.set(event, sourceOf(added, event));
    insertPiece(pieces, added, event, events);
  });
  followOrder(pieces, base.map((entry) => events.indexOf(eventOf.get(entry))).filter((at) => at >= 0), events);
  return {
    text: pieces.length ? pieces.map((piece, i) => (i ? piece.gap : '') + piece.text + piece.tail).join('') + rest : '',
    base: [...events.map((event) => entries.get(event)), ...undecided],
    conflicts
  };
}

/**
 * One event that may have changed in the text, in the blocks or in both.
 * @param {object} entry - What they had in common
 * @param {string|null} text - Null when it is no longer there
 * @param {object|null} event - Null when it is no longer there
 * @returns {{ text: string|null, entry: object }|null} Null when somebody has to decide
 */
function mergeTexts(entry, text, event, options) {
  if (event && hashOf(event) === entry.hash) return { text, entry };
  if (text === null && !event) return { text, entry };
  const take = (source) => {
    const next = event && textOf(event, { ...entry, text: source }, options);
    return { text: next, entry: event && sourceOf(next, event) };
  };
  if (text === entry.text) return take(text);
  const { events: [now], errors } = compileCode(text ?? '', options);
  const isRead = now && !errors.length;
  if (isRead && event && says(now, event)) return { text, entry: sourceOf(text, event) };
  // Nothing but comments, or the way it is written
  if (isRead && hashOf(now.event) === entry.hash) return take(text);
  if (options.prefer === 'blocks') return take(isRead ? text : entry.text);
  if (options.prefer === 'code') return { text, entry: event && sourceOf(entry.text, event) };
  return null;
}

/** The events of a text with what is between them. Together they are the whole text again. */
function piecesOf(text) {
  const cuts = cutEvents(text, parseCode(text).parts);
  // Nothing but comments
  if (!cuts.length && text.trim()) cuts.push({ from: 0, to: text.trimEnd().length, text: text.trimEnd() });
  const pieces = cuts.map((cut, i) => {
    // Spaces at the end of its last line, where somebody may be typing
    const [tail] = /^[ \t]*/.exec(text.slice(cut.to));
    const gap = text.slice(cut.to + tail.length, cuts[i + 1]?.from);
    return { text: cut.text, tail, gap, event: null };
  });
  // Every piece has the gap above it
  const rest = pieces.at(-1)?.gap ?? '\n';
  for (let i = pieces.length - 1; i >= 0; i--) pieces[i].gap = pieces[i - 1]?.gap ?? GAP;
  return { pieces, rest };
}

/** Puts a new event behind the one it follows in the blocks. */
function insertPiece(pieces, text, event, events) {
  const above = events.slice(0, events.indexOf(event));
  let at = pieces.findLastIndex((piece) => above.includes(piece.event)) + 1;
  if (!at) at = pieces.findIndex((piece) => piece.event);
  pieces.splice(at < 0 ? pieces.length : at, 0, { text, tail: '', gap: GAP, event });
}

/** Sorts the events like the blocks if somebody has moved them there. `order` is where they are now. */
function followOrder(pieces, order, events) {
  if (order.every((at, i) => !i || at > order[i - 1])) return;
  const known = pieces.filter((piece) => piece.event).sort((a, b) => events.indexOf(a.event) - events.indexOf(b.event));
  pieces.forEach((piece, i) => { if (piece.event) pieces[i] = known.shift(); });
}

/** Which event an entry of `base` stands for. */
function eventsBehind(base, events) {
  const found = new Map();
  const free = new Set(events);
  const join = (test) => {
    for (const entry of base) {
      const event = !found.has(entry) && [...free].find((other) => test(entry, other));
      if (!event) continue;
      found.set(entry, event);
      free.delete(event);
    }
  };
  const sameId = (entry, event) => entry.id !== '' && entry.id === String(event?.globalid);
  join((entry, event) => sameId(entry, event) && entry.hash === hashOf(event));
  join(sameId);
  join((entry, event) => entry.hash === hashOf(event));
  return found;
}

/* ============================================================
 * CODE -> BLOCKS
 * ============================================================ */

/**
 * @param {string} text
 * @param {object} script - The script as it is now
 * @param {{ index: object, functions?: Set<string>, cache?: SourceCache, used?: Set<string>, base?: object[] }} options
 *   `used` are the IDs that are taken, `base` is what this function returned the last time
 * @returns {{ script: object|null, errors: object[], warnings: object[], places: Map, base: object[]|null }}
 *   The script is null while the code has mistakes, and the same object if nothing changed
 */
export function codeToScript(text, script, options) {
  const { events, parts, errors, warnings } = compileCode(text, options);
  const before = eventsOf(script);
  const after = events.map((entry) => entry.event);
  if (errors.length) return { script: null, errors, warnings, places: placesOf(events, pairEvents(before, after)), base: null };
  const merged = mergeEvents(before, after, options.used ?? new Set());
  const same = merged.length === before.length && merged.every((event, i) => event === before[i]);
  const result = same ? script : patched(script, { content: merged });
  const base = cutEvents(text, parts).map((cut, i) => sourceOf(cut.text, merged[i]));

  if (options.cache) {
    const keys = options.cache.keysOf(result, merged, options.index);
    base.forEach((entry, i) => {
      const old = options.base?.find((other) => other.text === entry.text && other.hash === entry.hash);
      entry.plain = old?.plain ?? entry.text === printEvent(merged[i], options);
      options.cache.keep(keys[i], merged[i], entry.plain ? null : { ...entry, names: namesIn(entry.text, options.index) });
    });
  }
  return { script: result, errors, warnings, places: placesOf(events, merged), base };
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

/** Which old event a new one was, or null. */
function pairEvents(before, after) {
  const shape = (event) => ({ head: eventKey(event), body: actionsOf(event).map(actionKey), kind: String(event.id) });
  return pairUp(before.map(shape), after.map(shape)).map((old) => before[old] ?? null);
}

/** The same for the text of an event. */
function shapeOf(text) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const at = lines.findIndex((line) => /^(when|def)\b/.test(line));
  const [head = ''] = at < 0 ? [] : lines.splice(at, 1);
  return { head, body: lines, kind: head.slice(0, 3) };
}

/**
 * Finds the events that belong together in two versions of a script.
 * @param {Array<{head: string, body: string[], kind: string}>} before
 * @param {Array<{head: string, body: string[], kind: string}>} after
 * @returns {number[]} For each one in `after` the index in `before`, or -1
 */
function pairUp(before, after) {
  const partner = after.map(() => -1);
  const free = new Set(before.keys());
  const take = (i, old) => {
    if (partner[i] >= 0 || !free.has(old)) return;
    partner[i] = old;
    free.delete(old);
  };
  const equal = (a, b) => a.head === b.head && a.body.length === b.body.length && a.body.every((key, i) => key === b.body[i]);
  after.forEach((event, i) => take(i, [...free].find((old) => equal(before[old], event))));
  // Several events can have the same head: the most alike ones belong together
  const alike = (old, event) => {
    const keys = new Set(old.body);
    return event.body.filter((key) => keys.has(key)).length / Math.max(1, old.body.length, event.body.length);
  };
  const best = (test, minimum) => {
    const pairs = [];
    after.forEach((event, i) => {
      if (partner[i] >= 0) return;
      for (const old of free) if (test(before[old], event)) pairs.push({ i, old, score: alike(before[old], event) });
    });
    pairs.sort((a, b) => b.score - a.score);
    for (const { i, old, score } of pairs) if (score >= minimum) take(i, old);
  };
  best((old, event) => old.head === event.head, 0);
  best((old, event) => old.body.length > 0 && event.body.length > 0, 0.5);
  // A renamed event with nothing or little inside: the one at the same place
  after.forEach((event, i) => { if (before[i]?.kind === event.kind) take(i, i); });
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

/** Room for a new event, to the right of the others. */
export function freePlace(events) {
  const placed = events.filter((event) => Number.isFinite(Number(event?.x)) && Number.isFinite(Number(event?.y)));
  if (!placed.length) return { x: '4900', y: '4900', width: '350' };
  const right = Math.max(...placed.map((event) => Number(event.x) + (Number(event.width) || 350)));
  const top = Math.min(...placed.map((event) => Number(event.y)));
  return { x: String(Math.round(Math.min(9600, right + COLUMN_GAP))), y: String(Math.round(top)), width: '350' };
}
