/**
 * Reads the code of a script: text -> tokens -> syntax tree.
 *
 * The language looks like Python. Blocks are indented, a line is a statement:
 *
 *   when page.start.pressed:
 *       score += 1
 *       if score > 9:
 *           page.title.text = "Done"
 *
 * Every node carries `from` and `to`, its place in the text. A mistake does not stop the
 * parser: it is noted in `errors`, and reading goes on with the next line.
 */

export class CodeError extends Error {
  constructor(message, from, to, severity = 'error') {
    super(message);
    this.from = from;
    this.to = to;
    this.severity = severity;
  }
}

const OPERATORS = ['**=', '++', '--', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '**', '//', '->',
  '+', '-', '*', '/', '%', '<', '>', '=', '(', ')', '[', ']', '{', '}', ',', ':', '.', ';', '!', '&', '|'];
const NAME = /[lo]![\p{L}\p{N}_]+|[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /\d+(?:\.\d+)?|\.\d+/y;
/** Entries of `[0] * 12` */
const MAX_REPEATED = 1000;
/** These take plain JSON between their parentheses. */
const JSON_CALLS = new Set(['block', 'event', 'json']);
const TAB = 4;
/** Words that stand between or behind values, so a line can start with them inside of brackets. */
const JOINTS = new Set(['if', 'else', 'and', 'or', 'nor', 'xor', 'in', 'not']);
/** Words that only start a statement. */
const STARTS = new Set(['when', 'def', 'if', 'elif', 'else', 'for', 'while', 'forever', 'repeat', 'return', 'break', 'pass', 'del', 'spawn']);

/* ============================================================
 * TOKENS
 * ============================================================ */

/**
 * @returns {{ tokens: object[], errors: CodeError[] }} Token types: name, number, string,
 *   json, op, comment, newline, indent, dedent, end
 */
export function tokenize(text) {
  const tokens = [];
  const errors = [];
  const indents = [0];
  let pos = 0;
  let depth = 0;       // open brackets; a line may go on inside of them
  let unclosed = false; // one of them has no end
  let lineStart = true;

  const add = (type, from, to, value) => tokens.push({ type, from, to, value });

  while (pos < text.length) {
    if (lineStart && depth === 0) {
      let width = 0;
      const from = pos;
      while (text[pos] === ' ' || text[pos] === '\t') width += text[pos++] === '\t' ? TAB - (width % TAB) : 1;
      const ch = text[pos];
      if (ch === undefined) break;
      if (ch === '\r' || ch === '\n') {
        pos += ch === '\r' && text[pos + 1] === '\n' ? 2 : 1;
        continue;
      }
      if (ch === '#') {
        const end = lineEnd(text, pos);
        tokens.push({ type: 'comment', from: pos, to: end, value: text.slice(pos + 1, end).replace(/^ /, '').replace(/\r$/, ''), width });
        pos = end + 1;
        continue;
      }
      lineStart = false;
      if (width > indents.at(-1)) {
        indents.push(width);
        add('indent', from, pos, width);
      } else if (width < indents.at(-1)) {
        while (width < indents.at(-1)) {
          indents.pop();
          add('dedent', pos, pos, width);
        }
        if (width !== indents.at(-1)) {
          errors.push(new CodeError('This line is not lined up with the lines above', from, pos));
          indents.push(width);
          add('indent', from, pos, width);
        }
      }
    }

    const ch = text[pos];
    if (ch === '\n' || ch === '\r') {
      const after = pos + (ch === '\r' && text[pos + 1] === '\n' ? 2 : 1);
      // A forgotten ")" is a mistake of this line, not of everything below it
      if (unclosed && !goesOn(text, after, tokens.at(-1))) depth = 0;
      if (depth === 0) {
        add('newline', pos, pos + 1);
        lineStart = true;
        unclosed = false;
      }
      pos = after;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      pos++;
      continue;
    }
    if (ch === '#') {
      const end = lineEnd(text, pos);
      add('note', pos, end);
      pos = end;
      continue;
    }
    if (ch === '\\' && /^\\\r?\n/.test(text.slice(pos, pos + 3))) {
      pos = text.indexOf('\n', pos) + 1;
      continue;
    }

    // Texts; f"…" is the same as "…", because every text may hold {variables}
    const prefixed = (ch === 'f' || ch === 'F') && (text[pos + 1] === '"' || text[pos + 1] === "'");
    if (ch === '"' || ch === "'" || prefixed) {
      const from = pos;
      if (prefixed) pos++;
      const read = readString(text, pos);
      if (read.error) errors.push(new CodeError('This text has no closing quote', from, read.to));
      add('string', from, read.to, read.value);
      if (prefixed) tokens.at(-1).format = true;
      pos = read.to;
      continue;
    }

    NUMBER.lastIndex = pos;
    const number = NUMBER.exec(text);
    if (number) {
      const to = pos + number[0].length;
      NAME.lastIndex = to;
      const glued = NAME.exec(text);
      if (glued) errors.push(new CodeError('A name cannot start with a digit', pos, to + glued[0].length));
      add('number', pos, glued ? to + glued[0].length : to, number[0]);
      pos = glued ? to + glued[0].length : to;
      continue;
    }

    NAME.lastIndex = pos;
    const name = NAME.exec(text);
    if (name) {
      const to = pos + name[0].length;
      const open = /^\s*\(/.exec(text.slice(to, to + 8));
      if (open && JSON_CALLS.has(name[0]) && tokens.at(-1)?.value !== '.') {
        const start = to + open[0].length;
        const end = jsonEnd(text, start);
        let value;
        try {
          value = JSON.parse(text.slice(start, end));
        } catch {
          errors.push(new CodeError(`${name[0]}(…) takes JSON`, pos, Math.min(end + 1, text.length)));
        }
        add('json', pos, Math.min(end + 1, text.length), { call: name[0], json: value });
        pos = Math.min(end + 1, text.length);
        continue;
      }
      add('name', pos, to, name[0]);
      pos = to;
      continue;
    }

    const op = OPERATORS.find((candidate) => text.startsWith(candidate, pos));
    if (!op) {
      const code = text.codePointAt(pos);
      const symbol = String.fromCodePoint(code);
      errors.push(new CodeError(`"${symbol}" does not belong here`, pos, pos + symbol.length));
      pos += symbol.length;
      continue;
    }
    if ('([{'.includes(op)) {
      depth++;
      unclosed ||= !isClosed(text, pos + 1);
    } else if (')]}'.includes(op)) depth = Math.max(0, depth - 1);
    add('op', pos, pos + op.length, op);
    pos += op.length;
  }

  if (tokens.length && !['newline', 'comment'].includes(tokens.at(-1).type)) add('newline', text.length, text.length);
  while (indents.length > 1) {
    indents.pop();
    add('dedent', text.length, text.length, 0);
  }
  add('end', text.length, text.length);
  return { tokens, errors };
}

function lineEnd(text, pos) {
  const end = text.indexOf('\n', pos);
  return end < 0 ? text.length : end;
}

/** Is there an end for a bracket, before the next event starts? `pos` is behind the bracket. */
function isClosed(text, pos) {
  let depth = 0;
  for (let i = pos; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") i = readString(text, i).to - 1;
    else if (ch === '#') i = lineEnd(text, i) - 1;
    else if (ch === '\n' && /^(?:when|def)\b/.test(text.slice(i + 1, i + 6))) return false;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch) && depth-- === 0) return true;
  }
  return false;
}

