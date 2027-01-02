/**
 * The values of page code: what `(100% - 32, 44)` or `#fff if big else #888` is, and how it is
 * written in the JSON of CatWeb.
 *
 * While page code is built, a value is
 *   a number, a text, true or false, null for `none`, a list, or one of
 *   { color: '#rrggbb' }
 *   { scale, offset, anchor? }   a length: 50%, 100% - 16, center
 *   { word }                     anything else without quotes
 *   { stop, place }              a value with its place in a gradient
 *   { table }                    [name, value] pairs
 */

import { FONTS } from '../model/element_schema.js';
import { COLOR_NAMES } from '../model/repair.js';
import { readSequence, toHexColor, wholeSequence } from '../script_values.js';
import { suggest } from '../scripting/code_compiler.js';
import { PageError, parseValue } from './page_parser.js';

/** Words that are a place, for positions also with the matching anchor. */
const PLACES = {
  left: { x: 0 }, center: { x: 0.5, y: 0.5 }, right: { x: 1 }, top: { y: 0 }, bottom: { y: 1 },
  top_left: { x: 0, y: 0 }, top_right: { x: 1, y: 0 }, bottom_left: { x: 0, y: 1 }, bottom_right: { x: 1, y: 1 }
};
const LENGTHS = { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 };
const LONGEST_TEXT = 1_000_000;
const MOST_ITEMS = 100_000;

export const isLength = (value) => value !== null && typeof value === 'object' && 'scale' in value;
const isColor = (value) => value !== null && typeof value === 'object' && 'color' in value;
const isWord = (value) => value !== null && typeof value === 'object' && 'word' in value;
/** A word without quotes, or a text. Most keys take both. */
const wordOf = (value) => (isWord(value) ? value.word : typeof value === 'string' ? value : null);

/** 0.30000000000000004 -> "0.3" */
export const plain = (number) => String(Number(number.toFixed(6)) || 0);

/* ============================================================
 * WORKING OUT
 * ============================================================ */

/** The names that have a value in some part of the code. */
export class Names {
  constructor(parent = null) {
    this.parent = parent;
    this.values = new Map();
  }

  has(name) {
    return this.values.has(name) || Boolean(this.parent?.has(name));
  }

  get(name) {
    return this.values.has(name) ? this.values.get(name) : this.parent?.get(name);
  }

  set(name, value) {
    this.values.set(name, value);
  }

  all() {
    return [...this.values.keys(), ...(this.parent?.all() ?? [])];
  }
}

/** What a piece of the syntax tree is worth. */
export function evaluate(node, names, file = '') {
  const fail = (message, from = node.from) => { throw new PageError(message, from, file); };
  const at = (part) => evaluate(part, names, file);
  switch (node.type) {
    case 'number': return node.value;
    case 'text': return fillIn(node.value, names, (message) => fail(message));
    case 'color': return { color: toHexColor(node.value.length === 9 ? node.value.slice(0, 7) : node.value) };
    case 'group': return at(node.value);
    case 'word': {
      if (names.has(node.name)) return names.get(node.name);
      const word = node.name.toLowerCase();
      if (word === 'true' || word === 'false') return word === 'true';
      if (word === 'none') return null;
      return { word: node.name };
    }
    case 'percent': {
      const value = at(node.value);
      return typeof value === 'number' ? { scale: value / 100, offset: 0 } : fail('Only a number can be followed by %');
    }
    case 'negative': {
      const value = at(node.value);
      if (typeof value === 'number') return -value;
      return isLength(value) ? { scale: -value.scale, offset: -value.offset } : fail('Only a number can have a minus');
    }
    case 'list':
    case 'tuple': return node.items.map(at);
    case 'stop': {
      const place = at(node.place);
      return { stop: at(node.value), place: isLength(place) ? place.scale : place };
    }
    case 'table': return { table: node.entries.map(([key, value]) => [fillIn(key, names, (message) => fail(message)), at(value)]) };
    case 'choose': return isTrue(at(node.test)) ? at(node.yes) : at(node.no);
    case 'not': return !isTrue(at(node.value));
    case 'logic': {
      const left = at(node.left);
      return isTrue(left) === (node.op === 'or') ? left : at(node.right);
    }
    case 'compare': return compare(node.op, at(node.left), at(node.right), fail);
    case 'math': return calculate(node.op, at(node.left), at(node.right), fail);
    case 'call': return call(node, node.args.map(at), fail);
    default: return fail('This can’t be worked out');
  }
}

export const isTrue = (value) => !(value === null || value === false || value === 0 || value === '' || (Array.isArray(value) && !value.length));

