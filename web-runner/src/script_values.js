/**
 * CatWeb Script Values
 *
 * Pure helpers of the scripting engine: templates, comparisons, tables, Luau `math`,
 * colours, dates and Roblox key names. Nothing in here touches the DOM.
 *
 * Zero external dependencies.
 */

/** Parameter objects of a block's `text`, in order. */
export function params(block) {
  return Array.isArray(block?.text) ? block.text.filter((t) => t && typeof t === 'object') : [];
}

export function stripBraces(s) {
  return s.startsWith('{') && s.endsWith('}') ? s.slice(1, -1) : s;
}

/**
 * Turns numeric text into a number, but only when the number prints the same again:
 * "007", "1.50" and very long IDs stay text, so they show up as they were written.
 */
export function toNumberIfNumeric(str) {
  if (typeof str !== 'string' || str === '') return str;
  const n = Number(str);
  return Number.isFinite(n) && String(n) === str ? n : str;
}

/** Number in a text, or NaN. Like the game, it takes "inf" and "-inf" for infinity. */
export function readNumber(value) {
  const infinite = typeof value === 'string' && /^\s*([+-]?)inf(?:inity)?\s*$/i.exec(value);
  if (infinite) return infinite[1] === '-' ? -Infinity : Infinity;
  return Number(value);
}

/** Number behind a value, or 0 when it isn't numeric. */
export function toNumber(value) {
  if (typeof value === 'number') return Number.isNaN(value) ? 0 : value;
  if (typeof value !== 'string' || value.trim() === '') return 0;
  const n = readNumber(value);
  return Number.isNaN(n) ? 0 : n;
}

/**
 * An element in a variable. In the game that isn't text: it prints as "<object>", equals only
 * itself, and still works after the element was deleted.
 */
export class ObjectRef {
  constructor(node) {
    this.node = node;
  }

  /** The globalid, for the Variables panel and copies as JSON. */
  toString() { return String(this.node.globalid ?? 'Page'); }

  toJSON() { return this.toString(); }
}

/** What "Play audio" gives: an object like an element, but not one that is on the page. */
export class SoundRef extends ObjectRef {
  constructor(handle) {
    super(null);
    this.handle = handle;
  }

  toString() { return this.handle; }
}

/** Is this a table (or array), and not an element? */
export const isTable = (v) => Boolean(v) && typeof v === 'object' && !(v instanceof ObjectRef);

/** A value with its content, for people: tables as JSON, elements as their globalid. */
export function describeValue(v) {
  if (v instanceof ObjectRef) return v.toString();
  if (!isTable(v)) return formatValue(v);
  try { return JSON.stringify(currentTable(v), (key, value) => currentTable(value)); } catch { return String(v); }
}

/** Formats a value the way CatWeb prints it in text. */
export function formatValue(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return 'nan';
    if (!Number.isFinite(v)) return v > 0 ? 'inf' : '-inf';
    if (Object.is(v, -0)) return '-0';
    return String(v).replace(/e([+-])(\d)$/, 'e$10$2'); // Luau writes 1e-07
  }
  if (typeof v === 'object') return v instanceof ObjectRef ? '<object>' : '<table>';
  return String(v);
}

/** AND / OR / NOR / XOR treat empty strings and zeroes ("0.0" as well) as false, but not the word "false". */
export function truthy(v) {
  if (v === undefined || v === null || v === false || v === '') return false;
  return typeof v === 'object' || v === true || !isNumeric(v) || Number(v) !== 0;
}

/* ============================================================
 * COMPARISONS
 * ============================================================ */

const isNumeric = (v) => (typeof v === 'number' ? !Number.isNaN(v) : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(readNumber(v)));

export function compare(a, b, op) {
  if (op === 'ne') return !compare(a, b, 'eq');
  if (op === 'eq') {
    if (a === undefined || b === undefined) return a === b; // nothing isn't the same as empty text
    if (a instanceof ObjectRef && b instanceof ObjectRef) return a.node === b.node && a.handle === b.handle;
    if (typeof a === 'object' || typeof b === 'object') return currentTable(a) === currentTable(b);
    return formatValue(a) === formatValue(b); // as text: 5 and "5.0" are different
  }
  // Greater and lower only know numbers, everything else counts as 0.
  const [x, y] = [toNumber(a), toNumber(b)];
  if (op === 'gt') return x > y;
  if (op === 'lt') return x < y;
  if (op === 'ge') return x >= y;
  if (op === 'le') return x <= y;
  return false;
}

