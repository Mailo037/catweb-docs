/**
 * Reads page code: text -> syntax tree.
 *
 *   site(title="Shop", background=#0f0f11)
 *
 *   Frame card(size=(320, auto), fill=#18181b, corner=12, layout=column, gap=8):
 *       Text("Sword", font_size=20)
 *       Button buy("Buy", size=(100%, 40))
 *
 *   script main:
 *       when page.buy.pressed:
 *           coins -= 20
 *
 * One line is one element, and what is indented below it lies inside of it. The body of a
 * script is CatWeb Code and is only cut out here, see scripting/code_compiler.js. Elements that
 * lie inside of a script follow it below the line "inside:".
 *
 * Every node carries `from`, its place in the text. A mistake is noted in `errors`, and reading
 * goes on with the next line.
 */

const TAB = 4;
const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
/** Also "cell_$i" and "cell_${i + 1}" */
const ELEMENT_NAME = /(?:\$\{[^}\n]*\}|[\p{L}\p{N}_$])+/uy;
const CLASS_NAME = /[\p{L}_][\p{L}\p{N}_]*(?:\?[a-z]+)?/uy;
const NUMBER = /\d+(?:\.\d+)?|\.\d+/y;
const COLOR = /#(?:[\da-fA-F]{8}|[\da-fA-F]{6}|[\da-fA-F]{3})(?![\p{L}\p{N}_])/uy;
const COMPARE = ['==', '!=', '<=', '>=', '<', '>'];
/** Deeper than any real page, and far from the end of the stack */
const DEEPEST = 100;

/** A mistake in page code. `file` is the one it is in, '' for the main one. */
export class PageError extends Error {
  constructor(message, from, file = '') {
    super(message);
    this.from = from;
    this.file = file;
  }
}

/**
 * @param {string} text
 * @param {string} [file] - Name of an included file
 * @returns {{ body: object[], errors: PageError[], text: string, file: string }}
 */
export function parsePage(text, file = '') {
  const parser = new Parser(String(text).replace(/\r\n?/g, '\n'), file);
  const body = file && parser.isOnlyScript() ? [parser.wholeScript()] : parser.block(-1, 0);
  return { body, errors: parser.errors, text: parser.text, file };
}

/** One value on its own, such as what is between "${" and "}" in a text. */
export function parseValue(text, fail) {
  const parser = new Parser(text, '');
  try {
    const value = parser.value();
    parser.spaces();
    if (parser.at === text.length) return value;
  } catch (error) {
    if (!(error instanceof PageError)) throw error;
  }
  return fail(`\${${text}} can’t be worked out`);
}

/** Line and column of a place, both from 1. */
export function lineOf(text, at) {
  const before = text.slice(0, Math.max(0, at));
  const line = before.split('\n').length;
  return { line, column: before.length - before.lastIndexOf('\n') };
}

class Parser {
  constructor(text, file) {
    this.text = text;
    this.file = file;
    this.at = 0;
    this.errors = [];
  }

  fail(message, from = this.at) {
    throw new PageError(message, from, this.file);
  }

  /* ============================================================
   * LINES AND BLOCKS
   * ============================================================ */

  /** Goes to the first word of the next line that says something. Returns its indentation, -1 at the end. */
  nextLine() {
    for (;;) {
      let indent = 0;
      let at = this.at;
      for (; this.text[at] === ' ' || this.text[at] === '\t'; at++) indent += this.text[at] === '\t' ? TAB - (indent % TAB) : 1;
      if (at >= this.text.length) {
        this.at = at;
        return -1;
      }
      if (this.text[at] !== '\n' && this.text[at] !== '#') {
        this.wordAt = at;
        return indent;
      }
      this.skipLine(at);
    }
  }

  skipLine(from = this.at) {
    const end = this.text.indexOf('\n', from);
    this.at = end < 0 ? this.text.length : end + 1;
  }

  /** Does the file begin with `when` or `def`, without the line "script name:" above it? */
  isOnlyScript() {
    const isScript = this.nextLine() >= 0 && /^(?:when|def)\b/.test(this.text.slice(this.wordAt, this.wordAt + 5));
    this.at = 0;
    return isScript;
  }

  /** Such a file is one script, called like the file: shop.catweb becomes shop_script, so that an element can be called shop. */
  wholeScript() {
    const name = this.file.split('/').at(-1).replace(/\.\w+$/, '').replace(/[^\p{L}\p{N}_]+/gu, '_');
    this.nextLine();
    return { from: this.wordAt, type: 'script', name: `${name}_script`, args: [], code: this.code(-1) };
  }

