/**
 * Everything the code language can do, as a list to look through. It is made from the same
 * tables as the language itself, so nothing can be missing.
 *
 * An entry is { code, insert, detail }. `|` in `insert` marks the place for the caret.
 */

import { ACTION_BY_ID, CATEGORIES, EVENT_BY_ID, MATH_FUNCTIONS } from './blocks.js';
import { CHECKS, COMMANDS, ELEMENT_TRIGGERS, METHODS, METHOD_CHECKS, TRIGGERS } from './code_commands.js';
import { PROPERTY_CODES, propertyFromCode } from './code_names.js';

const entry = (code, insert, detail = '') => ({ code, insert, detail });
const signature = (name, { params, optional = 0 }) => `${name}(${params.map((param, i) => (i < params.length - optional ? param : `${param}?`)).join(', ')})`;
/** The caret goes to the first argument, the commas are there already. */
const holes = ({ params, optional = 0 }) => {
  const needed = params.length - optional;
  return needed ? `(|${', '.repeat(needed - 1)})` : '()';
};
const hint = (id) => ACTION_BY_ID.get(id)?.hint ?? '';
/** What a result is called until somebody finds a better name */
const RESULTS = { cursor_position: 'x, y', viewport_size: 'width, height', random: 'number', len: 'count', length: 'count', split: 'parts', join: 'text', concat: 'text', loop_sound: 'sound', objects_at: 'found', username: 'name', display_name: 'name', user_id: 'id', get_url: 'url', get_parent: 'parent', get_children: 'children', get_descendants: 'children', clone: 'copy', find_child: 'found', find_descendant: 'found', find_ancestor: 'found', get_text: 'text' };

const commandEntry = ([name, spec]) => {
  const call = name + holes(spec);
  if (spec.inPlace !== undefined) return entry(signature(name, spec), `text = ${name}(text${', |'.repeat(Math.min(1, spec.params.length - 1))}${', '.repeat(Math.max(0, spec.params.length - 2))})`, hint(spec.id));
  const keeps = spec.outs.length && name !== 'play_sound';
  return entry(signature(name, spec), keeps ? `${RESULTS[name] ?? 'result'} = ${call}` : call, hint(spec.id));
};

const methodEntry = ([name, spec]) => {
  const on = { array: 'list', sound: 'sound' }[spec.on] ?? 'page.|';
  if (name === 'tween') return entry('page.box.tween(property=value, time)', 'page.|.tween(position="{0.5,0},{0.5,0}", time=0.3)', hint(spec.id));
  const call = on === 'page.|' ? `${name}${holes(spec).replace('|', '')}` : name + holes(spec);
  return entry(`${on === 'page.|' ? 'page.box' : on}.${signature(name, spec)}`, `${spec.outs.length ? `${RESULTS[name] ?? 'result'} = ` : ''}${on}.${call}`, hint(spec.id));
};

const inCategory = (table, category, make) => [...table].filter(([, spec]) => !spec.legacy && ACTION_BY_ID.get(spec.id)?.category === category).map(make);

const events = () => [
  ...[...TRIGGERS].filter(([, id]) => !EVENT_BY_ID.get(id).legacy).map(([name, id]) => entry(`when ${name}:`, `when ${name}:\n    |`, EVENT_BY_ID.get(id).hint)),
  entry('when key("E"):', 'when key("|"):\n    ', EVENT_BY_ID.get('2').hint),
  ...[...ELEMENT_TRIGGERS].map(([name, id]) => entry(`when page.box.${name}:`, `when page.|.${name}:\n    `, EVENT_BY_ID.get(id).hint)),
  entry('def name(value):', 'def |():\n    ', 'A function. Its blocks run when the function is called')
];

