/**
 * Writes blocks as code.
 *
 * Every line is read back while it is written. If it wouldn't give the same block again
 * (an odd shape from an old export, a function called "log"), the block is written in a
 * plainer form, at last as block({…}) with its JSON. So nothing a site contains gets lost.
 */

import {
  ACTION_BY_ID, END_ID, EVENT_BY_ID, FUNCTION_ID, MODERN_ID, NAME_KINDS, isOptional, slotKind, slotsOf, toTree
} from './blocks.js';
import { plainText } from './block_words.js';
import {
  ASSIGN_IDS, BUILT_IN, CHECKS, COMMANDS, COMPARE_IDS, ELEMENT_TRIGGERS, GATE_IDS, METHODS, METHOD_CHECKS, MOUSE_BUTTONS,
  OPPOSITE, TRIGGERS, byId
} from './code_commands.js';
import {
  BROUGHT, ElementNames, isIdentifier, paramsOf, propertyToCode, quote, scopeOf, textToCode, valueToCode, variableToCode
} from './code_names.js';
import { compileActions, compileCode, functionCode } from './code_compiler.js';
import { DocumentIndex, actionsOf } from '../model/document.js';

export { actionsOf, paramsOf };

const COMMAND_OF = byId(COMMANDS);
const METHOD_OF = byId(METHODS);
const TRIGGER_OF = byId(TRIGGERS);
const ELEMENT_TRIGGER_OF = byId(ELEMENT_TRIGGERS);
const METHOD_CHECK_OF = byId(METHOD_CHECKS);
const flip = (table) => new Map(Object.entries(table).map(([code, id]) => [id, code]));
const ASSIGN_OF = flip(ASSIGN_IDS);
const COMPARE_OF = flip(COMPARE_IDS);
const GATE_OF = flip(GATE_IDS);
const BUTTON_OF = flip(MOUSE_BUTTONS);
const IN_PLACE = new Set([...COMMANDS].filter(([, spec]) => spec.inPlace !== undefined).map(([, spec]) => spec.id));

/** Blocks that change a variable by a value */
const CHANGES = new Set(Object.values(ASSIGN_IDS));

export const INDENT = '    ';

/* ============================================================
 * COMPARING
 * ============================================================ */

/**
 * The values of a block in the order of its documented slots, or null when it is built
 * differently. A missing argument list or optional slot counts as empty.
 */
export function valuesOf(block, isEvent = false) {
  const spec = (isEvent ? EVENT_BY_ID : ACTION_BY_ID).get(String(block?.id));
  if (!spec || !Array.isArray(block.text)) return null;
  const have = slotsOf(block);
  const values = [];
  let i = 0;
  for (const wanted of slotsOf(spec)) {
    const slot = have[i];
    if (wanted.t === 'tuple') {
      if (slot && (slot.t === 'tuple' || Array.isArray(slot.value))) {
        if (!Array.isArray(slot.value ?? [])) return null;
        values.push((slot.value ?? []).map((item) => String((typeof item === 'object' ? item?.value : item) ?? '')));
        i++;
      } else {
        values.push([]);
      }
      continue;
    }
    if (!slot) {
      if (!isOptional(wanted)) return null;
      values.push('');
      continue;
    }
    if (slot.value !== undefined && slot.value !== null && typeof slot.value === 'object') return null;
    const text = String(slot.value ?? '');
    // "{score}" in a slot for a name is the same as "score"
    values.push(NAME_KINDS.has(slotKind(spec, wanted)) ? text.replace(/^\{([^{}]+)\}$/, '$1') : text);
    i++;
  }
  if (i !== have.length) return null;
  // Older exports: "Add 1 to count" instead of "Increase count by 1"
  if (!isEvent && CHANGES.has(spec.id) && have[0].l !== 'variable' && have[1].l === 'variable') return [have[1], have[0]].map((slot, n) => (n ? String(slot.value ?? '') : String(slot.value ?? '').replace(/^\{([^{}]+)\}$/, '$1')));
  return values;
}

const actionKeys = new WeakMap();

