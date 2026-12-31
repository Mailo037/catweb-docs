/**
 * What this browser remembers: the open site, saved with every change, and the sites it
 * made room for. Nothing here is ever deleted to make room; a site that doesn't fit is
 * refused, and the app asks what to do.
 */

import { storage } from '../ui/dom.js';
import { documentName } from './document.js';

const INDEX = 'catweb-runner:sites';
const ENTRY = 'catweb-runner:site:';
const DRAFT = 'catweb-runner:draft:';
const LAST = 'catweb-runner:last-document';
/** Comments and unfinished code of a site, see studio/code_storage.js */
export const CODE = 'catweb-runner:code:';

let counter = 0;
export const newSiteId = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/* ============================================================
 * YOUR SITES
 * ============================================================ */

function readIndex() {
  try {
    const list = JSON.parse(storage.get(INDEX) ?? '[]');
    return Array.isArray(list) ? list.filter((entry) => entry?.id) : [];
  } catch {
    return [];
  }
}

const saveIndex = (list) => storage.set(INDEX, JSON.stringify(list));

/** The kept sites, the newest first. */
export const listSites = () => readIndex().filter((entry) => readSite(entry.id) !== null);

export const readSite = (id) => storage.get(ENTRY + id);

/** When a site was kept, or null. Windows know by this which version of it they have. */
export const keptAt = (id) => (readSite(id) === null ? null : readIndex().find((entry) => entry.id === id)?.time ?? null);

/** JSON that was being written when the site was left, see `JsonEditor.draft`. */
export function readDraft(id) {
  try {
    return JSON.parse(storage.get(DRAFT + id) ?? 'null');
  } catch {
    return null;
  }
}

/** Are these the same draft, or both none? What was written counts, not what is known about it. */
const isSameDraft = (a, b) => (a?.text ?? null) === (b?.text ?? null);

/** Is this just what is kept for the site? */
const isKept = ({ id, json, draft }) => readSite(id) === json && isSameDraft(readDraft(id), draft);

/** Has somebody written something for this site that is not in the document? */
const hasTexts = (id) => readDraft(id) !== null || /"text":/.test(storage.get(CODE + id) ?? '');

const put = (key, text) => (text === null ? (storage.remove(key), true) : storage.set(key, text));

/**
 * Keeps a site. One with the same ID is replaced, and so is one that is just the same.
 * @returns {boolean} False when the browser has no room; everything else is as before then
 */
export function keepSite({ id = newSiteId(), name, json, draft = null, time = Date.now() }) {
  const before = [readSite(id), storage.get(DRAFT + id)];
  const list = listSites();
  const twin = list.find((entry) => entry.id !== id && readSite(entry.id) === json && !hasTexts(entry.id));
  if (!put(DRAFT + id, draft && JSON.stringify(draft)) || !put(ENTRY + id, json)
    || !saveIndex([{ id, name, time, size: json.length }, ...list.filter((entry) => entry.id !== id && entry !== twin)])) {
    put(ENTRY + id, before[0]);
    put(DRAFT + id, before[1]);
    return false;
  }
  if (twin) storage.remove(ENTRY + twin.id);
  return true;
}

/**
 * Has another window kept something else in the place of this site?
 * @param {number|null} [known] - When the version was kept that this one comes from
 */
export function isTaken({ id, json, draft, known }) {
  const time = keptAt(id);
  return time !== null && known !== undefined && time !== known && !isKept({ id, json, draft });
}

export function removeSite(id) {
  storage.remove(ENTRY + id);
  storage.remove(DRAFT + id);
  saveIndex(readIndex().filter((entry) => entry.id !== id));
}

/* ============================================================
 * THE OPEN SITE
 * ============================================================ */

/**
 * The document for the next visit. All windows share this one place, so it is checked before
 * it is overwritten: what somebody edited in another window moves to "Your sites".
 */
export class LastDocument {
  constructor() {
    /** What was there when this window last looked */
    this.seen = null;
    /** What this window last read or wrote */
    this._own = null;
  }

  /** @returns {{ id?: string, json?: string, sampleKey?: string, edited?: boolean, edit?: boolean, draft?: object, known?: number|null, code?: string }|null} */
  read() {
    this.seen = storage.get(LAST);
    this._own = this.seen;
    return this.seen === null ? null : JSON.parse(this.seen);
  }

  /** The edited site another window left here, if there is one. */
  other() {
    const there = storage.get(LAST);
    if (there === null || there === this.seen) return null;
    try {
      const entry = JSON.parse(there);
      // Before `edited` was saved, every document with a text of its own could have been edited
      return typeof entry?.json === 'string' && (entry.edited !== false || entry.draft) ? entry : null;
    } catch {
      return null;
    }
  }

  /** What the next visit would open: from another window or from this one. */
  newest() {
    try {
      return this.other() ?? JSON.parse(this.seen);
    } catch {
      return null;
    }
  }

  /** @returns {boolean} False when there is no room */
  write(entry) {
    const text = JSON.stringify(entry);
    if (!storage.set(LAST, text)) return false;
    this.seen = text;
    this._own = text;
    return true;
  }

  /** Is what "Your sites" has for this ID the version of this window? Another one that needed the place here moved it there. */
  isMoved(id) {
    try {
      const own = JSON.parse(this._own);
      return own?.id === id && isKept(own);
    } catch {
      return false;
    }
  }

  /** Keeps the site another window left here. False when there is no room for it. */
  rescue() {
    const other = this.other();
    if (!other) return true;
    const { id, json, draft, known } = other;
    let { name } = other;
    try {
      name ??= documentName(JSON.parse(json));
    } catch {
      // It can't be opened either
      return true;
    }
    if (!keepSite({ id: isTaken({ id, json, draft, known }) ? newSiteId() : id, name, json, draft })) return false;
    this.seen = storage.get(LAST);
    return true;
  }

  /** Makes room by giving up the copy for the next visit, while `work` needs it. */
  without(work) {
    const text = storage.get(LAST);
    storage.remove(LAST);
    const done = work();
    if (!done && text !== null) storage.set(LAST, text);
    return done;
  }
}