const flow = () => [
  entry('if a == b:', 'if | == :\n    ', 'Runs the lines below only when it is true. Also != > >= < <=, and, or, not'),
  entry('elif …: / else:', 'if | == :\n    \nelse:\n    ', 'Runs when the if above it was not true'),
  entry('if "a" in text:', 'if "|" in text:\n    ', 'Is a text part of another one?'),
  entry('if a in [1, 2, 3]:', 'if | in []:\n    ', 'Is a value one of several?'),
  ...[...CHECKS].map(([name, spec]) => entry(`if ${signature(name, spec)}:`, `if ${name}${name === 'mouse_down' ? '("left|")' : holes(spec)}:\n    `, hint(spec.id))),
  ...[...METHOD_CHECKS].map(([name, spec]) => entry(`if page.box.${signature(name, spec)}:`, `if page.|.${name}():\n    `, hint(spec.id))),
  entry('wait(seconds)', 'wait(|1)', hint('3'))
];

const loops = () => [
  entry('repeat 10:', 'repeat 10|:\n    ', 'Runs the lines below a number of times'),
  entry('forever:', 'forever:\n    |\n    wait(1)', 'Runs the lines below again and again, until break'),
  entry('while a < b:', 'while | < :\n    ', 'Runs the lines below as long as it is true'),
  entry('for item in list:', 'for item in |:\n    ', 'Runs the lines below once per entry of a table'),
  entry('for key, value in table:', 'for key, value in |:\n    ', 'The same with the names of the entries'),
  entry('for i in range(10):', 'for i in range(10|):\n    ', 'Counts from 0 to 9'),
  entry('break', 'break', hint('24'))
];

/** Name -> [values, what it gives] */
const MATH = {
  abs: ['x', 'Without its minus'], acos: ['x', 'Arc cosine, in radians'], asin: ['x', 'Arc sine, in radians'], atan: ['x', 'Arc tangent, in radians'],
  atan2: ['y, x', 'Angle of a direction, in radians'], ceil: ['x', 'Rounded up'], clamp: ['x, min, max', 'Kept between two numbers'], cos: ['x', 'Cosine of an angle in radians'],
  cosh: ['x', 'Hyperbolic cosine'], deg: ['x', 'Radians as degrees'], exp: ['x', 'e to the power of x'], floor: ['x', 'Rounded down'], fmod: ['x, y', 'What is left after dividing'],
  huge: ['', 'A number larger than all others'], log: ['x, base', 'Logarithm. Without a base, the natural one'], log10: ['x', 'Logarithm to base 10'], max: ['a, b', 'The largest one'],
  min: ['a, b', 'The smallest one'], noise: ['x, y, z', 'Smooth noise between -1 and 1'], pi: ['', '3.14159…'], pow: ['x, y', 'x to the power of y'], rad: ['x', 'Degrees as radians'],
  random: ['from, to', 'A random whole number. Without values, one between 0 and 1'], round: ['x', 'The nearest whole number'], sign: ['x', '-1, 0 or 1'], sin: ['x', 'Sine of an angle in radians'],
  sinh: ['x', 'Hyperbolic sine'], sqrt: ['x', 'Square root'], tan: ['x', 'Tangent of an angle in radians'], tanh: ['x', 'Hyperbolic tangent']
};
const mathEntry = (name) => {
  const [values, detail] = MATH[name] ?? ['x', ''];
  const commas = values.replace(/[^,]/g, '').replaceAll(',', ', ');
  return entry(`math.${name}(${values})`, `result = math.${name}(${values ? `|${commas}` : ''})`, detail);
};

const variables = () => [
  entry('name = value', 'name = |', 'A variable for all scripts of the page'),
  entry('o!name = value', 'o!name = |', 'Only for this script'),
  entry('l!name = value', 'l!name = |', 'Only for this run of the event'),
  entry('name += 1', 'name += 1|', 'Also -= *= /= %= **='),
  entry('"Hi {name}"', 'text = "Hi {|}"', 'A text with a variable in it'),
  entry('encoded("words")', 'text = encoded("|")', 'Harmless words of your own that Roblox censors by mistake, written as numbers. The page needs a decoder for it'),
  entry('del name', 'del |', 'Removes a variable'),
  ...inCategory(COMMANDS, 'variables', commandEntry),
  ...MATH_FUNCTIONS.map(mathEntry),
  entry('math_call(name, value)', 'result = math_call(|, )', 'Runs the math function whose name is in a variable. With a fixed name write math.name(…): the game refuses it in this block.')
];