/** Can the next line belong to what is still open at the end of this one? */
function goesOn(text, pos, last) {
  const ahead = /^(?:[ \t]*(?:#[^\n]*)?\r?\n)*[ \t]*(?:([\p{L}_]\w*)|(["'])|(\d)|(\S))?/u.exec(text.slice(pos));
  const [, word, quote, digit, sign] = ahead;
  const isValue = ['number', 'string', 'json'].includes(last.type) || (last.type === 'name' && !JOINTS.has(last.value)) || (last.type === 'op' && ')]}'.includes(last.value));
  if (!isValue) return Boolean(sign || quote || digit || (word && !STARTS.has(word)));
  return Boolean(sign || JOINTS.has(word) || (quote && last.type === 'string'));
}

/** Reads a literal. Only the quote itself can be escaped, everything else is for CatWeb. */
function readString(text, pos) {
  const quote = text[pos];
  if (text.startsWith(quote.repeat(3), pos)) {
    const end = text.indexOf(quote.repeat(3), pos + 3);
    if (end < 0) return { value: text.slice(pos + 3), to: text.length, error: true };
    return { value: text.slice(pos + 3, end), to: end + 3 };
  }
  let value = '';
  for (let i = pos + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === quote) return { value, to: i + 1 };
    if (ch === '\n' || ch === '\r') return { value, to: i, error: true };
    if (ch === '\\' && i + 1 < text.length && text[i + 1] !== '\n') {
      i++;
      value += text[i] === quote ? quote : `\\${text[i]}`;
    } else {
      value += ch;
    }
  }
  return { value, to: text.length, error: true };
}

/** Position of the ")" that closes a JSON argument. */
function jsonEnd(text, pos) {
  let depth = 0;
  let inString = false;
  for (let i = pos; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch) && depth-- === 0) return i;
  }
  return text.length;
}

