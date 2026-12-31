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
import { patchSource } from '../src/scripting/code_patch.js';
import { followNames, movedNames, namesIn } from '../src/scripting/code_source.js';
import { SourceCache, codeToScript, functionNames, mergeActions, scriptToCode, updateCode } from '../src/scripting/code_sync.js';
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

    test('4.13 "or" and "and" give one of their values where a value belongs', async () => {
      expect(await loaded('name = cookies["name"] or "Guest"\nlog(name)\nname = "Mia"\nname = name or "Guest"\nlog(name)\nlog("Hi " + (nick or "you"))')).toEqual(['Guest', 'Mia', 'Hi you']);
      expect(await loaded('cookies["visits"] = 5\nv = cookies["visits"] or 0\nv += 1\nlog(v)\nw = cookies["wins"] or 0\nw += 1\nlog(w)')).toEqual(['6', '1']);
      expect(await loaded('x = 3\ny = x and 7\nlog(y)\nz = a or b or "last"\nlog(z)\nx = x > 5 or "small"\nlog(x)\npage.title.text = page.title.text and upper(page.title.text)\nlog(page.title.text)')).toEqual(['7', 'last', 'small', 'HI']);
      expect(await loaded('t = {"n": 0}\nfor n in t["list"] or [7, 8]:\n  log(n)\nx = 0\nx = x or x + t["n"] + 1\nlog(x)')).toEqual(['7', '8', '1']);
      // What doesn't exist must not become the text "{b}", which would be true
      expect(await loaded('a = 1\nx = a and b\nif x:\n  log("wrong")\nx = b or c\nif x:\n  log("wrong")\nlog(x)')).toEqual(['false']);
      expect(await run('def buy():\n  log("buys")\n  return 4\n\ndef none_left():\n  pass\n\nwhen loaded:\n  x = buy() or buy()\n  log(x)\n  y = none_left() or 5\n  log(y)')).toEqual(['buys', '4', '5']);
      // Between comparisons nothing changes
      expect(await loaded('a = 1\nok = a == 1 and a < 5\nlog(ok)\nok = a == 2 or a > 5\nlog(ok)\nif (a or 5) == 1:\n  log("one")')).toEqual(['true', 'false', 'one']);
      expect(blocks('x = x or 5')).toEqual(['46 x x', '11 x 5', '25']);
    });

    test('4.14 len counts the characters of what surely is a text', async () => {
      expect(await loaded('log(len(upper("abc")))\nlog(len(page.title.text))\nlog(len(page.title.get_text()))\nlog(len(str(5) + "x"))\nlog(len("hello"))\nt = [1, 2, 3]\nlog(len(t))')).toEqual(['3', '2', '2', '2', '5', '3']);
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

    test('5.7 len and length lead to each other', () => {
      expect(problem('name = "Ada"\n  log(len(name))')).toContain('length(name)');
      expect(problem('typed = page.start.text\n  if len(typed) < 3:\n    log(1)')).toContain('length(typed)');
      expect(problem('names = ["Ada"]\n  log(length(names))')).toContain('len(names)');
      for (const value of ['5', 'page.title', '1 + 2']) expect(problem(`log(len(${value}))`)).toContain('length(…)');
      for (const code of ['log(len(names))', 'names = "none"\n  names = [1]\n  log(len(names))', 'log(len(split("a b", " ")))']) expect(problem(code)).toBe('');
    });

    test('5.8 says that none is an empty text and not a missing value', () => {
      expect(problem('coins = cookies["coins"]\n  if coins == none:\n    coins = 100')).toContain('write not exists(coins)');
      expect(problem('if none != coins:\n    log(1)')).toContain('write exists(coins)');
      expect(problem('t = {}\n  if t["x"] == none:\n    log(1)')).toContain('write not exists(t["x"])');
      for (const code of ['x = none\n  if x == none:\n    log(1)', 'x = page.title.text\n  if x == none:\n    log(1)', 'if page.title.text == none:\n    log(1)', 'if x == "":\n    log(1)']) expect(problem(code)).toBe('');
      expect(problems('def f():\n  pass\n\nwhen loaded:\n  if f() == none:\n    log(1)')).toEqual([]);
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

    const source = '# Points\nwhen loaded:\n  score = 1 + 2 * 3   # quick maths\n\n  log(score)  # show it';
    /** A cache that is read again from what it has saved */
    const again = (cache) => { let saved; cache.storage.save = (all) => { saved = JSON.stringify(all); }; cache._changed = true; cache.save(); return new SourceCache({ load: () => JSON.parse(saved) }); };
    const withActions = (script, actions) => ({ ...script, content: [{ ...script.content[0], actions }, ...script.content.slice(1)] });

    test('6.6 remembers how the code was written, and writes only changed blocks again', () => {
      const cache = new SourceCache();
      const { script } = codeToScript(source, start(), options({ cache }));
      for (const known of [cache, again(cache)]) {
        expect(scriptToCode(script, options({ cache: known })).text).toBe(`${source}\n`);
        const { actions } = script.content[0];
        const other = withActions(script, [...actions.slice(0, -1), makeAction('0', actions.at(-1).globalid, ['Points: {score}'])]);
        expect(scriptToCode(other, options({ cache: known })).text).toBe(`${source.replace('log(score)', 'log("Points: {score}")')}\n`);
        expect(scriptToCode(withActions(script, actions.slice(-1)), options({ cache: known })).text).toBe('# Points\nwhen loaded:\n\n  log(score)  # show it\n');
      }
    });

    test('6.7 knows the lines of the blocks, also while there is a mistake', () => {
      const script = start();
      const { text } = scriptToCode(script, options());
      for (const code of [text, `${text}\nwhen message:\n    x = (`]) {
        const { from, to } = codeToScript(code, script, options()).places.get(script.content[0].actions[2]);
        expect(code.slice(from, to)).toBe('log("done")');
      }
      expect(functionNames([script])).toEqual(new Set(['greet']));
    });

    test('6.8 reordered blocks are not made new', () => {
      const [a, b, c] = ['1', '2', '3'].map((value) => makeAction('0', `i${value}`, [value]));
      const merged = mergeActions([a, b, c], [makeAction('0', undefined, ['1']), makeAction('0', undefined, ['3'])], new Set());
      expect(merged[0]).toBe(a);
      expect(merged[1]).toBe(c);
    });

    test('6.9 equal events keep their own comments, and a copy gets those of the original', () => {
      const cache = new SourceCache();
      const { script } = codeToScript(source, start(), options({ cache }));
      const [event] = script.content;
      const second = { class: 'script', globalid: 's2', content: [{ ...event, globalid: 'f1', actions: event.actions.map((action, i) => ({ ...action, globalid: `f${i + 2}` })) }] };
      expect(scriptToCode(second, options({ cache })).text).toBe(`${source}\n`);
      const plain = `${printEvent(event, { index })}\n`;
      expect(codeToScript(plain, second, options({ cache })).script).toBe(second);
      expect(scriptToCode(second, options({ cache })).text).toBe(plain);
      expect(scriptToCode(script, options({ cache })).text).toBe(`${source}\n`);
    });

    test('6.10 keeps the texts of every site apart, also with two windows', () => {
      let saved = {};
      const open = (site) => Object.assign(new SourceCache({ load: () => JSON.parse(JSON.stringify(saved)), save: (all) => { saved = JSON.parse(JSON.stringify(all)); } }), { site });
      const [one, two] = [open('one'), open('two')];
      const write = (cache, comment) => {
        const { script } = codeToScript(source.replace('# Points', comment), start(), options({ cache }));
        cache.keepDraft(script, index, { text: comment, base: [], count: 1, names: [] });
        cache.save();
        return script;
      };
      const script = write(one, '# First');
      write(two, '# Second');
      write(one, '# Third');
      const read = (site) => { const cache = open(site); return [scriptToCode(script, options({ cache })).text.split('\n')[0], cache.draft(script, index)?.text]; };
      expect([read('one'), read('two')]).toEqual([['# Third', '# Third'], ['# Second', '# Second']]);
      // The same site in two windows: one of them becomes a site of its own
      const again = open('one');
      again.moveTo('three');
      write(one, '# Fourth');
      expect([read('one'), read('three')]).toEqual([['# Fourth', '# Fourth'], ['# Third', '# Third']]);
    });

    test('6.12 starts with nothing when what was kept is damaged', () => {
      for (const load of [() => { throw new Error('no'); }, () => null, () => 5, () => ({ sources: 5 })]) expect(new SourceCache({ load }).sources.size).toBe(0);
    });

    test('6.11 writes changed blocks into the text around them', () => {
      const before = [
        '# before', 'when loaded:  # go', '  x = (a + 1) * 2  # sum', '', '  if x > 3:  # big', '    log("big")  # say so', '',
        '  elif x > 2:  # middle', '    log("two")', '  else:  # small', '    for i in range(3):', '      log(i)', '  while more():', '    x += 1  # next', '# after'
      ].join('\n');
      const { event } = compileCode(before, { index }).events[0];
      const ids = event.actions.map((_, i) => `i${i}`);
      const actions = event.actions.map((action, i) => ({ ...action, globalid: ids[i] }));
      const at = (id, value) => actions.findLastIndex((action) => action.id === id && (value === undefined || valuesOf(action).includes(value)));
      const edit = (work) => {
        const next = actions.slice();
        work(next);
        const text = patchSource(before, { ...event, actions: next }, ids, { index });
        expect(compileCode(text, { index }).events[0].event.actions.map(actionKey)).toEqual(next.map(actionKey));
        return text;
      };
      expect(edit(() => {})).toBe(before);
      const put = (id, old, values) => (next) => { const i = at(id, old); next[i] = makeAction(id, ids[i], values); };
      expect(edit(put('0', 'two', ['2']))).toBe(before.replace('log("two")', 'log(2)'));
      expect(edit(put('20', '3', ['{x}', '30']))).toBe(before.replace('x > 3:', 'x > 30:'));
      expect(edit(put('20', '2', ['{x}', '20']))).toBe(before.replace('elif x > 2:', 'elif x > 20:'));
      expect(edit(put('12', 'x', ['x', '5']))).toBe(before.replace('x += 1  # next', 'x += 5  # next'));
      expect(edit((next) => next.splice(at('0', 'big'), 0, makeAction('0', 'new', ['first'])))).toBe(before.replace('    log("big")', '    log("first")\n    log("big")'));
      expect(edit((next) => next.splice(at('0', 'big'), 1))).toBe(before.replace('    log("big")  # say so', '    pass'));
      expect(edit((next) => next.push(makeAction('9', 'new', ['aa'])))).toBe(before.replace('\n# after', '\n  page.title.show()\n# after'));
      const remark = 'when loaded:\n  comment("one ")  # note';
      expect(patchSource(remark, { ...makeEvent('0', 'e'), actions: [makeAction('124', 'c', ['two'])] }, ['c'], { index })).toBe(remark.replace('one ', 'two'));
      // The formula is several blocks: they are all printed, everything else stays
      const formula = edit(put('14', '2', ['x', '3']));
      expect(formula).toContain('  x *= 3');
      expect(formula.slice(formula.indexOf('\n\n'))).toBe(before.slice(before.indexOf('\n\n')));
      expect(patchSource(before, { ...makeEvent('1', 'e', ['bb']), actions }, ids, { index })).toBe(before.replace('when loaded:', 'when page.start.pressed:'));
    });
  });

  describe('7. Text and blocks that both have changed', () => {
    const options = (more) => ({ index, used: new Set(), ...more });
    const text = '# one\nwhen loaded:\n  a = 1  # first\n\n# two\nwhen page.start.pressed:\n  b = 2\n';
    const { script, base } = codeToScript(text, { class: 'script', globalid: 's1', content: [] }, options());
    const [first, second] = script.content;
    const setTo = (event, value) => ({ ...event, actions: [makeAction('11', event.actions[0].globalid, [valuesOf(event.actions[0])[0], value])] });
    const merge = (code, content, more) => updateCode(code, base, { ...script, content }, options(more));

    test('7.1 every event takes the change of its side', () => {
      expect(merge(text, script.content)).toEqual({ text, base, conflicts: [] });
      expect(merge(text.replace('b = 2', 'b = ('), [setTo(first, '7'), second]).text).toBe(text.replace('b = 2', 'b = (').replace('a = 1', 'a = 7'));
      expect(merge(`${text}  c =  `, [setTo(first, '7'), second]).text).toBe(`${text.replace('a = 1', 'a = 7')}  c =  `);
      expect(merge(text.replace('b = 2', 'b = ('), [second]).text).toBe('# two\nwhen page.start.pressed:\n  b = (\n');
      expect(merge(text.replace('a = 1', 'a = ('), [first, second, { ...makeEvent('4', 'e9'), actions: [] }]).text).toBe(`${text.replace('a = 1', 'a = (')}\n${printEvent({ ...makeEvent('4', 'e9'), actions: [] }, { index })}\n`);
      expect(merge(text, [second, first]).text).toBe('# two\nwhen page.start.pressed:\n  b = 2\n\n# one\nwhen loaded:\n  a = 1  # first\n');
      expect(merge('', script.content).text).toBe('');
    });

    test('7.2 the same change, or only another comment, is no question', () => {
      const seven = [setTo(first, '7'), second];
      const same = text.replace('a = 1', 'a = 7');
      const { text: result, conflicts } = merge(same, seven);
      expect([result, conflicts]).toEqual([same, []]);
      const comment = text.replace('# first', '# the first');
      expect(merge(comment, seven).text).toBe(comment.replace('a = 1', 'a = 7'));
    });

    test('7.3 two different changes of one event wait for an answer', () => {
      const typed = text.replace('a = 1', 'a = 5');
      const seven = [setTo(first, '7'), second];
      const asked = merge(typed, seven);
      expect([asked.text, asked.conflicts]).toEqual([typed, ['when loaded:']]);
      const kept = merge(typed, seven, { prefer: 'code' });
      expect([kept.text, kept.conflicts]).toEqual([typed, []]);
      expect(updateCode(typed, kept.base, { ...script, content: seven }, options()).conflicts).toEqual([]);
      const taken = merge(typed, seven, { prefer: 'blocks' });
      expect([taken.text, taken.conflicts]).toEqual([text.replace('a = 1', 'a = 7'), []]);
      // Deleted on one side
      expect(merge(typed, [second]).conflicts).toEqual(['when loaded:']);
      expect(merge(typed, [second], { prefer: 'blocks' }).text).toBe(text.slice(text.indexOf('# two')));
      const without = text.slice(text.indexOf('# two'));
      expect(merge(without, seven).conflicts).toEqual(['when loaded:']);
      expect(merge(without, seven, { prefer: 'blocks' }).text).toBe(text.replace('a = 1', 'a = 7'));
      expect(merge(without, seven, { prefer: 'code' }).text).toBe(without);
    });

    test('7.4 names follow their elements, everything else stays', () => {
      const code = 'when loaded:\n  page.title.text = page["my input"].text + (  # page.title\n  log("page.title")\n  page.nobody.hide()';
      const renamed = page().map((node) => ({ ...node, alias: { title: 'old', start: 'title', 'my input': 'field' }[node.alias] ?? node.alias }));
      const after = new DocumentIndex(renamed);
      const wanted = code.replace('page.title.text', 'page.old.text').replace('page["my input"]', 'page.field');
      expect(followNames(code, namesIn(code, index), after)).toBe(wanted);
      expect(followNames(code, movedNames(index, after), after)).toBe(wanted);
      expect(followNames(wanted, movedNames(after, index), index)).toBe(code);
      // Deleted, and back again
      const without = new DocumentIndex(page().slice(1));
      const gone = followNames(code, movedNames(index, without), without);
      expect(gone).toBe(code.replace('page.title.text', 'page["aa"].text'));
      expect(followNames(gone, movedNames(without, index), index)).toBe(code);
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

  describe('9. The guide in docs/CODE.md', () => {
    test('9.1 every example is right', () => {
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
