/**
 * What somebody wrote, as text.
 *
 * Blocks can't hold comments between events, empty lines or `a + b * 2` instead of five
 * blocks. So the text of an event is kept beside them, together with the blocks it was
 * written for, and so is a text that can't be turned into blocks yet.
 */

import { keyOf } from '../model/document.js';
import { ElementNames } from './code_names.js';
import { tokenize } from './code_parser.js';
import { actionKey, actionsOf, eventKey } from './code_printer.js';

/** Between the ID of a script and the ID of an event. No ID can have it inside. */
const MARK = '\t';

/** The text of an event and the blocks it stands for. `head` is its first line alone. */
export const sourceOf = (text, event) => ({ text, id: idOf(event), hash: hashOf(event), head: headOf(event), ids: actionsOf(event).map(markOf) });

export const idOf = (block) => String(block?.globalid ?? '');
/** What tells an action from others: its ID, or what it does when it has none. */
const markOf = (action) => idOf(action) || MARK + hash(actionKey(action));
const headOf = (event) => hash(eventKey(event));

/** Equal for two events that do the same. */
export const hashOf = (event) => hash([eventKey(event), ...actionsOf(event).map(actionKey)].join('\n'));

/**
 * Finds the texts of events where the ID of the event doesn't tell: the most alike ones belong
 * together. Actions with the same ID say more than the first line, and that says more than
 * actions that only do the same.
 * @param {object[]} sources - See sourceOf()
 * @param {object[]} events
 * @returns {Map<object, object>} Source -> event
 */
export function mostAlike(sources, events) {
  const pairs = [];
  for (const event of events) {
    const [head, marks] = [headOf(event), actionsOf(event).map(markOf)];
    for (const source of sources) {
      const shared = marks.filter((mark) => source.ids.includes(mark));
      const sameIds = shared.some((mark) => !mark.startsWith(MARK));
      const alike = shared.length / Math.max(1, marks.length, source.ids.length);
      const sameHead = source.head === head;
      if (sameIds || (source.id === idOf(event) && (sameHead || alike >= 0.5))) pairs.push({ source, event, score: alike + (sameHead ? 1 : 0) + (sameIds ? 2 : 0) });
    }
  }
  const found = new Map();
  const taken = new Set();
  for (const { source, event } of pairs.sort((a, b) => b.score - a.score)) {
    if (found.has(source) || taken.has(event)) continue;
    found.set(source, event);
    taken.add(event);
  }
  return found;
}

