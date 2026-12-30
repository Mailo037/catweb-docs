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

const MAX_SOURCES = 400;
const MAX_PLAIN = 2000;
const MAX_DRAFTS = 40;

/** The text of an event and the blocks it stands for. */
export const sourceOf = (text, event) => ({ text, id: idOf(event), hash: hashOf(event), ids: actionsOf(event).map(idOf) });

const idOf = (block) => String(block?.globalid ?? '');

/** Equal for two events that do the same. */
export function hashOf(event) {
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

const KINDS = ['sources', 'plain', 'drafts'];

/** The key of an entry of a Map or a Set. */
const placeOf = (entry) => (Array.isArray(entry) ? entry[0] : entry);

/**
 * Keeps the texts of events and unfinished scripts. A text is found by the IDs of its site,
 * script and event, or by what the event does: so it comes along with a copy.
 */
export class SourceCache {
  /** @param {{ load?: () => object, save?: (saved: object) => void }} [storage] */
  constructor(storage = {}) {
    this.storage = storage;
    /** ID of the open site. Copies of a site have the same IDs for everything else. */
    this.site = '';
    this.sources = new Map();
    /** Events that look the way they are printed: they have no use for the text of an equal one */
    this.plain = new Set();
    this.drafts = new Map();
    try {
      this._read(storage.load?.() ?? {});
    } catch {
      // Not what this class has written: start with nothing
    }
  }

  /** @private */
  _read(saved) {
    for (const [key, source] of saved.sources ?? []) this.sources.set(key, source);
    for (const key of saved.plain ?? []) this.plain.add(key);
    for (const [key, draft] of saved.drafts ?? []) this.drafts.set(key, draft);
  }

  /** Writes everything down, if there is anything new. */
  save() {
    if (!this._changed) return;
    this._changed = false;
    this._meetOthers();
    trim(this.sources, MAX_SOURCES);
    trim(this.plain, MAX_PLAIN);
    trim(this.drafts, MAX_DRAFTS);
    this.storage.save?.({ sources: [...this.sources], plain: [...this.plain], drafts: [...this.drafts] });
  }

  /** @private Other windows write here as well. What is about other sites is theirs. */
  _meetOthers() {
    const saved = new SourceCache({ load: this.storage.load });
    if (KINDS.every((kind) => !saved[kind].size)) return;
    const isOwn = (entry) => placeOf(entry).startsWith(`${this.site}/`);
    for (const kind of KINDS) {
      const all = [...[...saved[kind]].filter((entry) => !isOwn(entry)), ...[...this[kind]].filter(isOwn)];
      this[kind] = kind === 'plain' ? new Set(all) : new Map(all);
    }
  }

  /** The open site goes on under another ID and takes its texts along. */
  moveTo(site) {
    const from = `${this.site}/`;
    for (const kind of KINDS) {
      for (const entry of [...this[kind]]) {
        const place = placeOf(entry);
        if (!place.startsWith(from)) continue;
        const next = `${site}/${place.slice(from.length)}`;
        if (kind === 'plain') this.plain.add(next);
        else this[kind].set(next, entry[1]);
      }
    }
    this.site = site;
    this._changed = true;
    this.save();
  }

  /** Where the texts of these events are kept; null without an ID, or when it is there twice. */
  keysOf(script, events, index) {
    const id = ownId(script, index);
    const ids = events.map(idOf);
    return ids.map((event) => (id && event && ids.indexOf(event) === ids.lastIndexOf(event) ? `${this.site}/${id}/${event}` : null));
  }

  /** @returns {{text: string, hash: string, ids: string[], names: Array}|null} */
  find(key, event) {
    const hash = hashOf(event);
    const own = this.sources.get(key);
    if (own) {
      // Something else can have got these IDs since then
      const ids = actionsOf(event).map(idOf);
      return own.hash === hash || !ids.length || !own.ids.length || own.ids.some((id) => id && ids.includes(id)) ? own : null;
    }
    if (this.plain.has(key)) return null;
    return this.sources.get(`#${hash}`) ?? [...this.sources.values()].find((source) => source.hash === hash) ?? null;
  }

  /** `source` is null when the event looks the way it would be printed anyway. */
  keep(key, event, source) {
    const place = key ?? `#${hashOf(event)}`;
    if (!source) {
      if (this.sources.delete(place)) this._changed = true;
      if (key && !this.plain.has(key)) {
        this.plain.add(key);
        this._changed = true;
      }
      return;
    }
    const old = this.sources.get(place);
    if (old && old.text === source.text && old.hash === source.hash && String(old.ids) === String(source.ids)) return;
    this.plain.delete(key);
    this.sources.delete(place);
    this.sources.set(place, source);
    this._changed = true;
  }

  /**
   * The text of a script that isn't in its blocks yet, or null.
   * @returns {{text: string, base: object[], names: Array, count: number}|null}
   *   `base` are the events it was written from, `count` is the number of mistakes
   */
  draft(script, index) {
    return this.drafts.get(this._draftKey(script, index)) ?? null;
  }

  keepDraft(script, index, draft) {
    const key = this._draftKey(script, index);
    if (this.drafts.delete(key) || draft) this._changed = true;
    if (draft) this.drafts.set(key, draft);
  }

  /** @private */
  _draftKey(script, index) {
    return `${this.site}/${ownId(script, index) ?? `~${index.scripts.findIndex((other) => keyOf(other) === keyOf(script))}`}`;
  }
}

/** The ID of a script, null when it has none or when another node has the same one. */
function ownId(script, index) {
  const id = idOf(script);
  const holder = index?.byId.get(id);
  return id && (!holder || keyOf(holder) === keyOf(script)) ? id : null;
}

/** Drops the oldest entries of a Map or Set. */
function trim(entries, most) {
  for (const key of entries.keys()) {
    if (entries.size <= most) return;
    entries.delete(key);
  }
}