/** Two actions with the same key do the same, no matter how they are written down. */
export function actionKey(action) {
  let key = actionKeys.get(action);
  if (key === undefined) {
    const id = String(action?.id);
    const values = valuesOf(action);
    key = JSON.stringify(values ? [MODERN_ID[id] ?? id, values] : [id, 'raw', action?.text]);
    if (action && typeof action === 'object') actionKeys.set(action, key);
  }
  return key;
}

/** The same for the head of an event. */
export function eventKey(event) {
  const id = String(event?.id);
  const values = valuesOf(event, true);
  return JSON.stringify([id, values ?? event?.text, paramsOf(event)]);
}

const sameActions = (a, b) => Boolean(a) && a.length === b.length && a.every((action, i) => actionKey(action) === actionKey(b[i]));

/* ============================================================
 * WRITING
 * ============================================================ */

/**
 * @param {object} event
 * @param {object} [options]
 * @param {DocumentIndex} [options.index]
 * @returns {string} The event as code, without a line break at the end
 */
export function printEvent(event, options = {}) {
  return new Printer(options).event(event);
}

/** The body of an event is written with `pad` in front of every line. */
export class Printer {
  constructor({ index = new DocumentIndex([]) } = {}) {
    this.options = { index };
    this.elements = new ElementNames(index);
  }

  event(event) {
    this.open(event);
    this.out.push(this.firstLine(event));
    this.body(toTree(actionsOf(event)), INDENT);
    return this.out.join('\n');
  }

  open(event) {
    this.event = event;
    this.params = paramsOf(event);
    this.scope = scopeOf(event);
    this.out = [];
  }

  firstLine(event) {
    const head = this.head(event);
    return head && this.readsAs(head, eventKey(event)) ? head : `when event(${raw(event, true)}):`;
  }

  readsAs(head, key) {
    const { events, errors } = compileCode(`${head} pass`, this.options);
    return !errors.length && events.length === 1 && eventKey(events[0].event) === key;
  }

  head(event) {
    const id = String(event.id);
    const values = valuesOf(event, true);
    if (!values) return null;
    if (id === FUNCTION_ID) {
      const params = this.params.map((param) => this.scope.toCode.get(`l!${param}`) ?? quote(param));
      return `def ${functionCode(values[0]) ?? quote(values[0])}(${params.join(', ')}):`;
    }
    if (id === '2') return `when key(${quote(textToCode(values[0]))}):`;
    if (TRIGGER_OF.has(id)) return `when ${TRIGGER_OF.get(id)}:`;
    if (ELEMENT_TRIGGER_OF.has(id)) return `when ${this.elements.toCode(values[0])}.${ELEMENT_TRIGGER_OF.get(id)}:`;
    return null;
  }

  line(pad, text) {
    this.out.push(pad + text);
  }

  body(nodes, pad) {
    if (!nodes.length) this.line(pad, 'pass');
    for (const node of nodes) this.node(node, pad);
  }

  node(node, pad) {
    if (node.body) this.block(node, pad);
    else this.line(pad, this.statement(node.action));
  }

  /** First of the candidates that gives exactly these actions when it is read back. */
  pick(candidates, actions, suffix = '') {
    for (const candidate of candidates) {
      const text = typeof candidate === 'function' ? candidate() : candidate;
      if (text && sameActions(compileActions(text + suffix, this.options, [...this.params, ...(BROUGHT[this.event.id] ?? [])]), actions)) return text;
    }
    return null;
  }

  statement(action) {
    const values = valuesOf(action);
    const candidates = values ? [() => this.numberList(String(action.id), values), () => this.simple(String(action.id), values)] : [];
    return this.pick(candidates, [action]) ?? `block(${raw(action)})`;
  }

  /** `t = [1, 2, 3]` for a Split of numbers. Whether it is one shows when it is read back. */
  numberList(id, values) {
    if (id !== '57' || !values[1] || !values[2] || !/^[-.,\d]+$/.test(values[0])) return null;
    return `${variableToCode(values[2], this.scope)} = [${values[0].split(values[1]).map((item) => valueToCode(item, this.scope)).join(', ')}]`;
  }

  /* ---------------- blocks with a body ---------------- */

