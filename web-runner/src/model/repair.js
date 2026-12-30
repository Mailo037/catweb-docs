/**
 * Finding and fixing what the validator reports.
 */

import { normalizeCatWeb } from '../parser.js';
import { isSite, newId, rootsOf } from './document.js';

/**
 * What a path like "$.webcontent[0].content[2].actions[1].text[3].value" points at.
 * @returns {{ node: object|null, event: object|null, action: object|null }}
 */
export function nodeAtPath(doc, path) {
  const found = { node: null, event: null, action: null };
  let at = doc;
  let list = Array.isArray(doc) ? 'children' : '';
  for (const [, name, index] of String(path ?? '').matchAll(/\.(\w+)|\[(\d+)\]/g)) {
    if (!at || typeof at !== 'object') break;
    if (name !== undefined) {
      list = name;
      at = at[name];
      continue;
    }
    at = at[Number(index)];
    if (!at || typeof at !== 'object') break;
    if (list === 'webcontent' || list === 'children') found.node = at;
    else if (list === 'content') found.event = at;
    else if (list === 'actions') found.action = at;
  }
  if (doc?.class && !found.node) found.node = doc;
  return found;
}

const FIXABLE = new Set([
  'RAW_NUMBER_SCALAR', 'RAW_BOOLEAN_SCALAR', 'FORBIDDEN_PROPERTY', 'INVALID_HEX_COLOR', 'DUPLICATE_GLOBALID', 'MISSING_GLOBALID', 'INVALID_ENUM_VALUE', 'INVALID_TRANSPARENCY', 'MISSING_ROOT_KEY', 'INVALID_GLOBALID'
]);

export const canFix = (problem) => FIXABLE.has(problem?.code);

/** Repairs what has only one sensible repair. IDs that are used twice keep their first owner. */
export function repair(doc) {
  const fixed = normalizeCatWeb(doc).normalized;
  const seen = new Set();
  const used = new Set();
  const everyId = (item) => {
    if (!item || typeof item !== 'object') return;
    if (item.globalid) used.add(String(item.globalid));
    for (const list of [item.children, item.content, item.actions]) if (Array.isArray(list)) list.forEach(everyId);
  };
  const visit = (item) => {
    if (!item || typeof item !== 'object') return;
    const id = item.globalid === undefined || item.globalid === null ? '' : String(item.globalid);
    if (!id || seen.has(id)) item.globalid = newId(used);
    seen.add(String(item.globalid));
    for (const key of Object.keys(item)) {
      if (!key.endsWith('_transparency')) continue;
      const n = Number(item[key]);
      if (Number.isFinite(n) && (n < 0 || n > 1)) item[key] = String(n > 1 && n <= 100 ? n / 100 : Math.max(0, Math.min(1, n)));
    }
    for (const list of [item.children, item.content, item.actions]) if (Array.isArray(list)) list.forEach(visit);
  };
  rootsOf(fixed).forEach(everyId);
  rootsOf(fixed).forEach(visit);
  if (isSite(fixed)) {
    fixed.title ??= 'Untitled';
    fixed.background ??= '#ffffff';
    fixed.favicon ??= '';
    fixed.webcontent ??= [];
  }
  return fixed;
}