function compare(op, left, right, fail) {
  const key = (value) => JSON.stringify(isWord(value) ? value.word : value);
  if (op === '==') return key(left) === key(right);
  if (op === '!=') return key(left) !== key(right);
  if (op === 'in') {
    if (Array.isArray(right)) return right.some((item) => key(item) === key(left));
    return typeof right === 'string' ? right.includes(toText(left)) : fail('“in” needs a list or a text on its right');
  }
  if (typeof left !== typeof right || !['number', 'string'].includes(typeof left)) fail(`Only numbers can be compared with ${op}`);
  return { '<': left < right, '>': left > right, '<=': left <= right, '>=': left >= right }[op];
}

function calculate(op, left, right, fail) {
  if (op === '+' && (typeof left === 'string' || typeof right === 'string')) return limited(toText(left) + toText(right), fail);
  if (op === '+' && Array.isArray(left) && Array.isArray(right)) return few([...left, ...right], fail);
  if (typeof left === 'number' && typeof right === 'number') {
    if (['/', '//', '%'].includes(op) && right === 0) fail('This divides by zero');
    return { '+': left + right, '-': left - right, '*': left * right, '/': left / right, '//': Math.floor(left / right), '%': left - right * Math.floor(left / right) }[op];
  }
  const [a, b] = [toLength(left), toLength(right)];
  if (a && b) {
    if (op === '+' || op === '-') {
      const sign = op === '+' ? 1 : -1;
      const anchor = a.anchor ?? (op === '+' ? b.anchor : undefined);
      return { scale: a.scale + sign * b.scale, offset: a.offset + sign * b.offset, ...(anchor !== undefined && { anchor }) };
    }
    if (op === '*' && typeof left === 'number') return { scale: left * b.scale, offset: left * b.offset };
    if (typeof right === 'number' && (op === '*' || (op === '/' && right !== 0))) {
      const by = op === '*' ? right : 1 / right;
      return { scale: a.scale * by, offset: a.offset * by };
    }
  }
  const unknown = [left, right].find((value) => isWord(value) && !toLength(value));
  return fail(unknown ? `There is no value called “${unknown.word}”` : `“${op}” doesn’t work between these two`);
}

/** A number, a share or a word such as `center` as a length. Null for anything else. */
function toLength(value) {
  if (typeof value === 'number') return { scale: 0, offset: value };
  if (isLength(value)) return value;
  const word = wordOf(value);
  if (word === 'full') return { scale: 1, offset: 0 };
  return Object.hasOwn(LENGTHS, word ?? '') ? { scale: LENGTHS[word], offset: 0, anchor: LENGTHS[word] } : null;
}

const FUNCTIONS = {
  range: 'range(8) or range(1, 9)', enumerate: 'enumerate(list) or enumerate(list, 1)', len: 'len(list)', rgb: 'rgb(24, 24, 27)'
};

function call(node, args, fail) {
  const [first] = args;
  const numbers = args.every((value) => typeof value === 'number');
  if (node.name === 'range' && numbers && args.length >= 1 && args.length <= 3) {
    const [from, to, step] = args.length === 1 ? [0, first, 1] : [first, args[1], args[2] ?? 1];
    if (step === 0) fail('range() needs steps that aren’t 0');
    const count = Math.max(0, Math.ceil((to - from) / step));
    if (count > MOST_ITEMS) fail('This list is too long');
    return Array.from({ length: count }, (_, i) => from + i * step);
  }
  if (node.name === 'enumerate' && Array.isArray(first) && args.length <= 2 && Number.isInteger(args[1] ?? 0)) return first.map((value, i) => [i + (args[1] ?? 0), value]);
  if (node.name === 'len' && args.length === 1 && (Array.isArray(first) || typeof first === 'string')) return first.length;
  if (node.name === 'rgb' && numbers && args.length === 3) return { color: toHexColor(args.join(', ')) };
  if (Object.hasOwn(FUNCTIONS, node.name)) fail(`Write it as ${FUNCTIONS[node.name]}`);
  return fail(`There is no ${node.name}() for values. Known: ${Object.keys(FUNCTIONS).map((name) => `${name}()`).join(', ')}`);
}

const limited = (text, fail) => (text.length > LONGEST_TEXT ? fail('This text is too long') : text);
const few = (list, fail) => (list.length > MOST_ITEMS ? fail('This list is too long') : list);

/** A value inside of a text. */
export function toText(value) {
  if (value === null) return '';
  if (typeof value === 'number') return plain(value);
  if (isColor(value)) return value.color;
  if (isWord(value)) return value.word;
  if (isLength(value)) return value.offset ? `${plain(value.scale)},${plain(value.offset)}` : `${plain(value.scale * 100)}%`;
  if (Array.isArray(value)) return value.map(toText).join(', ');
  return String(value);
}