  /** All statements that are further right than `outer`. */
  block(outer, depth) {
    const body = [];
    let inner = null;
    for (;;) {
      const start = this.at;
      const indent = this.nextLine();
      if (indent <= outer) {
        this.at = start;
        return body;
      }
      const from = this.wordAt;
      try {
        if (depth > DEEPEST) this.fail('This is nested too deep', from);
        inner ??= indent;
        if (indent !== inner) this.note(indent > inner ? 'This line is further right than the one above, but nothing above it ends with ":"' : 'This line doesn’t line up with the ones above it', from);
        this.at = from;
        const node = this.statement(indent, depth);
        if (node) body.push(node);
      } catch (error) {
        if (!(error instanceof PageError)) throw error;
        this.errors.push(error);
        // What is inside of a broken line would only give more errors
        this.at = Math.max(this.at, from);
        this.skipLine();
        this.skipBlock(indent);
      }
    }
  }

  note(message, from) {
    this.errors.push(new PageError(message, from, this.file));
  }

  skipBlock(outer) {
    for (;;) {
      const start = this.at;
      if (this.nextLine() <= outer) {
        this.at = start;
        return;
      }
      this.skipLine(this.wordAt);
    }
  }

  /** The end of a line, and with a ":" what is inside. Null without one. */
  rest(indent, depth) {
    this.spaces();
    if (this.text[this.at] !== ':') {
      this.endOfLine();
      return null;
    }
    this.at++;
    this.endOfLine();
    return this.block(indent, depth + 1);
  }

  /** The same for a line that makes no sense without a block. */
  needBody(indent, depth, what) {
    const body = this.rest(indent, depth);
    if (!body) this.fail(`${what} has to end with ":"`);
    return body;
  }

  endOfLine() {
    this.spaces();
    const ch = this.text[this.at];
    if (ch !== undefined && ch !== '\n' && ch !== '#') {
      const word = /^\S+/.exec(this.text.slice(this.at, this.at + 24))[0];
      this.fail(ch === '{' ? 'Blocks have no braces here. End the line with ":" and indent what is inside' : `“${word}” doesn’t belong here. Every element needs a line of its own`);
    }
    this.skipLine();
  }

  statement(indent, depth) {
    const from = this.at;
    const word = this.match(CLASS_NAME);
    if (!word) this.fail('A line starts with an element such as Frame, Text or Button');
    const node = { from };

    switch (word) {
      case 'for': {
        const names = [this.name('the name of the loop variable')];
        while (this.take(',')) names.push(this.name('another name'));
        if (!this.takeWord('in')) this.fail('Write it as: for name in values:');
        return { ...node, type: 'for', names, list: this.listWithoutBrackets(), body: this.needBody(indent, depth, '“for”') };
      }
      case 'if': {
        const branches = [{ test: this.value(), body: this.needBody(indent, depth, '“if”') }];
        let otherwise = null;
        for (;;) {
          const before = this.at;
          const same = this.nextLine() === indent;
          if (same) this.at = this.wordAt;
          const next = same ? this.match(NAME) : null;
          if (next === 'elif') branches.push({ test: this.value(), body: this.needBody(indent, depth, '“elif”') });
          else if (next === 'else') {
            otherwise = this.needBody(indent, depth, '“else”');
            break;
          } else {
            this.at = before;
            break;
          }
        }
        return { ...node, type: 'if', branches, otherwise };
      }
      case 'elif':
      case 'else':
        return this.fail(`“${word}” needs an “if” above it`, from);
      case 'slot':
        this.endOfLine();
        return { ...node, type: 'slot' };
      case 'include': {
        this.spaces();
        const file = this.string();
        if (file === null) this.fail('Write it as: include "shop.catweb"');
        this.endOfLine();
        return { ...node, type: 'include', file };
      }
      case 'component': {
        const name = this.name('a name for the component');
        const params = this.params();
        return { ...node, type: 'component', name, params, body: this.needBody(indent, depth, '“component”') };
      }
      case 'style': {
        this.spaces();
        const name = this.match(CLASS_NAME) ?? this.fail('A style needs a name: style card(fill=#18181b)');
        const args = this.args() ?? this.fail('A style needs its values in parentheses: style card(fill=#18181b)');
        this.endOfLine();
        return { ...node, type: 'style', name, args };
      }
      case 'script': {
        this.spaces();
        const name = this.match(ELEMENT_NAME) ?? '';
        const args = this.args() ?? [];
        this.spaces();
        if (!this.take(':')) this.fail('A script has to end with ":", and its code is indented below it');
        this.endOfLine();
        return { ...node, type: 'script', name, args, code: this.code(indent), inside: this.insideScript(indent, depth) };
      }
      case 'when':
      case 'def':
        return this.fail(`“${word}” belongs into a script. Indent it, so that it lies inside of the line “script main:”`, from);
      case 'pass':
        this.endOfLine();
        return null;
      default:
    }

    this.spaces();
    if (this.text[this.at] === '=' && this.text[this.at + 1] !== '=') {
      this.at++;
      const value = this.value();
      this.endOfLine();
      return { ...node, type: 'set', name: word, value };
    }
    if (word === 'inside' && this.text[this.at] === ':') this.fail('“inside:” belongs directly behind a script, as far to the left as the line “script main:”', from);
    const nameAt = this.at;
    const name = this.match(ELEMENT_NAME) ?? '';
    const args = this.args() ?? [];
    return { ...node, type: 'element', cls: word, name, nameAt, args, body: this.rest(indent, depth) };
  }

