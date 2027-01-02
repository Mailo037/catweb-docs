/**
 * Keeps addresses in scripts readable for the game. When a page is imported, the text filter of
 * Roblox turns "catweb.rbx/users" in a block into ###. Sites in the game put the address together
 * while the script runs, and so does a page built from page code:
 *
 *   Set l!9001 to "catweb."
 *   Set l!9001 to "{l!9001}rbx"
 *   Set x to "{l!9001}/users"
 *
 * A field with two variables gets censored as well, so "catweb.rbx/users/{1}" goes on with
 *
 *   Concatenate "{l!9001}/users/" with "{1}" → l!9002
 *   Set x to "{l!9002}"
 *
 * Only addresses of CatWeb (.rbx) are taken apart. Everything behind them stays as it is written,
 * so the filter still reads it. It is no guarantee: "{l!9002}rbx" was censored in one import, too.
 */
import { makeAction, mapSlots, slotKind } from './blocks.js';

/** "shop.mysite." in front of "rbx". {item.rbx} is a variable, "a.rbxm" something else. It only starts where a word does, or long texts take seconds. */
const ADDRESS = /(?<![\w.-])((?:(?:\{[^{}]*\}|[\w-])+\.)+)rbx(?![\w-]|[\w.]*\})/gi;
/** \n, \x41, \u{41}, \{: an address only begins behind them, or the n of \n would belong to it. */
const ESCAPE = /(\\(?:u\{[^{}]*\}|x[\da-f]{2}|[^]))/i;
/** Names, and the site a cross-site message goes to. The field of Redirect to is censored like any text (measured in January 2027). */
const LEFT_OUT = new Set(['variable', 'table', 'url', 'object', 'key', 'property', 'sound-property', 'function', 'math', 'comment', 'color']);
/** What one Set block adds to an address. */
const PART = /^(?:\{[^{}]*\}|[\w-])+\.?$/;
const PART_OR_END = /^(?:(?:\{[^{}]*\}|[\w-])+\.|rbx)$/i;
const NEVER = /(?!)/;
const COMMENT = '124';
const REDIRECT = '4';
const SET = '11';
const CONCATENATE = '109';
const FIRST = 9001;

const slotsOf = (action) => (Array.isArray(action?.text) ? action.text.filter((part) => part && typeof part === 'object') : []);

const isLeftOut = (action, slot) => String(action?.id) !== REDIRECT && LEFT_OUT.has(slotKind(action, slot));

/** Replaces every address of a text. */
const replaceAddresses = (text, change) => text.split(ESCAPE).map((part, i) => (i % 2 ? part : part.replace(ADDRESS, change))).join('');

/** Changes every text of a block in which an address can stand. */
function mapTexts(action, change) {
  if (String(action?.id) === COMMENT) return action;
  return mapSlots(action, (slot) => {
    if (slotKind(action, slot) === 'tuple') {
      if (!Array.isArray(slot.value)) return slot;
      const value = slot.value.map((one) => {
        if (typeof one?.value !== 'string' || isLeftOut(action, one)) return one;
        const text = change(one.value);
        return text === one.value ? one : { ...one, value: text };
      });
      return value.every((one, i) => one === slot.value[i]) ? slot : { ...slot, value };
    }
    if (typeof slot.value !== 'string' || isLeftOut(action, slot)) return slot;
    const text = change(slot.value);
    return text === slot.value ? slot : { ...slot, value: text };
  });
}

/** Names l!9001, l!9002 … that no block of the event uses. */
function freeNames(actions) {
  const used = new Set(JSON.stringify(actions.map(slotsOf)).match(/l!\d+/g));
  return (n) => {
    for (let number = FIRST; ; number++) if (!used.has(`l!${number}`) && n-- === 0) return `l!${number}`;
  };
}

/**
 * A text in pieces with one variable each. Null when it can stay, or when Concatenate could change
 * it: that block reads \n in its first part, also in what a variable there holds.
 */
function piecesOf(text, isAddress) {
  if (text.includes('\\')) return null;
  const variables = [...text.matchAll(/\{([^{}]+)\}/g)];
  if (variables.length < 2 || !isAddress(variables[0][1])) return null;
  // An address has no \n in it, but what people type could
  if (/\s/.test(text) && variables.slice(1, -1).some(([, name]) => !isAddress(name))) return null;
  return variables.map(({ index }, i) => text.slice(i && index, variables[i + 1]?.index));
}

/**
 * @param {object[]} actions - Of one event
 * @returns {object[]} The same, with blocks in front of those that have an address in them
 */
