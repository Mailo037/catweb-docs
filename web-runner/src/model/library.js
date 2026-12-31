/**
 * What this browser remembers: the open site, saved with every change, and the sites it
 * made room for. Nothing here is ever deleted to make room; a site that doesn't fit is
 * refused, and the app asks what to do.
 */

import { storage } from '../ui/dom.js';
import { documentName } from './document.js';

const INDEX = 'catweb-runner:sites';
const ENTRY = 'catweb-runner:site:';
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

/** Somebody has written something for this site that is not in its blocks. */
const hasTexts = (id) => /"text":/.test(storage.get(CODE + id) ?? '');

/**
 * Keeps a site. One with the same ID is replaced, and so is one that is just the same.
 * @returns {boolean} False when the browser has no room; everything else is as before then
 */
export function keepSite({ id = newSiteId(), name, json, time = Date.now() }) {
  const before = readSite(id);
  const list = listSites();
  const twin = list.find((entry) => entry.id !== id && readSite(entry.id) === json && !hasTexts(entry.id));
  if (!storage.set(ENTRY + id, json)) return false;
  if (!saveIndex([{ id, name, time, size: json.length }, ...list.filter((entry) => entry.id !== id && entry !== twin)])) {
    if (before === null) storage.remove(ENTRY + id);
    else storage.set(ENTRY + id, before);
    return false;
  }
  if (twin) storage.remove(ENTRY + twin.id);
  return true;
}

export function removeSite(id) {
  storage.remove(ENTRY + id);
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
    /** What this window last read or wrote */
    this.seen = null;
  }

  /** @returns {{ id?: string, json?: string, sampleKey?: string, edited?: boolean, edit?: boolean, draft?: object }|null} */
  read() {
    this.seen = storage.get(LAST);
    return this.seen === null ? null : JSON.parse(this.seen);
  }

  /** The edited site another window left here, if there is one. */
  other() {
    const there = storage.get(LAST);
    if (there === null || there === this.seen) return null;
    try {
      const entry = JSON.parse(there);
      // Before `edited` was saved, every document with a text of its own could have been edited
      return typeof entry?.json === 'string' && entry.edited !== false ? entry : null;
    } catch {
      return null;
    }
  }

  /** @returns {boolean} False when there is no room */
  write(entry) {
    const text = JSON.stringify(entry);
    if (!storage.set(LAST, text)) return false;
    this.seen = text;
    return true;
  }

  /** Keeps the site another window left here. False when there is no room for it. */
  rescue() {
    const other = this.other();
    if (!other) return true;
    let name = other.name;
    try {
      name ??= documentName(JSON.parse(other.json));
    } catch {
      // It can't be opened either
      return true;
    }
    return keepSite({ id: other.id, name, json: other.json });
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