/**
 * Puts values into a text while the page is built: "Item $i" and "Item ${i + 1}". Braces alone
 * stay, they are variables of a script.
 * @param {(value: string) => string} [change] - What to do with every value
 */
export function fillIn(text, names, fail, { change = (value) => value } = {}) {
  if (!text.includes('$') || !names.all().length) return text;
  const out = text.replace(/\$(?:\{([^{}]*)\}|([\p{L}_][\p{L}\p{N}_]*))/gu, (all, sum, name) => {
    if (name !== undefined) {
      // In "cell_$i_$n" the names are i and n
      let known = name;
      while (known && !names.has(known)) known = known.slice(0, Math.max(0, known.lastIndexOf('_')));
      return known ? change(toText(names.get(known))) + name.slice(known.length) : all;
    }
    if (names.has(sum.trim())) return change(toText(names.get(sum.trim())));
    // "${coins}" is a dollar sign and a variable of the script
    if (/^\s*(?:[lo]!)?[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*\s*$/u.test(sum)) return all;
    return change(toText(evaluate(parseValue(sum, fail), names)));
  });
  return limited(out, fail);
}

/* ============================================================
 * VALUES FOR THE JSON
 * ============================================================ */

/** "1,-32" from 100% - 32 */
function udim(value, fail) {
  const length = toLength(value);
  if (length) return `${plain(length.scale)},${plain(length.offset)}`;
  const pair = typeof value === 'string' && /^\{?\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\}?$/.exec(value);
  return pair ? `${plain(Number(pair[1]))},${plain(Number(pair[2]))}` : fail('a length: 16, 50% or 100% - 16');
}

/** "{1,0},{0,44}" from (100%, 44). One length counts for both sides. */
function udim2(value, fail) {
  if (typeof value === 'string') {
    if (/^\s*\{[^{}]+\}\s*,\s*\{[^{}]+\}\s*$/.test(value)) return value.replace(/\s+/g, '');
    fail('two lengths: (100%, 44)');
  }
  const pair = Array.isArray(value) ? value : [value, value];
  if (pair.length !== 2) fail('two lengths: (100%, 44)');
  return pair.map((side) => `{${udim(side, fail)}}`).join(',');
}

/** `auto` along one or both sides needs other keys than a plain size. */
function size(value, fail) {
  const word = wordOf(value);
  if (word === 'auto' || word === 'auto_x' || word === 'auto_y') return { size: word };
  if (Array.isArray(value) && value.length === 2) {
    const [x, y] = value.map((side) => wordOf(side) === 'auto');
    if (x && y) return { size: 'auto' };
    if (y) return { size: 'auto_y', width: udim(value[0], fail) };
    if (x) return { size: 'auto_x', height: udim(value[1], fail) };
  }
  return { size: udim2(value, fail) };
}

/** A place with words in it also says which point of the element lies there. */
function position(value, fail) {
  const word = wordOf(value);
  if (word !== null && Object.hasOwn(PLACES, word)) {
    const { x = 0.5, y = 0.5 } = PLACES[word];
    return { position: `{${plain(x)},0},{${plain(y)},0}`, anchor: `${plain(x)},${plain(y)}` };
  }
  if (Array.isArray(value) && value.length === 2) {
    const sides = value.map((side, i) => {
      const name = wordOf(side);
      if (name !== null && (i ? ['left', 'right'] : ['top', 'bottom']).includes(name)) fail('the place from the left first, then from the top: (right - 16, bottom - 16)');
      return toLength(side);
    });
    const anchors = sides.map((side) => side?.anchor);
    return { position: udim2(value, fail), ...(anchors.some((anchor) => anchor !== undefined) && { anchor: anchors.map((anchor) => plain(anchor ?? 0)).join(',') }) };
  }
  if (isLength(value)) fail('two lengths: (16, 50%)');
  return { position: udim2(value, fail) };
}

function anchor(value, fail) {
  const word = wordOf(value);
  if (word !== null && Object.hasOwn(PLACES, word)) return `${plain(PLACES[word].x ?? 0.5)},${plain(PLACES[word].y ?? 0.5)}`;
  if (Array.isArray(value) && value.length === 2) {
    return value.map((side) => {
      if (typeof side === 'number') return plain(side);
      const length = toLength(side);
      return length && !length.offset ? plain(length.scale) : fail('two numbers from 0 to 1: (0.5, 0.5)');
    }).join(',');
  }
  return typeof value === 'string' && /^\s*-?[\d.]+\s*,\s*-?[\d.]+\s*$/.test(value) ? value.replace(/\s+/g, '') : fail('two numbers from 0 to 1: (0.5, 0.5)');
}

export function color(value, fail) {
  if (isColor(value)) return value.color;
  const word = wordOf(value);
  const hex = word === null ? null : COLOR_NAMES[word.toLowerCase()] ?? (/^#?(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(word) ? toHexColor(word.length > 7 ? word.slice(0, -2) : word) : null);
  return hex ?? fail(`a color such as #18181b${isWord(value) ? `. There is no value called “${word}”` : ''}`);
}

function number(value, fail) {
  if (typeof value === 'number') return plain(value);
  if (isLength(value) && !value.offset) return plain(value.scale);
  return typeof value === 'string' && /^\s*-?(?:\d+\.?\d*|\.\d+)\s*$/.test(value) ? plain(Number(value)) : fail('a number');
}

/** Gradients: [#fff, #000], or with places [#fff, #888 30%, #000] */
function sequence(value, kind, fail) {
  if (typeof value === 'string') {
    const stops = readSequence(value);
    return stops ? JSON.stringify(stops) : fail('a list: [#4e9bff, #7274e0]');
  }
  const list = Array.isArray(value) ? value : [value, value];
  if (!list.length) fail('at least one value');
  const stops = list.map((item, i) => {
    const has = item !== null && typeof item === 'object' && 'stop' in item;
    const [at, what] = has ? [item.place, item.stop] : [list.length === 1 ? 0 : i / (list.length - 1), item];
    return [at, kind === 'gradient' ? color(what, fail).slice(1) : Number(number(what, fail))];
  });
  return JSON.stringify(wholeSequence(stops));
}

function pair(value, fail) {
  if (typeof value === 'string' && value.includes(',')) return value.replace(/\s+/g, '');
  const list = Array.isArray(value) ? value : fail('two numbers: (320, 200)');
  return list.map((side) => (wordOf(side) === 'inf' ? 'inf' : number(side, fail))).join(',');
}

/** One of several words, written in any way: space_between, SpaceBetween, "Space Between". */
export function choice(value, options, fail) {
  const word = typeof value === 'boolean' ? String(value) : value === null ? 'None' : wordOf(value);
  const simple = (text) => text.toLowerCase().replace(/[\s_-]+/g, '');
  const found = word === null ? null : options.find((option) => simple(option) === simple(word)) ?? options.find((option) => simple(option) === `space${simple(word)}`);
  return found ?? fail(`one of ${options.join(', ')}`);
}

/** The digits of a picture, or null when it is none of the usual ways to write one. */
export function pictureId(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  return typeof value === 'string' ? /^(?:rbxassetid:\/\/)?(\d+)$/.exec(value.trim())?.[1] ?? null : null;
}

/**
 * A value as the JSON has it.
 * @param {{ type: string, options?: string[], label: string }} field - From element_schema.js
 * @param {(wanted: string) => never} fail - Gets what would be right
 * @returns {object} All keys that come from it. Most often only this one
 */
export function toJson(key, field, value, fail) {
  const one = (text) => ({ [key]: text });
  switch (field.type) {
    case 'size': return size(value, fail);
    case 'position': return position(value, fail);
    case 'udim': return one(udim(value, fail));
    case 'udim2': return one(udim2(value, fail));
    case 'canvas': {
      const result = size(value, fail);
      const auto = result.size.startsWith('auto');
      return one(auto && 'width' in result ? 'auto_y' : auto && 'height' in result ? 'auto_x' : result.size);
    }
    case 'anchor': return one(anchor(value, fail));
    case 'vector2':
    case 'limits': return one(pair(value, fail));
    case 'color': return one(color(value, fail));
    case 'gradient':
    case 'fade': return one(sequence(value, field.type, fail));
    case 'boolean': return one(choice(value, ['true', 'false'], fail));
    case 'choice': return one(choice(value, field.options, fail));
    case 'number':
    case 'percent':
    case 'degrees': return one(number(value, fail));
    case 'textsize': return one(wordOf(value) === 'scaled' ? 'scaled' : number(value, fail));
    case 'font': {
      const word = wordOf(value) ?? fail('the name of a font');
      const found = FONTS.find((font) => font.toLowerCase() === word.toLowerCase().replace(/[\s_-]+/g, ''));
      if (!found && isWord(value)) fail(`a font CatWeb has.${suggest(word, FONTS)} Another name needs quotes: "${word}"`);
      return one(found ?? word);
    }
    case 'image': return one(pictureId(value) ?? (value === '' ? '' : fail('the number of a picture: 16944769468')));
    default:
      if (isWord(value)) fail(`a text in quotes: "${value.word}". There is no value called “${value.word}”`);
      return one(toText(value));
  }
}
