/**
 * Local variables live in the block they are first set in. In the game, what an If, an else or a loop
 * sets for the first time is gone after its end, as {l!index} and {l!value} are after their loop:
 *
 *   If {1} is equal to 2
 *     Set l!3 to 48        only there until the end
 *   end
 *   Log {l!3}              nothing
 *
 * Setting the variable once before the block makes it last.
 */
import { opens, takesResult } from './blocks.js';

/** Blocks that set the variable in their first slot. Increase and the like need its old value, so they read it. */
const WRITES_FIRST = new Set(['11', '27', '54']);
const SLOT = (part) => part !== null && typeof part === 'object';

/** The locals a block reads, and the ones it sets. */
function usesOf(block) {
  const { reads, writes } = namesOf(block);
  for (const [, name] of JSON.stringify((Array.isArray(block.text) ? block.text : []).filter(SLOT)).matchAll(/\{(l![^{}."\\]+)/g)) reads.add(name);
  return { reads, writes };
}

/** Only those that stand in slots for a variable. */
function namesOf(block) {
  const reads = new Set();
  const writes = new Set();
  const text = Array.isArray(block.text) ? block.text : [];
  const first = text.findIndex(SLOT);
  const result = text.findIndex((part, at) => SLOT(part) && takesResult(block, at));
  text.forEach((part, at) => {
    if (!SLOT(part) || typeof part.value !== 'string' || !/^l!/.test(part.value)) return;
    const isOut = (result >= 0 && at >= result) || (at === first && WRITES_FIRST.has(String(block.id)));
    // The results of Get cursor position are called x and y
    if (!isOut && !/^(?:var|table|array|success)/.test(part.l ?? '')) return;
    const [name, entry] = part.value.split('.');
    (isOut && entry === undefined ? writes : reads).add(name);
  });
  return { reads, writes };
}

/**
 * A loop over l!value or l!index, or over an entry of one. The game reads the table again before every
 * round, and by then the loop has put an entry of its own there, so the event stops.
 */
export const loopsOverEntry = (block) => String(block?.id) === '113' && Array.isArray(block.text)
  && /^\{?l!(?:value|index)(?:[.}]|$)/.test(block.text.find(SLOT)?.value ?? '');

/**
 * Is a local variable set in front of the next block, where that one can read it?
 * @param {object[]} actions - The blocks so far, also of an If or a loop that isn't closed yet
 * @param {string} name
 */
export function isSetHere(actions, name) {
  let closed = 0;
  for (let at = actions.length - 1; at >= 0; at--) {
    const id = String(actions[at].id);
    if (id === '25') closed++;
    // What is above an else belongs to another block
    else if (id === '112') closed += closed ? 0 : 1;
    else if (opens(actions[at])) closed -= closed ? 1 : 0;
    else if (!closed && namesOf(actions[at]).writes.has(name)) return true;
  }
  return false;
}

/**
 * @param {object} event - An event or a function with its actions
 * @returns {Map<string, { at: number, read: number }>} By name: where the outermost block begins that sets
 *   the variable first, and a block that reads it where it is gone
 */
export function lostLocals(event) {
  const actions = Array.isArray(event?.actions) ? event.actions : [];
  const given = new Set((Array.isArray(event?.variable_overrides) ? event.variable_overrides : []).map(({ value }) => `l!${String(value).replace(/^l!/, '')}`));
  // Every Iterate gives these two to the blocks inside
  given.add('l!index').add('l!value');
  const sets = new Map();
  const gets = [];
  const path = [];
  let count = 0;
  actions.forEach((block, at) => {
    const id = String(block?.id);
    if (id === '25') return void path.pop();
    if (id === '112') {
      // The else belongs to the same If, but it is a block of its own
      if (path.length) path.push({ id: ++count, at: path.pop().at });
      return;
    }
    const here = path.slice();
    const { reads, writes } = usesOf(block ?? {});
    for (const name of reads) if (!given.has(name)) gets.push({ name, at, path: here });
    for (const name of writes) {
      if (!sets.has(name)) sets.set(name, []);
      sets.get(name).push({ at, path: here });
    }
    if (opens(block)) path.push({ id: ++count, at });
  });
  const lost = new Map();
  for (const { name, at, path: where } of gets) {
    const all = sets.get(name);
    if (!all || lost.has(name)) continue;
    const isThere = all.some((set) => set.at < at && set.path.every((step, i) => step.id === where[i]?.id));
    const inside = all.filter((set) => set.path.length);
    if (isThere || !inside.length) continue;
    lost.set(name, { at: Math.min(at, ...all.map((set) => set.path[0]?.at ?? set.at)), read: at });
  }
  // A block that reads before anything was set may itself lie inside of a loop: begin before that loop
  for (const place of lost.values()) place.at = outermost(actions, place.at);
  return lost;
}

function outermost(actions, at) {
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= at; i++) {
    if (depth === 0) start = i;
    if (String(actions[i]?.id) === '25') depth--;
    else if (opens(actions[i])) depth++;
  }
  return start;
}

/**
 * Sets every such variable to 0 before the block.
 * @param {() => string} nextId
 */
export function keepLocals(event, nextId) {
  const places = [...lostLocals(event)].sort(([, a], [, b]) => b.at - a.at);
  for (const [name, { at }] of places) {
    event.actions.splice(at, 0, { id: '11', globalid: nextId(), text: ['Set', { value: name, t: 'string', l: 'variable' }, 'to', { value: '0', t: 'string', l: 'any' }] });
  }
}
