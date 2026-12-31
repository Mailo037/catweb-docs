/**
 * Which variables and functions the scripts of a document use.
 */

import { eventsOf, patched } from '../model/document.js';
import { parseTemplate } from '../script_values.js';
import { FUNCTION_ID, mapSlots, NAME_KINDS, slotKind, slotsOf } from './blocks.js';
import { actionsOf, paramsOf } from './code_printer.js';

// Positions like {0,20} and {0.5,-10} have braces as well
const REFERENCE = /\{(?!\s*-?[\d.]+\s*,)((?:[lo]!)?[^{}.,\s]+)(?:\.[^{}]*)?\}/g;
/** The variable in "scores.{i}": everything up to the first dot that isn't inside of braces. */
const headOf = (name) => /^(?:[^.{}]|\{[^{}]*\})*/.exec(bareName(name))[0];
const isObject = (value) => Boolean(value) && typeof value === 'object';
/** An event and its blocks. */
const blocksOf = (event) => [event, ...actionsOf(event)].filter(isObject);

/** "{score}" and "score" are the same name. One that is put together, "item{i}", keeps its braces. */
export function bareName(text) {
  const name = String(text ?? '').trim();
  const parts = parseTemplate(name);
  if (parts.some((part) => typeof part === 'string' && /[{}]/.test(part))) return name.replace(/[{}]/g, '');
  return parts.length === 1 && typeof parts[0] !== 'string' ? name.slice(1, -1) : name;
}

const localName = (param) => `l!${bareName(param).replace(/^l!/, '')}`;

/**
 * @param {object[]} scripts
 * @returns {Map<string, { count: number, table: boolean, set: boolean }>} Name -> how often it
 *   is used, and whether a block changes it
 */
export function variablesOf(scripts) {
  const found = new Map();
  const add = (name, { table = false, set = false } = {}) => {
    if (!name || name === '_') return;
    const entry = found.get(name) ?? { count: 0, table: false, set: false };
    entry.count++;
    entry.table ||= table;
    entry.set ||= set;
    found.set(name, entry);
  };
  const visit = (block) => {
    for (const slot of slotsOf(block)) {
      const kind = slotKind(block, slot);
      if (NAME_KINDS.has(kind)) add(headOf(slot.value), { table: kind === 'table', set: true });
      else if (typeof slot?.value === 'string') for (const [, name] of slot.value.matchAll(REFERENCE)) add(name);
      else if (Array.isArray(slot?.value)) for (const part of slot.value) for (const [, name] of String(part?.value ?? '').matchAll(REFERENCE)) add(name);
    }
  };
  for (const script of scripts) {
    for (const event of eventsOf(script)) {
      for (const param of paramsOf(event)) add(localName(param), { set: true });
      blocksOf(event).forEach(visit);
    }
  }
  return found;
}

/** What the game fills in by itself, with or without l!. It only exists under these names. */
const GIVEN = new Set(['key', 'messageContent', 'messageSenderId', 'messageSenderName', 'sourceDomain', 'changedProperty', 'clone', 'index', 'value']);
const NUMBERED = /^\d+$/;
const PARTS = /^([lo]!)?(.*)$/su;

/** Numbers that a new variable must not get: other variables and functions have them. A function is never called like a variable. */
function takenNumbers(scripts) {
  const taken = new Set([...variablesOf(scripts).keys()].map((name) => PARTS.exec(name)[2]));
  for (const script of scripts) {
    for (const block of eventsOf(script).flatMap(blocksOf)) {
      for (const slot of slotsOf(block)) if (slotKind(block, slot) === 'function') taken.add(String(slot.value ?? ''));
    }
  }
  return taken;
}

/** The first number that is free for a new variable or function. */
export function freeNumber(scripts) {
  const taken = takenNumbers(scripts);
  let n = 1;
  while (taken.has(String(n))) n++;
  return String(n);
}

/** Do the scripts use names Roblox could censor? */
export function namedVariables(scripts) {
  return [...variablesOf(scripts)].filter(([, { set }]) => set).map(([name]) => name).filter((name) => {
    const [, scope, bare] = PARTS.exec(name);
    return !NUMBERED.test(bare) && !/[{}]/.test(bare) && !(scope !== 'o!' && GIVEN.has(bare));
  });
}

