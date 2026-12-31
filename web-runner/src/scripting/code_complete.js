/**
 * Suggestions while code is typed.
 */

import {
  ACTION_BY_ID, ASSET_INFO, AVATAR_RESOLUTIONS, EVENT_BY_ID, MATH_FUNCTIONS, SOUND_PROPERTIES, TWEEN_DIRECTIONS, TWEEN_STYLES
} from './blocks.js';
import { CHECKS, COMMANDS, ELEMENT_TRIGGERS, METHODS, METHOD_CHECKS, TRIGGERS } from './code_commands.js';
import { PROPERTY_CODES, RESERVED, isIdentifier, propertyFromCode } from './code_names.js';
import { functionCode } from './code_compiler.js';
import { tokenize } from './code_parser.js';

const KEYS = ['E', 'Q', 'R', 'F', 'W', 'A', 'S', 'D', 'Space', 'Return', 'LeftShift', 'LeftControl', 'Tab', 'Backspace', 'Escape', 'Up', 'Down', 'Left', 'Right'];

/** `|` marks where the caret goes. */
const SNIPPETS = {
  top: [
    ['when loaded:', 'when loaded:\n    |', 'Runs once, as soon as the page is ready'],
    ['when page.….pressed:', 'when page.|.pressed:\n    ', 'Runs when a button is clicked'],
    ['when key("E"):', 'when key("|"):\n    ', 'Runs when a key is pressed'],
    ['when message:', 'when message:\n    |', 'Runs for a broadcast'],
    ['def …():', 'def |():\n    ', 'A function']
  ],
  line: [
    ['if …:', 'if |:\n    ', 'Only when something is true'],
    ['if … else …', 'if |:\n    \nelse:\n    ', 'One or the other'],
    ['elif …:', 'elif |:\n    ', 'Another try, when the if above was not true'],
    ['else:', 'else:\n    |', 'When the if above was not true'],
    ['for … in …:', 'for item in |:\n    ', 'Once per entry of a table'],
    ['for i in range(…):', 'for i in range(|):\n    ', 'Counts along'],
    ['repeat …:', 'repeat |:\n    ', 'A number of times'],
    ['while …:', 'while |:\n    ', 'As long as something is true'],
    ['forever:', 'forever:\n    |\n    wait(1)', 'Until break'],
    ['return', 'return |', 'Gives a value back'],
    ['break', 'break', 'Leaves the loop'],
    ['pass', 'pass', 'Does nothing, for a block that stays empty'],
    ['spawn …()', 'spawn |()', 'Runs a function in the background'],
    ['del …', 'del |', 'Removes a variable']
  ]
};

const call = (name, spec) => {
  const hint = ACTION_BY_ID.get(spec.id)?.hint ?? '';
  const required = spec.params.length - (spec.optional ?? 0);
  const params = spec.params.map((param, i) => (i < required ? param : `${param}?`)).join(', ');
  return { label: `${name}(${params})`, name, insert: spec.params.length ? `${name}(|)` : `${name}()`, kind: 'command', detail: hint };
};

const COMMAND_ITEMS = [...COMMANDS].filter(([, spec]) => !spec.legacy).map(([name, spec]) => call(name, spec));
const CHECK_ITEMS = [...CHECKS].map(([name, spec]) => call(name, spec));
const METHOD_ITEMS = [...METHODS].map(([name, spec]) => ({ ...call(name, spec), on: spec.on ?? 'element' }));
METHOD_ITEMS.find((item) => item.name === 'tween').insert = 'tween(|, time=0.3)';
METHOD_ITEMS.find((item) => item.name === 'tween').label = 'tween(position="…", time=0.3)';
const METHOD_CHECK_ITEMS = [...METHOD_CHECKS].map(([name, spec]) => ({ ...call(name, spec), on: 'element' }));
const MATH_ITEMS = MATH_FUNCTIONS.map((name) => ({ label: name, name, insert: ['pi', 'huge'].includes(name) ? `${name}()` : `${name}(|)`, kind: 'command', detail: 'math' }));

