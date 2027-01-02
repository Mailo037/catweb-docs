/**
 * Finding and fixing what the validator reports.
 */

import { normalizeCatWeb } from '../parser.js';
import { readSequence, toHexColor, wholeSequence } from '../script_values.js';
import { COLOR_KEYS, GLOBAL_ID_REGEX, HEX_COLOR_REGEX } from '../validator.js';
import { isSite, newId, rootsOf } from './document.js';
import { takesKey } from './element_schema.js';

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
  'RAW_NUMBER_SCALAR', 'RAW_BOOLEAN_SCALAR', 'FORBIDDEN_PROPERTY', 'INVALID_HEX_COLOR', 'DUPLICATE_GLOBALID', 'MISSING_GLOBALID', 'INVALID_ENUM_VALUE', 'INVALID_TRANSPARENCY', 'MISSING_ROOT_KEY', 'INVALID_GLOBALID', 'INVALID_GLOBALID_FORMAT',
  'UNKNOWN_PROPERTY', 'INVALID_SEQUENCE', 'MISSING_GRID_PADDING'
]);

/** People write these; CatWeb only knows hex colors. */
export const COLOR_NAMES = {
  black: '#000000', white: '#ffffff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', red: '#ff0000', green: '#008000', lime: '#00ff00', blue: '#0000ff',
  yellow: '#ffff00', orange: '#ffa500', pink: '#ffc0cb', purple: '#800080', violet: '#ee82ee', brown: '#a52a2a', cyan: '#00ffff', teal: '#008080', navy: '#000080', gold: '#ffd700'
};

const readColor = (value) => COLOR_NAMES[String(value).trim().toLowerCase()] ?? toHexColor(String(value));

export const canFix = (problem) => FIXABLE.has(problem?.code) && problem.fixable !== false;

/**
 * Repairs what has only one sensible repair. IDs that are used twice keep their first owner,
 * an element before a block. Scripts follow an element whose ID had to change, and a color
 * that is none makes way for the usual one.
 */
export function repair(doc) {
  const fixed = normalizeCatWeb(doc).normalized;
  const roots = rootsOf(fixed);
  const everything = [];
  const visit = (item) => {
    if (!item || typeof item !== 'object') return;
    everything.push(item);
    for (const list of [item.children, item.content, item.actions]) if (Array.isArray(list)) list.forEach(visit);
  };
  roots.forEach(visit);

  const used = new Set(everything.map((item) => String(item.globalid ?? '')));
  const seen = new Set();
  const renamed = new Map();
  // Scripts find elements by their IDs, but nothing refers to a block
  for (const item of [...everything.filter((one) => one.class), ...everything.filter((one) => !one.class)]) {
    const id = String(item.globalid ?? '');
    const isNew = !seen.has(id);
    if (!isNew || !GLOBAL_ID_REGEX.test(id)) {
      item.globalid = newId(used);
      if (isNew && id && item.class) renamed.set(id, item.globalid);
    }
    seen.add(id).add(item.globalid);
    if (item.class === 'UIGridLayout') item.padding ??= '0, 5';
    for (const key of Object.keys(item)) {
      if (item.class && !takesKey(item, key)) delete item[key];
      else if (key === 'gradient_color' || key === 'gradient_transparency') {
        const stops = readSequence(item[key]);
        if (stops) item[key] = JSON.stringify(wholeSequence(stops));
        else delete item[key];
      } else if (key.endsWith('_transparency')) {
        const n = Number(item[key]);
        if (Number.isFinite(n) && (n < 0 || n > 1)) item[key] = String(Math.max(0, Math.min(1, n)));
      } else if (COLOR_KEYS.has(key) && !HEX_COLOR_REGEX.test(item[key])) {
        const color = readColor(item[key]);
        if (color) item[key] = color;
        else delete item[key];
      }
    }
  }
  if (renamed.size) {
    for (const block of everything) {
      if (!Array.isArray(block.text)) continue;
      for (const slot of block.text) if (slot?.t === 'object' && renamed.has(String(slot.value))) slot.value = renamed.get(String(slot.value));
    }
  }
  if (isSite(fixed)) {
    fixed.title ??= 'Untitled';
    if (!HEX_COLOR_REGEX.test(fixed.background)) fixed.background = readColor(fixed.background) ?? '#ffffff';
    fixed.webcontent ??= [];
  }
  return fixed;
}