/* ============================================================
 * SYNTAX TREE
 * ============================================================ */

/** Names people know from other languages, and what they are here. */
const HINTS = {
  function: 'Write "def name():" to define a function',
  func: 'Write "def name():" to define a function',
  local: 'Local variables start with l!, for example l!count = 0',
  let: 'Just write the name: count = 0',
  const: 'Just write the name: count = 0',
  switch: 'Use if, elif and else',
  match: 'Use if, elif and else',
  import: 'Nothing has to be imported',
  class: 'CatWeb has no classes. Use a table: {"name": "Cat"}',
  continue: 'CatWeb has no continue. Put the rest of the loop into an if',
  global: 'Variables are global already. l! makes one local, o! keeps it in this script',
  lambda: 'Use def to define a function',
  end: 'No "end" here. A block ends where the indentation ends'
};

/**
 * @param {string} text
 * @returns {{ events: object[], parts: Array<{from: number, to: number}>, errors: CodeError[], notes: number }}
 *   `parts` are the places of all events, also of those that can't be read. `notes` counts
 *   the comments that no block can hold
 */
export function parseCode(text) {
  const { tokens, errors } = tokenize(text);
  return new Parser(text, tokens, errors).program();
}

class Parser {
  constructor(text, tokens, errors) {
    this.text = text;
    this.errors = errors;
    this.tokens = tokens.filter((token) => token.type !== 'note');
    this.pos = 0;
    this.notes = tokens.length - this.tokens.length;
    this.loops = 0;
    /** Indentation of the block that is being read */
    this.width = 0;
  }

  get token() {
    return this.tokens[this.pos];
  }

  next() {
    return this.tokens[this.pos++];
  }

  is(type, value) {
    const token = this.token;
    return token.type === type && (value === undefined || token.value === value);
  }

  op(value) {
    return this.is('op', value);
  }

  word(value) {
    return this.is('name', value);
  }

  take(type, value) {
    return this.is(type, value) ? this.next() : null;
  }

  fail(message, token = this.token) {
    const to = token.type === 'newline' || token.type === 'end' ? token.from : token.to;
    throw new CodeError(message, Math.min(token.from, to), Math.max(to, token.from));
  }

  expect(value, message) {
    if (this.op(value)) return this.next();
    return this.fail(message ?? `Expected "${value}" ${this.where()}`);
  }

  where() {
    const token = this.token;
    if (token.type === 'newline' || token.type === 'end') return 'at the end of this line';
    return `instead of ${this.show(token)}`;
  }

  show(token) {
    const text = this.text.slice(token.from, token.to);
    return text.length > 24 ? `${text.slice(0, 24)}…` : text;
  }

  /* ---------------- file ---------------- */