  block(node, pad) {
    const { action } = node;
    const id = String(action.id);
    const close = { id: END_ID, text: ['end'] };

    if (id === '23') {
      const test = this.whileTest(node);
      if (test) {
        this.line(pad, `while ${test}:`);
        this.body(node.body.slice(1), pad + INDENT);
        return;
      }
      this.line(pad, 'forever:');
      this.body(node.body, pad + INDENT);
      return;
    }
    if (id === '113') {
      const { head, skip } = this.iterate(node, close);
      this.line(pad, head);
      this.body(node.body.slice(skip), pad + INDENT);
      return;
    }

    const values = valuesOf(action);
    if (id === '22' || id === '61') {
      const head = values && this.pick([
        id === '22' ? `repeat ${valueToCode(values[0], this.scope)}:` : `for index, value in legacy(${variableToCode(values[0], this.scope)}):`
      ], [action, close], ' pass');
      this.line(pad, head ?? `block(${raw(action)}):`);
      this.body(node.body, pad + INDENT);
      return;
    }

    let test = values && this.test(id, values);
    let { body, otherwise, body2 } = node;
    if (test && !this.pick([`if ${test}:`], [action, close], ' pass')) test = null;
    if (test && otherwise && !body.length && !OPPOSITE[id]) {
      // "If key down / else" with nothing in the first branch
      test = `not ${GATE_OF.has(id) ? `(${test})` : test}`;
      body = body2;
      otherwise = null;
    }
    this.line(pad, test ? `if ${test}:` : `block(${raw(action)}):`);
    this.body(body, pad + INDENT);
    while (otherwise) {
      const [only] = body2;
      const chained = body2.length === 1 && only.body && !['22', '23', '61', '113'].includes(String(only.action.id)) && test;
      const inner = chained ? valuesOf(only.action) : null;
      const next = inner && this.test(String(only.action.id), inner);
      if (!next || !this.pick([`if ${next}:`], [only.action, close], ' pass')) break;
      this.line(pad, `elif ${next}:`);
      this.body(only.body, pad + INDENT);
      ({ otherwise, body2 } = only);
    }
    if (!otherwise) return;
    this.line(pad, 'else:');
    this.body(body2, pad + INDENT);
  }

  /** `while …` for "Repeat forever" that starts with "If … Break". */
  whileTest(node) {
    const [first] = node.body;
    if (!first?.body || first.otherwise || first.body.length !== 1 || first.body[0].body) return null;
    if (String(first.body[0].action.id) !== '24') return null;
    const id = String(first.action.id);
    const values = valuesOf(first.action);
    if (!values) return null;
    let test = null;
    if (id === '46' && values[0] === values[1]) test = this.test('44', values);
    else if (id === '44' && values[0] === values[1]) test = this.test('46', values);
    else if (OPPOSITE[id]) test = this.test(OPPOSITE[id], values);
    if (!test) return null;
    const end = { id: END_ID, text: ['end'] };
    return this.pick([`while ${test}:`], [node.action, first.action, first.body[0].action, end, end], ' pass') ? test : null;
  }

  /** `for key, item in table:`, with the variables that are set at its beginning. */
  iterate(node, close) {
    const values = valuesOf(node.action);
    if (!values) return { head: `block(${raw(node.action)}):`, skip: 0 };
    const table = variableToCode(values[0], this.scope);
    const assigned = (i, source) => {
      const child = node.body[i];
      if (!child || child.body || String(child.action.id) !== '11') return null;
      const set = valuesOf(child.action);
      return set && set[1] === `{${source}}` ? variableToCode(set[0], this.scope) : null;
    };
    const key = assigned(0, 'l!index');
    const second = key ? assigned(1, 'l!value') : null;
    const only = key ? null : assigned(0, 'l!value');
    const options = [];
    if (key && second) options.push([`for ${key}, ${second} in ${table}:`, 2]);
    if (only) options.push([`for ${only} in ${table}:`, 1]);
    if (key) options.push([`for ${key}, l!value in ${table}:`, 1]);
    options.push([`for l!index, l!value in ${table}:`, 0]);
    for (const [head, skip] of options) {
      const actions = [node.action, ...node.body.slice(0, skip).map((child) => child.action), close];
      if (this.pick([head], actions, ' pass')) return { head, skip };
    }
    return { head: `block(${raw(node.action)}):`, skip: 0 };
  }

