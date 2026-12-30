/**
 * Test Suite: the code language
 * Code -> blocks -> code without loss, what every kind of line turns into, and that the
 * blocks do what the code says when they run.
 */

import { readFileSync } from 'node:fs';
import { describe, test, expect } from './harness.js';
import { open } from './blocks.js';
import { collectIds, DocumentIndex } from '../src/model/document.js';
import { ACTIONS, EVENTS, makeAction, makeEvent, slotKind, slotsOf } from '../src/scripting/blocks.js';
import { compileCode } from '../src/scripting/code_compiler.js';
import { actionKey, eventKey, printEvent, valuesOf } from '../src/scripting/code_printer.js';
import { complete } from '../src/scripting/code_complete.js';
import { SourceCache, codeToScript, functionNames, mergeActions, scriptToCode } from '../src/scripting/code_sync.js';
import { TextHistory } from '../src/ui/text_history.js';

const page = () => [
  { class: 'TextLabel', globalid: 'aa', alias: 'title', text: 'Hi', background_color: 'ff0000', position: '0,0,0,0', size: '0,100,0,20' },
  { class: 'TextButton', globalid: 'bb', alias: 'start', text: 'Start', children: [{ class: 'Frame', globalid: 'cc', alias: 'box' }] },
  { class: 'TextBox', globalid: 'dd', alias: 'my input', text: '' },
  { class: 'Frame', globalid: 'e1', alias: 'twin' },
  { class: 'Frame', globalid: 'e2', alias: 'twin' }
];
const index = new DocumentIndex(page());

/** The blocks of one line, short: "11 x 5" */
function blocks(code, options = { index }) {
  const { events, errors } = compileCode(`when loaded:\n${code.split('\n').map((line) => `  ${line}`).join('\n')}`, options);
  if (errors.length) throw new Error(`${errors[0].message} (${code})`);
  return events[0].event.actions.map((action) => [action.id, ...(valuesOf(action) ?? ['?'])].flat().join(' ').trim());
}

const problems = (code) => {
  const { errors, warnings } = compileCode(code, { index });
  return [...errors, ...warnings].map((problem) => problem.message);
};
const problem = (line) => problems(`when loaded:\n  ${line}`)[0] ?? '';

/** Runs code and gives back what it logged. */
async function run(code, elements = page()) {
  const at = new DocumentIndex(elements);
  const script = { class: 'script', globalid: 'ss', enabled: 'true', content: [] };
  const result = codeToScript(code, script, { index: at, used: collectIds(elements) });
  if (result.errors.length) throw new Error(result.errors[0].message);
  const { logs, finished, rt } = open([...elements, result.script]);
  await finished;
  rt.stop();
  return logs.map((entry) => entry.message);
}

const loaded = (code) => run(`when loaded:\n${code.trim().split('\n').map((line) => `  ${line}`).join('\n')}`);