  program() {
    const events = [];
    const parts = [];
    while (!this.is('end')) {
      if (this.take('newline') || this.take('indent') || this.take('dedent')) continue;
      if (this.take('comment')) {
        this.notes++;
        continue;
      }
      const start = this.token;
      this.width = 0;
      this.loops = 0;
      try {
        events.push(this.event());
      } catch (error) {
        this.recover(error, start);
      }
      parts.push({ from: start.from, to: this.lastTo() });
    }
    return { events, parts, errors: this.errors, notes: this.notes };
  }

  /** Notes a mistake and skips the rest of the line with everything indented below it. */
  recover(error, start) {
    if (!(error instanceof CodeError)) throw error;
    this.errors.push(error);
    if (this.token === start) this.next();
    while (!this.is('newline') && !this.is('end')) this.next();
    this.take('newline');
    this.skipBlock();
  }

  skipBlock() {
    let ahead = this.pos;
    while (this.tokens[ahead].type === 'comment') ahead++;
    // Comments with nothing indented below them belong to what follows
    if (this.tokens[ahead].type !== 'indent') return;
    this.pos = ahead;
    let depth = 0;
    do {
      const token = this.next();
      if (token.type === 'indent') depth++;
      if (token.type === 'dedent') depth--;
    } while (depth > 0 && !this.is('end'));
  }

  event() {
    const from = this.token.from;
    if (this.take('name', 'when')) {
      const trigger = this.trigger();
      return { ...trigger, type: 'when', from, headTo: this.tokens[this.pos - 1].to, body: this.block(), to: this.lastTo() };
    }
    if (this.take('name', 'def')) {
      const token = this.next();
      if (token.type !== 'name' && token.type !== 'string') this.fail('Give the function a name: def greet():', token);
      const name = { value: token.value, quoted: token.type === 'string', from: token.from, to: token.to };
      this.expect('(', 'A function needs parentheses after its name: def greet():');
      const params = [];
      while (!this.op(')')) {
        const param = this.next();
        if (param.type !== 'name' && param.type !== 'string') this.fail('Expected the name of a parameter', param);
        params.push({ value: param.value, quoted: param.type === 'string', from: param.from, to: param.to });
        if (!this.take('op', ',')) break;
      }
      this.expect(')');
      const headTo = this.tokens[this.pos - 1].to;
      return { type: 'def', name, params, from, headTo, body: this.block(), to: this.lastTo() };
    }
    if (this.token.type === 'name') {
      const hint = HINTS[this.token.value];
      if (hint && this.token.value !== 'end') this.fail(hint);
    }
    if (this.token.value === 'inside') this.fail('“inside:” belongs behind the script, as far to the left as the line “script main:”. A file that begins with “when” or “def” needs that line first');
    if (this.token.value === 'for') this.fail('A loop can’t stand around events. Write it inside of one. To make one script for each element, page code has the loop around the script: "for i in range(1, 5):" and indented below it "script:"');
    return this.fail('Blocks need an event around them. Start with "when loaded:" or "def name():"');
  }

  trigger() {
    const from = this.token.from;
    if (this.is('json')) {
      const token = this.next();
      return { raw: token.value.json };
    }
    if (this.token.type !== 'name') this.fail(`Expected an event ${this.where()}, for example "when loaded:"`);
    const expr = this.postfix();
    return { trigger: expr, triggerFrom: from };
  }

  lastTo() {
    for (let i = this.pos - 1; i >= 0; i--) {
      const token = this.tokens[i];
      if (!['newline', 'indent', 'dedent'].includes(token.type)) return token.to;
    }
    return 0;
  }