  test(id, values) {
    const value = (i) => valueToCode(values[i], this.scope);
    const name = (i) => variableToCode(values[i], this.scope);
    if (COMPARE_OF.has(id)) return `${value(0)} ${COMPARE_OF.get(id)} ${value(1)}`;
    if (GATE_OF.has(id)) {
      if (values[0] === values[1] && id === '44') return name(0);
      if (values[0] === values[1] && id === '46') return `not ${name(0)}`;
      return `${name(0)} ${GATE_OF.get(id)} ${name(1)}`;
    }
    switch (id) {
      case '37': return `${value(1)} in ${value(0)}`;
      case '38': return `${value(1)} not in ${value(0)}`;
      case '92': return `exists(${name(0)})`;
      case '93': return `not exists(${name(0)})`;
      case CHECKS.get('key_down').id: return `key_down(${this.key(values[0])})`;
      case '108': return 'dark_theme()';
      default:
    }
    if (BUTTON_OF.has(id)) return id === '79' ? 'mouse_down()' : `mouse_down("${BUTTON_OF.get(id)}")`;
    if (METHOD_CHECK_OF.has(id)) return `${this.element(values[0])}.${METHOD_CHECK_OF.get(id)}(${this.element(values[1])})`;
    return null;
  }

  /* ---------------- single blocks ---------------- */

  element(value) {
    return this.elements.toCode(value, this.scope);
  }

  key(value) {
    return quote(textToCode(value, this.scope));
  }