const looks = () => [
  entry('page.box.property = value', 'page.| = ', 'Changes an element. The properties are at the end of this list'),
  entry('value = page.box.property', 'value = page.|', 'Reads what an element looks like'),
  entry('page.box.attributes["key"] = value', 'page.|.attributes["key"] = ', 'Keeps a value on an element'),
  ...inCategory(METHODS, 'looks', methodEntry)
];

const functions = () => [
  entry('name(value)', '|()', 'Runs a function'),
  entry('result = name(value)', 'result = |()', 'Runs a function and keeps what it returns'),
  entry('spawn name(value)', 'spawn |()', 'Runs a function without waiting for it'),
  entry('return value', 'return |', 'Ends the function and gives a value back')
];

const tables = () => [
  entry('list = [1, 2, 3]', 'list = [|]', 'A table with entries in order, the first one is number 1'),
  entry('table = {"name": "Mia"}', 'table = {"|": ""}', 'A table with names'),
  entry('encoded(["a", "b", "c"])', 'list = encoded(["|"])', 'A long list of words in three blocks. The page needs a decoder for it'),
  entry('table["name"] = value', 'table["|"] = ', 'Also reads: value = table["name"]'),
  entry('del table["name"]', 'del table["|"]', 'Removes an entry'),
  ...inCategory(METHODS, 'tables', methodEntry),
  ...inCategory(COMMANDS, 'tables', commandEntry)
];

const cookies = () => [
  entry('cookies["name"] = value', 'cookies["|"] = ', 'Kept for the next visit'),
  entry('value = cookies["name"]', 'value = cookies["|"]', 'Reads it'),
  entry('del cookies["name"]', 'del cookies["|"]', 'Deletes it')
];

const audio = () => [
  ...inCategory(COMMANDS, 'audio', commandEntry),
  entry('sound.volume = 0.5', 'sound.volume = |', 'Changes the volume of a sound'),
  entry('sound.speed = 1', 'sound.speed = |', 'Changes the speed of a sound'),
  ...inCategory(METHODS, 'audio', methodEntry)
];

/** Ways to say what doesn't fit into a word. */
const special = () => [
  entry('page.box', 'page.|', 'An element by its name'),
  entry('page["my box"]', 'page["|"]', 'An element whose name is not one word, or its ID'),
  entry('page.box.property[name] = value', 'page.|.property[] = ', 'A property whose name is in a variable, as CatWeb writes it: "Text Color"'),
  entry('object("{found}")', 'object("{|}")', 'An element that a variable holds, where only an element fits'),
  entry('var("my name")', 'var("|")', 'A variable whose name is not one word'),
  entry('call("my function", value)', 'call("|")', 'Runs a function whose name is not one word'),
  entry('table["run"] = function(greet)', 'table["|"] = function()', 'Puts a function into a table'),
  entry('# note', '# |', 'A comment. Inside of an event it becomes a block of its own')
];

const OWN = { events, logic: flow, loops, variables, looks, functions, tables, cookies, audio };

/** @returns {Array<{id: string, name: string, entries: Array<{code: string, insert: string, detail: string}>}>} */
export function guide() {
  const sections = Object.keys(CATEGORIES).map((id) => ({
    id,
    name: CATEGORIES[id].name,
    entries: OWN[id]?.() ?? [...inCategory(COMMANDS, id, commandEntry), ...inCategory(METHODS, id, methodEntry)]
  }));
  sections.push({ id: 'special', name: 'Names', entries: special() });
  sections.push({ id: 'properties', name: 'Properties', entries: PROPERTY_CODES.map((code) => entry(`page.box.${code}`, `page.|.${code} = `, propertyFromCode(code))) });
  return sections.filter((section) => section.entries.length);
}
