/**
 * Tells the code editor what every piece of the code is, so it can be coloured.
 */

import { BUILT_IN } from './code_commands.js';
import { tokenize } from './code_parser.js';

const KEYWORDS = new Set([
  'when', 'def', 'if', 'elif', 'else', 'for', 'in', 'while', 'forever', 'repeat', 'break', 'return', 'pass', 'del',
  'and', 'or', 'not', 'nor', 'xor', 'spawn', 'try'
]);
const CONSTANTS = new Set(['true', 'false', 'none', 'True', 'False', 'None']);
const ROOTS = new Set(['page', 'site', 'script', 'cookies', 'math']);

/**
 * @returns {Array<{from: number, to: number, type: string}>} In order, without the gaps.
 *   Types: keyword, constant, root, element, event, property, command, function, local,
 *   variable, number, string, reference, comment, json, operator
 */
export function highlight(text) {
  const { tokens } = tokenize(text);
  const marks = [];
  const add = (from, to, type) => {
    if (to > from) marks.push({ from, to, type });
  };
  const visible = tokens.filter((token) => !['newline', 'indent', 'dedent', 'end'].includes(token.type));
  let head = null; // 'when' or 'def' while its line is read
  visible.forEach((token, i) => {
    const before = visible[i - 1];
    const after = visible[i + 1];
    if (!before || /[\n]/.test(text.slice(before.to, token.from)) || before.type === 'comment') head = null;
    switch (token.type) {
      case 'comment':
      case 'note':
        add(token.from, token.to, 'comment');
        return;
      case 'number': add(token.from, token.to, 'number'); return;
      case 'json': add(token.from, token.to, 'json'); return;
      case 'op': add(token.from, token.to, 'operator'); return;
      case 'string': {
        // Variables inside of a text stand out
        const literal = text.slice(token.from, token.to);
        let at = 0;
        for (const match of literal.matchAll(/(?<!\\)\{[^{}\s"',=\\]+\}/g)) {
          add(token.from + at, token.from + match.index, 'string');
          add(token.from + match.index, token.from + match.index + match[0].length, 'reference');
          at = match.index + match[0].length;
        }
        add(token.from + at, token.to, 'string');
        return;
      }
      default:
    }
    const name = token.value;
    const isCall = after?.type === 'op' && after.value === '(';
    if (before?.value === '.' && before.type === 'op') {
      const root = visible[i - 2];
      if (root?.value === 'page' && visible[i - 3]?.value !== '.') add(token.from, token.to, 'element');
      else if (head === 'when' && after?.value !== '.') add(token.from, token.to, 'event');
      else add(token.from, token.to, isCall ? 'command' : 'property');
      return;
    }
    if (KEYWORDS.has(name)) {
      if (name === 'when' || name === 'def') head = name;
      add(token.from, token.to, 'keyword');
    } else if (CONSTANTS.has(name)) add(token.from, token.to, 'constant');
    else if (ROOTS.has(name)) add(token.from, token.to, 'root');
    else if (head === 'when' && before?.value === 'when') add(token.from, token.to, after?.value === '.' ? 'variable' : 'event');
    else if (head === 'def' && before?.value === 'def') add(token.from, token.to, 'function');
    else if (isCall) add(token.from, token.to, BUILT_IN.has(name) ? 'command' : 'function');
    else if (after?.type === 'op' && after.value === '=' && insideCall(visible, i)) add(token.from, token.to, 'property');
    else add(token.from, token.to, /^[lo]!/.test(name) ? 'local' : 'variable');
  });
  return marks;
}

/** True for `time` in tween(…, time=0.3) */
function insideCall(tokens, i) {
  let depth = 0;
  for (let k = i - 1; k >= 0 && i - k < 200; k--) {
    const { type, value } = tokens[k];
    if (type !== 'op') continue;
    if (value === ')' || value === ']' || value === '}') depth++;
    else if (value === '(' || value === '[' || value === '{') {
      if (depth === 0) return value === '(';
      depth--;
    }
  }
  return false;
}