  simple(id, values) {
    const { scope } = this;
    const value = (i) => valueToCode(values[i], scope);
    const name = (i) => variableToCode(values[i], scope);
    const element = (i) => this.element(values[i]);
    const args = (i) => values[i].map((item) => valueToCode(item, scope)).join(', ');
    const property = (i, on) => {
      const code = propertyToCode(values[i]);
      return code ? `${on}.${code}` : `${on}.property[${value(i)}]`;
    };
    const give = (i, call) => (values[i] === '' ? call : `${name(i)} = ${call}`);

    if (ASSIGN_OF.has(id)) return `${name(0)} ${ASSIGN_OF.get(id)} ${value(1)}`;
    switch (id) {
      case '124': return this.comment(values[0]);
      case '24': return 'break';
      case '96': return `del ${name(0)}`;
      case '115': return values[0] === '' ? 'return' : `return ${value(0)}`;
      case '11': {
        const code = value(1);
        // x = t["k"] is the block "Get entry", so a reference stays a text here
        return `${name(0)} = ${/^[^"'].*\]$/.test(code) ? quote(textToCode(values[1], scope)) : code}`;
      }
      case '54': return `${name(0)} = {}`;
      case '55': return `${name(1)}[${value(0)}] = ${value(2)}`;
      case '66': {
        const target = this.element(values[2]);
        const isElement = /^(page[.[]|site$|script\.parent$|object\()/.test(target);
        return `${name(1)}[${value(0)}] = ${isElement ? target : `object(${quote(values[2])})`}`;
      }
      case '131': return `${name(1)}[${value(0)}] = function(${functionCode(values[2]) ?? value(2)})`;
      case '56': return `${name(2)} = ${name(1)}[${value(0)}]`;
      case '90': return `del ${name(1)}[${value(0)}]`;
      case '89': return values[1] === '' ? `${name(2)}.append(${value(0)})` : `${name(2)}.insert(${value(1)}, ${value(0)})`;
      case '91': return `${name(1)}.pop(${values[0] === '' ? '' : value(0)})`;
      case '34': return `cookies[${value(0)}] = ${value(1)}`;
      case '35': return `cookies[${value(0)}] += ${value(1)}`;
      case '36': return `${name(1)} = cookies[${value(0)}]`;
      case '62': return `del cookies[${value(0)}]`;
      case '31': return `${property(0, element(1))} = ${value(2)}`;
      case '39': return `${name(2)} = ${property(0, element(1))}`;
      case '138': return `${element(1)}.attributes[${value(0)}] = ${value(2)}`;
      case '139': return `${name(2)} = ${element(1)}.attributes[${value(0)}]`;
      case '73': return `${name(0)}.volume = ${value(1)}`;
      case '77': return `${name(0)}.speed = ${value(1)}`;
      case '94': return `${name(1)}.sound[${value(0)}] = ${value(2)}`;
      case '95': {
        if (values[0] === 'Volume' || values[0] === 'Playback Speed') return `${name(2)} = ${name(1)}.${values[0] === 'Volume' ? 'volume' : 'speed'}`;
        return `${name(2)} = ${name(1)}.sound[${value(0)}]`;
      }
      case '88': return this.tween(values);
      case '114': {
        // With a fixed name the game refuses this block, and math.name(…) becomes two other ones
        const call = `math_call(${[value(0), args(1)].filter(Boolean).join(', ')})`;
        return `${name(2)} = ${call}`;
      }
      case '132': case '87': return give(2, this.call(values[0], args(1)));
      case '133': case '63': return `spawn ${this.call(values[0], args(1))}`;
      case '134': case '128': {
        const call = `try ${this.call(values[0], args(1))}`;
        if (values[3] === '') return give(2, call);
        return `${values[2] === '' ? '_' : name(2)}, ${name(3)} = ${call}`;
      }
      case '42': return `${name(0)} = sub(${name(0)}, ${value(1)}, ${value(2)})`;
      case '43': return `${name(1)} = replace(${name(1)}, ${value(0)}, ${value(2)})`;
      default:
    }
    if (IN_PLACE.has(id)) return `${name(0)} = ${COMMAND_OF.get(id)}(${name(0)})`;
    if (COMMAND_OF.has(id)) {
      const code = COMMAND_OF.get(id);
      return this.assignment(id, COMMANDS.get(code), values, code);
    }
    if (METHOD_OF.has(id)) {
      const code = METHOD_OF.get(id);
      const spec = METHODS.get(code);
      return this.assignment(id, spec, values, `${spec.on ? name(spec.self) : element(spec.self)}.${code}`);
    }
    return null;
  }

  /** `out = name(a, b)` for the blocks in the tables */
  assignment(id, spec, values, callee) {
    const slots = slotsOf(ACTION_BY_ID.get(id));
    const args = spec.args.map((slot) => {
      const kind = slotKind({ id }, slots[slot]);
      if (kind === 'object') return this.element(values[slot]);
      if (NAME_KINDS.has(kind)) return variableToCode(values[slot], this.scope);
      return valueToCode(values[slot], this.scope);
    });
    for (let i = 0; i < (spec.optional ?? 0) && values[spec.args.at(-1 - i)] === ''; i++) args.pop();
    const call = `${callee}(${args.join(', ')})`;
    const outs = spec.outs.map((slot) => values[slot]);
    if (!outs.length || (outs.length === 1 && outs[0] === '')) return call;
    return `${outs.map((out) => variableToCode(out, this.scope)).join(', ')} = ${call}`;
  }

  tween([property, element, value, time, style, direction]) {
    const on = this.element(element);
    const code = propertyToCode(property);
    const extras = [`time=${valueToCode(time, this.scope)}`];
    if (style !== 'Quad') extras.push(`style=${valueToCode(style, this.scope)}`);
    if (direction !== 'Out') extras.push(`direction=${valueToCode(direction, this.scope)}`);
    const to = valueToCode(value, this.scope);
    const args = code ? [`${code}=${to}`, ...extras] : [valueToCode(property, this.scope), to, ...extras];
    return `${on}.tween(${args.join(', ')})`;
  }

  call(name, args) {
    const code = functionCode(name);
    if (code && !BUILT_IN.has(code)) return `${code}(${args})`;
    return `call(${[valueToCode(name, this.scope), args].filter(Boolean).join(', ')})`;
  }

  comment(text) {
    const line = `# ${text}`.trimEnd();
    if (!/[\n\r]/.test(text) && line === `# ${text}`.trimEnd() && text === text.trimEnd()) return line;
    return `comment(${quote(text)})`;
  }
}

/** The JSON of a block that has no code of its own. A function keeps its parameters. */
function raw(block, isEvent = false) {
  const text = Array.isArray(block?.text) ? plainText(block, isEvent) : block?.text ?? [];
  return JSON.stringify({ id: String(block?.id), text, ...(paramsOf(block).length ? { variable_overrides: block.variable_overrides } : {}) });
}