/** Older exports write every comparison as id 18 with the operator in the text. */
export function legacyOperator(act) {
  if (String(act.id) !== '18') return null;
  const words = (act.text || []).filter((t) => typeof t === 'string').map((t) => t.trim().toLowerCase());
  for (const w of words) {
    if (w === 'is not equal to' || w === '!=' || w === '~=') return 'ne';
    if (w === 'is greater than' || w === '>') return 'gt';
    if (w === 'is lower than' || w === 'is less than' || w === '<') return 'lt';
    if (w.startsWith('is greater') && w.includes('equal') || w === '>=') return 'ge';
    if ((w.startsWith('is lower') || w.startsWith('is less')) && w.includes('equal') || w === '<=') return 'le';
  }
  return null;
}

/* ============================================================
 * TEMPLATES
 * ============================================================ */

/**
 * Splits a text with {variables} into parts: strings, and for every pair of braces a
 * nested list of parts, so `{0,{arr.{i}}}` resolves from the inside out.
 * @returns {Array<string|Array>}
 */
export function parseTemplate(text) {
  const root = [];
  const stack = [root];
  let buffer = '';
  const flush = () => {
    if (buffer) stack[stack.length - 1].push(buffer);
    buffer = '';
  };
  for (const ch of text.match(/\\[{}]|[^]/gu) ?? []) {
    if (ch === '{') {
      flush();
      const group = [];
      stack[stack.length - 1].push(group);
      stack.push(group);
    } else if (ch === '}' && stack.length > 1) {
      flush();
      stack.pop();
    } else {
      buffer += ch;
    }
  }
  flush();
  // Braces that were never closed are plain text.
  while (stack.length > 1) {
    const open = stack.pop();
    const parent = stack[stack.length - 1];
    parent.pop();
    parent.push('{', ...open);
  }
  return root;
}

const ESCAPES = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', "'": "'" };

/**
 * Escape sequences: \n, \t, \x41, \u{2605}. Only comparisons, "contains", Split, Join, Replace and
 * the first part of Concatenate read them. In other texts a line break is a real one in the JSON.
 */