/** What the names could be that are put together while the scripts run: {item{i}} is /^item.*$/. */
function builtNames(scripts) {
  const found = new Map();
  /** A pair of braces: the name goes up to the first dot, what is behind it is an entry of a table. */
  const visit = (group, kind) => {
    let name = '';
    let fixed = '';
    let isBuilt = false;
    let isEntry = false;
    for (const part of group) {
      if (typeof part !== 'string') {
        visit(part, kind);
        if (isEntry) continue;
        name += '.*';
        isBuilt = true;
      } else if (!isEntry) {
        const [own, ...entry] = part.split('.');
        name += own.replace(/[*+?^$()|[\]\\{}]/g, '\\$&');
        fixed += own;
        isEntry = entry.length > 0;
      }
    }
    // {{l!2}} is how an element in a variable is written. Anywhere else it can be every name
    if (isBuilt && (fixed || kind !== 'object')) found.set(name, new RegExp(`^${name}$`, 'su'));
  };
  const read = (text, kind) => {
    const parts = parseTemplate(text);
    // Some slots take a name without braces
    if ((NAME_KINDS.has(kind) || kind === 'object') && (parts.length > 1 || typeof parts[0] === 'string')) visit(parts, kind);
    else for (const part of parts) if (typeof part !== 'string') visit(part, kind);
  };
  for (const script of scripts) {
    for (const block of eventsOf(script).flatMap(blocksOf)) {
      for (const slot of slotsOf(block)) {
        const kind = slotKind(block, slot);
        if (kind === 'comment') continue;
        for (const value of Array.isArray(slot.value) ? slot.value.map((entry) => entry?.value) : [slot.value]) if (String(value ?? '').includes('{')) read(String(value), kind);
      }
    }
  }
  return [...found.values()];
}