const value = (text, detail = '') => ({ label: text, name: text, insert: text, kind: 'value', detail });

/** Every variable a text uses, without those the caret is in. */
export function variablesIn(text, except = -1) {
  const names = new Set();
  const { tokens } = tokenize(text);
  tokens.forEach((token, i) => {
    if (token.type === 'string') {
      for (const match of token.value.matchAll(/\{((?:[lo]!)?[\p{L}\p{N}_]+)[}.]/gu)) if (isIdentifier(match[1].replace(/^[lo]!/, ''))) names.add(match[1]);
      return;
    }
    if (token.type !== 'name' || RESERVED.has(token.value) || (token.from <= except && except <= token.to)) return;
    const before = tokens[i - 1];
    const after = tokens[i + 1];
    if (before?.type === 'op' && before.value === '.') return;
    if (before?.type === 'name' && ['when', 'def'].includes(before.value)) return;
    if (after?.type === 'op' && after.value === '(') return;
    if (after?.type === 'op' && after.value === '=' && tokens[i - 1]?.type === 'op' && [',', '('].includes(tokens[i - 1].value)) return;
    names.add(token.value);
  });
  return names;
}

/**
 * @param {string} text
 * @param {number} pos - Where the caret is
 * @param {object} context
 * @param {import('../model/document.js').DocumentIndex} context.index
 * @param {Map<string, string[]>} [context.functions] - Name -> parameters
 * @param {Iterable<string>} [context.variables] - Names from the other scripts
 * @param {(node: object) => string[]} [context.propertiesOf] - Script properties an element has
 * @param {boolean} [context.asked] - Show what there is, also behind a word that is complete
 * @returns {{from: number, to: number, items: object[], sure: boolean}|null} Best match first. `|`
 *   in `insert` marks the place for the caret. Only when `sure`, the first one is likely to be
 *   what is being typed
 */
