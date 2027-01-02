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
import { compilePage } from '../src/language/page_compiler.js';
import { compileCode } from '../src/scripting/code_compiler.js';
import { actionKey, eventKey, printEvent, valuesOf } from '../src/scripting/code_printer.js';
import { complete } from '../src/scripting/code_complete.js';
import { patchSource } from '../src/scripting/code_patch.js';
import { followNames, movedNames, namesIn } from '../src/scripting/code_source.js';
import { lostLocals } from '../src/scripting/local_scope.js';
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

    test('1.4b numbers in one block are shown as a list', () => {
      const show = (...action) => printEvent({ ...makeEvent('0', 'e'), actions: [makeAction(action[0], 'a', action.slice(1)), ...(action[0] === '57' ? [] : [makeAction('25', 'b')])] }, { index }).split('\n')[1].trim();
      expect(show('57', '1,-2,0.5,007', ',', 't')).toBe('t = [1, -2, 0.5, "007"]');
      expect(show('57', '1,0.5,0', '.', 't')).toBe('t = ["1,0", "5,0"]');
      // Where the list would become other blocks, it stays as it was
      expect(show('57', '1.2', '.', 't')).toBe('t = split(1.2, ".")');
      expect(show('57', '1,,2', ',', 't')).toBe('t = split("1,,2", ",")');
      expect(show('57', '1+2', '+', 't')).toBe('t = split("1+2", "+")');
      expect(show('57', '1,2', '', 't')).toBe('t = split("1,2", "")');
      expect(show('57', '{a},2', ',', 't')).toBe('t = split("{a},2", ",")');
      expect(show('37', '.3,.5,', '.{x},')).toBe('if ".{x}," in ".3,.5,":');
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

    test('2.5b what an event brings along is a local variable', () => {
      const index = new DocumentIndex([]);
      for (const [head, name] of [['message', 'messageContent'], ['site_message', 'sourceDomain'], ['any_key', 'key']]) {
        const { events, errors } = compileCode(`when ${head}:\n    last = ${name}\n    log("{${name}}")\n`, { index });
        expect(errors).toEqual([]);
        expect(events[0].event.actions.map((action) => action.text.at(-1).value)).toEqual([`{l!${name}}`, `{l!${name}}`]);
        expect(printEvent(events[0].event, { index })).toContain(`last = ${name}`);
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

    test('3.5b several numbers are compared one after the other', () => {
      // One block that looks for ".{x}," in ".3,.5," would take the text "3,.5" for one of them
      const one = ['11 l!9001 false', '18 {x} 3', '11 l!9001 true', '25', '18 {x} 5', '11 l!9001 true', '25', '18 {l!9001} true', '0 1', '25'];
      expect(blocks('if x in [3, 5]:\n  log(1)')).toEqual(one);
      expect(blocks('if x == 3 or x == 5:\n  log(1)')).toEqual(one);
      expect(blocks('if x != 3 and x != 5:\n  log(1)')).toEqual(['19 {x} 3', '19 {x} 5', '0 1', '25', '25']);
    });

    test('3.5c a number in front of a calculation needs no variable in between', () => {
      expect(blocks('l!x = 6 * (1 - y)')).toEqual(['11 l!x 1', '13 l!x {y}', '14 l!x 6']);
      expect(blocks('l!x = 6 + y * 2')).toEqual(['11 l!x {y}', '14 l!x 2', '12 l!x 6']);
      expect(blocks('l!x = 6 * (l!x - 1)')).toEqual(['13 l!x 1', '14 l!x 6']);
      expect(blocks('l!x = 6 * (1 - l!x)')).toEqual(['11 l!9001 1', '13 l!9001 {l!x}', '11 l!x 6', '14 l!x {l!9001}']);
      // Others can read these, and after an error there would be half of a result in them
      for (const x of ['x', 'o!x']) expect(blocks(`${x} = 6 * (1 - y)`)).toEqual([`11 ${x} 6`, '11 l!9001 1', '13 l!9001 {y}', `14 ${x} {l!9001}`]);
      // The order matters for these, for functions and for texts
      expect(blocks('l!x = 6 - y * 2')).toEqual(['11 l!x 6', '11 l!9001 {y}', '14 l!9001 2', '13 l!x {l!9001}']);
      expect(blocks('l!x = 6 / (y + 2)').length).toBe(4);
      expect(blocks('l!x = 6 * (1 - f())').at(-1)).toBe('14 l!x {l!9001}');
      expect(blocks('l!x = 6 + ("a" + y)')).toEqual(['11 l!x 6a{y}']);
    });

    test('3.5d an error inside of a calculation leaves the same behind as ever', async () => {
      expect(await run('def risky():\n  score = 10 * (bonus ** 2)\n\nwhen loaded:\n  bonus = "abc"\n  score = 1\n  l!ok, l!r = try risky()\n  log("{l!ok} {score}")')).toEqual(['false 10']);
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

    test('4.5b a list of numbers is one Split, words keep their own blocks', async () => {
      expect(blocks('t = [1, -2, 0.5, "007"]')).toEqual(['57 1,-2,0.5,007 , t']);
      expect(blocks('t = [5]')).toEqual(['57 5 , t']);
      // The sign between them is a comma or a dot, whichever none of them contains
      expect(blocks('t = ["1,0", "5,-2", 7]')).toEqual(['57 1,0.5,-2.7 . t']);
      expect(blocks('t = ["0.5,0", "1,0"]')).toEqual(['54 t', '89 0.5,0  t', '89 1,0  t']);
      expect(blocks('t = ["1,2", 0.5]')).toEqual(['54 t', '89 1,2  t', '89 0.5  t']);
      expect(blocks('t["a"] = [1, 2]')).toEqual(['57 1,2 , l!9001', '55 a t {l!9001}']);
      for (const list of ['["a", 1]', '["", 1]', '[x, 1]', '["{x}", 1]', '["12:30", 7]', '["1+2", 7]', '["1/2", 7]', '["-", 7]', '[]']) expect(blocks(`t = ${list}`)[0]).toBe('54 t');
      expect(await loaded('t = [10, -2.5, "007"]\nt.append(4)\nt[1] += 1\nlog(join(t, " "))\nlog(len(t))')).toEqual(['11 -2.5 007 4', '4']);
      expect(await loaded('t = ["0.5,0", "1,0"]\nlog(t[2])\nfor n in [3, 4]:\n  log(n * 2)')).toEqual(['1,0', '6', '8']);
      expect(await loaded('t = ["1,0", "5,-2"]\nlog(t[2])\nlog(len(t))')).toEqual(['5,-2', '2']);
    });

    test('4.5c a list of elements takes one block for each', async () => {
      expect(blocks('t = [page.title, page.box, site]')).toEqual(['54 t', '66 1 t aa', '66 2 t cc', '66 3 t Page']);
      expect(blocks('t["a"] = [page.title]')).toEqual(['54 l!9001', '66 1 l!9001 aa', '55 a t {l!9001}']);
      // Anything else in it, and every entry is inserted as before
      expect(blocks('t = [page.title, 1]').slice(-2)).toEqual(['89 {l!9001}  t', '89 1  t']);
      expect(await loaded('t = [page.title, page.box]\nt.append(5)\nlog(len(t))\nx = t[1]\nlog(x.text)\nfor i, one in [page.title, page.start]:\n  log("{i} " + one.text)')).toEqual(['3', 'Hi', '1 Hi', '2 Start']);
    });

    test('4.5d a list times a number is written out', async () => {
      expect(blocks('t = [0] * 12')).toEqual(['57 0,0,0,0,0,0,0,0,0,0,0,0 , t']);
      expect(blocks('t = 2 * [1, 2]')).toEqual(['57 1,2,1,2 , t']);
      expect(blocks('t = [1] * 2 * 2')).toEqual(['57 1,1,1,1 , t']);
      expect(blocks('t = ["a"] * 2')).toEqual(['54 t', '89 a  t', '89 a  t']);
      expect(blocks('t = [] * 3')).toEqual(['54 t']);
      expect(blocks('t = [0] * 1000').length).toBe(1);
      for (const line of ['t = [0] * 0', 't = [0] * -2', 't = -2 * [0]', 't = [0] * n', 't = [0] * 1.5', 't = [0] * "3"', 't = [0] * [1]']) expect(problem(line)).toContain('whole number from 1 up');
      for (const line of ['t = [0] * 1001', 't = [1, 2] * 501']) expect(problem(line)).toContain('at most 1000 entries');
      expect(await loaded('t = [0] * 3\nt[2] += 5\nlog(join(t, " "))\nfor x in [7] * 2:\n  log(x)\nlog(len([1, 2] * 4))')).toEqual(['0 5 0', '7', '7', '8']);
      // Written out means that a function runs for every entry, also one that stands in two comparisons
      expect(await run('def next():\n  n += 1\n  return n\n\nwhen loaded:\n  t = [next()] * 3\n  log(join(t, " "))\n  t = [4 < next() < 6] * 3\n  log(join(t, " "))')).toEqual(['1 2 3', 'false true false']);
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

    test('4.12b several numbers compare like one after the other', async () => {
      const values = ['3', '5', '20', '-20', '"3"', '"3,5"', '"3,.5"', '"5,.-20"', '"3.5"', '""', 'none', '2', '35', '0.5', '"5.0"', '"03"', '"3,"', '".3"', '"-"', '"a"', 'true'];
      for (const value of [...values, null]) {
        const set = value === null ? '' : `x = ${value}\n`;
        const [short, long, none, all] = await loaded(`${set}a = x in [3, 5, -20]\nb = x in [3, 5, -20, "word"]\nc = x not in [3, 5, -20]\nd = x not in [3, 5, -20, "word"]\nlog(a)\nlog(b)\nlog(c)\nlog(d)`);
        expect([value, short, none]).toEqual([value, long, all]);
        expect(short).toBe(String(['3', '5', '-20', '"3"'].includes(value)));
      }
      // After a calculation, from an entry, a property and an element that isn't a number at all
      expect(await loaded('x = 1\nx += 2\nt = [20, -20]\nt["k"] = "5"\nlog(x in [3, 5])\nlog(t[1] in [-20, 2])\nlog(t[2] in [-20, 2])\nlog(t["k"] == 5 or t["k"] == 6)\nlog(t[9] in [0, 1])\nlog(t in [0, 1])\nlog(page.title in [0, 1])\npage.box.rotation = 90\nlog(page.box.rotation == 90 or page.box.rotation == 270)')).toEqual(['true', 'false', 'true', 'true', 'false', 'false', 'false', 'true']);
    });

    test('4.12c they work wherever a condition stands', async () => {
      const code = 'if l!n in [1, 2]:\n  log("a{l!n}")\nelif l!n == 3 or l!n == 4:\n  log("b{l!n}")\nelif not (l!n in [5, 6] or l!n == 8):\n  log("c{l!n}")\nelse:\n  log("d{l!n}")';
      expect(await loaded(`for l!n in [1, 2, 3, 4, 5, 6, 7, 8]:\n${code.split('\n').map((line) => `  ${line}`).join('\n')}`)).toEqual(['a1', 'a2', 'b3', 'b4', 'd5', 'd6', 'c7', 'd8']);
      expect(await loaded('n = 1\nwhile n in [1, 2, 3]:\n  n += 1\nlog(n)\nwhile n not in [7, 9]:\n  n += 1\nlog(n)\nwhile not (n == 11 or n == 12):\n  n += 1\nlog(n)')).toEqual(['4', '7', '11']);
      expect(await loaded('x = 2\ny = 5\nif (x in [1, 2] or y == 1) and (y != 1 and y != 2):\n  log(1)\nif x in [3, 4] or (y in [5, 6] and x not in [1, 3]):\n  log(2)\nif x in [1, 2] xor y in [5, 6]:\n  log(3)\nlog("yes" if y in [5, 6] else "no")\nx = x in [1, 2]\nlog(x)\nz = y in [1, 2] or "none"\nlog(z)')).toEqual(['1', '2', 'yes', 'true', 'none']);
      // A function on the left runs once, and only when it is needed
      const next = 'def next():\n  n += 1\n  return n\n\nwhen loaded:\n';
      expect(await run(`${next}  if next() in [3, 1]:\n    log(n)\n  if next() not in [5, 1]:\n    log(n)\n  if n == 2 or next() in [1, 2]:\n    log(n)\n  if 1 < next() in [3, 4]:\n    log(n)`)).toEqual(['1', '2', '2', '3']);
    });

    test('4.12d no local variable is lost at the end of a block', () => {
      for (const code of ['if a == 1 or f() in [1, 2]:\n  log(1)', 'if a == 1:\n  log(1)\nelif page.box.rotation in [1, 2]:\n  log(2)', 'while f() in [1, 2]:\n  log(1)', 'ok = a == 1 or t[i] == 1 or t[i] == 2\nlog(ok)', 't = [a == 1 or 1 < f() < 3] * 2']) {
        const { events } = compileCode(`when loaded:\n${code.split('\n').map((line) => `  ${line}`).join('\n')}`, { index });
        expect([...lostLocals(events[0].event).keys()]).toEqual([]);
      }
    });

    test('4.12e the value of an or and of an if else is still there after its blocks', async () => {
      const lost = (code) => compileCode(`when loaded:\n${code.split('\n').map((line) => `  ${line}`).join('\n')}`, { index }).events.flatMap(({ event }) => [...lostLocals(event).keys()]);
      const lines = ['log(nick or "Guest")', 'log(a and b)', 'log("a" if level > 2 else "b")', 'l!x = nick or "Guest"\nlog(l!x)', 'l!x = 1 if a else 2\nlog(l!x)', 'repeat 2:\n  log(a or b)\nlog(a or b)', 'if a:\n  log(a or 1)\nelse:\n  log(b or 1)\nlog(a or 1)', 'log(a or b or "c")', 'log((a or 1) if b else (b or 2))'];
      const above = ['', 'level = 3\nif level in [3, 5]:\n  log("boss")\n', 'boxes = [page.title, page.box]\n', 'l!n = 2 * (a + 1)\n', 't = [1, 2]\n'];
      for (const before of above) for (const line of lines) expect([before + line, lost(before + line)]).toEqual([before + line, []]);
      expect(blocks('log(nick or "Guest")')).toEqual(['11 l!9001 0', '44 nick nick', '11 l!9001 {nick}', '112', '11 l!9001 Guest', '25', '0 {l!9001}']);
      // Once is enough, and what is there already is not touched
      expect(blocks('l!x = 5\nl!x = 1 if a else 2')).toEqual(['11 l!x 5', '44 a a', '11 l!x 1', '112', '11 l!x 2', '25']);
      expect(await loaded('l!x = 5\nl!x = l!x if l!x > 2 else 2\nlog(l!x)\nl!x = l!x or 7\nlog(l!x)')).toEqual(['5', '5']);
      expect(await run('def f(n):\n  n = n if n > 2 else 9\n  return n\n\nwhen loaded:\n  log(f(1))\n  log(f(4))')).toEqual(['9', '4']);
      // Page code sets them once for the whole event
      const { doc } = compilePage('script a:\n  when loaded:\n    log(a or 1)\n    log(b or 1)', { numbers: true });
      expect(JSON.stringify(doc).match(/"to",\{"value":"0"/g).length).toBe(1);
    });

    test('4.13 "or" and "and" give one of their values where a value belongs', async () => {
      expect(await loaded('name = cookies["name"] or "Guest"\nlog(name)\nname = "Mia"\nname = name or "Guest"\nlog(name)\nlog("Hi " + (nick or "you"))')).toEqual(['Guest', 'Mia', 'Hi you']);
      expect(await loaded('cookies["visits"] = 5\nv = cookies["visits"] or 0\nv += 1\nlog(v)\nw = cookies["wins"] or 0\nw += 1\nlog(w)')).toEqual(['6', '1']);
      expect(await loaded('x = 3\ny = x and 7\nlog(y)\nz = a or b or "last"\nlog(z)\nx = x > 5 or "small"\nlog(x)\npage.title.text = page.title.text and upper(page.title.text)\nlog(page.title.text)')).toEqual(['7', 'last', 'small', 'HI']);
      expect(await loaded('t = {"n": 0}\nfor n in t["list"] or [7, 8]:\n  log(n)\nx = 0\nx = x or x + t["n"] + 1\nlog(x)')).toEqual(['7', '8', '1']);
      // What doesn't exist must not become the text "{b}", which would be true
      expect(await loaded('a = 1\nx = a and b\nif x:\n  log("wrong")\nx = b or c\nif x:\n  log("wrong")\nlog(x)')).toEqual(['']);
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

  describe('5b. Words written as numbers', () => {
    const DECODE = '132 d 0330690910';

    test('5b.1 a text is a call of the decoder, a list one Split more', () => {
      expect(blocks('x = encoded("Cat")')).toEqual([`${DECODE} x`]);
      expect(blocks('page.title.text = encoded("Cat")')).toEqual(['11 l!9001', `${DECODE} l!9001`, '31 Text aa {l!9001}']);
      for (const [list, code, sign] of [['"a", "b"', '0690120710', ','], ['"a,b", "c"', null, '.'], ['"a.b", 12', null, ',']]) {
        const made = blocks(`x = encoded([${list}])`);
        expect([made.length, made[0], made[2]]).toEqual([3, '11 l!9001', `57 {l!9001} ${sign} x`]);
        if (code) expect(made[1]).toBe(`132 d ${code} l!9001`);
      }
      expect(blocks(`x = encoded([${Array.from({ length: 400 }, (_, i) => `"word ${i}"`).join(', ')}])`).length).toBe(3);
      // The same blocks as with the code written out, and the way back keeps them
      const { events: [{ event }] } = compileCode('when loaded:\n  x = encoded("Cat")\n  y = encoded(["a", "b"])\n  ok, z = try encoded("c")');
      const code = printEvent(event, { index });
      expect(code).toContain('x = d("0330690910")');
      expect(compileCode(code).events[0].event.actions).toEqual(event.actions);
    });

    test('5b.2 it is a value like any other, and the decoder is not needed to try it out', async () => {
      expect((await loaded(`
words = encoded(["cat", "a.b", 12])
log("{words.1} {words.2} {words.3}")
log(len(words))
for word in encoded(["x,y", "z"]):
  log(word)
log(encoded("Half: 50") + "%" + encoded("!"))
log(encoded("a") + encoded("b"))
log(len(encoded("four")))
log("same" if words[1] == encoded("cat") else "other")
ok, text = try encoded("Room 123")
log("{ok} {text}")
spawn encoded("nobody sees it")
log(encoded(["q", "r"])[2])
`)).filter((line) => !/decodes this text/.test(line))).toEqual(['cat a.b 12', '3', 'x,y', 'z', 'Half: 50%!', 'ab', '4', 'same', 'true Room 123', 'r']);
    });

    test('5b.3 the Console says once that CatWeb needs the decoder, and other missing functions still stop', async () => {
      const logs = await loaded('log(encoded("a"))\nlog(encoded("b"))\nlog(d("0330690910"))');
      expect(logs.length).toBe(4);
      expect(logs[0]).toContain('upload code RlBByg');
      for (const call of ['d("Cat")', 'd(0)', 'd()', 'd("03330")', 'c("0330690910")']) expect((await loaded(`log(${call})\nlog("after")`)).join()).toContain('is not defined');
      // A function d of the page is the one that runs
      expect(await run('def d(code):\n  return "own"\n\nwhen loaded:\n  log(encoded("Cat"))')).toEqual(['own']);
    });

    test('5b.3b a function of their own called encoded runs as before', async () => {
      const own = 'def encoded(x):\n  return x * 2\n\nwhen loaded:\n  a = 5\n  log(encoded(5))\n  log(encoded(a))\n  log(encoded(encoded(a)))';
      expect(await run(own)).toEqual(['10', '10', '20']);
      expect(problems(own)).toEqual([]);
      // It can also be in another script
      expect(blocks('x = encoded("a")', { index, functions: new Set(['encoded']) })).toEqual(['132 encoded a x']);
    });

    test('5b.4 only texts that are written out', () => {
      for (const value of ['name', 'f()', '"a" + "b"', '["a", name]', 'page.start.text', '[["a"]]', 'true', 'encoded("a")']) expect(problem(`x = encoded(${value})`)).toContain('What people type');
      for (const value of ['"Hi {name}"', '["a", "{t.1}"]', String.raw`"\{x\}"`]) expect(problem(`x = encoded(${value})`)).toContain('No {variables}');
      for (const value of ['""', '[]', '["a", ""]']) expect(problem(`x = encoded(${value})`)).toContain('nothing to encode');
      for (const value of ['', '"a", "b"', 'text="a"']) expect(problem(`x = encoded(${value})`)).toContain('one text or one list');
      expect(problem('x = encoded("5%")')).toContain('encoded("…") + "%"');
      expect(problem('x = encoded(["a", "😀"])')).toContain('no number for: 😀');
      expect(problem('x = encoded(["a,b", "c.d"])')).toContain('two lists');
      expect(problem('spawn encoded(["a"])')).toContain('encoded is a command');
      // One mistake is one message
      expect(problems('when loaded:\n  x = encoded([name])\n  encoded("")\n  log(len(x))').length).toBe(2);
      for (const line of ['encoded = 5', 'x = "encoded"', 'log(encoded)', 'x = json({"type": "call"})', 'page.title.text = encoded("Cat")']) expect(problem(line)).toBe('');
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
    const again = (cache) => { let saved = null; cache.storage.save = (_, text) => { saved = text; }; cache.moveTo('next'); return new SourceCache({ load: () => saved }); };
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
      const saved = new Map();
      const open = (site) => Object.assign(new SourceCache({ load: (id) => saved.get(id), save: (id, text) => saved.set(id, text) }), { site });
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

    test('6.12 starts with nothing when what was kept is damaged', () => {
      for (const text of ['no JSON', 'null', '5', '{"sources":5}', undefined]) expect(new SourceCache({ load: () => text }).sources.size).toBe(0);
    });

    test('6.13 keeps the text of every event, no matter how many there are or what IDs they have', () => {
      const saved = new Map();
      const storage = { load: (id) => saved.get(id), save: (id, text) => saved.set(id, text) };
      const cache = Object.assign(new SourceCache(storage), { site: 'one' });
      const scripts = Array.from({ length: 8 }, (_, n) => ({ class: 'script', globalid: `s${n}`, content: [] }));
      const many = new DocumentIndex(scripts);
      const text = (n) => `${Array.from({ length: 80 }, (_, i) => `# note ${n} ${i}\nwhen loaded:\n  a = ${i % 5}  # behind`).join('\n\n')}\n`;
      const written = scripts.map((script, n) => codeToScript(text(n), script, { index: many, used: new Set(), cache }).script);
      cache.save();
      const bare = (event) => ({ ...event, globalid: undefined, actions: event.actions.map((action) => ({ ...action, globalid: undefined })) });
      for (const change of [(event) => event, bare, (event) => ({ ...event, globalid: 'e' })]) {
        const events = written.map((script) => ({ ...script, content: script.content.map(change) }));
        const at = new DocumentIndex(events);
        events.forEach((script, n) => expect(codeToScript(text(n), script, { index: at, used: new Set(), cache }).script).toBe(script));
        cache.save();
        const next = Object.assign(new SourceCache(storage), { site: 'one' });
        events.forEach((script, n) => expect(scriptToCode(script, { index: at, cache: next }).text).toBe(text(n)));
        // Old versions of an event don't pile up
        expect(next.sources.size).toBe(640);
      }
    });

    test('6.14 another site gets the texts only when it is the same one again', () => {
      const saved = new Map();
      const open = (site) => Object.assign(new SourceCache({ load: (id) => saved.get(id), save: (id, text) => saved.set(id, text), others: (id) => [...saved].filter(([other]) => other !== id).map(([, text]) => text) }), { site });
      const one = open('one');
      const { script } = codeToScript(source, start(), options({ cache: one }));
      one.save();
      const first = (of, cache) => scriptToCode(of, options({ cache })).text.split('\n')[0];
      expect(first(script, open('two'))).toBe('# Points');
      const alike = (change) => ({ ...script, content: script.content.map(change) });
      expect(first(alike((event) => ({ ...event, globalid: `x${event.globalid}` })), open('two'))).toBe('when loaded:');
      expect(first(alike((event) => ({ ...event, actions: event.actions.map((action, i) => ({ ...action, globalid: `y${i}` })) })), open('two'))).toBe('when loaded:');
      // An example has the same IDs for everybody
      const example = open('two');
      example.beginAlone();
      expect(example.save()).toBe(true);
      for (const cache of [example, open('two')]) expect(first(script, cache)).toBe('when loaded:');
    });

    test('6.15 a window that finds texts of another one does not write over them', () => {
      const saved = new Map([['one', '{"drafts":[]}']]);
      const open = (split) => Object.assign(new SourceCache({ load: (id) => saved.get(id), save: (id, text) => saved.set(id, text), split }), { site: 'one' });
      const draft = (text) => ({ text, base: [], count: 1, names: [] });
      const type = (cache, text) => { cache.keepDraft(start(), index, draft(text)); return cache.save(); };
      const [first, second, third] = [open(), open(() => second.moveTo('two')), open()];
      expect(type(first, 'first')).toBe(true);
      expect(type(second, 'second')).toBe(true);
      expect(type(third, 'third')).toBe(false);
      expect([...saved].map(([id, text]) => [id, JSON.parse(text).drafts[0][1].text])).toEqual([['one', 'first'], ['two', 'second']]);
      // Without room the text is still new, so the next time it is saved
      const full = Object.assign(new SourceCache({ save: () => false }), { site: 'three' });
      expect([type(full, 'a'), full.hasNews]).toEqual([false, true]);
      full.storage.save = () => true;
      expect([full.save(), full.hasNews]).toEqual([true, false]);
    });

    test('6.16 every new event has a place of its own, and they run in the order they were written', () => {
      const text = Array.from({ length: 60 }, (_, i) => `when loaded:\n  a = ${i}\n  b = ${i}\n`).join('\n');
      for (const content of [[], [{ ...makeEvent('0', 'far'), x: '9300', y: '4900', actions: [] }]]) {
        const old = printEvent({ ...makeEvent('0', 'far'), actions: [] }, { index });
        const { script } = codeToScript(content.length ? `${old}\n\n${text}` : text, { ...start(), content }, options());
        const places = script.content.map((event) => [Number(event.x), Number(event.y)]);
        for (const [x, y] of places) expect([x >= 0, x + 350 <= 9992, y >= 0, y < 9992]).toEqual([true, true, true, true]);
        places.forEach(([x, y], i) => places.slice(0, i).forEach(([left, top]) => expect(Math.abs(x - left) >= 350 || Math.abs(y - top) >= 150).toBe(true)));
        const out = places.map(([x, y]) => Math.hypot(x - 5000, y - 5000));
        expect(out.slice().sort((a, b) => a - b)).toEqual(out);
      }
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

    const three = `# title\n\n${text}\n# three\nwhen loaded:\n  c = 3\n`;
    const all = codeToScript(three, { class: 'script', globalid: 's1', content: [] }, options());
    const mergeAll = (code, change, more) => updateCode(code, all.base, { ...all.script, content: change(all.script.content) }, options(more));

    test('7.5 a mistake that reaches past its event leaves the others alone', () => {
      for (const [from, to] of [['a = 1  # first', 'x = """Welcome'], ['a = 1  # first', 'x = json({'], ['a = 1  # first', 'x = (1']]) {
        const code = `${three.replace(from, to)}\n# new\nwhen message:\n  d = 4\n`;
        expect(mergeAll(code, (events) => events).text).toBe(code);
        const one = mergeAll(code, ([a, b, c]) => [setTo(a, '7'), b, c]);
        expect([one.text, one.conflicts]).toEqual([code, ['when loaded:']]);
        expect(mergeAll(code, ([a, b, c]) => [setTo(a, '7'), b, c], { prefer: 'blocks' }).text).toBe(code.replace(to, 'a = 7  # first'));
        // Another event has changed: that one is replaced where it is, once
        const other = mergeAll(code, ([a, b, c]) => [a, setTo(b, '7'), c]);
        expect([other.text, other.conflicts]).toEqual([code.replace('b = 2', 'b = 7'), []]);
        expect(mergeAll(code, ([a, b]) => [a, b]).text).toBe(code.replace('# three\nwhen loaded:\n  c = 3\n\n', ''));
      }
      for (const [from, to] of [['when page', '  when page'], ['# two\nwhen page.start.pressed:\n  b', '  # two\n  when page.start.pressed:\n    b']]) {
        const code = three.replace(from, to);
        expect(mergeAll(code, ([a, b, c]) => [setTo(a, '7'), b, c], { prefer: 'blocks' }).text).toBe(code.replace('a = 1', 'a = 7'));
        expect(mergeAll(code, ([a, b, c]) => [a, setTo(b, '7'), c], { prefer: 'blocks' }).text).toContain('b = 7\n\n# three');
      }
    });

    test('7.6 several changes at once all find their event', () => {
      expect(mergeAll(three, ([, , c]) => [c]).text).toBe('# title\n\n# three\nwhen loaded:\n  c = 3\n');
      expect(mergeAll(three, ([, b, c]) => [setTo(b, '7'), c])).toEqual({ ...mergeAll(three, ([, b, c]) => [setTo(b, '7'), c]), text: '# title\n\n# two\nwhen page.start.pressed:\n  b = 7\n\n# three\nwhen loaded:\n  c = 3\n', conflicts: [] });
      expect(mergeAll(three, ([a, , c]) => [a, setTo(c, '7')]).text).toBe('# title\n\n# one\nwhen loaded:\n  a = 1  # first\n\n# three\nwhen loaded:\n  c = 7\n');
    });

    test('7.7 comments apart from an event stay when it is deleted', () => {
      const code = '# title\n\n# when message:\n#   log(1)\n\n# right above\nwhen loaded:\n  a = 1\n  # inside\n\nwhen page.start.pressed:\n  b = 2  # behind\n# below\n\n# off\n';
      const { script: written, base: before } = codeToScript(code, { class: 'script', globalid: 's1', content: [] }, options());
      const without = (kept) => updateCode(code, before, { ...written, content: written.content.filter((_, i) => kept.includes(i)) }, options()).text;
      expect(without([1])).toBe('# title\n\n# when message:\n#   log(1)\n\nwhen page.start.pressed:\n  b = 2  # behind\n# below\n\n# off\n');
      expect(without([0])).toBe('# title\n\n# when message:\n#   log(1)\n\n# right above\nwhen loaded:\n  a = 1\n  # inside\n\n# below\n\n# off\n');
      expect(without([])).toBe('# title\n\n# when message:\n#   log(1)\n\n# below\n\n# off\n');
    });

    test('7.8 events without an ID are known by their blocks, their first line or their place', () => {
      const bare = (event) => ({ ...event, globalid: undefined, actions: event.actions.map((action) => ({ ...action, globalid: undefined })) });
      const result = codeToScript(three, { ...all.script, content: all.script.content.map(bare) }, options());
      const change = (work) => updateCode(three, result.base, { ...result.script, content: work(result.script.content) }, options()).text;
      expect(change(([a, b, c]) => [a, setTo(b, '7'), c])).toBe(three.replace('b = 2', 'b = 7'));
      expect(change(([, b, c]) => [setTo(b, '7'), c])).toBe('# title\n\n# two\nwhen page.start.pressed:\n  b = 7\n\n# three\nwhen loaded:\n  c = 3\n');
      // The same first line twice, with the code open and closed
      const alike = '# one\nwhen loaded:\n  a = 1\n  b = 1\n\n# two\nwhen loaded:\n  a = 2\n  b = 2\n';
      const cache = new SourceCache();
      const written = codeToScript(alike, { ...all.script, content: codeToScript(alike, { ...all.script, content: [] }, options()).script.content.map(bare) }, options({ cache }));
      const [, { actions: [first], ...event }] = written.script.content;
      const next = { ...written.script, content: [{ ...event, actions: [first, makeAction('11', undefined, ['b', '7'])] }] };
      for (const { text } of [updateCode(alike, written.base, next, options()), scriptToCode(next, options({ cache }))]) expect(text).toBe('# two\nwhen loaded:\n  a = 2\n  b = 7\n');
    });

    test('7.9 events that share an ID are known by their blocks', () => {
      const twins = { ...all.script, content: all.script.content.map((event) => ({ ...event, globalid: 'e' })) };
      const { script: written, base: before } = codeToScript(three, twins, options());
      const change = (work) => updateCode(three, before, { ...written, content: work(written.content) }, options()).text;
      expect(change(([, b, c]) => [setTo(b, '7'), c])).toBe('# title\n\n# two\nwhen page.start.pressed:\n  b = 7\n\n# three\nwhen loaded:\n  c = 3\n');
      expect(change(([a, b, c]) => [a, setTo(b, '7'), setTo(c, '8')])).toBe(three.replace('b = 2', 'b = 7').replace('c = 3', 'c = 8'));
    });

    test('7.10 the comments of an event that comes back stand there once', () => {
      const code = '# title\n\n# when message:\n#   log(1)\n\n# right above\nwhen loaded:\n  a = 1\n\nwhen page.start.pressed:\n  b = 2\n\n# behind\nwhen loaded:\n  c = 3\n# below\n\n# off\n';
      const cache = new SourceCache();
      const { script: written, base: before } = codeToScript(code, { class: 'script', globalid: 's1', content: [] }, options({ cache }));
      const [a, b, c] = written.content;
      const goes = (text, was, content) => updateCode(text, was, { ...written, content }, options({ cache }));
      for (const left of [[b, c], [a, c], [a, b], [c], [a], []]) {
        const without = goes(code, before, left);
        expect(goes(without.text, without.base, [a, b, c]).text.match(/^#.*$/gm).sort()).toEqual(code.match(/^#.*$/gm).sort());
        if (left.length > 1) expect(goes(without.text, without.base, [a, b, c]).text).toBe(code);
      }
      // Where somebody has moved a comment, it stays
      const without = goes(code, before, [b, c]);
      const moved = `${without.text.replace('# title\n\n', '')}\n# title\n`;
      expect(goes(moved, without.base, [a, b, c]).text).toBe(`${code.replace('# title\n\n', '')}\n# title\n`);
      // A copy of an event leaves the title of the script where it is
      const copy = (event, i) => ({ ...event, globalid: `copy${i}`, actions: event.actions.map((action, j) => ({ ...action, globalid: `copy${i}-${j}` })) });
      expect(goes(code, before, [a, b, c, copy(a, 1)]).text).toBe(`${code.trimEnd()}\n\n# right above\nwhen loaded:\n  a = 1\n`);
      expect(scriptToCode({ ...written, content: [b, c, copy(a, 1)] }, options({ cache })).text).toBe(`${code.replace('# right above\nwhen loaded:\n  a = 1\n\n', '').trimEnd()}\n\n# right above\nwhen loaded:\n  a = 1\n`);
      // A copy of the whole script has everything
      expect(scriptToCode({ ...written, globalid: 's2', content: [a, b, c].map(copy) }, options({ cache })).text).toBe(code);
    });

    test('7.11 taking the blocks leaves the comments beside the event as they are now', () => {
      const mistake = three.replace('b = 2', 'b = 2 +').replace('# title', '# new title\n\n# when message:\n#   log(1)').replace('# one\nwhen loaded:\n  a = 1  # first', '# when loaded:\n#   a = 1');
      const answered = (code, change) => mergeAll(code, change, { prefer: 'blocks' }).text;
      expect(answered(mistake, ([a, b, c]) => [a, setTo(b, '7'), c])).toBe(mistake.replace('b = 2 +', 'b = 7'));
      const last = three.replace('c = 3', 'c = 3 +').replace(/$/, '# below\n\n# off\n');
      expect(answered(last, ([a, b, c]) => [a, b, setTo(c, '7')])).toBe(last.replace('c = 3 +', 'c = 7'));
      // The event is gone in the code, its comments may be gone or not
      const without = three.replace('# one\nwhen loaded:\n  a = 1  # first\n\n', '');
      expect(answered(without, ([a, b, c]) => [setTo(a, '7'), b, c])).toBe('# one\nwhen loaded:\n  a = 7  # first\n\n# title\n\n# two\nwhen page.start.pressed:\n  b = 2\n\n# three\nwhen loaded:\n  c = 3\n');
    });

    test('7.12 a line of a text is no event, however it starts', () => {
      const written = codeToScript('when loaded:\n  a = """Hello\nwhen you are ready"""\n\nwhen page.start.pressed:\n  b = 2\n', { class: 'script', globalid: 's1', content: [] }, options());
      const [first, second] = written.script.content;
      const code = 'when loaded:\n  a = """Hello\nwhen you are ready"""\n  c = 1 +\n\nwhen page.start.pressed:\n  b = 2\n';
      const next = { ...written.script, content: [setTo(first, '7'), second] };
      expect(updateCode(code, written.base, next, options({ prefer: 'blocks' })).text).toBe('when loaded:\n  a = 7\n\nwhen page.start.pressed:\n  b = 2\n');
      // But one that has swallowed the next event is no text
      const open = 'when loaded:\n  a = """Hello\n\nwhen page.start.pressed:\n  b = """two"""\n';
      const both = codeToScript(open.replace('Hello', 'Hello"""'), { class: 'script', globalid: 's1', content: [] }, options());
      const changed = { ...both.script, content: [setTo(both.script.content[0], '7'), both.script.content[1]] };
      expect(updateCode(open, both.base, changed, options({ prefer: 'blocks' })).text).toBe(open.replace('"""Hello', '7'));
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
      const examples = [...text.matchAll(/```python\r?\n(.*?)```/gs)].map((match) => match[1]);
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