function hash(text) {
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

/**
 * The pieces of a text, one for each event, with the comments above it and behind it. One
 * empty line between two events goes without saying, more of them belong to the second one.
 * @param {string} text
 * @param {Array<{from: number, to: number}>} parts - From compileCode()
 * @returns {Array<{from: number, to: number, text: string}>}
 */
export function cutEvents(text, parts) {
  let last = 0;
  return parts.map((part, i) => {
    const from = i ? last + /^(?:[ \t]*\r?\n){0,2}/.exec(text.slice(last))[0].length : 0;
    last = i === parts.length - 1 ? text.trimEnd().length : part.to + noteBehind(text, part.to).length;
    return { from, to: last, text: text.slice(from, last) };
  });
}

/** The comment behind the last word of a line, "" if something else follows. */
export function noteBehind(text, pos) {
  const end = text.indexOf('\n', pos);
  const rest = text.slice(pos, end < 0 ? undefined : end).trimEnd();
  return /^\s*(#.*)?$/.test(rest) ? rest : '';
}

/**
 * An event and the comments beside it. Together the parts are the whole text again.
 * @param {string} text - One of the pieces of cutEvents()
 * @returns {{ above: string, own: string, event: string, below: string }} `own` is the comment
 *   right above the event. The event is empty when there is nothing but comments
 */
export function splitNotes(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+/g) ?? [''];
  const isNote = (line) => /^\s*(#|$)/.test(line);
  const indent = (line) => line.length - line.trimStart().length;
  const part = (from, to) => lines.slice(from, to).join('');
  let from = lines.findIndex((line) => !isNote(line));
  if (from < 0) return { above: text, own: '', event: '', below: '' };
  // Comments on the way out of the event are further left than its lines
  const first = lines.slice(from + 1).find((line) => line.trim()) ?? '';
  const inner = indent(first) || 1;
  let to = lines.length;
  while (to > from + 1 && isNote(lines[to - 1]) && !(lines[to - 1].trim() && indent(lines[to - 1]) >= inner)) to--;
  const start = from;
  while (from && lines[from - 1].trim()) from--;
  return { above: part(0, from), own: part(from, start), event: part(start, to), below: part(to) };
}

/** Another event between the same comments. */
export const joinNotes = ({ above, own, below }, event) => [above + own + event.trimEnd(), below.trimEnd()].filter(Boolean).join('\n');

const tidy = (note) => note.replace(/^(?:\s*\n)+/, '').trimEnd();

/**
 * The comments that stay when the event goes. The one right above it goes along. Others are
 * apart from it, such as the title of a script or code that is switched off.
 * @param {string} text - One of the pieces of cutEvents()
 * @returns {{ above: string, below: string }}
 */
export function notesApart(text) {
  const { above, below } = splitNotes(text);
  return { above: tidy(above), below: tidy(below) };
}

/* ============================================================
 * NAMES OF ELEMENTS
 * ============================================================ */

/** Every page.name and page["name"] in a text. `key` tells the two apart. */
function references(text) {
  const { tokens } = tokenize(text);
  const found = [];
  tokens.forEach((page, i) => {
    if (page.type !== 'name' || page.value !== 'page' || tokens[i - 1]?.value === '.') return;
    const [mark, name, close] = tokens.slice(i + 1, i + 4);
    if (mark?.value === '.' && name?.type === 'name') found.push({ key: `.${name.value}`, name: name.value, from: page.from, to: name.to });
    if (mark?.value === '[' && name?.type === 'string' && close?.value === ']') found.push({ key: `"${name.value}"`, name: name.value, from: page.from, to: close.to });
  });
  return found;
}

/** The ID a reference stands for, or null. */
function resolve(key, name, index) {
  if (key[0] === '"') return new ElementNames(index).find(name);
  const node = index.byAlias.get(name)?.[0];
  return node ? idOf(node) : null;
}

/**
 * What the names in a text stand for, as [key, ID]. The ID is null for page["…"] when there is
 * no such element: then the name may be the ID of one that comes back.
 */
export function namesIn(text, index) {
  const names = new Map();
  for (const { key, name } of references(text)) {
    const id = resolve(key, name, index);
    if (id || (id === null && key[0] === '"')) names.set(key, id);
  }
  return [...names];
}

/** The same for all names that stand for something else than before. */
export function movedNames(before, after) {
  const names = [];
  for (const alias of before.byAlias.keys()) {
    for (const key of [`.${alias}`, `"${alias}"`]) {
      const id = resolve(key, alias, before);
      if (id && resolve(key, alias, after) !== id) names.push([key, id]);
    }
  }
  for (const id of after.byId.keys()) if (!before.byId.has(id)) names.push([`"${id}"`, null]);
  return names;
}

/**
 * Writes the names the elements have now. They may have been renamed, or deleted: then only the
 * ID is left. Everything else in the text stays, also mistakes.
 */
export function followNames(text, names, index) {
  const stoodFor = new Map([...names].filter(([key]) => text.includes(key) || (key[0] === '"' && text.includes(`'${key.slice(1, -1)}'`))));
  if (!stoodFor.size) return text;
  const elements = new ElementNames(index);
  let out = '';
  let at = 0;
  for (const { key, name, from, to } of references(text)) {
    if (!stoodFor.has(key)) continue;
    const id = stoodFor.get(key);
    if (id === null ? !index.byId.has(name) : resolve(key, name, index) === id) continue;
    out += text.slice(at, from) + elements.toCode(id ?? name);
    at = to;
  }
  return out + text.slice(at);
}

/* ============================================================
 * WHAT IS KEPT
 * ============================================================ */

/**
 * Keeps the texts of events and unfinished scripts of the open site. They are found by the IDs
 * of the script and the event. An event that was copied has other ones, so it gets the text of
 * an equal one of this site. A site that comes back from a file has another ID but the same ones
 * inside, so it finds its texts too.
 */
export class SourceCache {
  /**
   * Every site has an entry of its own.
   * @param {object} [storage]
   * @param {(site: string) => string|null} [storage.load]
   * @param {(site: string, saved: string|null) => boolean} [storage.save] - False when there is no room
   * @param {(site: string) => string[]} [storage.others] - The entries of all other sites, the newest first
   * @param {() => void} [storage.split] - Another window has written the texts of this site. This
   *   window has to go on under another ID, see moveTo(), or its texts are not saved
   */
  constructor(storage = {}) {
    this.storage = storage;
    this.site = '';
  }

  /** ID of the open site. Its texts are read when it is set, because other windows write too. */
  get site() {
    return this._site;
  }

  set site(site) {
    this._site = site;
    this.sources = new Map();
    /** Events that look the way they are printed: they have no use for the text of an equal one */
    this.plain = new Set();
    this.drafts = new Map();
    /** See beginAlone() */
    this.alone = false;
    /** Changes with every text. The saved site has it too, so that other windows see the change. */
    this.stamp = undefined;
    /** Are there new texts since the last save()? */
    this.hasNews = false;
    this._changed = false;
    this._others = null;
    /** What this window last read or wrote */
    this._seen = this._load();
    try {
      const saved = JSON.parse(this._seen) ?? {};
      // The text of a deleted event is only needed as long as "Undo" can bring the event back
      this.sources = new Map((saved.sources ?? []).filter(([, source]) => !source.gone));
      this.plain = new Set(saved.plain ?? []);
      this.drafts = new Map(saved.drafts ?? []);
      this.alone = Boolean(saved.alone);
      this.stamp = saved.stamp;
    } catch {
      // Not what this class has written: start with nothing
    }
  }

  /** @private */
  _load() {
    return this.storage.load?.(this._site) ?? null;
  }

  /** Writes everything down, if there is anything new. False when that isn't possible. */
  save() {
    if (!this._changed) return true;
    const there = this._load();
    if (there !== null && there !== this._seen) {
      this.storage.split?.();
      return !this._changed;
    }
    const isEmpty = !this.sources.size && !this.plain.size && !this.drafts.size && !this.alone;
    const text = isEmpty ? null : JSON.stringify({
      time: Date.now(), stamp: this.stamp, alone: this.alone || undefined, sources: [...this.sources], plain: [...this.plain], drafts: [...this.drafts]
    });
    if (this.storage.save?.(this._site, text) === false) return false;
    this._seen = text;
    this._changed = false;
    this.hasNews = false;
    return true;
  }

  /** The site is new although others have the same IDs, so nothing that was written for them belongs here. */
  beginAlone() {
    this.alone = true;
    this._changed = true;
  }

  /** The open site goes on under another ID and takes its texts along. What is there under the old one stays. */
  moveTo(site) {
    this._site = site;
    this._seen = this._load();
    this._changed = true;
    this.save();
  }

  /** @private */
  _news() {
    this._changed = true;
    this.hasNews = true;
    this.stamp = Math.random().toString(36).slice(2);
  }

  /** Where the texts of these events are kept. Without an ID of its own, an event is found by what it does. */
  keysOf(script, events, index) {
    const ids = events.map(idOf);
    const own = placeOf(script, index) + MARK;
    const seen = new Map();
    return events.map((event, i) => {
      if (ids[i] && ids.indexOf(ids[i]) === ids.lastIndexOf(ids[i])) return own + ids[i];
      const does = hashOf(event);
      seen.set(does, (seen.get(does) ?? 0) + 1);
      return `${own}${MARK}${does}${MARK}${seen.get(does)}`;
    });
  }

  /**
   * What was written for the events of a script.
   * @returns {{ texts: Array<{text: string, hash: string, ids: string[], names: Array}|null>, above: string, below: string }}
   *   `above` and `below` are comments that belonged to events somebody has deleted in the blocks
   */
  textsOf(script, events, index) {
    const keys = this.keysOf(script, events, index);
    const own = placeOf(script, index) + MARK;
    const left = this._textsIn(script, index).filter(([key, source]) => !source.gone && !keys.includes(key));
    // Events without an ID that have changed in the blocks
    const isLoose = (key) => key.includes(MARK + MARK);
    const changed = events.filter((_, i) => isLoose(keys[i]) && !this.sources.has(keys[i]) && !this.plain.has(keys[i]));
    const found = mostAlike(left.filter(([key]) => isLoose(key)).map(([, source]) => source), changed);
    const textOf = new Map([...found].map(([source, event]) => [event, source]));
    const texts = events.map((event, i) => textOf.get(event) ?? this._find(keys[i], event, own));
    const notes = left.map(([, source]) => source).filter((source) => !texts.includes(source)).map((source) => notesApart(source.text));
    const all = (side) => notes.map((note) => note[side]).filter(Boolean).join('\n\n');
    return { texts, above: all('above'), below: all('below') };
  }

  /** @private The kept texts of one script, as [key, source]. */
  _textsIn(script, index) {
    const own = placeOf(script, index) + MARK;
    return [...this.sources].filter(([key]) => key.startsWith(own));
  }

  /** @private `place` is what the keys of the same script begin with. */
  _find(key, event, place) {
    const does = hashOf(event);
    const own = this.sources.get(key);
    // Something else can have got these IDs since then
    if (own) return own.hash === does || !actionsOf(event).length || !own.ids.length || actionsOf(event).some((action) => own.ids.includes(markOf(action))) ? own : null;
    if (this.plain.has(key)) return null;
    const equal = [...this.sources].filter(([, source]) => source.hash === does);
    if (!equal.length) return this._findElsewhere(key, event, does);
    const here = equal.filter(([other]) => other.startsWith(place)).map(([, source]) => source);
    const isThere = (source) => !source.gone;
    if (!here.length) return (equal.find(([, source]) => isThere(source)) ?? equal[0])[1];
    // A copy in the same script. The title of the script and what else is apart stays with the first one
    const source = here.find(isThere) ?? here[0];
    const { own: note, event: code } = splitNotes(source.text);
    return { ...source, text: (note + code).trimEnd() };
  }

  /** @private Only where every ID is the same. Small events that do the same are in many sites. */
  _findElsewhere(key, event, does) {
    if (this.alone || !idOf(event)) return null;
    this._others ??= (this.storage.others?.(this._site) ?? []).flatMap((saved) => {
      try {
        return JSON.parse(saved).sources ?? [];
      } catch {
        return [];
      }
    });
    const ids = String(actionsOf(event).map(markOf));
    return this._others.find(([place, source]) => place === key && source.hash === does && String(source.ids) === ids)?.[1] ?? null;
  }

  /**
   * The code has become the blocks of a script.
   * @param {Array<object|null>} sources - One for every event, null when it looks the way it would be printed
   */
  keep(script, events, index, sources) {
    const keys = this.keysOf(script, events, index);
    keys.forEach((key, i) => {
      const source = sources[i];
      const old = this.sources.get(key);
      if (source) {
        if (old && !old.gone && old.text === source.text && old.hash === source.hash && String(old.ids) === String(source.ids)) return;
        this.plain.delete(key);
        this.sources.set(key, source);
        this._news();
      } else {
        if (this.sources.delete(key)) this._news();
        if (!this.plain.has(key)) this._changed = true;
        this.plain.add(key);
      }
    });
    // What is no longer in the code
    for (const [key, source] of this._textsIn(script, index)) {
      if (keys.includes(key) || source.gone) continue;
      if (key.includes(MARK + MARK)) this.sources.delete(key);
      else this.sources.set(key, { ...source, gone: true });
      this._news();
    }
    const own = placeOf(script, index) + MARK;
    for (const key of this.plain) if (key.startsWith(own) && !keys.includes(key)) this.plain.delete(key);
  }

  /**
   * The text of a script that isn't in its blocks yet, or null.
   * @returns {{text: string, base: object[], names: Array, count: number}|null}
   *   `base` are the events it was written from, `count` is the number of mistakes
   */
  draft(script, index) {
    return this.drafts.get(placeOf(script, index)) ?? null;
  }

  keepDraft(script, index, draft) {
    const key = placeOf(script, index);
    if (JSON.stringify(this.drafts.get(key)) === JSON.stringify(draft ?? undefined)) return;
    if (draft) this.drafts.set(key, draft);
    else this.drafts.delete(key);
    this._news();
  }
}

/** What stands for a script: its ID, or its number when it has none or shares it with another node. */
function placeOf(script, index) {
  const id = idOf(script);
  const holder = index?.byId.get(id);
  if (id && (!holder || keyOf(holder) === keyOf(script))) return id;
  return `${MARK}${index.scripts.findIndex((other) => keyOf(other) === keyOf(script))}`;
}