  /** `:` and the indented lines after it, or statements on the same line. */
  block() {
    this.expect(':', `Expected ":" ${this.where()}`);
    const colon = this.tokens[this.pos - 1];
    if (!this.is('newline')) {
      const line = [];
      do line.push(this.statement());
      while (this.tokens[this.pos - 1].value === ';' && !this.take('newline') && !this.is('end'));
      return line.filter(Boolean);
    }
    this.next();
    // Comments above the first line belong to the block, also if there is nothing else in it
    const body = [];
    let ahead = this.pos;
    while (this.tokens[ahead].type === 'comment') ahead++;
    const outer = this.width;
    const indented = this.tokens[ahead].type === 'indent';
    while (this.is('comment') && (indented || this.token.width > outer)) body.push(this.comment());
    if (!indented) {
      if (body.length) return body;
      throw new CodeError('Expected an indented line below. Write "pass" to leave it empty', colon.from, colon.to);
    }
    const width = this.next().value;
    this.width = width;
    while (!this.is('dedent') && !this.is('end')) {
      if (this.take('newline')) continue;
      if (this.is('comment')) {
        if (this.leavesBlock(width)) break;
        body.push(this.comment());
        continue;
      }
      if (this.is('indent')) {
        const token = this.next();
        this.errors.push(new CodeError('This line is indented too far', token.from, token.to));
        continue;
      }
      const start = this.token;
      try {
        const statement = this.statement();
        if (statement) body.push(statement);
      } catch (error) {
        this.recover(error, start);
      }
    }
    this.take('dedent');
    this.width = outer;
    return body;
  }

  /** Comments on the way out of a block, further left than its lines, belong to what follows. */
  leavesBlock(width) {
    if (this.token.width >= width) return false;
    let i = this.pos;
    while (this.tokens[i].type === 'comment') i++;
    if (this.tokens[i].type !== 'dedent' && this.tokens[i].type !== 'end') return false;
    let word = i;
    while (this.tokens[word].type === 'dedent') word++;
    if (['else', 'elif'].includes(this.tokens[word].value)) return false;
    // Reorder: first the end of the block, then the comments
    const comments = this.tokens.slice(this.pos, i);
    const dedents = [];
    let level = i;
    while (this.tokens[level].type === 'dedent' && dedents.length < 1) dedents.push(this.tokens[level++]);
    if (!dedents.length) return false;
    this.tokens.splice(this.pos, comments.length + dedents.length, ...dedents, ...comments);
    return true;
  }

  comment() {
    const token = this.next();
    return { type: 'comment', text: token.value, from: token.from, to: token.to };
  }

  /* ---------------- statements ---------------- */

  statement() {
    const from = this.token.from;
    const done = (node) => ({ ...node, from, to: this.lastTo() });

    if (this.is('json') && this.token.value.call !== 'json') {
      const token = this.next();
      if (token.value.call === 'event') this.fail('event(…) belongs behind "when"', token);
      if (!this.op(':')) {
        this.endLine();
        return done({ type: 'raw', block: token.value.json });
      }
      const headTo = this.lastTo();
      const body = this.block();
      const elseFrom = this.word('else') ? this.next().from : null;
      return done({ type: 'raw', block: token.value.json, headTo, body, elseFrom, otherwise: elseFrom === null ? null : this.block() });
    }

    if (this.token.type === 'name') {
      const word = this.token.value;
      switch (word) {
        case 'if': return done(this.ifStatement());
        case 'while': {
          this.next();
          const test = this.expression();
          return done({ type: 'while', test, headTo: this.lastTo(), body: this.loopBody() });
        }
        case 'forever':
          this.next();
          return done({ type: 'forever', headTo: this.lastTo(), body: this.loopBody() });
        case 'repeat': {
          this.next();
          if (this.op(':') || this.take('name', 'forever')) return done({ type: 'forever', headTo: this.lastTo(), body: this.loopBody() });
          const count = this.expression();
          this.take('name', 'times');
          return done({ type: 'repeat', count, headTo: this.lastTo(), body: this.loopBody() });
        }
        case 'for': return done(this.forStatement());
        case 'break':
          this.next();
          if (!this.loops) this.errors.push(new CodeError('break only works inside of a loop', from, this.lastTo(), 'warning'));
          this.endLine();
          return done({ type: 'break' });
        case 'pass':
          this.next();
          this.endLine();
          return null;
        case 'return': {
          this.next();
          const value = this.is('newline') || this.is('end') ? null : this.expression();
          this.endLine();
          return done({ type: 'return', value });
        }
        case 'del': {
          this.next();
          const target = this.postfix();
          this.endLine();
          return done({ type: 'delete', target });
        }
        case 'spawn': {
          this.next();
          const call = this.postfix();
          if (call.type !== 'call') this.fail('spawn starts a function: spawn greet()');
          this.endLine();
          return done({ type: 'spawn', call });
        }
        case 'elif':
        case 'else':
          return this.fail(`"${word}" has no if above it`);
        case 'when':
        case 'def':
          return this.fail(`"${word}" has to start at the beginning of a line, outside of other blocks`);
        default:
      }
      const after = this.tokens[this.pos + 1];
      if (HINTS[word] && !(after.type === 'op' && ['=', '+=', '.', '[', '('].includes(after.value))) this.fail(HINTS[word]);
    }

    const first = this.expression();
    const targets = [first];
    while (this.take('op', ',')) targets.push(this.expression());

    if (this.op('=')) {
      this.next();
      const values = [this.tryOrExpression()];
      while (this.take('op', ',')) values.push(this.expression());
      if (this.op('=')) this.fail('Only one "=" per line');
      this.endLine();
      return done({ type: 'assign', targets, values });
    }
    const op = this.token.type === 'op' && /^(\+|-|\*|\/|%|\*\*)=$/.test(this.token.value) ? this.next().value : null;
    if (op) {
      if (targets.length > 1) this.fail(`"${op}" changes one variable at a time`);
      const value = this.expression();
      this.endLine();
      return done({ type: 'change', op, target: first, value });
    }
    if (targets.length > 1) this.fail('Expected "=" after these names');
    this.endLine();
    if (first.type !== 'call' && first.type !== 'try') {
      if (first.type === 'compare' && first.op === '==') {
        throw new CodeError('Use one "=" to set a value. "==" only compares', first.from, first.to);
      }
      throw new CodeError('This line does nothing. Assign it to a variable or call a function', first.from, first.to);
    }
    return done({ type: 'expression', value: first });
  }