  /** The elements below "inside:", or null when the script isn't followed by it. */
  insideScript(indent, depth) {
    const start = this.at;
    if (this.nextLine() === indent) {
      this.at = this.wordAt;
      if (this.match(CLASS_NAME) === 'inside' && this.spaces() && this.text[this.at] === ':') return this.rest(indent, depth);
    }
    this.at = start;
    return null;
  }

  /** The body of a script, moved to the left, and where its lines were. */
  code(outer) {
    const lines = [];
    let open = '';
    let cut = null;
    while (this.at < this.text.length) {
      const from = this.at;
      const end = this.text.indexOf('\n', from);
      const line = this.text.slice(from, end < 0 ? undefined : end);
      if (open) lines.push({ text: line, from });
      else if (!line.trim()) lines.push({ text: '', from });
      else {
        const lead = /^[ \t]*/.exec(line)[0];
        const indent = [...lead].reduce((sum, ch) => sum + (ch === '\t' ? TAB - (sum % TAB) : 1), 0);
        if (indent <= outer) break;
        cut ??= indent;
        // Less than the first line: the compiler says what is wrong with it
        lines.push({ text: ' '.repeat(Math.max(0, indent - cut)) + line.slice(lead.length), from: from + lead.length - Math.max(0, indent - cut) });
      }
      open = openText(line, open);
      this.at = end < 0 ? this.text.length : end + 1;
    }
    while (lines.length && !lines.at(-1).text) lines.pop();
    return lines;
  }

  /* ============================================================
   * WORDS
   * ============================================================ */

