/**
 * Turns the syntax tree into blocks.
 *
 * Most lines are exactly one block. What the game has no block for is put together from
 * several ones: `x = a + b * 2`, `elif`, `while`, `if a == 1 and b == 2`, function calls
 * inside of expressions. Values in between go into local variables from l!9001 up.
 */

import { ACTION_BY_ID, FUNCTION_ID, makeAction, makeEvent, slotKind, slotsOf } from './blocks.js';
import {
  ASSIGN_IDS, BUILT_IN, CHECKS, COMMANDS, COMMAND_ALIASES, COMPARE_IDS, ELEMENT_TRIGGERS, GATE_IDS, GIVES_TABLE, GIVES_TEXT, METHODS,
  METHOD_CHECKS, MOUSE_BUTTONS, OPPOSITE, TRIGGERS
} from './code_commands.js';
import {
  ElementNames, NO_PARAMS, PROPERTY_CODES, RESERVED, Scope, isBareValue, nameFromCode, paramsOf, propertyFromCode, propertyHint, scopeOf, textFromCode
} from './code_names.js';
import { CodeError, parseCode } from './code_parser.js';
import { DECODER, encodeText, isCode } from '../language/text_code.js';
import { findAddress } from './addresses.js';
import { isSetHere } from './local_scope.js';
import { DocumentIndex } from '../model/document.js';

const FIRST_TEMP = 9001;
const MAX_ARGUMENTS = 6;
/** Numbers, and what is made of them, such as "0.5,0" */
const ONLY_NUMBERS = /^[-.,]*\d[-.,\d]*$/;
/** What can stand between the numbers of a list. That Roblox censors neither of them was only seen with short lists. */
const SEPARATORS = [',', '.'];
/** Properties that only are true or false, so `if page.box.visible:` can compare them. */
const FLAGS = new Set(['Visible', 'Editable', 'Rich', 'Wrap Text', 'Automatic Color', 'Clips Descendants', 'Wrap List', 'Is Loaded']);

/**
 * @param {string} text
 * @param {object} [options]
 * @param {DocumentIndex} [options.index] - Places of the elements the code talks about
 * @param {Set<string>} [options.functions] - Functions of the other scripts
 * @param {boolean} [options.splitsAddresses] - The caller uses splitAddresses, so nothing has to be said about them
 * @param {boolean} [options.keepsLocals] - The caller uses keepLocals, which needs fewer blocks than keep() here
 * @returns {{
 *   events: Array<{event: object, lines: Map<object, {from: number, to: number}>, from: number, to: number,
 *     node: object, statements: Array<{node: object, first: number, end: number}>, bodies: Map<object[], number[]>}>,
 *   parts: Array<{from: number, to: number}>, errors: CodeError[], warnings: CodeError[], notes: number
 * }} Events and actions have no `globalid` yet, see code_sync.js. `statements` and `bodies` tell
 *   which of the actions a piece of the syntax tree has become, `parts` are the places of all
 *   events, also of those with a mistake in their first line
 */
export function compileCode(text, options = {}) {
  const tree = parseCode(text);
  const compiler = new Compiler(options, tree);
  compiler.text = String(text);
  if (text.includes('encoded')) compiler.encode(tree.events);
  compiler.survey(tree.events);
  const events = [];
  for (const node of tree.events) {
    const compiled = compiler.event(node);
    if (compiled) events.push(compiled);
  }
  const all = [...tree.errors, ...compiler.problems].sort((a, b) => a.from - b.from);
  return {
    events,
    parts: tree.parts,
    errors: all.filter((problem) => problem.severity === 'error'),
    warnings: all.filter((problem) => problem.severity === 'warning'),
    notes: tree.notes
  };
}

/** Compiles one line without the event around it. Used to check the printer. */
export function compileActions(text, options = {}, params = []) {
  // As JSON, because a site can have parameters that "def" refuses
  const head = JSON.stringify({ id: FUNCTION_ID, text: [], variable_overrides: params.map((value) => ({ value })) });
  const result = compileCode(`when event(${head}):\n  ${text}`, options);
  return result.errors.length ? null : result.events[0]?.event.actions ?? null;
}

class Compiler {
  constructor(options, tree) {
    this.index = options.index ?? new DocumentIndex([]);
    this.elements = new ElementNames(this.index);
    this.problems = [];
    this.splitsAddresses = Boolean(options.splitsAddresses);
    this.keepsLocals = Boolean(options.keepsLocals);
    this.scope = NO_PARAMS;
    this.functions = new Set(options.functions ?? []);
    for (const node of tree.events) if (node.type === 'def') this.functions.add(functionName(node.name));
    this.known = new Set();
    this.warned = new Set();
    /** Values that stand in two places of a line, and what they were worked out to */
    this.shared = new Map();
    this.kinds = new Map();
    /** Variables and functions ("name()") that can hold or return true and false. */
    this.flags = new Set();
    /** Variables that can hold an empty text, so comparing them with `none` makes sense */
    this.blank = new Set();
    this.actions = [];
    this.lines = new Map();
    this.at = { from: 0, to: 0 };
    this.temps = 0;
    /** Temporary variables below this number are still needed by a loop around the line */
    this.held = 0;
  }

  error(message, node) {
    return new CodeError(message, node.from, node.to);
  }

  warn(message, node) {
    const key = `${node.from} ${message}`;
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.problems.push(new CodeError(message, node.from, node.to, 'warning'));
  }

  /** Runs `work`; a mistake in it is noted and doesn't stop the rest. */
  guard(work) {
    try {
      return work();
    } catch (error) {
      if (!(error instanceof CodeError)) throw error;
      this.problems.push(error);
      return null;
    }
  }

  /* ---------------- events ---------------- */

  event(node) {
    this.actions = [];
    this.lines = new Map();
    this.statements = [];
    this.bodies = new Map();
    this.scope = NO_PARAMS;
    this.current = node;
    const event = this.guard(() => (node.type === 'def' ? this.definition(node) : this.trigger(node)));
    this.block(node.body);
    this.scope = NO_PARAMS;
    // Page code takes addresses apart afterwards, see addresses.js
    for (const action of this.splitsAddresses ? [] : this.actions) {
      const address = findAddress(action);
      const cut = address?.length - 3;
      if (address) this.warn(`Roblox turns “${address}” into ### when this is imported into CatWeb. Put it together while the script runs: l!site = "${address.slice(0, cut)}", then l!site += "${address.slice(cut)}", and use {l!site}. Page code does that by itself`, this.placeOf(address, this.lines.get(action)));
    }
    if (!event) return null;
    const { lines, statements, bodies } = this;
    return { event: { ...event, actions: this.actions }, lines, from: node.from, to: node.to, headTo: node.headTo, node, statements, bodies };
  }

  /** Where a text stands in a statement, which can have many lines. */
  placeOf(text, { from, to }) {
    const at = this.text.indexOf(text, from);
    return at < 0 || at >= to ? { from, to } : { from: at, to: at + text.length };
  }