  loopBody() {
    this.loops++;
    try {
      return this.block();
    } finally {
      this.loops--;
    }
  }

  endLine() {
    if (this.take('op', ';')) return;
    if (this.is('end') || this.is('dedent')) return;
    if (this.is('newline')) {
      this.next();
      return;
    }
    if (this.op('++') || this.op('--')) this.fail('Write "+= 1" or "-= 1" to count');
    this.fail(`Expected the end of the line ${this.where()}`);
  }

  ifStatement() {
    const from = this.token.from;
    this.next();
    const test = this.expression();
    if (this.op('=')) this.fail('Use "==" to compare two values');
    const headTo = this.lastTo();
    const body = this.block();
    let otherwise = null;
    let elseFrom = null;
    // Comments between the branches were read as part of the branch above
    if (this.word('elif')) {
      const inner = this.token.from;
      elseFrom = inner;
      otherwise = [{ ...this.ifStatement(), from: inner, to: this.lastTo(), elif: true }];
    } else if (this.word('else')) {
      elseFrom = this.next().from;
      if (this.word('if')) this.fail('Write "elif" instead of "else if"');
      otherwise = this.block();
    }
    return { type: 'if', test, headTo, body, otherwise, elseFrom, from };
  }

  forStatement() {
    this.next();
    const names = [this.postfix()];
    while (this.take('op', ',')) names.push(this.postfix());
    if (!this.take('name', 'in')) this.fail('Expected "in", for example "for item in items:"');
    const source = this.expression();
    if (names.length > 2) throw new CodeError('A loop has at most two variables: the key and the value', names[2].from, names.at(-1).to);
    return { type: 'for', names, source, headTo: this.lastTo(), body: this.loopBody() };
  }

  /* ---------------- expressions ---------------- */

  tryOrExpression() {
    return this.expression();
  }

  expression() {
    const value = this.either();
    if (this.word('if')) {
      this.next();
      const test = this.either();
      if (!this.take('name', 'else')) this.fail('Expected "else": a if test else b');
      const otherwise = this.expression();
      return { type: 'choice', test, value, otherwise, from: value.from, to: otherwise.to };
    }
    return value;
  }

  either() {
    let left = this.both();
    while (this.word('or') || this.word('nor') || this.word('xor')) {
      const op = this.next().value;
      const right = this.both();
      left = { type: 'gate', op, left, right, from: left.from, to: right.to };
    }
    if (this.op('|')) this.fail('Write "or"');
    return left;
  }

