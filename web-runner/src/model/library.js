/**
 * The sites this browser remembers. The open one is saved with every change; it moves into
 * the library when another one takes its place.
 */

import { storage } from '../ui/dom.js';

const INDEX = 'catweb-runner:sites';
const ENTRY = 'catweb-runner:site:';
const LIMIT = 24;

export function listSites() {
  try {
    const list = JSON.parse(storage.get(INDEX) ?? '[]');
    return Array.isArray(list) ? list.filter((entry) => entry?.id) : [];
  } catch {
    return [];
  }
}

const saveIndex = (list) => storage.set(INDEX, JSON.stringify(list));

/** Keeps a document. The oldest ones make room when the browser is full. */
export function keepSite({ name, json, id = Date.now().toString(36) }) {
  const same = listSites().find((entry) => storage.get(ENTRY + entry.id) === json);
  if (same) id = same.id;
  let list = [{ id, name, time: Date.now(), size: json.length }, ...listSites().filter((entry) => entry.id !== id)];
  for (const old of list.slice(LIMIT)) storage.remove(ENTRY + old.id);
  list = list.slice(0, LIMIT);
  while (!storage.set(ENTRY + id, json)) {
    const oldest = list.length > 1 ? list.pop() : null;
    if (!oldest) return false;
    storage.remove(ENTRY + oldest.id);
  }
  saveIndex(list);
  return true;
}

export function readSite(id) {
  return storage.get(ENTRY + id);
}

export function removeSite(id) {
  storage.remove(ENTRY + id);
  saveIndex(listSites().filter((entry) => entry.id !== id));
}