export function unescapeText(text) {
  if (typeof text !== 'string' || !text.includes('\\')) return text;
  return text.replace(/\\(?:u\{([0-9a-f]{1,6})\}|x([0-7][0-9a-f])|([ntr\\"']))/gi, (match, unicode, hex, simple) => {
    if (simple) return ESCAPES[simple] ?? match;
    const code = parseInt(unicode ?? hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

/**
 * Splits a text at its {variables}: texts and { name }. The game goes over a text once and
 * takes the innermost braces, so `{0,{x}}` works but `{tbl.{key}}` doesn't. `\{` and `\}` are
 * plain braces, `\\{x}` is a backslash and a variable.
 * @param {string} text
 * @param {boolean} [escapes] - Read \n, \x41 and \u{2605} as well, see unescapeText
 * @returns {Array<string|{name: string}>}
 */
export function splitTemplate(text, escapes = false) {
  const parts = [];
  let plain = '';
  const pieces = escapes ? ESCAPED_PIECES : PIECES;
  for (const [piece, name] of text.matchAll(pieces)) {
    if (name === undefined) {
      if (piece === '\\{' || piece === '\\}') plain += piece[1];
      else plain += escapes ? unescapeText(piece) : piece;
      continue;
    }
    if (plain) parts.push(plain);
    plain = '';
    parts.push({ name });
  }
  if (plain) parts.push(plain);
  return parts;
}

/** A variable, something behind a backslash, or plain text. */
const PIECES = /\{([^{},]*[^{},\\])\}|\\[^]|[^{\\]+|[^]/g;
/** The same where the braces of \u{2605} aren't a variable. */
const ESCAPED_PIECES = new RegExp(`\\\\u\\{[0-9a-f]{1,6}\\}|\\\\x[0-7][0-9a-f]|${PIECES.source}`, 'gi');

/* ============================================================
 * TABLES
 * ============================================================ */

/**
 * CatWeb has one kind of table, here it is an array or an object. Another variable or table
 * may still hold the old one after a switch, so this remembers what took its place.
 */
const successors = new WeakMap();

/** The table itself, or what it was switched to. Other values are returned as they are. */
export function currentTable(value) {
  let table = value;
  while (table && typeof table === 'object' && successors.has(table)) table = successors.get(table);
  return table;
}

/** Switches a table between array and object. Returns the new one. */
export function replaceTable(table, next) {
  successors.set(table, next);
  return next;
}

/** A copy with copies of all tables inside; other values are returned as they are. */
export function copyTable(value, copies = new Map()) {
  const table = currentTable(value);
  if (!isTable(table)) return table;
  if (copies.has(table)) return copies.get(table);
  const copy = Array.isArray(table) ? [] : {};
  copies.set(table, copy);
  for (const key of Object.keys(table)) copy[key] = copyTable(table[key], copies);
  return copy;
}

/** Entry of a table or (1-based) array. */
export function getEntry(table, key) {
  if (Array.isArray(table)) return currentTable(table[Number(key) - 1]);
  if (table && typeof table === 'object' && Object.prototype.hasOwnProperty.call(table, key)) return currentTable(table[key]);
  return undefined;
}

/** Sets an entry and returns the table, which can be another one than before (see currentTable). */
export function setEntry(table, key, value) {
  if (Array.isArray(table)) {
    const index = Number(key);
    if (Number.isInteger(index) && index >= 1 && index <= table.length + 1) {
      table[index - 1] = value;
      trimArray(table);
      return table;
    }
    // Any other key: the entries from 1 on still count as the list.
    return setEntry(replaceTable(table, Object.fromEntries(tableEntries(table))), key, value);
  }
  if (key === '1' && Object.keys(table).length === 0) return replaceTable(table, [value]);
  table[key] = value;
  return table;
}

/** Empty places at the end don't count, those in the middle do. */
function trimArray(array) {
  while (array.length && array[array.length - 1] === undefined) array.pop();
}

/** Removes an entry. The others keep their number, so a list can get a hole. */
export function deleteEntry(table, key) {
  if (!Array.isArray(table)) {
    delete table[key];
    return;
  }
  const index = Number(key);
  if (!Number.isInteger(index) || index < 1 || index > table.length) return;
  table[index - 1] = undefined;
  trimArray(table);
}

/** Entries 1, 2, 3 … up to the first gap, which is what Luau's table functions work on. */
export function leadingEntries(table) {
  if (Array.isArray(table)) return table.map(currentTable);
  const entries = [];
  while (getEntry(table, entries.length + 1) !== undefined) entries.push(getEntry(table, entries.length + 1));
  return entries;
}

/** Number of those entries: what "Get length of" gives. */
export function listLength(table) {
  if (Array.isArray(table)) return table.length;
  let length = 0;
  while (table[length + 1] !== undefined) length++;
  return length;
}

/** Changes a table as a list. A table with number keys keeps the entries behind a gap. */
export function editArray(table, edit) {
  if (!Array.isArray(table) && Object.keys(table).length === 0) table = replaceTable(table, []);
  if (Array.isArray(table)) {
    edit(table);
    return;
  }
  const list = leadingEntries(table);
  const { length } = list;
  edit(list);
  list.forEach((value, i) => { table[i + 1] = value; });
  for (let i = list.length; i < length; i++) delete table[i + 1];
}

/** [key, value] pairs, in order; holes in an array are skipped. */
export function tableEntries(table) {
  const entries = Array.isArray(table) ? table.map((v, i) => [i + 1, v]) : Object.entries(isTable(table) ? table : {});
  return entries.filter(([, v]) => v !== undefined).map(([k, v]) => [k, currentTable(v)]);
}

/**
 * Iterate through: what the next round gets. The game reads the table again from its variable before
 * every round, so it can have changed or be another one by then.
 *
 * In a list it goes on with the next number. With keys it takes one it didn't have yet, and begins
 * anew in another table that doesn't have the last key.
 */
export class TableWalk {
  table = null;
  key = undefined;
  seen = new Set();
  /** The keys that are still to come, as they were when they were last looked up. */
  keys = [];
  at = 0;

  /** @returns {[string|number, any]|null} */
  next(table) {
    let entry;
    if (Array.isArray(table)) {
      let at = Number.isInteger(Number(this.key)) ? Math.max(0, Number(this.key)) : 0;
      while (at < table.length && table[at] === undefined) at++;
      if (at < table.length) entry = [at + 1, currentTable(table[at])];
    } else {
      if (this.table !== table) {
        if (this.table && currentTable(this.table) !== table) {
          const keys = Object.keys(table);
          this.seen = new Set(keys.slice(0, keys.indexOf(String(this.key)) + 1));
        }
        this._lookUp(table);
      }
      entry = this._nextKey(table);
      if (!entry) {
        // Some can have been added since
        this._lookUp(table);
        entry = this._nextKey(table);
      }
    }
    if (!entry) return null;
    this.table = table;
    [this.key] = entry;
    this.seen.add(String(this.key));
    return entry;
  }

  /** @private */
  _lookUp(table) {
    this.keys = Object.keys(table).filter((key) => !this.seen.has(key));
    this.at = 0;
  }

  /** @private The next key that wasn't deleted since. */
  _nextKey(table) {
    while (this.at < this.keys.length) {
      const key = this.keys[this.at++];
      const value = getEntry(table, key);
      if (value !== undefined) return [key, value];
    }
    return null;
  }
}

/* ============================================================
 * MATH
 * ============================================================ */

const roundHalfAway = (x) => Math.sign(x) * Math.round(Math.abs(x));
const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

const MATH = {
  abs: Math.abs, acos: Math.acos, asin: Math.asin, atan: Math.atan, atan2: Math.atan2,
  ceil: Math.ceil, cos: Math.cos, cosh: Math.cosh, deg: (x) => x * 180 / Math.PI, exp: Math.exp,
  floor: Math.floor, log: (x, b) => (b ? Math.log(x) / Math.log(b) : Math.log(x)), log10: Math.log10,
  max: Math.max, min: Math.min, pow: Math.pow, rad: (x) => x * Math.PI / 180, sin: Math.sin,
  sinh: Math.sinh, sqrt: Math.sqrt, tan: Math.tan, tanh: Math.tanh, sign: Math.sign,
  round: roundHalfAway,
  clamp: (x, lo, hi) => Math.min(Math.max(x, lo), hi),
  fmod: (a, b) => a % b,
  modf: Math.trunc,
  ldexp: (m, e) => m * 2 ** e,
  frexp: (x) => (x === 0 || !Number.isFinite(x) ? x : x / 2 ** (Math.floor(Math.log2(Math.abs(x))) + 1)),
  lerp: (a, b, t) => a + (b - a) * t,
  map: (x, inMin, inMax, outMin, outMax) => outMin + (x - inMin) * (outMax - outMin) / (inMax - inMin),
  random: (a, b) => (a === undefined ? Math.random() : (b === undefined ? randomInt(1, a) : randomInt(a, b))),
  randomseed: () => 0
};

/** Functions the game has and the runner doesn't. */
export const UNKNOWN_MATH = new Set(['noise', 'isnan', 'isinf', 'isfinite']);

/** Is this a function of Luau's `math` library that the runner knows? */
export function hasMathFunction(name) {
  return name === 'pi' || name === 'huge' || Object.prototype.hasOwnProperty.call(MATH, name);
}

export function runMathFunction(name, args) {
  if (name === 'pi') return Math.PI;
  if (name === 'huge') return Infinity;
  return hasMathFunction(name) ? MATH[name](...args) : NaN;
}

export { roundHalfAway, randomInt };

/* ============================================================
 * COLOURS
 * ============================================================ */

/**
 * Colour the way Set property reads it: "r, g, b" or hex digits, where missing ones are 0
 * ("f80" is #f80000). Anything else becomes red.
 */
export function readScriptColor(text) {
  const rgb = parseTriple(text);
  if (rgb) return rgbToHex(rgb);
  const hex = text.replace(/^#/, '');
  return /^[0-9a-f]{0,6}$/i.test(hex) ? `#${hex.toLowerCase().padEnd(6, '0')}` : '#ff0000';
}

/** "#0af", "00aaff" → [0, 170, 255]; null when it isn't a hex colour. */
export function hexToRgb(hex) {
  let s = String(hex ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) s = [...s].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}/i.test(s)) return null;
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}

/** Three numbers separated by commas, or null. */
export function parseTriple(text) {
  const parts = String(text ?? '').split(',').map((x) => (x.trim() === '' ? NaN : Number(x)));
  return parts.length === 3 && parts.every(Number.isFinite) ? parts : null;
}

export function rgbToHex(rgb) {
  return '#' + rgb.map((x) => Math.max(0, Math.min(255, Math.round(Number(x) || 0))).toString(16).padStart(2, '0')).join('');
}

/** RGB (0-255) → HSV (each 0-1, like Color3:ToHSV). */
export function rgbToHsv([r, g, b]) {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h / 6, max === 0 ? 0 : d / max, max / 255].map(Math.fround); // the game keeps 32 bits
}

/** HSV (each 0-1) → RGB (0-255). */
export function hsvToRgb([h, s, v]) {
  const channel = (n) => {
    const k = (n + (((h % 1) + 1) % 1) * 6) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return [channel(5), channel(3), channel(1)];
}

/** Colour a script wrote as "#rrggbb", "rrggbb" or "r, g, b", as a CSS hex colour. */
export function toHexColor(text) {
  const rgb = hexToRgb(text) || parseTriple(text);
  return rgb ? rgbToHex(rgb) : null;
}

/* ============================================================
 * GRADIENTS
 * ============================================================ */

/** The game only takes stops in order, the first at 0 and the last at 1. */
export function wholeSequence(stops) {
  const list = stops.map(([at, value]) => [Number(Math.max(0, Math.min(1, at)).toFixed(3)), value]).sort((a, b) => a[0] - b[0]);
  if (list[0][0] > 0) list.unshift([0, list[0][1]]);
  if (list.at(-1)[0] < 1) list.push([1, list.at(-1)[1]]);
  return list;
}

/** The stops of a gradient as a document stores them, or null when it can't be read. */
export function readSequence(text) {
  try {
    const stops = JSON.parse(text);
    const reads = Array.isArray(stops) && stops.length && stops.every((stop) => Array.isArray(stop) && stop.length === 2 && Number.isFinite(stop[0]));
    return reads ? stops : null;
  } catch {
    return null;
  }
}

export function isWholeSequence(text) {
  const stops = readSequence(text);
  return Boolean(stops) && stops.length > 1 && stops[0][0] === 0 && stops.at(-1)[0] === 1 && stops.every((stop, i) => i === 0 || stop[0] >= stops[i - 1][0]);
}

/* ============================================================
 * DATES
 * ============================================================ */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LONG_FORMATS = {
  LTS: 'h:mm:ss A', LT: 'h:mm A', LLLL: 'dddd, MMMM D, YYYY h:mm A', LLL: 'MMMM D, YYYY h:mm A', LL: 'MMMM D, YYYY', L: 'MM/DD/YYYY',
  llll: 'ddd, MMM D, YYYY h:mm A', lll: 'MMM D, YYYY h:mm A', ll: 'MMM D, YYYY', l: 'M/D/YYYY'
};

/**
 * Formats a date with the tokens of Roblox's DateTime:FormatLocalTime (en-us).
 * @param {Date} date
 * @param {string} format
 */
export function formatDate(date, format) {
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const h12 = date.getHours() % 12 || 12;
  const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
  const zone = (sep) => {
    const minutes = -date.getTimezoneOffset();
    const abs = Math.abs(minutes);
    return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}${sep}${pad(abs % 60)}`;
  };
  const tokens = {
    YYYY: () => pad(date.getFullYear(), 4), YY: () => pad(date.getFullYear() % 100),
    MMMM: () => MONTHS[date.getMonth()], MMM: () => MONTHS[date.getMonth()].slice(0, 3), Mo: () => ordinal(date.getMonth() + 1),
    MM: () => pad(date.getMonth() + 1), M: () => date.getMonth() + 1,
    Do: () => ordinal(date.getDate()), DD: () => pad(date.getDate()), D: () => date.getDate(),
    dddd: () => DAYS[date.getDay()], ddd: () => DAYS[date.getDay()].slice(0, 3), dd: () => DAYS[date.getDay()].slice(0, 2), d: () => date.getDay(),
    HH: () => pad(date.getHours()), H: () => date.getHours(), hh: () => pad(h12), h: () => h12,
    mm: () => pad(date.getMinutes()), m: () => date.getMinutes(), ss: () => pad(date.getSeconds()), s: () => date.getSeconds(),
    SSS: () => pad(date.getMilliseconds(), 3), SS: () => pad(Math.floor(date.getMilliseconds() / 10)), S: () => Math.floor(date.getMilliseconds() / 100),
    A: () => (date.getHours() < 12 ? 'AM' : 'PM'), a: () => (date.getHours() < 12 ? 'am' : 'pm'),
    ZZ: () => zone(''), Z: () => zone(':'), X: () => Math.floor(date.getTime() / 1000), x: () => date.getTime()
  };
  const expanded = String(format).replace(/\[[^\]]*\]|LTS|LT|L{1,4}|l{1,4}/g, (m) => LONG_FORMATS[m] ?? m);
  return expanded.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|Mo|MM|M|Do|DD|D|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|SSS|SS|S|A|a|ZZ|Z|X|x/g,
    (m, literal) => (literal !== undefined ? literal : String(tokens[m]())));
}

/* ============================================================
 * KEYS
 * ============================================================ */

const DIGIT_NAMES = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const SPECIAL_KEYS = {
  ' ': 'Space', Enter: 'Return', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Shift: 'LeftShift', Control: 'LeftControl', Alt: 'LeftAlt', Escape: 'Escape', Backspace: 'Backspace', Tab: 'Tab'
};
const PUNCTUATION_KEYS = {
  ',': 'Comma', '.': 'Period', '/': 'Slash', '\\': 'BackSlash', ';': 'Semicolon', "'": 'Quote', '-': 'Minus', '=': 'Equals',
  '[': 'LeftBracket', ']': 'RightBracket', '`': 'Backquote', '+': 'Plus', '*': 'Asterisk'
};
/** Position of these keys on a US keyboard, for when Shift or another layout changes the character. */
const PUNCTUATION_CODES = {
  Comma: 'Comma', Period: 'Period', Slash: 'Slash', Backslash: 'BackSlash', Semicolon: 'Semicolon', Quote: 'Quote', Minus: 'Minus',
  Equal: 'Equals', BracketLeft: 'LeftBracket', BracketRight: 'RightBracket', Backquote: 'Backquote'
};
const RIGHT_KEYS = { ShiftRight: 'RightShift', ControlRight: 'RightControl', AltRight: 'RightAlt' };

/** Roblox KeyCode name for a browser key event ("a" → "A", "1" → "One", " " → "Space"). */
export function robloxKeyName(e) {
  const key = e?.key ?? '';
  if (RIGHT_KEYS[e?.code]) return RIGHT_KEYS[e.code];
  if (SPECIAL_KEYS[key]) return SPECIAL_KEYS[key];
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  const digit = /^\d$/.test(key) ? key : /^Digit(\d)$/.exec(e?.code ?? '')?.[1];
  if (digit) return DIGIT_NAMES[Number(digit)];
  return PUNCTUATION_KEYS[key] || PUNCTUATION_CODES[e?.code] || key;
}

/** Every lowercase name a key event can be matched by. */
export function keyNames(e) {
  const names = new Set([String(e?.key ?? '').toLowerCase(), robloxKeyName(e).toLowerCase()]);
  if (e?.code) names.add(String(e.code).toLowerCase().replace(/^(key|digit)/, ''));
  if (PUNCTUATION_CODES[e?.code]) names.add(PUNCTUATION_CODES[e.code].toLowerCase());
  names.delete('');
  return names;
}

export function keyMatches(wanted, e) {
  if (wanted === undefined || wanted === null || wanted === '') return true;
  return keyNames(e).has(String(wanted).trim().toLowerCase());
}