  both() {
    let left = this.negation();
    while (this.word('and')) {
      this.next();
      const right = this.negation();
      left = { type: 'gate', op: 'and', left, right, from: left.from, to: right.to };
    }
    if (this.op('&')) this.fail('Write "and"');
    return left;
  }

  negation() {
    if (this.op('!')) this.fail('Write "not"');
    if (!this.word('not')) return this.comparison();
    const { from } = this.next();
    const value = this.negation();
    return { type: 'not', value, from, to: value.to };
  }

  comparison() {
    const first = this.sum();
    let left = first;
    let result = null;
    while (true) {
      let op = null;
      if (this.token.type === 'op' && ['==', '!=', '<', '>', '<=', '>='].includes(this.token.value)) op = this.next().value;
      else if (this.word('in')) {
        this.next();
        op = 'in';
      } else if (this.word('not') && this.tokens[this.pos + 1]?.value === 'in') {
        this.pos += 2;
        op = 'not in';
      } else break;
      const right = this.sum();
      // In a < b < c, the b stands in two comparisons, but it is worked out once
      if (result) left.shared = true;
      const part = op.endsWith('in') && ['list', 'table'].includes(right.type)
        ? oneOf(left, right, op === 'not in')
        : { type: 'compare', op, left, right, from: left.from, to: right.to };
      result = result ? { type: 'gate', op: 'and', left: result, right: part, from: result.from, to: right.to } : part;
      left = right;
    }
    return result ?? first;
  }

  sum() {
    let left = this.product();
    while (this.op('+') || this.op('-')) {
      const op = this.next().value;
      const right = this.product();
      left = { type: 'binary', op, left, right, from: left.from, to: right.to };
    }
    return left;
  }

  product() {
    let left = this.unary();
    while (this.op('*') || this.op('/') || this.op('%') || this.op('//')) {
      const op = this.next().value;
      const right = this.unary();
      left = op === '*' && (left.type === 'list' || right.type === 'list') ? repeated(left, right) : { type: 'binary', op, left, right, from: left.from, to: right.to };
    }
    return left;
  }

  unary() {
    if (this.op('-') || this.op('+')) {
      const token = this.next();
      const value = this.unary();
      if (token.value === '+') return value;
      if (value.type === 'number' && !value.text.startsWith('-')) return { type: 'number', text: `-${value.text}`, from: token.from, to: value.to };
      return { type: 'negative', value, from: token.from, to: value.to };
    }
    return this.power();
  }

  power() {
    const left = this.postfix();
    if (!this.take('op', '**')) return left;
    const right = this.unary();
    return { type: 'binary', op: '**', left, right, from: left.from, to: right.to };
  }

  postfix() {
    if (this.word('try')) {
      const { from } = this.next();
      const call = this.postfix();
      if (call.type !== 'call') this.fail('try runs a function: ok, result = try greet()');
      return { type: 'try', call, from, to: call.to };
    }
    let node = this.atom();
    while (true) {
      if (this.op('.')) {
        this.next();
        const token = this.token;
        if (token.type !== 'name') this.fail(`Expected a name after the dot ${this.where()}`);
        this.next();
        node = { type: 'attribute', object: node, name: token.value, nameFrom: token.from, from: node.from, to: token.to };
      } else if (this.op('[')) {
        this.next();
        const key = this.expression();
        if (this.op(':')) this.fail('Use sub(text, start, end) to cut out a part');
        const close = this.expect(']');
        node = { type: 'index', object: node, key, from: node.from, to: close.to };
      } else if (this.op('(')) {
        this.next();
        const args = [];
        const named = {};
        while (!this.op(')')) {
          const after = this.tokens[this.pos + 1];
          if (this.token.type === 'name' && after?.type === 'op' && after.value === '=') {
            const name = this.next();
            this.next();
            named[name.value] = { ...this.expression(), nameFrom: name.from, nameTo: name.to };
          } else {
            args.push(this.expression());
          }
          if (!this.take('op', ',')) break;
        }
        const close = this.expect(')');
        node = { type: 'call', callee: node, args, named, from: node.from, to: close.to };
      } else {
        return node;
      }
    }
  }