export function splitAddresses(actions) {
  let nameOf = null;
  return actions.flatMap((action) => {
    const names = new Map();
    const before = [];
    let count = 0;
    const nextName = () => (nameOf ??= freeNames(actions))(count++);
    const changed = mapTexts(action, (text) => {
      const short = replaceAddresses(text, (address, labels) => {
        if (!names.has(address)) {
          const name = nextName();
          names.set(address, name);
          // "my.", "{1}-", "{2}." and "rbx": a dot ends a part, and each has one variable at most
          const parts = [...labels.match(/[\w-]*(?:\{[^{}]*\}[\w-]*)?\.?/g).filter(Boolean), address.slice(labels.length)];
          parts.forEach((part, i) => before.push(i && part.includes('{')
            ? makeAction(CONCATENATE, undefined, [`{${name}}`, part, name])
            : makeAction(SET, undefined, [name, i ? `{${name}}${part}` : part])));
        }
        return `{${names.get(address)}}`;
      });
      const pieces = short === text ? null : piecesOf(short, (name) => [...names.values()].includes(name));
      if (!pieces) return short;
      const name = nextName();
      pieces.slice(1).forEach((piece, i) => before.push(makeAction(CONCATENATE, undefined, [i ? `{${name}}` : pieces[0], piece, name])));
      return `{${name}}`;
    });
    return before.length ? [...before, changed] : [action];
  });
}

/** The first address in the texts of a block, or null. */
export function findAddress(action) {
  let found = null;
  mapTexts(action, (text) => {
    return replaceAddresses(text, (address) => {
      found ??= address;
      return address;
    });
  });
  return found;
}

/** What a block does, with the variables of its addresses called by their place. Words and the order of keys don't matter. */
function meaning(actions, names) {
  const number = new Map(names.map((name, i) => [name, `l!#${i}`]));
  const rename = (text) => (typeof text === 'string' ? text.replace(/l!\d+/g, (name) => number.get(name) ?? name) : text);
  const slot = ({ value, t, l }) => [Array.isArray(value) ? value.map((one) => (one && typeof one === 'object' ? slot(one) : one)) : rename(value), t, l];
  return JSON.stringify(actions.map((action) => [String(action.id), slotsOf(action).map(slot)]));
}

const isA = (id, action) => String(action?.id) === id;
/** The names that the blocks in front give a value, each once. */
const namesOf = (actions) => [...new Set(actions.map((action) => slotsOf(action)[isA(SET, action) ? 0 : 2]?.value))];

/** The blocks from `at` on that put addresses together for the block behind them, as one block. Null when they are something else. */
function groupAt(actions, at) {
  const whole = new Map();
  const fill = (text) => text.replace(/\{(l!\d+)\}/g, (found, name) => whole.get(name) ?? found);
  /** As many blocks as possible come first: the block behind can be a Concatenate itself. */
  const found = [];
  for (let end = at; actions[end]; end++) {
    const action = actions[end];
    const joined = whole.size ? mapTexts(action, fill) : action;
    if (joined !== action) {
      const names = [...whole.keys()];
      const again = splitAddresses([joined]);
      if (meaning(again, namesOf(again.slice(0, -1))) === meaning(actions.slice(at, end + 1), names)) found.push({ at, end, names, joined });
    }
    const values = slotsOf(action).map((slot) => slot.value);
    if (values.some((value) => typeof value !== 'string')) break;
    if (isA(SET, action)) {
      const [name, value] = values;
      if (!/^l!9\d{3}$/.test(name)) break;
      const before = whole.get(name);
      const next = before === undefined ? value : value?.startsWith(`{${name}}`) ? value.slice(name.length + 2) : '';
      if (!(before === undefined ? PART : before.endsWith('.') ? PART_OR_END : NEVER).test(next)) break;
      whole.set(name, (before ?? '') + next);
    } else if (isA(CONCATENATE, action) && whole.size) {
      const [first, second, name] = values;
      if (!/^l!9\d{3}$/.test(name)) break;
      whole.set(name, fill(first) + fill(second));
    } else break;
  }
  return found.at(-1) ?? null;
}

/**
 * The way back, for showing the blocks as code. Only takes what splitAddresses makes again, and
 * leaves a variable alone that another block reads.
 * @param {object[]} actions
 * @returns {object[]}
 */
export function joinAddresses(actions) {
  if (!Array.isArray(actions)) return actions;
  let groups = [];
  for (let at = 0; at < actions.length; at++) {
    const group = groupAt(actions, at);
    if (!group) continue;
    groups.push(group);
    at = group.end;
  }
  // A group that stays as it is uses its names as well, so others with the same ones have to stay
  for (let before = -1; groups.length && groups.length !== before;) {
    before = groups.length;
    const inside = new Set(groups.flatMap(({ at, end }) => Array.from({ length: end - at + 1 }, (_, i) => at + i)));
    // The block behind an address can read the one of another group, too
    const left = [...actions.filter((_, i) => !inside.has(i)), ...groups.map(({ joined }) => joined)];
    const outside = new Set(JSON.stringify(left.map(slotsOf)).match(/l!\d+/g));
    groups = groups.filter(({ names }) => !names.some((name) => outside.has(name)));
  }
  if (!groups.length) return actions;
  const byStart = new Map(groups.map((group) => [group.at, group]));
  const out = [];
  for (let at = 0; at < actions.length; at++) {
    const group = byStart.get(at);
    out.push(group ? group.joined : actions[at]);
    if (group) at = group.end;
  }
  return out;
}
