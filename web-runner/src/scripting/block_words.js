/**
 * The words of the blocks in a finished page. CatWeb doesn't read them, so they can say what belongs
 * into the slot behind them. Roblox censors the slots while importing, but not the words:
 *
 *   ["Set (score)", {score}, "to (Hello)", {Hello}]   words and values, the default
 *   ["Set", {score}, "to", {Hello}]                   { values: false }
 *   ["", {score}, "", {Hello}]                        { small: true }: the game adds its words itself
 *   ["(score)", {score}, "(Hello)", {Hello}]          { small: true, values: true }
 *
 * The places of the words have to stay: the game counts them to find a slot. Without them it says
 * "attempt to index nil with 'value'" and the event doesn't run.
 *
 * The game writes its own words again when the page is loaded anew, so the values are only there
 * until then.
 */
import { ACTION_BY_ID, EVENT_BY_ID, slotKind, slotsOf } from './blocks.js';

/** Roblox doesn't censor IDs, numbers of colours, and what people choose from a list. */
const SAFE_KINDS = new Set(['object', 'property', 'sound-property', 'math', 'key', 'color', 'audio', 'image', 'style', 'direction', 'resolution', 'format', 'info']);
/** Only digits: a number, a list of numbers, an encoded text. */
const DIGITS = /^[-\d.,\s]*$/;
/** A number or one numbered variable: 12, l!12, {o!12}. */
const NUMBERED = /^(-?[\d.]+|\{?([lo]!)?\d+\}?)$/;
/** Longer digits stay without a note, and longer texts are cut: a block has to fit on the screen. */
const LONG_DIGITS = 60;
const LONG_TEXT = 200;

const isSlot = (part) => Boolean(part) && typeof part === 'object';

function noteOf(block, slot, small) {
  const kind = slotKind(block, slot);
  if (SAFE_KINDS.has(kind)) return '';
  if (kind === 'tuple') {
    const values = Array.isArray(slot.value) ? slot.value.filter((item) => item?.t !== 'object').map((item) => String((isSlot(item) ? item.value : item) ?? '')) : [];
    return values.map((value) => noteFor(value, small)).join(' ').trim();
  }
  return isSlot(slot.value) ? '' : noteFor(String(slot.value ?? ''), small);
}

function noteFor(value, small) {
  if (!value.trim() || (small && NUMBERED.test(value)) || (DIGITS.test(value) && value.length > LONG_DIGITS)) return '';
  // Not in the middle of an emoji, which is two characters here
  return `(${value.length > LONG_TEXT ? `${value.slice(0, LONG_TEXT).replace(/[\uD800-\uDBFF]$/, '')}...` : value})`;
}

/** The text of one block, or the same one when it is built in a way we don't know. */
function textOf(block, isEvent, { small, values }) {
  const spec = (isEvent ? EVENT_BY_ID : ACTION_BY_ID).get(String(block.id));
  const slots = slotsOf(block);
  const wanted = spec ? slotsOf(spec) : [];
  if (!spec || !Array.isArray(block.text) || slots.length !== wanted.length || wanted.some((slot, i) => slot.t !== slots[i].t)) return block.text;
  const text = [];
  let words = -1; // where the words before the next slot are
  for (const part of spec.text) {
    if (!isSlot(part)) {
      words = text.push(small ? '' : part) - 1;
      continue;
    }
    const slot = slots.shift();
    const note = values && words >= 0 ? noteOf(block, slot, small) : '';
    // A slot right behind another one has no words of its own, so its note goes to the one before
    if (note) text[words] = `${text[words]} ${note}`.trim();
    text.push(slot);
  }
  return text;
}

/** The text of a block with the words that the game would show. Is it written in another way than withWords does it, then it stays. */
export function plainText(block, isEvent = false) {
  const text = textOf(block, isEvent, { small: false, values: false });
  if (text === block.text || text.length !== block.text.length) return block.text;
  const isOurs = text.every((part, i) => {
    const old = block.text[i];
    return isSlot(part) ? part === old : typeof old === 'string' && (old === part || old === '' || /^\([^]*\)$/.test(old) || (old.startsWith(`${part} (`) && old.endsWith(')')));
  });
  return isOurs ? text : block.text;
}

/** For showing a page: blocks without words of their own get them, as in the game. All others stay as they are. */
export const fillWords = (doc) => mapBlocks(doc, shownText);

/** The text of a block for showing it, also when its words were left out. */
export function shownText(block, isEvent = false) {
  if (!Array.isArray(block?.text)) return [];
  const first = block.text.find((part) => typeof part === 'string');
  return first !== undefined && /^(\(|$)/.test(first) ? plainText(block, isEvent) : block.text;
}

/**
 * For saving a page that was changed: blocks with notes get new ones, so that they say what is in the
 * slots now. The name of an element, "(Object "button")", is from the game and stays.
 */
export const freshNotes = (doc) => mapBlocks(doc, (item, isEvent) => {
  const words = item.text.filter((part) => typeof part === 'string');
  const plain = plainText(item, isEvent);
  if (plain === item.text || words.some((word) => /\(Object "/.test(word)) || plain.every((part, i) => part === item.text[i])) return item.text;
  return textOf(item, isEvent, { small: false, values: true });
});

/**
 * A copy of the page (or component) with other words in its blocks.
 * @param {{ small?: boolean, values?: boolean }} [options] `values` is on, and off with `small`
 */
export function withWords(doc, { small = false, values = !small } = {}) {
  return mapBlocks(doc, (item, isEvent) => textOf(item, isEvent, { small, values }));
}

function mapBlocks(doc, change) {
  const block = (item, isEvent) => {
    if (!isSlot(item) || Array.isArray(item)) return item;
    const copy = { ...item };
    if (Array.isArray(item.text)) copy.text = change(item, isEvent);
    if (Array.isArray(item.actions)) copy.actions = item.actions.map((action) => block(action, false));
    return copy;
  };
  const element = (item) => {
    if (!isSlot(item) || Array.isArray(item)) return item;
    const copy = { ...item };
    if (Array.isArray(item.children)) copy.children = item.children.map(element);
    if (item.class === 'script' && Array.isArray(item.content)) copy.content = item.content.map((event) => block(event, true));
    return copy;
  };
  if (Array.isArray(doc)) return doc.map(element);
  return Array.isArray(doc?.webcontent) ? { ...doc, webcontent: doc.webcontent.map(element) } : element(doc);
}