/** The same block with other names for its variables. `names` has the scope with every name: "l!a" -> "l!b". */
function renamedIn(block, names) {
  const inText = (text) => text.replace(/\{([^{}.]+)(?=[.}])/g, (match, name) => (names.has(name) ? `{${names.get(name)}` : match));
  const asName = (text) => text.replace(/^(\{?)([^{}.]+)/, (match, brace, name) => (names.has(name.trim()) ? brace + names.get(name.trim()) : match));
  return mapSlots(block, (slot) => {
    if (Array.isArray(slot.value)) {
      const value = slot.value.map((part) => (typeof part?.value === 'string' && inText(part.value) !== part.value ? { ...part, value: inText(part.value) } : part));
      return value.every((part, i) => part === slot.value[i]) ? slot : { ...slot, value };
    }
    if (typeof slot.value !== 'string') return slot;
    const kind = slotKind(block, slot);
    // An element in a variable of its own script can stand there without braces, as no ID looks like that
    const isName = NAME_KINDS.has(kind) ? !/.\{|\}./.test(slot.value) : kind === 'object' && /^[lo]!/.test(slot.value);
    const value = isName ? asName(slot.value) : inText(slot.value);
    return value === slot.value ? slot : { ...slot, value };
  });
}

const withParams = (event, change) => patched(event, {
  variable_overrides: event.variable_overrides.map((param, p) => {
    const old = String((isObject(param) ? param.value : param) ?? '');
    const value = change(old, p);
    if (value === old) return param;
    return isObject(param) ? { ...param, value } : value;
  })
});

/**
 * The scripts with numbers instead of names: {count} becomes {1}. Roblox filters the names
 * of variables like chat messages, numbers always get through.
 *
 * A name that is put together while the script runs ("item{i}") can't be followed, so it
 * and everything it could mean keep their names.
 *
 * No number is used twice, not even in another scope: the game doesn't publish a function with
 * a parameter {l!1} next to a variable {1}.
 * @param {object[]} scripts
 * @returns {{ scripts: object[], names: Map<string, string>, kept: boolean }} The new scripts
 *   (the old ones stay as they are), what became of every name, and whether names had to stay
 *   because they are put together while a script runs
 */
export function numberVariables(scripts) {
  const taken = takenNumbers(scripts);
  const built = builtNames(scripts);
  const isBuilt = (name) => built.some((pattern) => pattern.test(name));
  const names = new Map();
  let kept = false;
  let next = 0;
  for (const name of namedVariables(scripts)) {
    if (isBuilt(name)) {
      kept = true;
      continue;
    }
    const scope = PARTS.exec(name)[1] ?? '';
    do next++; while (taken.has(String(next)) || isBuilt(scope + next));
    names.set(name, scope + next);
  }
  if (!names.size) return { scripts, names, kept };
  return {
    names,
    kept,
    scripts: scripts.map((script) => patched(script, {
      content: eventsOf(script).map((event) => {
        if (!isObject(event)) return event;
        const next = renamedIn(event, names);
        const actions = actionsOf(event).map((action) => (isObject(action) ? renamedIn(action, names) : action));
        const whole = Array.isArray(event.actions) ? patched(next, { actions }) : next;
        return Array.isArray(event.variable_overrides) ? withParams(whole, (param) => names.get(localName(param))?.slice(2) ?? param) : whole;
      })
    }))
  };
}

/* ============================================================
 * RENAMING
 * ============================================================ */

/**
 * Gives a parameter of a function another name, and with it the {l!name} inside of the function.
 * @returns {object|null} Null when the function has a variable with the new name already, because
 *   two things would become one
 */
export function renameParam(event, p, name) {
  const next = withParams(event, (old, i) => (i === p ? name : old));
  const [old, wanted, ...others] = [paramsOf(event)[p], name, ...paramsOf(event).filter((_, i) => i !== p)].map(localName);
  const before = actionsOf(event);
  const renamed = (from, to) => before.map((action) => (isObject(action) ? renamedIn(action, new Map([[from, to]])) : action));
  const uses = (local) => renamed(local, `${local}_`).some((action, i) => action !== before[i]);
  // When nothing in the function means this parameter, nothing has to follow it
  if (old === 'l!' || old === wanted || others.includes(old) || !uses(old)) return next;
  if (others.includes(wanted) || uses(wanted)) return null;
  return patched(next, { actions: renamed(old, wanted) });
}

const functionName = (event) => String(slotsOf(event)[0]?.value ?? '');
/** Does a script have another function with one of these names? */
const hasOther = (script, definition, names) => eventsOf(script).some((event) => event !== definition && String(event?.id) === FUNCTION_ID && names.includes(functionName(event)));

/**
 * Changes a function and its calls. A script uses its own functions first and then those of the
 * others, so with a second function of the same name it isn't sure which one a call means.
 * @param {object[]} scripts
 * @param {object} definition - The event of the function
 * @param {string[]} names - Another function with one of these names makes calls unsure
 * @param {(event: object) => object} change
 * @param {(call: object, isSure: boolean, script: object) => object} changeCall
 * @returns {Map<object, object[]>} The new events of every script that changes
 */
function editFunction(scripts, definition, names, change, changeCall) {
  const home = scripts.find((script) => eventsOf(script).includes(definition));
  // "o!" functions belong to their script
  const isShared = !names.some((name) => /^o!/.test(name)) && !scripts.some((script) => hasOther(script, definition, names));
  const old = functionName(definition);
  const contents = new Map();
  for (const script of scripts) {
    const isSure = script === home ? !hasOther(home, definition, names) : isShared;
    const visit = (block) => (slotsOf(block).some((slot) => slotKind(block, slot) === 'function' && String(slot.value ?? '') === old) ? changeCall(block, isSure, script) : block);
    const before = eventsOf(script);
    const after = before.map((event) => {
      if (!isObject(event)) return event;
      const next = event === definition ? change(event) : event;
      const actions = actionsOf(event).map((action) => (isObject(action) ? visit(action) : action));
      return actions.some((action, i) => action !== event.actions[i]) ? patched(next, { actions }) : next;
    });
    if (after.some((event, i) => event !== before[i])) contents.set(script, after);
  }
  return contents;
}

/**
 * Gives a function another name, also where it is called. A call only changes when it can't mean
 * another function.
 * @param {object[]} scripts
 * @param {object} definition - The event of the function
 * @param {string} name
 * @returns {{ contents: Map<object, object[]>, calls: number, lost: number }} The new events of
 *   every script that changes, how many calls follow, and how many are left without a function
 */
export function renameFunction(scripts, definition, name) {
  const old = functionName(definition);
  if (name === old) return { contents: new Map(), calls: 0, lost: 0 };
  const isGone = !scripts.some((script) => hasOther(script, definition, [old]));
  const named = (block) => mapSlots(block, (slot) => (slotKind(block, slot) === 'function' && String(slot.value ?? '') === old ? { ...slot, value: name } : slot));
  let calls = 0;
  let lost = 0;
  const contents = editFunction(scripts, definition, [old, name], named, (call, isSure) => {
    if (isSure && old && name) {
      calls++;
      return named(call);
    }
    if (old && isGone) lost++;
    return call;
  });
  return { contents, calls, lost };
}

/**
 * Takes a parameter away from a function. The values of a call belong to the parameters by their
 * place, so every call loses the value at this place.
 * @returns {{ contents: Map<object, object[]>, calls: number, lost: number }} As above; `lost` are
 *   the calls that may mean another function with this name and keep the value
 */
export function removeParam(scripts, definition, p) {
  const name = functionName(definition);
  let calls = 0;
  let lost = 0;
  const contents = editFunction(scripts, definition, [name], (event) => patched(event, { variable_overrides: event.variable_overrides.filter((_, i) => i !== p) }), (call, isSure, script) => {
    const without = mapSlots(call, (slot) => (Array.isArray(slot.value) && slot.value.length > p ? { ...slot, value: slot.value.filter((_, i) => i !== p) } : slot));
    if (without === call || !name) return call;
    if (isSure) {
      calls++;
      return without;
    }
    if (eventsOf(script).includes(definition) || !(/^o!/.test(name) || hasOther(script, definition, [name]))) lost++;
    return call;
  });
  return { contents, calls, lost };
}