  /**
   * encoded("…") becomes a call of the decoder, d("0330690910"), and encoded(["…", "…"]) a split
   * of one. From then on they are calls like any other.
   */
  encode(node, seen = new Set()) {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node.type !== 'call' || node.callee?.type !== 'name' || node.callee.name !== 'encoded') {
      for (const value of Object.values(node)) this.encode(value, seen);
      return;
    }
    const place = { from: node.from, to: node.to };
    if (this.functions.has('encoded')) {
      // A function of their own was there first
      node.args = [{ type: 'string', value: 'encoded', from: node.from, to: node.callee.to }, ...node.args.map((arg) => (this.encode(arg, seen), arg))];
      node.callee = { ...node.callee, name: 'call' };
      return;
    }
    const [value] = node.args;
    const isList = value?.type === 'list';
    // After a mistake the rest is still read, so there has to be something in its place
    const { code, separator } = this.guard(() => this.encoded(node)) ?? { code: encodeText(' '), separator: ',' };
    const call = (name, ...args) => ({ type: 'call', callee: { type: 'name', name, from: node.from, to: node.callee.to }, args, named: {}, encoded: true, ...place });
    const string = (of) => ({ type: 'string', value: of, ...place });
    const decoding = call(DECODER.name, string(code));
    Object.assign(node, isList ? call('split', decoding, string(separator)) : decoding);
  }

  /**
   * The code for what encoded(…) gets. Only what is written out: words that somebody types have to
   * go through the filter of Roblox.
   * @returns {{code: string, separator?: string}}
   */
  encoded(node) {
    const [value] = node.args;
    if (node.args.length !== 1 || Object.keys(node.named).length) throw this.error('encoded takes one text or one list: encoded("text") or encoded(["a", "b"])', node);
    const textOf = (item) => {
      if (item.type !== 'string' && item.type !== 'number') throw this.error('encoded(…) only takes texts in quotes and numbers, no names and no calls. What people type can’t be encoded', item);
      const text = item.value ?? item.text;
      if (/\{[^{}]*\}|\\[{}]/.test(text)) throw this.error('No {variables} inside of encoded(…). Put them beside it: encoded("Hello ") + name', item);
      if (text === '') throw this.error('There is nothing to encode in an empty text', item);
      if (text.includes('%')) throw this.error('The decoder shows % twice. Leave it out of encoded(…) and add it as plain text: encoded("…") + "%"', item);
      return text;
    };
    const codeOf = (text, item) => {
      try {
        return encodeText(text);
      } catch (error) {
        throw this.error(error.message, item);
      }
    };
    if (value.type !== 'list') return { code: codeOf(textOf(value), value) };
    if (!value.items.length) throw this.error('There is nothing to encode in an empty list', value);
    const items = value.items.map(textOf);
    const separator = SEPARATORS.find((sign) => !items.some((item) => item.includes(sign)));
    if (!separator) throw this.error('Some entries have a comma in them and some a dot, so no sign is left to put between them. Make two lists', value);
    return { code: codeOf(items.join(separator), value), separator };
  }

  /**
   * Notes what the script puts into its variables: text, numbers or tables. 'typed' is the text
   * of an element, which may be a number somebody typed. The game has no types, so this is only
   * good enough for hints.
   */
  survey(events) {
    const known = this.flags.size;
    const visit = (nodes) => {
      for (const node of nodes) {
        if (node.type === 'assign' && node.targets.length === 1 && node.values.length === 1) {
          const [target] = node.targets;
          const [value] = node.values;
          this.note(target, kindOf(value) ?? (this.isElementText(value) ? 'typed' : null));
          if (this.canBeBlank(value)) this.blank.add(this.kindKey(target));
          if (this.canBeFalse(value) && this.kindKey(target)) this.flags.add(this.kindKey(target));
        }
        if (node.type === 'change' && !isText(node.value)) this.note(node.target, node.op === '+=' ? null : 'number');
        if (node.type === 'expression' && ['append', 'insert'].includes(node.value.callee?.name) && node.value.callee.object) this.note(node.value.callee.object, 'table');
        if (node.type === 'return' && node.value && this.current.type === 'def' && this.canBeFalse(node.value)) this.flags.add(`${this.current.name.value}()`);
        if (node.body) visit(node.body);
        if (node.otherwise) visit(node.otherwise);
      }
    };
    for (const event of events) {
      this.current = event;
      this.scope = event.type === 'def' ? new Scope(event.params.map((param) => (param.quoted ? param.value : nameFromCode(param.value)))) : NO_PARAMS;
      visit(event.body);
    }
    this.scope = NO_PARAMS;
    // A variable may get its value from one further down
    if (this.flags.size > known) this.survey(events);
  }

  /** @private */
  note(target, kind) {
    const key = kind && this.kindKey(target);
    if (key) this.kinds.set(key, (this.kinds.get(key) ?? new Set()).add(kind));
  }

  /** Local variables belong to their event. */
  kindKey(node) {
    if (node.type !== 'name' || RESERVED.has(node.name)) return null;
    const name = nameFromCode(node.name, this.scope);
    return name.startsWith('l!') ? `${this.current.from} ${name}` : name;
  }

  /** True when a variable gets nothing but these kinds of values. */
  holds(node, ...wanted) {
    const kinds = this.kinds.get(this.kindKey(node));
    return Boolean(kinds) && [...kinds].every((kind) => wanted.includes(kind));
  }

  /** page.name.text and page.name.get_text() */
  isElementText(node) {
    if (node.type === 'call') return node.callee.type === 'attribute' && node.callee.name === 'get_text';
    return node.type === 'attribute' && !this.isElement(node) && propertyFromCode(node.name) === 'Text';
  }

  /** Values that are an empty text now and then. A cookie or an entry is missing instead. */
  canBeBlank(node) {
    if (node.type === 'choice') return this.canBeBlank(node.value) || this.canBeBlank(node.otherwise);
    return node.type === 'none' || node.value === '' || isOwnCall(node) || isText(node) || this.isElementText(node);
  }

  definition(node) {
    const params = node.params.map((param) => (param.quoted ? param.value : nameFromCode(param.value)));
    params.forEach((param, i) => {
      if (/^[lo]!/.test(param)) throw this.error('Write the parameter without "l!"', node.params[i]);
      if (params.indexOf(param) !== i) throw this.error(`There are two parameters called ${node.params[i].value}`, node.params[i]);
    });
    if (params.length > MAX_ARGUMENTS) throw this.error(`A function has at most ${MAX_ARGUMENTS} parameters`, node.params[MAX_ARGUMENTS]);
    this.scope = new Scope(params);
    const name = functionName(node.name);
    if (!node.name.quoted && BUILT_IN.has(node.name.value) && node.name.value !== 'encoded') {
      this.warn(`${node.name.value} is a command already. Run this function with call("${node.name.value}")`, node.name);
    }
    const event = makeEvent(FUNCTION_ID, undefined, [name]);
    if (params.length) event.variable_overrides = params.map((value) => ({ value }));
    return event;
  }

  trigger(node) {
    if (node.raw !== undefined) {
      if (!Array.isArray(node.raw?.text)) throw this.error('This event has no text', node);
      this.scope = scopeOf(node.raw);
      return { ...node.raw };
    }
    const { trigger } = node;
    if (trigger.type === 'name') {
      const id = TRIGGERS.get(trigger.name);
      if (id) {
        const event = makeEvent(id);
        this.scope = scopeOf(event);
        return event;
      }
      const element = this.index.byAlias.has(trigger.name) || ELEMENT_TRIGGERS.has(trigger.name);
      throw this.error(element
        ? 'An event of an element looks like this: when page.start.pressed:'
        : `There is no event called ${trigger.name}.${suggest(trigger.name, [...TRIGGERS.keys(), 'key'])}`, trigger);
    }
    if (trigger.type === 'call' && trigger.callee.type === 'name' && trigger.callee.name === 'key') {
      if (trigger.args.length !== 1) throw this.error('Name one key: when key("E"):', trigger);
      return makeEvent('2', undefined, [this.key(trigger.args[0])]);
    }
    const target = trigger.type === 'call' ? trigger.callee : trigger;
    if (target.type === 'attribute') {
      const id = ELEMENT_TRIGGERS.get(target.name);
      if (!id) throw this.error(`Elements have no event called ${target.name}.${suggest(target.name, [...ELEMENT_TRIGGERS.keys()])}`, target);
      const value = this.elementValue(target.object);
      if (value === null) throw this.error('Name an element: when page.start.pressed:', target.object);
      const event = makeEvent(id, undefined, [value]);
      this.scope = scopeOf(event);
      return event;
    }
    throw this.error('This is not an event. Examples: when loaded: or when page.start.pressed:', trigger);
  }

  /* ---------------- output ---------------- */

  emit(id, values = []) {
    const action = makeAction(id, undefined, values);
    this.add(action);
    return action;
  }

  add(action) {
    this.actions.push(action);
    this.lines.set(action, this.at);
  }

  /** A free local variable for a value in between. */
  temp() {
    return `l!${FIRST_TEMP + this.temps++}`;
  }

  /** Sets a local variable before an If that gives it its value, or it is gone after the end, see local_scope.js. */
  keep(name) {
    if (this.keepsLocals || !/^l![^.]+$/.test(name) || this.scope.toCode.has(name) || isSetHere(this.actions, name)) return;
    this.emit('11', [name, '0']);
  }

  /* ---------------- statements ---------------- */

  block(statements) {
    const from = this.actions.length;
    for (const node of statements) {
      const first = this.actions.length;
      this.guard(() => this.statement(node));
      this.statements.push({ node, first, end: this.actions.length });
    }
    this.bodies.set(statements, [from, this.actions.length]);
  }

  statement(node) {
    this.at = { from: node.from, to: node.headTo ?? node.to };
    this.temps = this.held;
    switch (node.type) {
      case 'comment': this.emit('124', [node.text]); return;
      case 'raw': this.raw(node); return;
      case 'if': this.ifStatement(node); return;
      case 'while': this.whileStatement(node); return;
      case 'forever': this.loop(node, () => this.emit('23')); return;
      case 'repeat': {
        const count = this.value(node.count);
        this.loop(node, () => this.emit('22', [count]));
        return;
      }
      case 'for': this.forStatement(node); return;
      case 'break': this.emit('24'); return;
      case 'return': this.emit('115', [node.value ? this.value(node.value) : '']); return;
      case 'delete': this.remove(node.target); return;
      case 'spawn': {
        const { name, args } = this.functionCall(node.call);
        this.emit('133', [name, args]);
        return;
      }
      case 'assign': this.assign(node); return;
      case 'change': this.change(node); return;
      case 'expression': this.callStatement(node.value); return;
      default: throw this.error('This is not a statement', node);
    }
  }

  raw(node) {
    if (!Array.isArray(node.block?.text) || node.block.id === undefined) throw this.error('A block needs an id and a text', node);
    const at = this.at;
    this.add({ ...node.block });
    if (!node.body) return;
    this.block(node.body);
    this.at = at;
    if (node.otherwise) {
      this.emit('112');
      this.block(node.otherwise);
      this.at = at;
    }
    this.emit('25');
  }

  loop(node, open) {
    const at = this.at;
    open();
    this.block(node.body);
    this.at = at;
    this.emit('25');
  }

  whileStatement(node) {
    const at = this.at;
    this.emit('23');
    const constant = node.test.type === 'bool' && node.test.value === 'true';
    if (!constant) {
      const opposite = this.simpleCondition(node.test, true);
      if (opposite) {
        this.emit(opposite.id, opposite.values);
        this.emit('24');
      } else {
        this.condition(node.test);
        this.emit('112');
        this.emit('24');
      }
      this.emit('25');
    }
    this.block(node.body);
    this.at = at;
    this.emit('25');
  }

  ifStatement(node) {
    const at = this.at;
    const parts = node.otherwise ? null : conjunction(node.test);
    if (parts && parts.length > 1 && !this.isGate(node.test)) {
      // a and b without an else: one If inside of the other
      for (const part of parts) this.condition(part);
      this.block(node.body);
      this.at = at;
      for (let i = 0; i < parts.length; i++) this.emit('25');
      return;
    }
    let { test, body, otherwise } = node;
    if (test.type === 'not' && !this.simpleCondition(test, false, true) && this.simpleCondition(test.value, false, true)) {
      // No block for the contrary: the branches change places
      ({ value: test } = test);
      [body, otherwise] = [otherwise ?? [], body];
    }
    this.condition(test);
    this.block(body);
    if (otherwise) {
      this.at = at;
      this.emit('112');
      this.block(otherwise);
    }
    this.at = at;
    this.emit('25');
  }

  forStatement(node) {
    const { source, names } = node;
    if (source.type === 'call' && source.callee.type === 'name' && source.callee.name === 'range') {
      this.rangeLoop(node);
      return;
    }
    if (source.type === 'call' && source.callee.type === 'name' && source.callee.name === 'legacy') {
      const table = this.tableName(source.args[0] ?? source);
      this.loop(node, () => this.emit('61', [table]));
      return;
    }
    let table;
    if (['list', 'table', 'call'].includes(source.type) && !isVar(source)) table = this.helper(source);
    else table = this.tableName(source);
    const variables = names.map((name) => this.variableName(name));
    if (['l!value', 'l!index', ...variables].includes(table.split('.')[0])) {
      // The game reads the table again before every round, and by then this is an entry of its own
      const copy = this.temp();
      this.emit('11', [copy, `{${table}}`]);
      table = copy;
    }
    const at = this.at;
    this.emit('113', [table]);
    const from = names.length === 2 ? ['l!index', 'l!value'] : ['l!value'];
    for (const name of ['value', 'index']) {
      if (this.scope.toRaw.get(name) === `l!${name}` && variables.some((variable, i) => variable !== from[i])) {
        this.warn(`The parameter ${name} has another value inside of this loop and none behind it, because every loop uses l!${name} itself. Give the parameter another name`, node.names[0]);
      }
    }
    variables.forEach((variable, i) => {
      if (variable !== from[i] && variable !== '_') this.emit('11', [variable, `{${from[i]}}`]);
    });
    this.holding(node.body);
    this.at = at;
    this.emit('25');
  }

  /** The body of a loop that still needs its helper variables. */
  holding(body) {
    const { held } = this;
    this.held = this.temps;
    this.block(body);
    this.held = held;
  }

  /** for i in range(…): Repeat has no counter, so the variable counts along. */
  rangeLoop(node) {
    const { args } = node.source;
    if (!args.length || args.length > 3) throw this.error('Use range(count), range(from, to) or range(from, to, step)', node.source);
    if (node.names.length > 1) throw this.error('range gives one value', node.names[1]);
    const variable = this.variableName(node.names[0]);
    const zero = { type: 'number', text: '0', from: node.source.from, to: node.source.to };
    const one = { ...zero, text: '1' };
    const [start, stop, step] = args.length === 1 ? [zero, args[0], one] : [args[0], args[1], args[2] ?? one];
    const literal = [start, stop, step].map((part) => (part.type === 'number' ? Number(part.text) : NaN));
    if (literal[2] === 0) throw this.error('The step must not be 0', step);
    let count;
    if (literal.every(Number.isFinite)) {
      count = String(Math.max(0, Math.ceil((literal[1] - literal[0]) / literal[2])));
    } else if (literal[0] === 0 && literal[2] === 1) {
      count = this.value(stop);
    } else {
      const temp = this.helper(stop);
      if (literal[0] !== 0) this.emit('13', [temp, this.value(start)]);
      if (literal[2] !== 1) {
        this.emit('15', [temp, this.value(step)]);
        this.emit('78', [temp]);
      }
      count = `{${temp}}`;
    }
    if (variable === '_') {
      this.loop(node, () => this.emit('22', [count]));
      return;
    }
    const by = this.value(step);
    if (Number.isFinite(literal[0]) && Number.isFinite(literal[2])) {
      this.emit('11', [variable, String(literal[0] - literal[2])]);
    } else {
      this.into(variable, start);
      this.emit('13', [variable, by]);
    }
    const at = this.at;
    this.emit('22', [count]);
    this.emit('12', [variable, by]);
    this.holding(node.body);
    this.at = at;
    this.emit('25');
  }

  /* ---------------- assignments ---------------- */

  assign(node) {
    const { targets, values } = node;
    if (targets.length === 1 && values.length === 1) {
      this.store(targets[0], values[0]);
      return;
    }
    if (values.length === 1) {
      this.unpack(targets, values[0], node);
      return;
    }
    if (values.length !== targets.length) throw this.error(`${targets.length} names, but ${values.length} values`, node);
    // a, b = b, a: read everything before writing anything
    const texts = values.map((value) => {
      if (value.type === 'number' || value.type === 'bool' || (value.type === 'string' && !value.value.includes('{'))) return value;
      return { type: 'raw-value', text: `{${this.helper(value)}}`, from: value.from, to: value.to };
    });
    targets.forEach((target, i) => this.store(target, texts[i]));
  }

  /** x, y = cursor_position() */
  unpack(targets, value, node) {
    const spec = value.type === 'call' && value.callee.type === 'name' ? COMMANDS.get(value.callee.name) : null;
    if (value.type === 'try' && targets.length > 2) throw this.error('try gives two values: if it worked, and the result', node);
    if (value.type !== 'try' && spec?.outs.length !== targets.length) {
      throw this.error(`Expected ${targets.length} values. Functions give back one, use a table for more`, value);
    }
    const later = [];
    const names = targets.map((target) => {
      if (target.type === 'name' && target.name === '_') return undefined;
      if (target.type === 'name' || isVar(target)) return this.variableName(target);
      const temp = this.temp();
      later.push(() => this.store(target, { type: 'raw-value', text: `{${temp}}`, from: target.from, to: target.to }));
      return temp;
    });
    if (value.type === 'try') {
      const { name, args } = this.functionCall(value.call);
      if (later.length && names[1]) this.emit('11', [names[1], '']);
      this.emit('134', [name, args, ...names.map((out) => out ?? '')]);
    } else {
      this.command(spec, value, names);
    }
    for (const store of later) store();
  }

  /** target = value */
  store(target, value) {
    if (target.type === 'name' || isVar(target)) {
      this.into(this.variableName(target), value);
      return;
    }
    if (target.type === 'index') {
      const { object } = target;
      if (object.type === 'name' && object.name === 'cookies') {
        this.emit('34', [this.value(target.key), this.value(value)]);
        return;
      }
      if (object.type === 'attribute' && object.name === 'attributes') {
        this.emit('138', [this.value(target.key), this.element(object.object), this.value(value)]);
        return;
      }
      if (object.type === 'attribute' && object.name === 'property') {
        this.emit('31', [this.propertyName(target.key), this.element(object.object), this.value(value)]);
        return;
      }
      if (object.type === 'attribute' && object.name === 'sound') {
        this.emit('94', [this.value(target.key), this.readable(object.object), this.value(value)]);
        return;
      }
      if (object.type === 'name' && object.name === 'page') throw this.error('An element cannot be replaced. Change one of its properties, such as .text', target);
      const key = this.value(target.key);
      const table = this.tableName(object);
      if (value.type === 'list' || value.type === 'table') {
        this.emit('55', [key, table, `{${this.helper(value)}}`]);
        return;
      }
      const name = value.type === 'call' && value.callee.type === 'name' && value.callee.name === 'function' ? value.args[0] : null;
      if (name) {
        this.emit('131', [key, table, this.functionReference(name)]);
        return;
      }
      if (this.isElement(value)) {
        this.emit('66', [key, table, this.element(value)]);
        return;
      }
      this.emit('55', [key, table, this.value(value)]);
      return;
    }
    if (target.type === 'attribute') {
      if (this.isSoundProperty(target)) {
        this.emit(target.name === 'volume' ? '73' : '77', [this.readable(target.object), this.value(value)]);
        return;
      }
      const property = this.property(target);
      const element = this.element(target.object);
      this.emit('31', [property, element, this.value(value)]);
      return;
    }
    throw this.error('Only variables, table entries and properties can be set', target);
  }

  /** target += value */
  change(node) {
    const { op, target, value } = node;
    const id = ASSIGN_IDS[op];
    if (target.type === 'index' && target.object.type === 'name' && target.object.name === 'cookies' && (op === '+=' || op === '-=')) {
      const key = this.value(target.key);
      if (op === '+=') this.emit('35', [key, this.value(value)]);
      else this.emit('35', [key, this.value(negated(value))]);
      return;
    }
    if (target.type === 'name' || isVar(target)) {
      const variable = this.variableName(target);
      if (op === '+=' && isText(value)) {
        this.emit('11', [variable, `{${variable}}${this.value(value)}`]);
        return;
      }
      if (op === '+=') this.warnAboutTexts(target, value, node);
      this.emit(id, [variable, this.value(value)]);
      return;
    }
    // Properties and entries: read, calculate, write
    const amount = this.value(value);
    const temp = this.helper(target);
    if (op === '+=' && isText(value)) this.emit('11', [temp, `{${temp}}${amount}`]);
    else this.emit(id, [temp, amount]);
    this.store(target, { type: 'raw-value', text: `{${temp}}`, from: value.from, to: value.to });
  }

  remove(target) {
    if (target.type === 'name' || isVar(target)) {
      this.emit('96', [this.variableName(target)]);
      return;
    }
    if (target.type === 'index') {
      if (target.object.type === 'name' && target.object.name === 'cookies') {
        this.emit('62', [this.value(target.key)]);
        return;
      }
      if (this.isElement(target)) {
        this.emit('50', [this.element(target)]);
        return;
      }
      this.emit('90', [this.value(target.key), this.tableName(target.object)]);
      return;
    }
    if (this.isElement(target)) {
      this.emit('50', [this.element(target)]);
      return;
    }
    throw this.error('Only variables, table entries and cookies can be deleted', target);
  }

  /* ---------------- calls ---------------- */

  callStatement(node) {
    if (node.type === 'try') {
      const { name, args } = this.functionCall(node.call);
      this.emit('134', [name, args]);
      return;
    }
    this.call(node, null);
  }

  /**
   * Runs a call. `out` is the variable for the result, or null when nobody wants it.
   * Returns false when the call gives nothing back.
   */
  call(node, out) {
    const { callee } = node;
    if (callee.type === 'name') {
      const name = COMMAND_ALIASES[callee.name] ?? callee.name;
      if (name === 'comment' && !out) {
        this.emit('124', [node.args[0]?.type === 'string' ? node.args[0].value : '']);
        return false;
      }
      if (name === 'len' && this.isLengthOfText(node)) return this.command(COMMANDS.get('length'), node, [out]);
      if (name === 'length' && node.args.length === 1 && (kindOf(node.args[0]) === 'table' || this.holds(node.args[0], 'table'))) {
        this.warn(`length counts the characters of a text. The entries of a table are len(${node.args[0].name ?? '…'})`, node);
      }
      if (COMMANDS.has(name)) return this.command(COMMANDS.get(name), node, [out]);
      if (CHECKS.has(name)) {
        if (out === null) throw this.error(`${name}(…) is a condition. Use it behind "if"`, node);
        this.truth(out, node);
        return true;
      }
      if (name === 'str' || name === 'int' || name === 'float') {
        if (node.args.length === 1 && out !== null) {
          this.into(out, node.args[0]);
          if (name === 'int') this.emit('17', [out]);
          return true;
        }
      }
      if (name === 'math_call') {
        if (/^[a-z]\w*$/.test(node.args[0]?.value ?? '') && node.args[0].type === 'string') this.warn(`The game refuses the name of a math function in this block. Write math.${node.args[0].value}(…), which works around it`, node);
        const args = node.args.slice(1).map((arg) => this.value(arg));
        this.emit('114', [this.value(node.args[0]), args, out ?? this.temp()]);
        return true;
      }
      if (name === 'range') throw this.error('range belongs into a loop: for i in range(10):', node);
      if (name === 'function' || name === 'legacy') throw this.error(`${name}(…) does not work here`, node);
      this.run(node, out);
      return true;
    }
    if (callee.type === 'attribute') {
      if (callee.object.type === 'name' && callee.object.name === 'math') {
        this.math(callee.name, node, out ?? this.temp());
        return true;
      }
      const method = METHODS.get(callee.name);
      if (method) return this.method(method, node, out);
      if (METHOD_CHECKS.has(callee.name)) {
        if (out === null) throw this.error(`${callee.name}(…) is a condition. Use it behind "if"`, node);
        this.truth(out, node);
        return true;
      }
      if (ELEMENT_TRIGGERS.has(callee.name)) throw this.error(`${callee.name} is an event. Write "when page.start.${callee.name}:" at the start of a line`, node);
      throw this.error(`There is no function called ${callee.name}.${suggest(callee.name, [...METHODS.keys(), ...METHOD_CHECKS.keys()])}`, { from: callee.nameFrom, to: callee.to });
    }
    throw this.error('This cannot be called', callee);
  }

  /**
   * math.name(…). The game refuses a name that is written into the block ("The "b" function does
   * not exist in the math library", seen in December 2026 and January 2027) and takes it from a
   * variable. Rounding has blocks of its own.
   */
  math(name, node, target) {
    const rounding = { round: '16', floor: '17', ceil: '78' }[name];
    if (rounding && node?.args.length === 1) {
      this.into(target, node.args[0]);
      this.emit(rounding, [target]);
      return;
    }
    const args = node ? this.args(node) : [];
    const variable = this.temp();
    this.emit('11', [variable, name]);
    this.emit('114', [`{${variable}}`, args, target]);
  }

  /**
   * The game has one block that counts characters and another one for entries. `len` is the first
   * one where the value surely is a text. A variable can hold anything, so it only gets a hint.
   */
  isLengthOfText({ args: [value] }) {
    if (!value) return false;
    if (value.type === 'string' || isText(value) || this.isElementText(value)) return true;
    if (this.holds(value, 'text', 'typed')) this.warn(`len counts the entries of a table. The length of a text is length(${value.name})`, value);
    else if (!CAN_BE_TABLE.has(value.type) || this.isElement(value)) throw this.error('len counts the entries of a table, and length(…) the characters of a text', value);
    return false;
  }

  /** Runs a function somebody defined. `clear` empties the variable for the result first. */
  run(node, out, clear = false) {
    const { name, args } = this.functionCall(node);
    if (clear) this.emit('11', [out, '']);
    this.emit('132', [name, args, out ?? '']);
  }

  command(spec, node, outs) {
    const required = spec.params.length - (spec.optional ?? 0);
    const args = this.arguments(spec, node);
    if (args.length < required) throw this.error(`${show(node.callee)} needs ${count(required, 'value')}: ${signature(show(node.callee), spec)}`, node);
    const slots = slotsOf(ACTION_BY_ID.get(spec.id));
    const values = [];
    if (spec.inPlace !== undefined) {
      const target = outs[0] ?? this.temp();
      this.into(target, args[0], true);
      values[spec.inPlace] = target;
      spec.args.forEach((slot, i) => { values[slot] = this.argument(spec, slots[slot], args[i + 1]); });
      this.emit(spec.id, values);
      return true;
    }
    spec.args.forEach((slot, i) => { if (args[i]) values[slot] = this.argument(spec, slots[slot], args[i]); });
    spec.outs.forEach((slot, i) => {
      const optional = String(slots[slot].l ?? '').endsWith('?');
      values[slot] = outs[i] ?? (optional ? '' : this.temp());
    });
    if (outs[0] && !spec.outs.length) throw this.error(`${show(node.callee)} gives nothing back`, node);
    this.emit(spec.id, values);
    return spec.outs.length > 0;
  }

  method(spec, node, out) {
    const { callee } = node;
    if (out && !spec.outs.length) throw this.error(`${callee.name} gives nothing back`, node);
    const values = [];
    const slots = slotsOf(ACTION_BY_ID.get(spec.id));
    if (spec.on) {
      if (this.isElement(callee.object)) throw this.error(`${callee.name} works on ${spec.on === 'array' ? 'a table' : 'a sound'}, not on an element`, node);
      values[spec.self] = spec.on === 'array' ? this.tableName(callee.object) : this.readable(callee.object);
    } else {
      values[spec.self] = this.element(callee.object);
    }
    if (spec.tween) {
      this.tween(spec, node, values);
      return false;
    }
    const args = this.arguments(spec, node);
    const required = spec.params.length - (spec.optional ?? 0);
    if (args.length < required) throw this.error(`${callee.name} needs ${count(required, 'value')}: ${signature(`.${callee.name}`, spec)}`, node);
    spec.args.forEach((slot, i) => { if (args[i]) values[slot] = this.argument(spec, slots[slot], args[i]); });
    for (const [slot, value] of Object.entries(spec.fixed ?? {})) values[slot] = value;
    spec.outs.forEach((slot) => { values[slot] = out ?? this.temp(); });
    this.emit(spec.id, values);
    return spec.outs.length > 0;
  }

  /** page.box.tween(position="0,0,0,100", time=0.3) or .tween("Position", "0,0,0,100", 0.3) */
  tween(spec, node, values) {
    const named = { ...node.named };
    const extras = {};
    for (const key of ['time', 'style', 'direction']) {
      if (named[key]) extras[key] = named[key];
      delete named[key];
    }
    const left = Object.entries(named);
    let args = node.args;
    if (left.length === 1 && !args.length) {
      const [code, value] = left[0];
      const property = propertyFromCode(code);
      if (!property) throw this.error(`There is no property called ${code}.${propertyHint(code) ?? suggest(code, PROPERTY_CODES)}`, { from: value.nameFrom, to: value.nameTo });
      values[0] = property;
      args = [null, value];
    } else if (left.length) {
      throw this.error('tween animates one property: page.box.tween(rotation=90, time=0.5)', node);
    } else if (args.length < 2) {
      throw this.error('tween needs a property and its new value: page.box.tween(rotation=90, time=0.5)', node);
    } else {
      values[0] = this.propertyName(args[0]);
    }
    values[2] = this.value(args[1]);
    ['time', 'style', 'direction'].forEach((key, i) => {
      const value = extras[key] ?? args[2 + i];
      if (value) values[3 + i] = this.value(value);
    });
    this.emit(spec.id, values);
  }

  /** Arguments in order; named ones are put where they belong. */
  arguments(spec, node) {
    const args = [...node.args];
    for (const [name, value] of Object.entries(node.named)) {
      const place = spec.params.indexOf(name);
      if (place < 0) throw this.error(`There is no parameter called ${name}: ${signature(show(node.callee), spec)}`, { from: value.nameFrom, to: value.nameTo });
      args[place] = value;
    }
    if (args.length > spec.params.length) {
      throw this.error(`${show(node.callee)} takes ${count(spec.params.length, 'value')}: ${signature(show(node.callee), spec)}`, args[spec.params.length]);
    }
    return args;
  }

  argument(spec, slot, node) {
    if (!node) return '';
    const kind = slotKind({ id: spec.id }, slot);
    if (kind === 'object') return this.element(node);
    if (kind === 'variable') return this.readable(node);
    if (kind === 'table') return this.tableName(node);
    if (kind === 'key') return this.key(node);
    return this.value(node);
  }

  args(node) {
    const extra = Object.values(node.named)[0];
    if (extra) throw this.error('Functions take their values in order, without names', { from: extra.nameFrom, to: extra.nameTo });
    if (node.args.length > MAX_ARGUMENTS) throw this.error(`A function takes at most ${MAX_ARGUMENTS} values`, node.args[MAX_ARGUMENTS]);
    return node.args.map((arg) => this.value(arg));
  }

  /** Name and arguments of a function somebody defined. */
  functionCall(node) {
    const { callee } = node;
    if (callee.type !== 'name') throw this.error('Only functions made with "def" can be used here', callee);
    if (callee.name === 'call') {
      if (!node.args.length) throw this.error('Name the function: call("greet")', node);
      const rest = { ...node, args: node.args.slice(1) };
      return { name: node.args[0].type === 'string' ? textFromCode(node.args[0].value, this.scope) : this.value(node.args[0]), args: this.args(rest) };
    }
    if (BUILT_IN.has(callee.name)) {
      throw this.error(`${node.encoded ? 'encoded' : callee.name} is a command, not a function made with "def"`, callee);
    }
    const name = functionName({ value: callee.name });
    // The validator says once per page that the decoder is missing
    if (!this.functions.has(name) && !isDecoding(node)) {
      const near = suggest(callee.name, [...COMMANDS.keys(), ...CHECKS.keys(), ...[...this.functions].map(functionCode)]);
      this.warn(`No function is called ${callee.name}.${near || ` Define it with "def ${callee.name}():"`}`, callee);
    }
    return { name, args: this.args(node) };
  }

  functionReference(node) {
    if (node.type === 'name') return functionName({ value: node.name });
    return this.value(node);
  }

  /* ---------------- values ---------------- */

  /** Text for a slot. Everything that isn't a plain value is worked out in front of the block. */
  value(node) {
    if (this.shared.has(node)) return this.shared.get(node);
    const text = this.plain(node) ?? `{${this.helper(node)}}`;
    if (node.shared) this.shared.set(node, text);
    return text;
  }

  /**
   * Works a value out into a variable of its own and gives back its name. A function that
   * returns nothing leaves the variable alone, so what an earlier call gave has to go first.
   */
  helper(node) {
    const temp = this.temp();
    if (isOwnCall(node)) this.run(node, temp, true);
    else this.into(temp, node);
    return temp;
  }

  /** The first part of something bigger is worked out right in the variable for the result. */
  begin(target, node) {
    if (isOwnCall(node)) this.emit('11', [target, this.value(node)]);
    else this.into(target, node, true);
  }

  /** Text of a value that needs no block of its own, or null. */
  plain(node) {
    switch (node.type) {
      case 'number': return node.text;
      case 'bool': return node.value;
      case 'none': return '';
      case 'string':
        this.checkBraces(node);
        return textFromCode(node.value, this.scope);
      case 'json': return typeof node.value === 'string' ? node.value : JSON.stringify(node.value);
      case 'raw-value': return node.text;
      case 'name':
        if (node.name === 'page' || node.name === 'site' || node.name === 'cookies') throw this.error(`${node.name} has no value of its own`, node);
        if (RESERVED.has(node.name)) throw this.error(`"${node.name}" cannot be used as a name`, node);
        return `{${nameFromCode(node.name, this.scope)}}`;
      case 'call':
        if (isVar(node)) return `{${this.variableName(node)}}`;
        return isStr(node) ? this.plain(node.args[0]) : null;
      case 'index': {
        const path = this.entryPath(node);
        return path === null ? null : `{${path}}`;
      }
      case 'binary': {
        if (node.op !== '+' || !(isText(node.left) || isText(node.right))) return null;
        // "Hi " + name is one text with a variable in it
        const left = this.plain(node.left);
        const right = left === null ? null : this.plain(node.right);
        return right === null ? null : left + right;
      }
      default: return null;
    }
  }

  /** Only variables and entries fit into braces. Anything else would be shown as it is written. */
  checkBraces(node) {
    if (/\{[^{},]*\{[^{},]+\}/.test(node.value)) {
      this.warn('The game reads no braces inside of braces. Put the entry into a variable first: item = list[i]', node);
      return;
    }
    for (const [, inner] of node.value.matchAll(/(?<!\\)\{([^{}]*)\}/g)) {
      const [, table, entry] = /^\s*([\p{L}_][\p{L}\p{N}_]*)\[(?:"|')?([\p{L}\p{N}_ ]+)(?:"|')?\]\s*$/u.exec(inner) ?? [];
      if (table) this.warn(`Write "{${table}.${entry}}" for an entry of a table`, node);
      else if (node.format ? !isReference(inner) : LOOKS_LIKE_CODE.test(inner)) this.warn('Only variables fit into the braces of a text. Put the result into one first', node);
    }
  }

  /** `t["a"][1]` -> `t.a.1`, null when it takes a block to get there. */
  entryPath(node) {
    if (node.type === 'name' || isVar(node)) {
      if (node.type === 'name' && RESERVED.has(node.name)) return null;
      return this.variableName(node);
    }
    if (node.type !== 'index') return null;
    const base = this.entryPath(node.object);
    if (base === null || base === '') return null;
    const { key } = node;
    if (key.type === 'number') return `${base}.${key.text}`;
    if (key.type === 'string') {
      const text = textFromCode(key.value, this.scope);
      if (text === '' || /[.{}]/.test(text)) return null;
      return `${base}.${text}`;
    }
    return null; // the game doesn't read {t.{i}}, a key in a variable takes "Get entry"
  }

  /** Puts a value into a variable. `started` skips a block that would change nothing. */
  into(target, node, started = false) {
    const here = `{${target}}`;
    if (node.type === 'index') {
      const { object } = node;
      if (object.type === 'name' && object.name === 'cookies') {
        this.emit('36', [this.value(node.key), target]);
        return;
      }
      if (object.type === 'attribute' && object.name === 'attributes') {
        this.emit('139', [this.value(node.key), this.element(object.object), target]);
        return;
      }
      if (object.type === 'attribute' && object.name === 'property') {
        this.emit('39', [this.propertyName(node.key), this.element(object.object), target]);
        return;
      }
      if (object.type === 'attribute' && object.name === 'sound') {
        this.emit('95', [this.value(node.key), this.readable(object.object), target]);
        return;
      }
      if (this.isElement(node)) {
        this.elementInto(target, node);
        return;
      }
      const table = this.tableName(object);
      this.emit('56', [this.value(node.key), table, target]);
      return;
    }
    const plain = this.plain(node);
    if (plain !== null) {
      if (!started || plain !== here) this.emit('11', [target, plain]);
      return;
    }
    switch (node.type) {
      case 'binary': this.calculate(target, node); return;
      case 'negative':
        this.begin(target, node.value);
        this.emit('14', [target, '-1']);
        return;
      case 'attribute': {
        if (this.isElement(node)) {
          this.elementInto(target, node);
          return;
        }
        if (node.object.type === 'name' && node.object.name === 'math') {
          this.math(node.name, null, target);
          return;
        }
        if (this.isSoundProperty(node)) {
          this.emit('95', [node.name === 'volume' ? 'Volume' : 'Playback Speed', this.readable(node.object), target]);
          return;
        }
        const property = this.property(node);
        this.emit('39', [property, this.element(node.object), target]);
        return;
      }
      case 'call':
        if (!this.call(node, target)) throw this.error(`${show(node.callee)} gives nothing back`, node);
        return;
      case 'try': {
        const { name, args } = this.functionCall(node.call);
        this.emit('134', [name, args, target]);
        return;
      }
      case 'choice': {
        const result = this.mentions(node.test, target) || this.mentions(node.otherwise, target) ? this.temp() : target;
        if (!this.mentions(node.value, result)) this.keep(result);
        this.condition(node.test);
        this.begin(result, node.value);
        this.emit('112');
        this.begin(result, node.otherwise);
        this.emit('25');
        if (result !== target) this.emit('11', [target, `{${result}}`]);
        return;
      }
      case 'gate':
        if (isTest(node)) this.truth(target, node);
        else this.either(target, node);
        return;
      case 'compare': case 'not':
        this.truth(target, node);
        return;
      case 'list': {
        const numbers = this.numberList(node);
        if (numbers) {
          this.emit('57', [numbers.text, numbers.separator, target]);
          return;
        }
        const table = node.items.some((item) => this.mentions(item, target)) ? this.temp() : target;
        this.emit('54', [table]);
        if (node.items.every((item) => this.isElement(item))) node.items.forEach((item, i) => this.emit('66', [String(i + 1), table, this.element(item)]));
        else for (const item of node.items) this.listItem(table, item);
        if (table !== target) this.emit('11', [target, `{${table}}`]);
        return;
      }
      case 'table': {
        const table = node.entries.some((entry) => this.mentions(entry.value, target) || this.mentions(entry.key, target)) ? this.temp() : target;
        this.emit('54', [table]);
        for (const { key, value } of node.entries) {
          this.store({ type: 'index', object: { type: 'raw-name', name: table }, key, from: key.from, to: key.to }, value);
        }
        if (table !== target) this.emit('11', [target, `{${table}}`]);
        return;
      }
      default:
        throw this.error('This is not a value', node);
    }
  }

  /**
   * `a or b` and `a and b` as a value: one of the two, as in `name = cookies["name"] or "Guest"`.
   * Variables are looked at before they are copied, and what is left without a value is an empty
   * text: the word "false" would count as something.
   */
  either(target, node) {
    const { op, left, right } = node;
    const isSame = op === 'or' && this.isVariable(left) && this.variableName(left) === target;
    const result = !isSame && this.mentions(node, target) ? this.temp() : target;
    /** Puts in the second value; the result is not true before */
    const second = () => {
      const guarded = this.isVariable(right);
      if (guarded) this.condition(right);
      this.begin(result, right);
      if (guarded) this.emit('25');
    };
    if (op === 'and') {
      this.emit('11', [result, '']);
      if (this.isGate(node)) {
        this.condition(node);
        this.begin(result, right);
      } else {
        this.condition(left);
        second();
      }
    } else if (!isSame && (this.isVariable(left) || isTest(left))) {
      if (this.isVariable(right)) this.emit('11', [result, '']);
      this.keep(result);
      this.condition(left);
      this.begin(result, isTest(left) ? { ...left, type: 'bool', value: 'true' } : left);
      this.emit('112');
      second();
    } else {
      if (!isSame) this.begin(result, left);
      this.emit('46', [result, result]);
      second();
    }
    this.emit('25');
    if (result !== target) this.emit('11', [target, `{${result}}`]);
  }

  /**
   * A list of nothing but numbers is one text that Split cuts up, instead of a block for each
   * entry. Words keep their own blocks, because Roblox could censor the whole text for one of them.
   * @returns {{text: string, separator: string} | null}
   */
  numberList(node) {
    const items = node.items.map((item) => (item.type === 'number' || item.type === 'string' ? this.plain(item) : ''));
    if (!items.length || !items.every((item) => ONLY_NUMBERS.test(item))) return null;
    const separator = SEPARATORS.find((sign) => !items.some((item) => item.includes(sign)));
    return separator ? { text: items.join(separator), separator } : null;
  }

  listItem(table, item) {
    if (this.isElement(item)) {
      const temp = this.temp();
      this.elementInto(temp, item);
      this.emit('89', [`{${temp}}`, '', table]);
      return;
    }
    this.emit('89', [this.value(item), '', table]);
  }

  /** a + b, a - b, … into a variable, step by step */
  calculate(target, node) {
    const { op, left, right } = node;
    if (op === '//') {
      this.calculate(target, { ...node, op: '/' });
      this.emit('17', [target]);
      return;
    }
    if (op === '+' && (isText(left) || isText(right))) {
      const a = this.value(left);
      const b = this.value(right);
      this.emit('11', [target, a + b]);
      return;
    }
    if (op === '+') this.warnAboutTexts(left, right, node);
    // 6 * (1 - x) is (1 - x) * 6, which needs no variable in between. Functions keep their order. Only for
    // local variables: a block that stops with an error leaves half of it behind, and others could read that
    if ((op === '+' || op === '*') && /^l![^.]+$/.test(target) && left.type === 'number' && right.type === 'binary' && !isText(right) && !callsFunction(right) && this.onlyBegins(right, target)) {
      this.into(target, right);
      this.emit(ASSIGN_IDS[`${op}=`], [target, this.value(left)]);
      return;
    }
    // The right side is worked out first if it needs the old value of the target
    const amount = this.mentions(right, target) ? `{${this.helper(right)}}` : null;
    this.begin(target, left);
    this.emit(ASSIGN_IDS[`${op}=`], [target, amount ?? this.value(right)]);
  }

  /** A calculation that needs the old value of the variable for nothing but its first number. */
  onlyBegins(node, variable) {
    return node.type !== 'binary' || (!this.mentions(node.right, variable) && this.onlyBegins(node.left, variable));
  }

  /** Nobody can tell two variables with text from two with numbers, so the block adds them. */
  warnAboutTexts(left, right, place) {
    // Adding a number is meant: `text += 0` turns a text into one
    const isText = (node) => this.holds(node, 'text', 'typed') && !this.holds(node, 'typed');
    if ([left, right].some((node) => kindOf(node) === 'number') || ![left, right].some(isText)) return;
    const [a, b] = [left, right].map((node) => (node.type === 'name' ? node.name : '…'));
    this.warn(`"+" adds numbers here. Texts are put together like this: "{${a}}{${b}}"`, place);
  }

  /** An element as the value of a variable. Only tables can take one, so it goes through one. */
  elementInto(target, node) {
    const table = this.temp();
    this.emit('54', [table]);
    this.emit('66', ['element', table, this.element(node)]);
    this.emit('56', ['element', table, target]);
  }

  mentions(node, variable) {
    if (!node || typeof node !== 'object') return false;
    if (Array.isArray(node)) return node.some((item) => this.mentions(item, variable));
    const root = variable.split('.')[0];
    if (node.type === 'name') return nameFromCode(node.name, this.scope) === root;
    if (isVar(node)) return this.variableName(node).split('.')[0] === root;
    if (node.type === 'string') return textFromCode(node.value, this.scope).includes(`{${root}`);
    if (node.type === 'raw-value') return node.text.includes(`{${root}`);
    // A function may read every variable that isn't local
    if (isOwnCall(node) && !variable.startsWith('l!')) return true;
    return Object.values(node).some((value) => typeof value === 'object' && this.mentions(value, variable));
  }

  /* ---------------- conditions ---------------- */

  /** Opens the If for a test of any kind. */
  condition(node) {
    const simple = this.simpleCondition(node, false);
    if (simple) {
      this.emit(simple.id, simple.values);
      return;
    }
    const temp = this.temp();
    this.truth(temp, node);
    this.emit('18', [`{${temp}}`, 'true']);
  }

  /** Sets a variable to true or false. */
  truth(target, node) {
    const result = this.mentions(node, target) ? this.temp() : target;
    this.emit('11', [result, 'false']);
    this.raise(result, node);
    if (result !== target) this.emit('11', [target, `{${result}}`]);
  }

  /** Sets a variable that is false to true if the test is. */
  raise(result, node) {
    if (node.type !== 'gate' || node.op !== 'or' || this.isGate(node)) {
      this.whenTrue(node, () => this.emit('11', [result, 'true']));
      return;
    }
    this.raise(result, node.left);
    // The right side only counts, and may only run a function, if the left one was false
    const right = this.apart(() => this.raise(result, node.right));
    // For a plain comparison (If, Set, end) that makes no difference
    const needed = right.length > 3;
    if (needed) this.emit('18', [`{${result}}`, 'false']);
    this.actions.push(...right);
    if (needed) this.emit('25');
  }

  /** The blocks that `work` writes, without adding them. */
  apart(work) {
    const { actions } = this;
    this.actions = [];
    try {
      work();
      return this.actions;
    } finally {
      this.actions = actions;
    }
  }

  /** Blocks that run `then` when the test is true. It is written once, whatever the test is. */
  whenTrue(node, then) {
    if (node.type === 'gate' && !this.isGate(node)) {
      if (node.op === 'and') {
        this.whenTrue(node.left, () => this.whenTrue(node.right, then));
        return;
      }
      if (node.op === 'or') {
        const either = this.temp();
        this.truth(either, node);
        this.emit('18', [`{${either}}`, 'true']);
        then();
        this.emit('25');
        return;
      }
      const [a, b] = [this.temp(), this.temp()];
      this.truth(a, node.left);
      this.truth(b, node.right);
      if (node.op === 'xor') this.emit('19', [`{${a}}`, `{${b}}`]);
      else this.emit('18', [`{${a}},{${b}}`, 'false,false']);
      then();
      this.emit('25');
      return;
    }
    if (node.type === 'not' && !this.simpleCondition(node, false, true)) {
      this.condition(node.value);
      this.emit('112');
      then();
      this.emit('25');
      return;
    }
    const simple = this.simpleCondition(node, false);
    this.emit(simple.id, simple.values);
    then();
    this.emit('25');
  }

  /** `a and b` with two variables is a block of its own. */
  isGate(node) {
    return node.type === 'gate' && this.isVariable(node.left) && this.isVariable(node.right);
  }

  isVariable(node) {
    return (node.type === 'name' && !RESERVED.has(node.name)) || isVar(node);
  }

  /**
   * The one block for a test, or null. With `opposite`, the block for its contrary.
   * With `probe` nothing is written, only the answer counts.
   */
  simpleCondition(node, opposite, probe = false) {
    const turned = (id, values) => {
      if (!opposite) return { id, values: probe ? [] : values() };
      return OPPOSITE[id] ? { id: OPPOSITE[id], values: probe ? [] : values() } : null;
    };
    if (node.type === 'not') return this.simpleCondition(node.value, !opposite, probe);
    if (node.type === 'compare') {
      if (node.op === 'in' || node.op === 'not in') return turned(node.op === 'in' ? '37' : '38', () => {
        if (kindOf(node.right) === 'table' || this.holds(node.right, 'table')) {
          this.warn(`"in" looks for a part of a text. Go through a table with "for item in ${node.right.name ?? 'table'}:"`, node);
        }
        const part = this.value(node.left);
        return [this.value(node.right), part];
      });
      return turned(COMPARE_IDS[node.op], () => {
        this.warnAboutNone(node);
        return [this.value(node.left), this.value(node.right)];
      });
    }
    if (node.type === 'gate') {
      if (!this.isGate(node)) return null;
      return turned(GATE_IDS[node.op], () => {
        this.warnAboutFalse(node.left);
        this.warnAboutFalse(node.right);
        return [this.variableName(node.left), this.variableName(node.right)];
      });
    }
    if (this.isVariable(node)) {
      const values = () => {
        this.warnAboutFalse(node);
        return [this.variableName(node), this.variableName(node)];
      };
      return { id: opposite ? '46' : '44', values: probe ? [] : values() };
    }
    if (node.type === 'call') {
      const { callee } = node;
      if (callee.type === 'name' && CHECKS.has(callee.name)) {
        const check = CHECKS.get(callee.name);
        if (callee.name === 'mouse_down') return turned(this.mouseButton(node), () => []);
        if (node.args.length !== check.args.length) throw this.error(`${callee.name} needs ${count(check.args.length, 'value')}`, node);
        return turned(check.id, () => node.args.map((arg) => (callee.name === 'key_down' ? this.key(arg) : this.readable(arg))));
      }
      if (callee.type === 'attribute' && METHOD_CHECKS.has(callee.name)) {
        if (node.args.length !== 1) throw this.error(`${callee.name} needs one element`, node);
        return turned(METHOD_CHECKS.get(callee.name).id, () => [this.element(callee.object), this.element(node.args[0])]);
      }
    }
    if (node.type === 'bool') return turned('18', () => [node.value, 'true']);
    if (node.type === 'attribute' && !this.isElement(node)) {
      const property = propertyFromCode(node.name);
      if (property && FLAGS.has(property)) return turned('18', () => [this.value(node), 'true']);
    }
    // Any other value: true when it is not 0 or empty
    if (probe) return { id: '44', values: [] };
    this.warnAboutFalse(node);
    const temp = this.helper(node);
    return { id: opposite ? '46' : '44', values: [temp, temp] };
  }

  /** The word "false" in a variable counts as something for the blocks AND, OR, NOR and XOR. */
  warnAboutFalse(node) {
    if (!this.canBeFalse(node)) return;
    const text = isOwnCall(node) && node.callee.type === 'name' ? `${node.callee.name}(…)` : node.name ?? 'value';
    this.warn(`The text false counts as true here. Write "if ${text} == true:"`, node);
  }

  /** Values that are the text true or false, as far as it can be seen. */
  canBeFalse(node) {
    if (node.type === 'choice') return this.canBeFalse(node.value) || this.canBeFalse(node.otherwise);
    if (node.type === 'bool' || isTest(node)) return true;
    if (node.type === 'gate') return this.canBeFalse(node.right) || (node.op === 'or' && this.canBeFalse(node.left));
    if (node.type === 'attribute') return !this.isElement(node) && FLAGS.has(propertyFromCode(node.name));
    if (isOwnCall(node)) return node.callee.type === 'name' && this.flags.has(`${node.callee.name}()`);
    return this.flags.has(this.kindKey(node));
  }

  /** What was never set is not an empty text in the game. */
  warnAboutNone({ op, left, right }) {
    if (!['==', '!='].includes(op) || (left.type === 'none') === (right.type === 'none')) return;
    const value = left.type === 'none' ? right : left;
    const isEntry = value.type === 'index' && !this.isElement(value);
    if (!isEntry && (!this.isVariable(value) || this.blank.has(this.kindKey(value)))) return;
    const name = value.name ?? (value.object?.name && value.key.type === 'string' ? `${value.object.name}["${value.key.value}"]` : '…');
    this.warn(`none is an empty text here. To see whether there is a value, write ${op === '==' ? 'not ' : ''}exists(${name})`, value);
  }

  mouseButton(node) {
    const button = node.args[0];
    if (!button) return MOUSE_BUTTONS.left;
    const id = button.type === 'string' ? MOUSE_BUTTONS[button.value.toLowerCase()] : null;
    if (!id) throw this.error('Use "left", "middle" or "right"', button);
    return id;
  }

  key(node) {
    if (node.type === 'name') throw this.error(`Put the key in quotes: "${node.name}"`, node);
    return this.value(node);
  }

  /* ---------------- names ---------------- */

  variableName(node) {
    if (node.type === 'raw-name') return node.name;
    if (node.type === 'name') {
      if (RESERVED.has(node.name)) throw this.error(`"${node.name}" cannot be used as a name`, node);
      return nameFromCode(node.name, this.scope);
    }
    if (isVar(node)) {
      const [name] = node.args;
      if (name?.type === 'json') return String(name.value);
      if (name?.type !== 'string') throw this.error('Put the name in quotes: var("my name")', node);
      return name.value;
    }
    throw this.error('Expected the name of a variable', node);
  }

  /** Name of a variable that holds the value. Slots for a name can't take an entry of a table. */
  readable(node) {
    if (node.type === 'name' || isVar(node)) return this.variableName(node);
    return this.helper(node);
  }

  tableName(node) {
    if (node.type === 'raw-name') return node.name;
    if (CAN_BE_TABLE.has(node.type) && !this.isElement(node)) return this.readable(node);
    if (this.isElement(node)) throw this.error('An element is not a table. Write page.box.property[name] when the name of a property is in a variable, and page.box.attributes["price"] for own data', node);
    throw this.error('Expected the name of a table', node);
  }

  /** True for page.name, page["id"], site, script.parent and object("…"). */
  isElement(node) {
    if (node.type === 'name') return node.name === 'site';
    if (node.type === 'attribute' || node.type === 'index') {
      const { object } = node;
      if (object.type !== 'name') return false;
      if (object.name === 'page') return true;
      return object.name === 'script' && node.name === 'parent';
    }
    return node.type === 'call' && node.callee.type === 'name' && node.callee.name === 'object';
  }

  /** Value of an object slot. */
  element(node) {
    const value = this.elementValue(node);
    if (value !== null) return value;
    if (['call', 'choice', 'index'].includes(node.type)) return `{${this.helper(node)}}`;
    throw this.error('Expected an element, for example page.title', node);
  }

  elementValue(node) {
    if (node.type === 'none') return '';
    if (node.type === 'name' && node.name === 'site') return 'Page';
    if (node.type === 'name' && node.name === 'page') throw this.error('Name an element behind the dot: page.title. The page itself is "site"', node);
    if (node.type === 'attribute' && node.object.type === 'name') {
      if (node.object.name === 'page') return this.namedElement(node.name, { from: node.nameFrom, to: node.to });
      if (node.object.name === 'script' && node.name === 'parent') return '(parent)';
    }
    if (node.type === 'index' && node.object.type === 'name' && node.object.name === 'page') {
      if (node.key.type !== 'string' && node.key.type !== 'json') throw this.error('Put the name or ID in quotes: page["my button"]', node.key);
      const name = String(node.key.value);
      const id = this.elements.find(name);
      if (id === null) this.warn(missingElement(name), node);
      return id ?? name;
    }
    if (node.type === 'call' && node.callee.type === 'name' && node.callee.name === 'object') {
      const [text] = node.args;
      if (text?.type === 'json') return String(text.value);
      if (text?.type !== 'string') throw this.error('Put the text in quotes', node);
      return text.value;
    }
    if (this.isVariable(node)) {
      const raw = this.variableName(node);
      if (node.type === 'name' && this.index.byAlias.has(node.name) && !this.known.has(node.name)) {
        this.known.add(node.name);
        this.warn(`${node.name} is a variable here. The element is page.${node.name}`, node);
      }
      return `{${raw}}`;
    }
    if (node.type === 'index') return this.plain(node);
    if (node.type === 'string') throw this.error(`Write page["${node.value}"] for an element`, node);
    return null;
  }

  namedElement(name, place) {
    const nodes = this.index.byAlias.get(name);
    if (!nodes) {
      const near = suggest(name, this.elements.aliases(), 'page.');
      throw this.error(`No element is called ${name}.${near}`, place);
    }
    if (nodes.length > 1) this.warn(`${nodes.length} elements are called ${name}. This is the first one`, place);
    const id = String(nodes[0].globalid ?? '');
    if (!id) throw this.error(`${name} has no ID. Change something on it, then it gets one`, place);
    return id;
  }

  isSoundProperty(node) {
    return (node.name === 'volume' || node.name === 'speed') && !this.isElement(node.object);
  }

  /** Name of a property from page.box.background_color */
  property(node) {
    const name = propertyFromCode(node.name);
    if (name) return name;
    const place = { from: node.nameFrom, to: node.to };
    if (METHODS.has(node.name) || METHOD_CHECKS.has(node.name)) throw this.error(`${node.name} is a function, it needs parentheses: ${node.name}()`, place);
    if (ELEMENT_TRIGGERS.has(node.name)) throw this.error(`${node.name} is an event. Write "when page.start.${node.name}:" at the start of a line`, place);
    throw this.error(`There is no property called ${node.name}.${propertyHint(node.name) ?? suggest(node.name, PROPERTY_CODES)}`, place);
  }

  propertyName(node) {
    if (node.type !== 'string') return this.value(node);
    return propertyFromCode(node.value) ?? textFromCode(node.value, this.scope);
  }
}

/* ============================================================
 * HELPERS
 * ============================================================ */

const isVar = (node) => node.type === 'call' && node.callee.type === 'name' && node.callee.name === 'var';

const isStr = (node) => node.type === 'call' && node.callee.type === 'name' && node.callee.name === 'str' && node.args.length === 1;

/** A call of a function that somebody defined. */
const isOwnCall = (node) => node.type === 'call' && node.callee.type === 'name' && (node.callee.name === 'call' || !BUILT_IN.has(node.callee.name));

/** d("0330690910"), a call of the decoder somebody can import */
const isDecoding = ({ callee, args }) => callee.name === DECODER.name && args.length === 1 && isCode(args[0].value ?? args[0].text);

/** What can stand where a table belongs. */
const CAN_BE_TABLE = new Set(['raw-name', 'name', 'index', 'call', 'list', 'table', 'choice', 'gate']);

/** Something that is only true or false, whatever stands in it. */
function isTest(node) {
  if (node.type === 'gate') return !['and', 'or'].includes(node.op) || (isTest(node.left) && isTest(node.right));
  if (node.type === 'call') return CHECKS.has(node.callee.name) || (node.callee.type === 'attribute' && METHOD_CHECKS.has(node.callee.name));
  return ['compare', 'not', 'bool'].includes(node.type);
}

/** The command a call stands for, also when it is written in another way. */
const commandOf = (node) => (node.type === 'call' && node.callee.type === 'name' ? COMMAND_ALIASES[node.callee.name] ?? node.callee.name : null);

/** Something that can only be text, so "+" puts it together instead of adding. */
function isText(node) {
  // "-{x}" with quotes is how the block "Increase by -{x}" looks
  if (node.type === 'string') return !/^-\{[^{}]+\}$/.test(node.value);
  if (node.type === 'binary') return node.op === '+' && (isText(node.left) || isText(node.right));
  return isStr(node) || GIVES_TEXT.has(commandOf(node)) || (node.encoded && commandOf(node) === DECODER.name);
}

/** What a value is, as far as it can be seen: 'text', 'number', 'table' or null. */
function kindOf(node) {
  if (node.type === 'string') {
    if (isBareValue(node.value)) return 'number';
    return node.value === '' || node.value.replace(/\{[^{}]*\}/g, '') !== '' ? 'text' : null;
  }
  if (node.type === 'list' || node.type === 'table' || GIVES_TABLE.has(commandOf(node)) || (node.type === 'call' && GIVES_TABLE.has(node.callee.name))) return 'table';
  if (isText(node)) return 'text';
  return ['number', 'negative', 'binary', 'bool'].includes(node.type) ? 'number' : null;
}

/** A name with an operator, a call or an entry behind it, such as `a + 1` or `len(t)` */
const LOOKS_LIKE_CODE = /^\s*(?:[lo]!)?[\p{L}_][\p{L}\p{N}_]*(?:\s*\(.*\)|\s+[-+*/%]\s+.+|[+*/%].+)\s*$/u;

/** Is this a variable or an entry, or a position such as {0.5, 0}? */
function isReference(inner) {
  if (/^-?[\d.]+\s*,\s*-?[\w.]+$/.test(inner.trim())) return true;
  const [, root] = /^((?:[lo]!)?[\p{L}\p{N}_]+)(?:\.[^.]+)*$/u.exec(inner) ?? [];
  return root !== undefined && !RESERVED.has(root);
}

function conjunction(node) {
  return node.type === 'gate' && node.op === 'and' ? [...conjunction(node.left), ...conjunction(node.right)] : [node];
}

/** Does a function that somebody defined run in here? */
function callsFunction(node) {
  if (!node || typeof node !== 'object') return false;
  return (node.type === 'call' && isOwnCall(node)) || node.type === 'try' || Object.values(node).some(callsFunction);
}

function negated(node) {
  if (node.type === 'number') return { ...node, text: node.text.startsWith('-') ? node.text.slice(1) : `-${node.text}` };
  return { type: 'negative', value: node, from: node.from, to: node.to };
}

/** `f12` stands for the function 12, like v12 for the variable. */
export function functionName({ value, quoted }) {
  return !quoted && /^f\d+$/.test(value) ? value.slice(1) : value;
}

/** Function name as an identifier, or null if it has to be quoted. */
export function functionCode(raw) {
  if (/^\d+$/.test(raw)) return `f${raw}`;
  if (/^f\d+$/.test(raw) || RESERVED.has(raw) || !/^(?:o!)?[\p{L}_][\p{L}\p{N}_]*$/u.test(raw)) return null;
  return raw;
}

function show(callee) {
  return callee.type === 'attribute' ? callee.name : callee.name ?? 'this';
}

function signature(name, spec) {
  const required = spec.params.length - (spec.optional ?? 0);
  return `${name}(${spec.params.map((param, i) => (i < required ? param : `${param}?`)).join(', ')})`;
}

const count = (n, what) => (n === 0 ? `no ${what}s` : n === 1 ? `one ${what}` : `${n} ${what}s`);

/** What is said about page["k3"] when nothing has that name or ID. */
export const missingElement = (name) => (name ? `No element has the name or ID "${name}"` : 'No element is chosen here');

/** " Did you mean …?" for a name with a typo, otherwise "". */
export function suggest(name, names, prefix = '') {
  const wanted = String(name).toLowerCase();
  let best = null;
  let distance = Math.min(3, Math.ceil(wanted.length / 3)) + 0.5;
  for (const candidate of names) {
    if (!candidate) continue;
    const d = editDistance(wanted, candidate.toLowerCase(), Math.floor(distance));
    if (d < distance) {
      best = candidate;
      distance = d;
    }
  }
  return best ? ` Did you mean ${prefix}${best}?` : '';
}

/** Letters to add, remove, change or swap to get from a to b. */
function editDistance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return Infinity;
  let before = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return row[b.length];
}