export function complete(text, pos, { index, functions = new Map(), variables = [], propertiesOf, asked = false } = {}) {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  const line = text.slice(lineStart, pos);
  const place = placeOf(line);
  if (place.comment) return null;
  const word = /(?:[lo]!)?[\p{L}\p{N}_]*$/u.exec(line)[0];
  const from = pos - word.length;
  const before = line.slice(0, line.length - word.length);
  const result = (items, start = from, typed = word, letters = 1) => {
    if (!asked && items.some((item) => isWritten(item, typed))) return null;
    const found = rank(items, typed);
    if (!found.length) return null;
    const sure = !typed || (typed.length >= letters && found[0].name.toLowerCase().startsWith(typed.toLowerCase()));
    return { from: start, to: pos, items: found, sure };
  };
  const elements = () => [...index.byAlias].map(([alias, nodes]) => ({
    label: alias,
    name: alias,
    insert: isIdentifier(alias) && !RESERVED.has(alias) ? alias : null,
    kind: 'element',
    detail: String(nodes[0].class ?? '').split('?')[0]
  }));
  const variableItems = () => [...new Set([...variablesIn(text, pos), ...variables])]
    .filter((name) => name !== '_' && (isIdentifier(name) || /^[lo]!/.test(name)))
    .map((name) => ({ label: name, name, insert: name, kind: 'variable', detail: name.startsWith('l!') ? 'local' : name.startsWith('o!') ? 'this script' : 'variable' }));

  // Inside of a text
  if (place.quote !== null) {
    const typed = line.slice(place.quote + 1);
    const head = line.slice(0, place.quote);
    const start = lineStart + place.quote + 1;
    const open = /\{((?:[lo]!)?[\p{L}\p{N}_]*)$/u.exec(typed);
    if (open) return result(variableItems().map((item) => ({ ...item, insert: `${item.name}}` })), pos - open[1].length, open[1]);
    const inText = (items) => result(items, start, typed);
    if (/\bpage\[$/.test(head)) return inText([...elements().map((item) => ({ ...item, insert: item.name }))]);
    if (/\bstyle\s*=\s*$/.test(head)) return inText(TWEEN_STYLES.map((name) => value(name)));
    if (/\bdirection\s*=\s*$/.test(head)) return inText(TWEEN_DIRECTIONS.map((name) => value(name)));
    if (/\bresolution\s*=\s*$|set_avatar\([^)]*,\s*$/.test(head)) return inText(AVATAR_RESOLUTIONS.map((name) => value(name)));
    if (/\b(?:key|key_down)\($/.test(head)) return inText(KEYS.map((name) => value(name)));
    if (/\bmouse_down\($/.test(head)) return inText(['left', 'middle', 'right'].map((name) => value(name)));
    if (/\basset_info\([^)]*,\s*$/.test(head)) return inText(ASSET_INFO.map((name) => value(name)));
    if (/\.sound\[$/.test(head)) return inText(SOUND_PROPERTIES.map((name) => value(name)));
    if (/\bcall\($/.test(head)) return inText([...functions.keys()].map((name) => value(name)));
    if (/\bcookies\[$/.test(head)) {
      const names = new Set([...text.matchAll(/\bcookies\["([^"\n]+)"\]/g)].map((match) => match[1]));
      names.delete(typed);
      return inText([...names].map((name) => value(name)));
    }
    return null;
  }
  if (/\p{N}$/u.test(word) && /^\p{N}/u.test(word)) return null;

  // Behind a dot
  const dot = /([\p{L}\p{N}_!\]")]+)\.$/u.exec(before);
  if (dot) {
    const root = /(?:^|[^\p{L}\p{N}_.!])((?:[lo]!)?[\p{L}_][\p{L}\p{N}_]*)\.$/u.exec(before)?.[1];
    if (root === 'page') {
      return result(elements().map((item) => (item.insert ? item : { ...item, insert: `["${item.name}"]`, cut: 1 })));
    }
    if (root === 'math') return result(MATH_ITEMS);
    if (root === 'script') return result([{ label: 'parent', name: 'parent', insert: 'parent', kind: 'element', detail: 'The element this script is in' }]);
    const node = elementBefore(before, index);
    if (/^\s*when\s/.test(before)) {
      return result([...ELEMENT_TRIGGERS].map(([name, id]) => ({ label: name, name, insert: `${name}:`, kind: 'event', detail: EVENT_BY_ID.get(id).hint })));
    }
    const known = node && propertiesOf ? new Set(propertiesOf(node)) : null;
    const properties = PROPERTY_CODES
      .filter((code) => !known || known.has(propertyFromCode(code)))
      .map((code) => ({ label: code, name: code, insert: code, kind: 'property', detail: propertyFromCode(code) }));
    const isElement = node || root === 'site';
    const methods = [...METHOD_ITEMS, ...METHOD_CHECK_ITEMS].filter((item) => !isElement || item.on === 'element');
    const extra = isElement ? [] : [
      { label: 'volume', name: 'volume', insert: 'volume', kind: 'property', detail: 'Volume of a sound' },
      { label: 'speed', name: 'speed', insert: 'speed', kind: 'property', detail: 'Speed of a sound' }
    ];
    return result([...properties, ...methods, ...extra, { label: 'attributes["…"]', name: 'attributes', insert: 'attributes["|"]', kind: 'property', detail: 'A value stored on the element' }]);
  }

  if (/^\s*when\s+$/.test(before)) {
    return result([
      ...[...TRIGGERS].filter(([, id]) => !EVENT_BY_ID.get(id).legacy).map(([name, id]) => ({ label: name, name, insert: `${name}:`, kind: 'event', detail: EVENT_BY_ID.get(id).hint })),
      { label: 'key("…")', name: 'key', insert: 'key("|"):', kind: 'event', detail: EVENT_BY_ID.get('2').hint },
      { label: 'page', name: 'page', insert: 'page.', kind: 'root', detail: 'Something happens to an element' },
      ...variableItems()
    ]);
  }
  if (/^\s*def\s+$/.test(before) || /^\s*def\s.*\($/.test(before)) return null;

  const snippet = ([label, insert, detail]) => ({ label, name: label, insert, kind: 'snippet', detail });
  if (before === '') return word ? result(SNIPPETS.top.map(snippet)) : null;
  const isStart = /^\s*$/.test(before);
  if (!word) return null;
  const functionItems = [...functions].map(([name, params]) => {
    const code = functionCode(name);
    return code
      ? { label: `${code}(${params.join(', ')})`, name: code, insert: params.length ? `${code}(|)` : `${code}()`, kind: 'function', detail: 'Function' }
      : { label: `call("${name}")`, name, insert: `call("${name}"${params.length ? ', |' : ''})`, kind: 'function', detail: 'Function' };
  });
  const roots = [
    { label: 'page', name: 'page', insert: 'page.', kind: 'root', detail: 'The elements of the page' },
    { label: 'site', name: 'site', insert: 'site', kind: 'root', detail: 'The page itself' },
    { label: 'script.parent', name: 'script', insert: 'script.parent', kind: 'root', detail: 'The element this script is in' },
    { label: 'cookies["…"]', name: 'cookies', insert: 'cookies["|"]', kind: 'root', detail: 'Values that are kept for the next visit' },
    { label: 'math', name: 'math', insert: 'math.', kind: 'root', detail: 'sin, sqrt, abs, max …' }
  ];
  const words = isStart ? [] : ['true', 'false', 'none', 'and', 'or', 'not', 'in'].map((name) => ({ label: name, name, insert: name, kind: 'keyword', detail: name === 'none' ? 'An empty text' : '' }));
  const commands = COMMAND_ITEMS.filter((item) => (isStart ? true : COMMANDS.get(item.name).outs.length || COMMANDS.get(item.name).inPlace !== undefined));
  // One letter can always be the name of a new variable
  return result([...(isStart ? SNIPPETS.line.map(snippet) : CHECK_ITEMS), ...variableItems(), ...functionItems, ...roots, ...commands, ...words], from, word, 2);
}

/** Is the caret in a text or a comment? `quote` is where the open text starts. */
function placeOf(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === line[quote]) quote = null;
    } else if (ch === '"' || ch === "'") quote = i;
    else if (ch === '#') return { comment: true, quote: null };
  }
  return { comment: false, quote };
}

/** The element in `page.name.` or `page["name"].` */
function elementBefore(before, index) {
  const match = /\bpage(?:\.([\p{L}_][\p{L}\p{N}_]*)|\["([^"\n]*)"\])\.$/u.exec(before);
  if (!match) return null;
  const name = match[1] ?? match[2];
  return index.byAlias.get(name)?.[0] ?? index.byId.get(name) ?? null;
}

/** Is there nothing left to add? `size` is a property, even if `absolute_size` is one too. */
function isWritten({ name, insert, kind }, typed) {
  if (kind === 'keyword') return name === typed.toLowerCase();
  return name === typed && insert !== null && insert.replace('|', '').trim() === typed;
}

function rank(items, typed) {
  const wanted = typed.toLowerCase();
  const scored = [];
  items.forEach((item, order) => {
    const name = item.name.toLowerCase();
    let score = -1;
    if (!wanted) score = 1;
    else if (name.startsWith(wanted)) score = 3;
    else if (name.includes(wanted)) score = 2;
    else if (wanted.length > 1 && isSubsequence(wanted, name)) score = 1;
    if (score < 0 || isWritten(item, typed)) return;
    scored.push({ item, score, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, 60).map(({ item }) => item);
}

function isSubsequence(part, text) {
  let i = 0;
  for (const ch of text) if (ch === part[i]) i++;
  return i === part.length;
}
