/**
 * Where a JSON text goes wrong, in words. Browsers word this differently, and some of them
 * don't say the place at all.
 */

const SPACE = /[ \t\r\n]*/y;
const TOKEN = /(?<text>"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*")|(?<value>true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\w.+-])|(?<sign>[{}[\],:])/y;
const CLOSES = { '}': '{', ']': '[' };

/** @returns {{ position: number, line: number, column: number, message: string }|null} Null when there is no mistake */
export function findJsonError(text) {
  const found = firstError(text);
  if (!found) return null;
  const before = text.slice(0, found.position);
  return { ...found, line: before.split('\n').length, column: found.position - before.lastIndexOf('\n') };
}

function firstError(text) {
  /** Open lists and objects */
  const open = [];
  /** What has to come next: a value, a name, a colon, a comma or the end */
  let next = 'value';
  let comma = -1;
  let at = 0;
  const fail = (message, position = at) => ({ position, message });
  for (;;) {
    SPACE.lastIndex = at;
    at += SPACE.exec(text)[0].length;
    if (at >= text.length) return next === 'end' ? null : fail(open.length ? `A ${open.at(-1) === '{' ? '}' : ']'} is missing at the end` : 'There is no text');
    TOKEN.lastIndex = at;
    const token = TOKEN.exec(text)?.groups;
    if (!token) return fail(badToken(text, at));
    const { text: string, value, sign } = token;

    if (next === 'end') return fail('There is something after the end');
    if (sign === '}' || sign === ']') {
      if (open.at(-1) !== CLOSES[sign]) return fail(open.length ? `A ${open.at(-1) === '{' ? '}' : ']'} belongs here` : `This ${sign} closes nothing`);
      if (comma >= 0) return fail('There is a comma too many', comma);
      if (next === 'colon' || (next === 'value' && sign === '}')) return fail('A value is missing');
      open.pop();
      next = open.length ? 'comma' : 'end';
    } else if (next === 'comma') {
      if (sign !== ',') return fail('A comma is missing');
      comma = at;
      next = open.at(-1) === '{' ? 'name' : 'value';
      at++;
      continue;
    } else if (next === 'colon') {
      if (sign !== ':') return fail('A colon is missing');
      next = 'value';
    } else if (next === 'name') {
      if (!string) return fail(sign === ',' ? 'There is a comma too many' : 'A name in quotes belongs here');
      next = 'colon';
    } else if (sign === '{' || sign === '[') {
      open.push(sign);
      next = sign === '{' ? 'name' : 'value';
    } else if (sign) return fail(sign === ',' && comma >= 0 ? 'There is a comma too many' : 'A value is missing');
    else next = open.length ? 'comma' : 'end';
    comma = -1;
    at += (string ?? value ?? sign).length;
  }
}

function badToken(text, at) {
  if (text[at] === '"') return 'This text doesn’t end properly';
  if (text[at] === "'") return 'CatWeb only knows "double" quotes';
  if (text.startsWith('//', at) || text.startsWith('/*', at)) return 'Comments aren’t allowed in JSON';
  const word = /^[^\s,:{}[\]"]+/.exec(text.slice(at))?.[0] ?? text[at];
  return `“${word.length > 20 ? `${word.slice(0, 20)}…` : word}” needs quotes`;
}