  atom() {
    const token = this.token;
    const at = { from: token.from, to: token.to };
    if (token.type === 'number') {
      this.next();
      return { type: 'number', text: token.value.startsWith('.') ? `0${token.value}` : token.value, ...at };
    }
    if (token.type === 'string') {
      this.next();
      let { value, to, format } = token;
      while (this.is('string')) {
        format ||= this.token.format;
        value += this.token.value;
        to = this.next().to;
      }
      return { type: 'string', value, format, from: token.from, to };
    }
    if (token.type === 'json') {
      if (token.value.call !== 'json') this.fail(`${token.value.call}(…) has to stand on a line of its own`);
      this.next();
      return { type: 'json', value: token.value.json, ...at };
    }
    if (token.type === 'name') {
      const { value } = token;
      if (value === 'true' || value === 'True') { this.next(); return { type: 'bool', value: 'true', ...at }; }
      if (value === 'false' || value === 'False') { this.next(); return { type: 'bool', value: 'false', ...at }; }
      if (value === 'none' || value === 'None') { this.next(); return { type: 'none', ...at }; }
      if (['when', 'def', 'if', 'elif', 'else', 'for', 'in', 'while', 'and', 'or', 'nor', 'xor', 'not', 'del', 'return', 'pass', 'break'].includes(value)) {
        this.fail(`Expected a value ${this.where()}`);
      }
      this.next();
      return { type: 'name', name: value, ...at };
    }
    if (this.op('(')) {
      this.next();
      const inner = this.expression();
      const close = this.expect(')');
      return { ...inner, from: token.from, to: close.to, grouped: true };
    }
    if (this.op('[')) {
      this.next();
      const items = [];
      while (!this.op(']')) {
        items.push(this.expression());
        if (!this.take('op', ',')) break;
      }
      const close = this.expect(']');
      return { type: 'list', items, from: token.from, to: close.to };
    }
    if (this.op('{')) {
      this.next();
      const entries = [];
      while (!this.op('}')) {
        const key = this.expression();
        this.expect(':', 'A table needs a value for every key: {"name": "Cat"}');
        entries.push({ key, value: this.expression() });
        if (!this.take('op', ',')) break;
      }
      const close = this.expect('}');
      return { type: 'table', entries, from: token.from, to: close.to };
    }
    if (this.op('=')) this.fail('Something is missing in front of "="');
    return this.fail(`Expected a value ${this.where()}`);
  }
}

/** `[0] * 12` is the list written out 12 times. */
function repeated(left, right) {
  const place = { from: left.from, to: right.to };
  const [list, count] = left.type === 'list' ? [left, right] : [right, left];
  const fail = (message) => { throw new CodeError(message, place.from, place.to); };
  if (count.type !== 'number' || !/^\d+$/.test(count.text) || Number(count.text) === 0) fail('A list can only be repeated by a whole number from 1 up that is written out: [0] * 12');
  const times = Number(count.text);
  if (times * list.items.length > MAX_REPEATED) fail(`A repeated list has at most ${MAX_REPEATED} entries. Add them in a loop`);
  const items = [];
  // Every entry is a piece of code of its own, a function in it runs again
  if (list.items.length) for (let i = 0; i < times; i++) items.push(...structuredClone(list.items));
  return { type: 'list', items, ...place };
}

/** `x in [1, 2]` is `x == 1 or x == 2`. The block "contains" only looks into texts. */
function oneOf(left, right, contrary) {
  const place = { from: left.from, to: right.to };
  left.shared = true;
  const tests = (right.items ?? right.entries.map((entry) => entry.key)).map((item) => ({ type: 'compare', op: '==', left, right: item, ...place }));
  const test = tests.length ? tests.reduce((a, b) => ({ type: 'gate', op: 'or', left: a, right: b, ...place })) : { type: 'bool', value: 'false', ...place };
  return contrary ? { type: 'not', value: test, ...place } : test;
}
