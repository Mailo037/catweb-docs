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
import { parseCode, tokenize } from './code_parser.js';
import { align, patchSource, says } from './code_patch.js';
import { actionKey, actionsOf, eventKey, paramsOf, printEvent } from './code_printer.js';
import { SourceCache, cutEvents, followNames, hashOf, idOf, joinNotes, mostAlike, namesIn, notesApart, sourceOf, splitNotes } from './code_source.js';
import { eventsOf, newId, patched } from '../model/document.js';

export { SourceCache };

/** Between two events */
const GAP = '\n\n';
/** Width and height of the canvas in the game */
const CANVAS = 9992;
/** How much of it an event takes, with some space around it. Its height is a guess. */
const WIDTH = 350;
const COLUMN = 390;
const heightOf = (blocks) => 100 + 40 * blocks;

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
  const { texts, above, below } = options.cache?.textsOf(script, events, options.index) ?? { texts: [] };
  const base = events.map((event, i) => sourceOf(textOf(event, texts[i], options), event));
  const pieces = [above, ...base.map((entry) => entry.text), below].filter(Boolean);
  return { text: pieces.length ? `${pieces.join(GAP)}\n` : '', base };
}

/** An event as code, with everything from `source` that still fits. */
function textOf(event, source, options) {
  const text = source && followNames(source.text, source.names ?? [], options.index);
  return (text && patchSource(text, event, source.ids, options)) ?? (text ? joinNotes(splitNotes(text), printEvent(event, options)) : printEvent(event, options));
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

  base.map((_, i) => pieces[entryOf.indexOf(i)]).forEach((piece, i) => {
    const entry = base[i];
    const event = eventOf.get(entry) ?? null;
    const merged = mergeTexts(entry, piece?.text ?? null, event, options);
    if (!merged) {
      conflicts.push(shapeOf(entry.text).head);
      if (!event) undecided.push(entry);
    }
    if (event) entries.set(event, merged ? merged.entry : entry);
    if (!merged || merged.text === (piece?.text ?? null)) return;
    if (!piece) insertPiece(pieces, merged.text, event, events);
    else Object.assign(piece, { text: merged.text ?? Object.values(notesApart(piece.text)).filter(Boolean).join(GAP), tail: '' });
    if (piece && !piece.text) pieces.splice(pieces.indexOf(piece), 1);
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
  const texts = entries.size < events.length ? options.cache?.textsOf(script, events, options.index).texts : null;
  events.forEach((event, i) => {
    if (entries.has(event)) return;
    const added = textOf(event, texts?.[i], options);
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
  // The answer is about the event. The comments beside it are the ones that are there now
  const { own, event: old } = splitNotes(entry.text);
  if (options.prefer === 'blocks') return take(isRead ? text : text === null ? own + old.trimEnd() : joinNotes(splitNotes(text), old));
  if (options.prefer === 'code') return { text, entry: event && sourceOf(entry.text, event) };
  return null;
}

/**
 * The places of all events, also of those that a mistake above them has swallowed: a text
 * without closing quotes goes on up to the end, and a "when" that is indented belongs to the
 * event above. Where that is so, every line that looks like the start of an event is one, but
 * not inside of a text that is closed and has nothing to do with the mistake.
 */
function partsOf(text) {
  const { parts, errors } = parseCode(text);
  const closed = errors.length ? tokenize(text).tokens.filter(({ type, from, to }) => type === 'string' && lineEnd(text, from) < to
    && !errors.some((error) => error.from >= from && error.from <= lineEnd(text, to))) : [];
  return parts.flatMap((part, i) => {
    const end = parts[i + 1]?.from ?? text.length;
    if (!errors.some((error) => error.from >= part.from && error.from < end)) return [part];
    const found = [{ ...part }];
    // Where the event above ends, the comments above the next one are not part of it
    let last = lineEnd(text, part.from);
    for (let from = last + 1; from < end; from = lineEnd(text, from) + 1) {
      const line = text.slice(from, lineEnd(text, from));
      const start = !closed.some((token) => token.from < from && from < token.to) && /^(?:(?:when|def)\b|([ \t]+)(?:when|def)\b.*:)/.exec(line);
      if (start) {
        // Notes that were indented together with the "when" below them
        const notes = start[1] ? new RegExp(`(?:\\n${start[1]}#[^\\n]*)+$`).exec(text.slice(found.at(-1).from, from - 1)) : null;
        found.at(-1).to = notes ? Math.min(last, found.at(-1).from + notes.index) : last;
        found.push({ from, to: Math.max(part.to, from + line.length) });
      }
      if (!/^\s*$|^#/.test(line)) last = from + line.trimEnd().length;
    }
    return found;
  });
}

function lineEnd(text, pos) {
  const end = text.indexOf('\n', pos);
  return end < 0 ? text.length : end;
}

/** The events of a text with what is between them. Together they are the whole text again. */
function piecesOf(text) {
  const cuts = cutEvents(text, partsOf(text));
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
  if (at < 0) at = pieces.length;
  const near = [pieces[at], pieces[at - 1], ...pieces.filter((piece) => !splitNotes(piece.text).event)].filter(Boolean);
  pieces.splice(at, 0, { text: bringNotes(pieces, near, text), tail: '', gap: GAP, event });
  for (const piece of near) if (!piece.text && pieces.includes(piece)) pieces.splice(pieces.indexOf(piece), 1);
}

/**
 * An event can come back whose comments have stayed. It gets them back from the pieces beside
 * it. Where they stand somewhere else by now, they stay there.
 * @returns {string} The text of the event with the comments that belong there
 */
function bringNotes(pieces, near, text) {
  const parts = splitNotes(text);
  const notes = notesApart(text);
  for (const side of ['above', 'below']) {
    for (const note of notes[side].split(/\n(?:[ \t]*\n)+/).filter(Boolean)) {
      for (const piece of [...near, ...pieces]) {
        const beside = splitNotes(piece.text);
        const place = ['above', 'below'].find((name) => withoutNote(beside[name], note) !== null);
        if (!place) continue;
        if (near.includes(piece)) {
          beside[place] = withoutNote(beside[place], note);
          piece.text = joinNotes(beside, beside.event).replace(/^\n+/, '');
        } else parts[side] = withoutNote(parts[side], note) ?? parts[side];
        break;
      }
    }
  }
  return joinNotes(parts, parts.event).replace(/^\n+/, '');
}

/** Takes a comment out of a text where it stands between empty lines. Null when it isn't there. */
function withoutNote(text, note) {
  const at = `${GAP}${text}${GAP}`.indexOf(GAP + note + GAP);
  return at < 0 ? null : text.slice(0, at) + text.slice(at + note.length).replace(/^\n+/, '');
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
  const count = (ids) => ids.reduce((counts, id) => counts.set(id, (counts.get(id) ?? 0) + 1), new Map());
  const [before, after] = [count(base.map((entry) => entry.id)), count(events.map(idOf))];
  const isShared = (id) => !id || before.get(id) > 1 || after.get(id) > 1;
  const sameId = (entry, event) => entry.id !== '' && entry.id === idOf(event);
  join((entry, event) => sameId(entry, event) && entry.hash === hashOf(event));
  join((entry, event) => sameId(entry, event) && !isShared(entry.id));
  join((entry, event) => entry.hash === hashOf(event));
  // Many exported events have no ID or share one: they go by what is in them, or by their place
  const loose = () => base.filter((entry) => !found.has(entry) && isShared(entry.id));
  for (const [entry, event] of mostAlike(loose(), [...free])) {
    found.set(entry, event);
    free.delete(event);
  }
  join(sameId);
  const [entries, others] = [loose(), [...free].filter((event) => !idOf(event))];
  if (entries.length === others.length) entries.forEach((entry, i) => found.set(entry, others[i]));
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
    options.cache.keep(result, merged, options.index, base.map((entry, i) => {
      const old = options.base?.find((other) => other.text === entry.text && other.hash === entry.hash);
      entry.plain = old?.plain ?? entry.text === printEvent(merged[i], options);
      return entry.plain ? null : { ...entry, names: namesIn(entry.text, options.index) };
    }));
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
        ...freePlace(placed, event.actions.length),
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

/**
 * Room for a new event: to the right of the others, or somewhere else once the canvas ends
 * there. Events that start together run from the middle of the canvas outwards, so a new one
 * goes farther out than all others if it can.
 * @param {object[]} events - The events that are there
 * @param {number} [blocks] - How many the new one has
 */
export function freePlace(events, blocks = 0) {
  const at = (x, y) => ({ x: String(Math.round(x)), y: String(Math.round(y)), width: String(WIDTH) });
  const taken = events.map((event) => ({ x: Number(event?.x), y: Number(event?.y), width: Number(event?.width) || WIDTH, height: heightOf(actionsOf(event).length) }))
    .filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y));
  if (!taken.length) return at(4900, 4900);
  const right = Math.max(...taken.map((event) => event.x + event.width)) + COLUMN - WIDTH;
  const top = Math.min(...taken.map((event) => event.y));
  if (right + WIDTH <= CANVAS) return at(right, top);

  const height = heightOf(blocks);
  const farOut = ({ x, y }) => Math.hypot(x - 5000, y - 5000);
  const farthest = Math.max(...taken.map(farOut));
  let best = null;
  // In the same columns and rows as the first event, which is at 4900,4900
  for (let x = 4900 % COLUMN; x + WIDTH <= CANVAS; x += COLUMN) {
    for (let y = 0; y + heightOf(0) <= CANVAS; y += 100) {
      if (taken.some((event) => x < event.x + event.width && event.x < x + WIDTH && y < event.y + event.height && event.y < y + height)) continue;
      const place = { x, y, far: farOut({ x, y }) };
      place.isOutside = place.far > farthest;
      if (!best || (place.isOutside ? !best.isOutside || place.far < best.far : !best.isOutside && place.far > best.far)) best = place;
    }
  }
  return best ? at(best.x, best.y) : at(CANVAS - WIDTH, top);
}