  match(pattern) {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.text);
    if (!found) return null;
    this.at += found[0].length;
    return found[0];
  }

  /** Spaces on the same line. */
  spaces() {
    while (this.text[this.at] === ' ' || this.text[this.at] === '\t') this.at++;
    return true;
  }

  /** Spaces, and inside of brackets also line breaks and comments. */
  gap() {
    if (!this.depth) return this.spaces();
    for (;;) {
      while (/\s/.test(this.text[this.at] ?? '')) this.at++;
      if (this.text[this.at] !== '#') return true;
      while (this.at < this.text.length && this.text[this.at] !== '\n') this.at++;
    }
  }

  take(sign) {
    this.gap();
    if (!this.text.startsWith(sign, this.at)) return false;
    this.at += sign.length;
    return true;
  }

  takeWord(word) {
    this.gap();
    return this.wordHere(word);
  }

  wordHere(word) {
    NAME.lastIndex = this.at;
    if (NAME.exec(this.text)?.[0] !== word) return false;
    this.at += word.length;
    return true;
  }

  name(what) {
    this.gap();
    return this.match(NAME) ?? this.fail(`Here ${what} is missing`);
  }

  /** Takes a sign that is right here. */
  signHere(sign) {
    if (this.text[this.at] !== sign) return false;
    this.at++;
    return true;
  }

  /**
   * Runs `read` between brackets, where a line may go on below. The opening one is taken already.
   * @param {boolean} [named] - Every item begins with a name, so a # begins a comment
   */
  inside(close, read, named = false) {
    const from = this.at - 1;
    this.depth = (this.depth ?? 0) + 1;
    if (this.depth > DEEPEST) this.fail('This is nested too deep');
    try {
      const items = [];
      for (;;) {
        this.lead(named);
        if (this.at >= this.text.length) this.fail(`This “${this.text[from]}” is never closed`, from);
        if (this.signHere(close)) return items;
        items.push(read());
        this.gap();
        if (this.take(close)) return items;
        if (!this.take(',')) {
          if (this.at >= this.text.length) this.fail(`This “${this.text[from]}” is never closed`, from);
          this.fail(`A comma or “${close}” is missing here`);
        }
      }
    } finally {
      this.depth--;
    }
  }

  /** ("text", key=value, …), or null without parentheses. */
  args() {
    this.spaces();
    if (this.text[this.at] !== '(') return null;
    this.at++;
    return this.inside(')', () => {
      const from = this.at;
      const key = this.match(NAME);
      if (key) {
        this.gap();
        if (this.text[this.at] === '=' && this.text[this.at + 1] !== '=') {
          this.at++;
          return { key, value: this.value(), from };
        }
        if (this.text[this.at] === ':') this.fail(`Write ${key}=… instead of ${key}: …`);
        this.at = from;
      }
      return { key: null, value: this.value(), from };
    }, true);
  }

  params() {
    this.spaces();
    if (!this.take('(')) return [];
    return this.inside(')', () => {
      const name = this.name('a name');
      return { name, fallback: this.take('=') ? this.value() : null };
    }, true);
  }

  /* ============================================================
   * VALUES
   * ============================================================ */

  /** `a if test else b`, and everything simpler. */
  value() {
    this.nesting = (this.nesting ?? 0) + 1;
    try {
      if (this.nesting > DEEPEST) this.fail('This is nested too deep');
      const from = this.at;
      const yes = this.or();
      if (!this.takeWord('if')) return yes;
      const test = this.or();
      if (!this.takeWord('else')) this.fail('“else” is missing: a if test else b');
      return { type: 'choose', test, yes, no: this.value(), from };
    } finally {
      this.nesting--;
    }
  }

  /** `"A", "B"` after `in` is a list, too. */
  listWithoutBrackets() {
    const from = this.at;
    const first = this.value();
    if (!this.take(',')) return first;
    const items = [first];
    do items.push(this.value()); while (this.take(','));
    return { type: 'list', items, from };
  }

  or() {
    let left = this.and();
    for (let from = this.at; this.takeWord('or'); from = this.at) left = { type: 'logic', op: 'or', left, right: this.and(), from };
    return left;
  }

  and() {
    let left = this.not();
    for (let from = this.at; this.takeWord('and'); from = this.at) left = { type: 'logic', op: 'and', left, right: this.not(), from };
    return left;
  }

  not() {
    this.lead();
    const from = this.at;
    if (this.wordHere('not')) return { type: 'not', value: this.not(), from };
    return this.comparison();
  }

  comparison() {
    const left = this.sum();
    this.gap();
    const from = this.at;
    const op = COMPARE.find((sign) => this.take(sign)) ?? (this.takeWord('in') ? 'in' : null);
    return op ? { type: 'compare', op, left, right: this.sum(), from } : left;
  }

  sum() {
    let left = this.product();
    for (;;) {
      this.gap();
      const from = this.at;
      const op = this.take('+') ? '+' : this.take('-') ? '-' : null;
      if (!op) return left;
      left = { type: 'math', op, left, right: this.product(), from };
    }
  }

  product() {
    let left = this.sign();
    for (;;) {
      this.gap();
      const from = this.at;
      const op = ['//', '*', '/', '%'].find((sign) => this.take(sign));
      if (!op) return left;
      left = { type: 'math', op, left, right: this.sign(), from };
    }
  }

  sign() {
    this.lead();
    const from = this.at;
    if (this.signHere('-')) return { type: 'negative', value: this.sign(), from };
    const value = this.single();
    // "50%" is half of the element around it, "50 % 8" is what is left of a division
    if (this.text[this.at] === '%' && ['number', 'group'].includes(value.type)) {
      this.at++;
      return { type: 'percent', value, from };
    }
    return value;
  }

  single() {
    const from = this.at;
    const color = this.match(COLOR);
    if (color) return { type: 'color', value: color, from };
    const text = this.string();
    if (text !== null) return { type: 'text', value: text, from };
    const number = this.match(NUMBER);
    if (number) {
      if (/[\p{L}_]/u.test(this.text[this.at] ?? '')) this.fail(`Write ${number} without “${this.match(NAME)}”. Numbers are pixels, and 50% is a share`, from);
      return { type: 'number', value: Number(number), from };
    }
    if (this.signHere('[')) return { type: 'list', items: this.inside(']', () => this.stop()), from };
    if (this.signHere('{')) {
      return {
        type: 'table',
        entries: this.inside('}', () => {
          const key = this.string() ?? this.match(NAME) ?? this.match(NUMBER) ?? this.fail('A name in quotes belongs here');
          if (!this.take(':')) this.fail('Write it as {"name": value}');
          return [key, this.value()];
        }),
        from
      };
    }
    if (this.signHere('(')) {
      let comma = false;
      const items = this.inside(')', () => {
        const value = this.value();
        this.gap();
        comma ||= this.text[this.at] === ',';
        return value;
      });
      return items.length === 1 && !comma ? { type: 'group', value: items[0], from } : { type: 'tuple', items, from };
    }
    const word = this.match(NAME);
    if (word) {
      if (this.text[this.at] !== '(') return { type: 'word', name: word, from };
      this.at++;
      return { type: 'call', name: word, args: this.inside(')', () => this.value()), from };
    }
    if (this.text[this.at] === '#') this.fail('A color has 3 or 6 digits: #fff or #18181b');
    if (this.text[this.at] === '$') this.fail('Values are written without the dollar sign: i or i * 10. $i and ${i + 1} are only for texts, names of elements and scripts');
    return this.fail('A value is missing here');
  }

  /**
   * Like gap(), but for the place where a value begins: #fff is a color there and no comment.
   * @param {boolean} [named] - A name usually comes first here, so only a whole color on its own counts
   */
  lead(named = false) {
    for (;;) {
      while (this.depth ? /\s/.test(this.text[this.at] ?? '') : this.text[this.at] === ' ' || this.text[this.at] === '\t') this.at++;
      if (this.text[this.at] !== '#' || !this.depth) return;
      if (named ? /^#(?:[\da-f]{3}){1,2}\s*[,)]/i.test(this.text.slice(this.at, this.at + 40)) : /^#[\p{L}\p{N}]/u.test(this.text.slice(this.at, this.at + 2))) return;
      this.skipLine();
    }
  }

  /** In a list a value can have its place behind it: [#fff, #888 30%, #000] */
  stop() {
    const value = this.value();
    this.gap();
    if (!/[\d.]/.test(this.text[this.at] ?? '')) return value;
    return { type: 'stop', value, place: this.sign(), from: value.from };
  }

  /** "text", 'text' or """text""" over several lines. Null when there is none. */
  string() {
    const from = this.at;
    const quote = this.text.startsWith('"""', from) ? '"""' : /["']/.test(this.text[from] ?? '') ? this.text[from] : null;
    if (!quote) return null;
    let out = '';
    let at = from + quote.length;
    for (;;) {
      const ch = this.text[at];
      if (ch === undefined || (ch === '\n' && quote.length === 1)) this.fail('This text has no closing quote', from);
      if (this.text.startsWith(quote, at)) break;
      if (ch !== '\\') {
        out += ch;
        at++;
        continue;
      }
      const [all, sign, hex] = /^\\(?:([^u])|u\{([\da-fA-F]{1,6})\}|u([\da-fA-F]{4}))/s.exec(this.text.slice(at, at + 12)) ?? [];
      const code = all && sign === undefined ? parseInt(hex ?? all.slice(2), 16) : NaN;
      if (code <= 0x10ffff) out += String.fromCodePoint(code);
      else if (sign !== undefined && sign in ESCAPES) out += ESCAPES[sign];
      else {
        out += ch;
        at++;
        continue;
      }
      at += all.length;
    }
    this.at = at + quote.length;
    return out;
  }
}

const ESCAPES = { n: '\n', t: '\t', '"': '"', "'": "'", '\\': '\\', '\n': '' };

/** Goes through a line of a script. Returns the quotes of a text that goes on in the next line, or ''. */
export function openText(line, open = '') {
  let quote = open;
  for (let i = 0; i < line.length; i++) {
    if (quote) {
      if (line[i] === '\\' && quote.length === 1) i++;
      else if (line.startsWith(quote, i)) {
        i += quote.length - 1;
        quote = '';
      }
    } else if (line[i] === '#') break;
    else if (/^(?:"""|''')/.test(line.slice(i, i + 3))) {
      quote = line.slice(i, i + 3);
      i += 2;
    } else if (line[i] === '"' || line[i] === "'") quote = line[i];
  }
  return quote.length === 3 ? quote : '';
}