describe('Code language', () => {
  describe('1. Every block has a code', () => {
    const sample = (id, slot) => {
      const kind = slotKind({ id }, slot);
      if (kind === 'tuple') return ['a', '{b}', '3'];
      if (kind === 'object') return 'aa';
      if (kind === 'variable' || kind === 'table') return 'thing';
      if (kind === 'function') return 'greet';
      return slot.value === '' ? 'text' : slot.value;
    };

    test('1.1 every action survives the way to code and back', () => {
      for (const spec of ACTIONS) {
        if (['25', '112'].includes(spec.id)) continue;
        const action = makeAction(spec.id, 'zz', slotsOf(spec).map((slot) => sample(spec.id, slot)));
        const actions = spec.opens ? [action, makeAction('25')] : [action];
        const code = printEvent({ ...makeEvent('0', 'e'), actions }, { index });
        const { events, errors } = compileCode(code, { index });
        expect(errors.map((error) => `${spec.id}: ${error.message}`)).toEqual([]);
        expect(events[0].event.actions.map(actionKey)).toEqual(actions.map(actionKey));
        if (/block\(/.test(code)) throw new Error(`Block ${spec.id} has no code of its own: ${code}`);
      }
    });

    test('1.2 every action survives with variables and with empty slots', () => {
      const fill = {
        variables: (id, slot) => ({ tuple: ['{l!1}', '{t.{i}}'], object: '{l!el}', variable: 'l!1', table: 'o!t' })[slotKind({ id }, slot)] ?? 'a {l!x} b',
        numbers: (id, slot) => ({ tuple: ['-1', '0.5', 'true'], object: 'aa', variable: '7', table: '12' })[slotKind({ id }, slot)] ?? '42',
        empty: (id, slot) => (slotKind({ id }, slot) === 'tuple' ? [] : '')
      };
      for (const values of Object.values(fill)) {
        for (const spec of ACTIONS) {
          if (['25', '112'].includes(spec.id)) continue;
          const action = makeAction(spec.id, 'zz', slotsOf(spec).map((slot) => values(spec.id, slot)));
          const actions = spec.opens ? [action, makeAction('25')] : [action];
          const code = printEvent({ ...makeEvent('0', 'e'), actions }, { index });
          const { events, errors } = compileCode(code, { index });
          expect(errors.map((error) => `${spec.id}: ${error.message}\n${code}`)).toEqual([]);
          expect(events[0].event.actions.map(actionKey)).toEqual(actions.map(actionKey));
        }
      }
    });

    test('1.3 every event survives', () => {
      for (const spec of EVENTS) {
        for (const value of ['aa', '{l!el}', '']) {
          const event = makeEvent(spec.id, 'e', slotsOf(spec).map((slot) => (slot.t === 'key' ? 'E' : value || 'aa')));
          const code = printEvent(event, { index });
          if (/event\(/.test(code)) throw new Error(`Event ${spec.id} has no code of its own: ${code}`);
          expect(eventKey(compileCode(code, { index }).events[0].event)).toBe(eventKey(event));
        }
      }
    });

    test('1.4 blocks nobody knows are kept as JSON', () => {
      const odd = { id: '999', text: ['Do', { value: '1', t: 'any' }, 'things'], globalid: 'zz' };
      const code = printEvent({ ...makeEvent('0', 'e'), actions: [odd] }, { index });
      expect(code).toContain('block({"id":"999"');
      expect(compileCode(code, { index }).events[0].event.actions[0].text).toEqual(odd.text);
    });

    test('1.5 a function with odd parameters keeps them', () => {
      for (const names of [['x', 'x'], ['a', 'b', 'c', 'd', 'e', 'f', 'g'], ['l!x']]) {
        const event = {
          ...makeEvent('6', 'e', ['move']), variable_overrides: names.map((value) => ({ value })),
          actions: [makeAction('0', 'a', ['{l!x} {l!a}']), makeAction('12', 'b', ['l!x', '1'])]
        };
        const { events, errors } = compileCode(printEvent(event, { index }), { index });
        expect(errors).toEqual([]);
        expect(events[0].event.variable_overrides).toEqual(event.variable_overrides);
        expect(events[0].event.actions.map(actionKey)).toEqual(event.actions.map(actionKey));
      }
    });
  });

  describe('2. Names and texts', () => {
    test('2.1 names made of digits get a "v", in texts too', () => {
      expect(blocks('v1 = "Hi {v2}"')).toEqual(['11 1 Hi {2}']);
      expect(blocks('l!3 = v1')).toEqual(['11 l!3 {1}']);
    });

    test('2.2 odd names are written with var()', () => {
      const event = { ...makeEvent('0', 'e'), actions: [makeAction('11', 'a', ['my name', '{if}'])] };
      expect(printEvent(event, { index })).toContain('var("my name") = "{if}"');
    });

    test('2.3 elements go by their name, or by their ID when the name is not unique', () => {
      const show = (id) => printEvent({ ...makeEvent('0', 'e'), actions: [makeAction('9', 'a', [id])] }, { index }).split('\n')[1].trim();
      expect(show('aa')).toBe('page.title.show()');
      expect(show('dd')).toBe('page["my input"].show()');
      expect(show('e1')).toBe('page["e1"].show()');
      expect(show('Page')).toBe('site.show()');
      expect(show('(parent)')).toBe('script.parent.show()');
      expect(show('{l!clone}')).toBe('l!clone.show()');
      expect(show('gone')).toBe('page["gone"].show()');
    });

    test('2.4 texts keep every character', () => {
      for (const text of ['say "hi"', "it's", '"a" and \'b\'', 'back\\slash \\n', 'ends with \\', 'two\nlines', '"""', '{', '}{', '{=x}', '{v1}', '{if}', '\u{1F600}', ' ', '\t', '007', '-0', '1.0', 'true', '\r\n']) {
        const event = { ...makeEvent('0', 'e'), actions: [makeAction('0', 'a', [text]), makeAction('3', 'b')] };
        const { events, errors } = compileCode(printEvent(event, { index }), { index });
        expect(errors.length).toBe(0);
        expect(valuesOf(events[0].event.actions[0])).toEqual([text]);
      }
    });

    test('2.5 parameters are used without "l!"', () => {
      const code = 'def add(a, b):\n    a += b\n    return a';
      const { event } = compileCode(code, { index }).events[0];
      expect(event.variable_overrides).toEqual([{ value: 'a' }, { value: 'b' }]);
      expect(event.actions.map((action) => valuesOf(action))).toEqual([['l!a', '{l!b}'], ['{l!a}']]);
      expect(printEvent(event, { index })).toBe(code);
    });
  });

  describe('3. What code turns into', () => {
    test('3.1 one line is one block where the game has one', () => {
      expect(blocks('x += 1')).toEqual(['12 x 1']);
      expect(blocks('x = random(1, 6)')).toEqual(['27 x 1 6']);
      expect(blocks('x = round(x)')).toEqual(['16 x']);
      expect(blocks('page.title.text = "Hi"')).toEqual(['31 Text aa Hi']);
      expect(blocks('page.title.set_text("Hi")')).toEqual(['10 aa Hi']);
      expect(blocks('c = page.title.background_color')).toEqual(['39 Background Color aa c']);
      expect(blocks('page.box.tween(position="0,0,1,0", time=1, style="Sine")')).toEqual(['88 Position cc 0,0,1,0 1 Sine Out']);
      expect(blocks('items.append(5)')).toEqual(['89 5  items']);
      expect(blocks('x = items[i]')).toEqual(['56 {i} items x']);
      expect(blocks('ok, result = try greet(1)')).toEqual(['134 greet 1 ok result']);
      expect(blocks('cookies["best"] += 1')).toEqual(['35 best 1']);
      expect(blocks('w, h = viewport_size()')).toEqual(['84 w h']);
    });

    test('3.2 arithmetic is worked out step by step', () => {
      expect(blocks('x = a + b * 2')).toEqual(['11 x {a}', '11 l!9001 {b}', '14 l!9001 2', '12 x {l!9001}']);
      expect(blocks('x = x + 1')).toEqual(['12 x 1']);
      expect(blocks('x = 1 - x')).toEqual(['11 l!9001 {x}', '11 x 1', '13 x {l!9001}']);
      expect(blocks('x = "Hi " + name + "!"')).toEqual(['11 x Hi {name}!']);
      expect(blocks('x += "!"')).toEqual(['11 x {x}!']);
    });

    test('3.3 elif, and, or, not and while', () => {
      expect(blocks('if a == 1:\n  log(1)\nelif a == 2:\n  log(2)\nelse:\n  log(3)')).toEqual([
        '18 {a} 1', '0 1', '112', '18 {a} 2', '0 2', '112', '0 3', '25', '25'
      ]);
      expect(blocks('if a > 1 and a < 5:\n  log(1)')).toEqual(['20 {a} 1', '21 {a} 5', '0 1', '25', '25']);
      expect(blocks('if a and b:\n  log(1)')).toEqual(['44 a b', '0 1', '25']);
      expect(blocks('if not a > 1:\n  log(1)')).toEqual(['126 {a} 1', '0 1', '25']);
      expect(blocks('if not key_down("E"):\n  log(1)')).toEqual(['82 E', '112', '0 1', '25']);
      expect(blocks('while a < 5:\n  a += 1')).toEqual(['23', '125 {a} 5', '24', '25', '12 a 1', '25']);
    });

    test('3.4 loops', () => {
      expect(blocks('for item in items:\n  log(item)')).toEqual(['113 items', '11 item {l!value}', '0 {item}', '25']);
      expect(blocks('for i in range(3):\n  log(i)')).toEqual(['11 i -1', '22 3', '12 i 1', '0 {i}', '25']);
      expect(blocks('repeat 3:\n  log(1)')).toEqual(['22 3', '0 1', '25']);
      expect(blocks('while true:\n  break')).toEqual(['23', '24', '25']);
    });

    test('3.5 comments inside of an event are blocks, the others are only text', () => {
      expect(blocks('# hello\nlog(1) # not this one')).toEqual(['124 hello', '0 1']);
      const { events } = compileCode('# top\nwhen loaded:\n  log(1)\n# bottom\n', { index });
      expect(events[0].event.actions.length).toBe(1);
    });

    test('3.6 what follows an or is written once', () => {
      const count = (pairs) => blocks(`if ${Array.from({ length: pairs }, (_, i) => `(a${i} == 1 or b${i} == 1)`).join(' and ')}:\n  log(1)\nelse:\n  log(2)`).length;
      expect(count(8) - count(6)).toBe(count(6) - count(4));
      expect(count(8) < 100).toBe(true);
    });
  });

  describe('4. Running it', () => {
    test('4.1 arithmetic', async () => {
      expect(await loaded('a = 7\nb = 3\nx = (a + b) * 2 - a ** 2 / 7\nlog(x)\nlog(a % b)\nlog(a // b)\nlog(-a)')).toEqual(['13', '1', '2', '-7']);
      expect(await loaded('x = 2\nx = x * x + x\nlog(x)\nx = 10 - (x - 1)\nlog(x)')).toEqual(['6', '5']);
    });

    test('4.2 conditions', async () => {
      const both = 'for a in [0, 1]:\n  for b in [0, 1]:\n';
      expect(await loaded(`${both}    if a == 1 and b == 1:\n      log("and {a}{b}")\n    if a == 1 or b == 1:\n      log("or {a}{b}")\n    if a == 1 xor b == 1:\n      log("xor {a}{b}")\n    if a == 1 nor b == 1:\n      log("nor {a}{b}")`))
        .toEqual(['nor 00', 'or 01', 'xor 01', 'or 10', 'xor 10', 'and 11', 'or 11']);
      expect(await loaded('a = 3\nif not (a > 1 and a < 5):\n  log("no")\nelse:\n  log("yes")\nif 1 < a < 4:\n  log("between")')).toEqual(['yes', 'between']);
      expect(await loaded('a = 3\nok = a > 2\nlog(ok)\nb = "big" if a > 2 else "small"\nlog(b)')).toEqual(['true', 'big']);
      expect(await loaded('t = "banana"\nif "nan" in t:\n  log(1)\nif "x" not in t:\n  log(2)')).toEqual(['1', '2']);
    });

    test('4.3 loops', async () => {
      expect(await loaded('for i in range(3):\n  log(i)')).toEqual(['0', '1', '2']);
      expect(await loaded('for i in range(10, 4, -2):\n  log(i)')).toEqual(['10', '8', '6']);
      expect(await loaded('a = 2\nb = 5\nfor i in range(a, b):\n  log(i)')).toEqual(['2', '3', '4']);
      expect(await loaded('n = 0\nwhile n < 3:\n  n += 1\n  if n == 2:\n    log("two")\nlog(n)')).toEqual(['two', '3']);
      expect(await loaded('for i, name in ["a", "b"]:\n  log("{i}{name}")')).toEqual(['1a', '2b']);
    });

    test('4.4 the step of a range may be an expression that needs a helper variable', async () => {
      expect(await loaded('s = 1\nfor i in range(0, 6, s + 1):\n  x = i * 2 + 1\n  log(x)')).toEqual(['1', '5', '9']);
    });

    test('4.5 tables', async () => {
      expect(await loaded('t = {"name": "Cat", "tags": ["a", "b"]}\nlog(t["name"])\nlog(t["tags"][2])\nt["tags"][1] = "c"\nlog(t["tags"][1])\nlog(len(t["tags"]))')).toEqual(['Cat', 'b', 'c', '2']);
      expect(await loaded('t = {"n": 1}\nt["n"] += 4\nk = "n"\nt[k] *= 2\nlog(t["n"])')).toEqual(['10']);
      expect(await loaded('t = [3, 4]\nt.append(5)\nt.insert(1, 2)\nt.pop()\nlog(join(t, "-"))')).toEqual(['2-3-4']);
    });

    test('4.6 functions', async () => {
      const code = 'def double(n):\n  return n * 2\n\ndef fail():\n  error("oh")\n\nwhen loaded:\n  log(double(4) + double(1))\n  x = double(double(3))\n  log(x)\n  if double(2) == 4:\n    log("four")';
      expect(await run(code)).toEqual(['10', '12', 'four']);
    });

    test('4.7 a, b = b, a', async () => {
      expect(await loaded('a = 1\nb = 2\na, b = b, a\nlog("{a}{b}")')).toEqual(['21']);
    });

    test('4.8 elements', async () => {
      expect(await loaded('page.title.text = "Yo"\nlog(page.title.text)\nl!copy = page.title.clone()\nl!copy.text = "Two"\nlog("{page.title.text}" == "x")\nlog(l!copy.text)\nx = page.title\nlog(x.text)').catch((e) => [e.message])).toEqual(['Yo', 'false', 'Two', 'Yo']);
    });

    test('4.9 a function that returns nothing gives nothing, not the last result', async () => {
      const big = 'def is_big(n):\n  if n > 10:\n    return true\n\nwhen loaded:\n';
      expect(await run(`${big}  for n in [20, 5, 7]:\n    if is_big(n):\n      log(n)`)).toEqual(['20']);
      expect(await run('def price(n):\n  if n == "apple":\n    return 3\n\nwhen loaded:\n  log(price("apple") + 1)\n  log(price("pear"))')).toEqual(['4', '']);
      expect(await run('def more():\n  k += 1\n  if k < 3:\n    return true\n\nwhen loaded:\n  k = 0\n  while more():\n    log(k)')).toEqual(['1', '2']);
    });

    test('4.10 every part of a condition runs once, and only when it is needed', async () => {
      const buy = 'def buy():\n  coins -= 5\n  return true\n\nwhen loaded:\n  coins = 10\n  vip = 1\n  gift = 1\n';
      expect(await run(`${buy}  if (vip == 1 or gift == 1) and buy():\n    log(coins)\n  else:\n    log("no")`)).toEqual(['5']);
      expect(await run(`${buy}  if vip == 1 or buy():\n    log(coins)\n  x = vip == 2 or buy()\n  log("{x} {coins}")`)).toEqual(['10', 'true 5']);
      expect(await run('def next():\n  n += 1\n  return n\n\nwhen loaded:\n  n = 1\n  if 1 < next() < 3:\n    log(n)')).toEqual(['2']);
    });

    test('4.11 "+" puts texts together', async () => {
      expect(await loaded('first = "Ada"\nlog(str(first) + str("x"))\nlog(upper("a") + upper("b"))\npin = ""\npin += "1"\npin += "2"\nlog(pin)\nlog("1" + "2")\nlog(1 + 2)')).toEqual(['Adax', 'AB', '12', '12', '3']);
    });

    test('4.12 in with a list, and several statements in one line', async () => {
      expect(await loaded('if 5 in [15, 25]:\n  log("a")\nif 25 in [15, 25]:\n  log("b")\nif 5 not in [15, 25]:\n  log("c")\nif "app" in {"apple": 2}:\n  log("d")')).toEqual(['b', 'c']);
      expect(await loaded('a = 0\nif a: log(1); log(2)\nelse: log(3); log(4)\nrepeat 2: log(5); log(6)')).toEqual(['3', '4', '5', '6', '5', '6']);
    });
  });

  describe('5. Mistakes', () => {
    test('5.1 says what is wrong and what was meant', () => {
      expect(problem('page.titel.text = 1')).toContain('Did you mean page.title?');
      expect(problem('page.title.txt = 1')).toContain('Did you mean text?');
      expect(problem('if x = 1:\n    log(1)')).toContain('==');
      expect(problem('x == 1')).toContain('one "="');
      expect(problem('lgo("hi")')).toContain('Did you mean log?');
      expect(problem('log("hi"')).toContain('")"');
      expect(problem('log("hi)')).toContain('closing quote');
      expect(problem('x++')).toContain('+= 1');
      expect(problem('wait()')).toContain('wait(seconds)');
      expect(problem('else:\n    log(1)')).toContain('no if');
      expect(problems('log(1)')[0]).toContain('when loaded');
      expect(problems('when clicked:\n  log(1)')[0]).toContain('no event called clicked');
      expect(problems('when loaded:\nlog(1)')[0]).toContain('indented');
    });

    test('5.2 one mistake does not hide the others', () => {
      const { errors, events } = compileCode('when loaded:\n  x = \n  log(1)\n  y = )\n  log(2)\n\nwhen start:\n  log(3)\n\nwhen loaded:\n  log(4)', { index });
      expect(errors.length).toBe(3);
      expect(events.length).toBe(2);
    });

    test('5.3 no text makes the compiler crash', () => {
      const words = ['when', 'loaded', ':', '\n', '  ', '    ', 'if', 'else', 'x', '=', '==', '(', ')', '[', ']', '{', '}', '"a"', '"', '1', '.', ',', 'page', 'title', 'def', 'f', 'for', 'in', 'not', 'and', '+', '-', '#', 'try', 'spawn', 'return', 'math', 'cookies', 'object', 'var', 'block(', 'json(', 'none', 'l!', 'l!a', 'range', 'text', 'tween', 'del', 'while'];
      let seed = 7;
      const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
      for (let i = 0; i < 4000; i++) {
        let code = next(2) ? 'when loaded:\n  ' : '';
        for (let j = next(14); j >= 0; j--) code += words[next(words.length)] + (next(3) ? ' ' : '');
        try {
          compileCode(code, { index });
        } catch (error) {
          throw new Error(`${error.message} for ${JSON.stringify(code)}\n${error.stack}`);
        }
      }
    });

    test('5.4 a forgotten bracket is a mistake of its own line', () => {
      const code = 'when loaded:\n  log("a"\n  x = 1\n\nwhen message:\n  log("b")';
      const { errors, events } = compileCode(code, { index });
      expect(errors.map((error) => code.slice(0, error.from).split('\n').length)).toEqual([2]);
      expect(errors[0].message).toContain('")"');
      expect(events.length).toBe(2);
      expect(problems('when loaded:\n  t = [\n    1,\n    2\n  ]\n  log((1 +\n    2))')).toEqual([]);
    });

    test('5.5 gives a hint where Python would do something else', () => {
      expect(problem('first = "Ada"\n  last = "Smith"\n  log(first + last)')).toContain('"{first}{last}"');
      expect(problem('log(f"{a + 1}")')).toContain('braces');
      expect(problem('log("{a + 1}")')).toContain('braces');
      expect(problem('log("{t[1]}")')).toContain('"{t.1}"');
      expect(problem('bag = ["sword"]\n  if "sword" in bag:\n    log(1)')).toContain('for item in bag');
      for (const line of ['log("{0.5, 0},{0.5, 0}")', 'x = "{a}{b}"', 'x = a + b', 'log("{t.1.name}")', 'log("{ }")']) expect(problem(line)).toBe('');
    });

    test('5.6 parameters that a function can not have', () => {
      expect(problems('def move(x, x):\n  log(x)')[0]).toContain('two parameters called x');
      expect(problems('def move(a, b, c, d, e, f, g):\n  log(a)')[0]).toContain('at most 6');
    });
  });

  describe('6. Applying code to a script', () => {
    const start = () => ({
      class: 'script',
      globalid: 's1',
      enabled: 'true',
      content: [
        {
          id: '0', globalid: 'e1', x: '4900', y: '4900', width: '350', warning: 'x', text: ['When website loaded...'],
          actions: [
            { id: '11', globalid: 'a1', t: '0', text: ['Set variable', { value: 'x', t: 'string', l: 'variable' }, 'to', { value: '1', t: 'string', l: 'any' }] },
            { id: '87', globalid: 'a2', text: ['Run function', { value: 'greet', t: 'string', l: 'function' }] },
            { id: '0', globalid: 'a3', text: ['Log', { value: 'done', t: 'any' }] }
          ]
        },
        { id: '6', globalid: 'e2', x: '5300', y: '4900', width: '350', text: ['Define function', { value: 'greet', t: 'string', l: 'function' }], actions: [{ id: '0', globalid: 'a4', text: ['Log', { value: 'hi', t: 'any' }] }] }
      ]
    });
    const options = (more) => ({ index, functions: new Set(['greet']), used: new Set(['s1', 'e1', 'e2', 'a1', 'a2', 'a3', 'a4']), ...more });

    test('6.1 unchanged code gives back the same script', () => {
      const script = start();
      const { text } = scriptToCode(script, options());
      expect(codeToScript(text, script, options()).script).toBe(script);
    });

    test('6.2 only the edited block is written anew, and it keeps its ID', () => {
      const script = start();
      const { text } = scriptToCode(script, options());
      const next = codeToScript(text.replace('"done"', '"over"'), script, options()).script;
      expect(next.content[1]).toBe(script.content[1]);
      expect(next.content[0].warning).toBe('x');
      expect(next.content[0].actions[0]).toBe(script.content[0].actions[0]);
      expect(next.content[0].actions[1]).toBe(script.content[0].actions[1]);
      expect(next.content[0].actions[2].globalid).toBe('a3');
      expect(next.content[0].actions[2].text[1].value).toBe('over');
    });

    test('6.3 new lines and events get free IDs and a free place', () => {
      const script = start();
      const { text } = scriptToCode(script, options());
      const next = codeToScript(`${text.replace('    x = 1', '    x = 1\n    y = 2')}\nwhen page.start.pressed:\n    log(3)\n`, script, options()).script;
      const ids = [...collectIds([next])];
      expect(next.content.length).toBe(3);
      expect(next.content[0].actions.length).toBe(4);
      expect(new Set(ids).size).toBe(1 + 3 + 6);
      expect(Number(next.content[2].x) >= 5650).toBeTruthy();
    });

    test('6.4 a renamed function and a moved event stay what they were', () => {
      const script = start();
      const [first, second] = script.content;
      const code = (event) => printEvent(event, { index });
      const next = codeToScript(`${code(second).replace('greet', 'hello')}\n\n${code(first)}\n`, script, options()).script;
      expect(next.content[0].globalid).toBe('e2');
      expect(next.content[0].actions).toBe(second.actions);
      expect(next.content[1]).toBe(first);
    });

    test('6.5 code with mistakes changes nothing', () => {
      const result = codeToScript('when loaded:\n  x = (', start(), options());
      expect(result.script).toBeNull();
      expect(result.errors.length).toBe(1);
    });

    test('6.6 remembers how the code was written as long as it fits the blocks', () => {
      const saved = [];
      const cache = new SourceCache({ save: (entries) => saved.splice(0, saved.length, ...entries) });
      const source = '# Points\nwhen loaded:\n  score = 1 + 2 * 3   # quick maths\n\n  log(score)';
      const { script } = codeToScript(source, start(), options({ cache }));
      expect(scriptToCode(script, options({ cache })).text).toBe(`${source}\n`);
      // Also after a reload
      expect(scriptToCode(script, options({ cache: new SourceCache({ load: () => saved }) })).text).toBe(`${source}\n`);
      // But not once the blocks say something else
      const other = { ...script, content: [{ ...script.content[0], actions: script.content[0].actions.slice(1) }] };
      expect(scriptToCode(other, options({ cache })).text).not.toContain('Points');
    });

    test('6.7 knows the lines of the blocks', () => {
      const script = start();
      const { text, places } = scriptToCode(script, options());
      const { from, to } = places.get(script.content[0].actions[2]);
      expect(text.slice(from, to)).toBe('log("done")');
      expect(functionNames([script])).toEqual(new Set(['greet']));
    });

    test('6.8 reordered blocks are not made new', () => {
      const [a, b, c] = ['1', '2', '3'].map((value) => makeAction('0', `i${value}`, [value]));
      const merged = mergeActions([a, b, c], [makeAction('0', undefined, ['1']), makeAction('0', undefined, ['3'])], new Set());
      expect(merged[0]).toBe(a);
      expect(merged[1]).toBe(c);
    });
  });

  describe('8. Suggestions and steps', () => {
    const suggest = (line, asked) => {
      const text = `when loaded:\n    points = 1\n    a = 1\n    ${line}`;
      return complete(text, text.length, { index, functions: new Map(), variables: [], propertiesOf: () => [], asked });
    };

    test('8.1 a word that is complete needs no suggestion', () => {
      for (const line of ['pass', 'break', 'w = page.title.size', 'b = a', 'x = points', 'x = true', 'x = page.title']) expect(suggest(line)).toBe(null);
      for (const line of ['y = p', 'n = t']) expect(suggest(line)?.sure ?? false).toBe(false);
      for (const line of ['y = poi', 'retu', 'x = ran', 'page.tit']) expect(suggest(line).sure).toBe(true);
      expect(suggest('b = a', true).items.length > 0).toBe(true);
    });

    test('8.2 typing is one step until there is a pause', () => {
      const history = new TextHistory('');
      const type = (text, time, more) => history.add(text, { kind: 'type', before: text.length - 1, after: text.length, time, ...more });
      type('a', 0);
      type('ab', 100);
      type('abc', 2000);
      type('abc\n', 2100, { starts: true });
      type('abc\n', 2101, { starts: true });
      type('abc\nd', 2200);
      history.add('abc', { kind: null });
      const seen = [];
      while (history.go(-1)) seen.push(history.step.text);
      expect(seen).toEqual(['abc\nd', 'abc', 'ab', '']);
      expect(history.go(1) && history.step.text).toBe('ab');
      history.add('x');
      expect(history.go(1)).toBe(false);
    });

    test('8.3 the steps do not fill the memory', () => {
      const history = new TextHistory('');
      for (let i = 0; i < 400; i++) history.add('x'.repeat(200000 + i));
      expect(history.steps.length <= 101).toBe(true);
      expect(history.step.text.length).toBe(200399);
    });
  });

  describe('7. The guide in docs/CODE.md', () => {
    test('7.1 every example is right', () => {
      const text = readFileSync(new URL('../../docs/CODE.md', import.meta.url), 'utf8');
      const examples = [...text.matchAll(/```python\n(.*?)```/gs)].map((match) => match[1]);
      const names = new Set([...text.matchAll(/\bpage(?:\.([a-z_]+)|\["([^"]+)"\])/g)].map((match) => match[1] ?? match[2]));
      const elements = new DocumentIndex([...names].map((alias, i) => ({ class: 'TextBox', globalid: `q${i.toString(36)}`, alias })));
      expect(examples.length > 9).toBe(true);
      for (const code of examples) {
        const { errors, warnings } = compileCode(code, { index: elements });
        expect([...errors, ...warnings].map((one) => one.message)).toEqual([]);
      }
    });
  });
});
