/**
 * Test Suite: editing blocks
 * The list of blocks and how they are changed, variables and their numbers, and what helps
 * while writing code.
 */

import { describe, expect, test } from './harness.js';
import { DocumentIndex } from '../src/model/document.js';
import { makeSite, SITES } from '../src/model/templates.js';
import {
  ACTION_BY_ID, ACTIONS, CATEGORIES, categoryOf, EVENTS, fromTree, isCondition, isElse, isEnd, isLoop, labelOf, makeAction, makeEvent, mapSlots, opens, toTree
} from '../src/scripting/blocks.js';
import {
  closed, copyBlocks, familyOf, insertAt, limitOf, makeBlocks, neighborOf, placedTree, rangeOf, readBlocks, removeRange, takesElse, toggleElse, turnBlock, unwrapBlock, wrapRange
} from '../src/scripting/block_edit.js';
import { compileCode } from '../src/scripting/code_compiler.js';
import { complete } from '../src/scripting/code_complete.js';
import { guide } from '../src/scripting/code_guide.js';
import { highlight } from '../src/scripting/code_highlight.js';
import { printEvent, valuesOf } from '../src/scripting/code_printer.js';
import { scriptToCode, functionTable, SourceCache } from '../src/scripting/code_sync.js';
import { bareName, freeNumber, namedVariables, numberVariables, removeParam, renameFunction, renameParam, variablesOf } from '../src/scripting/variables.js';
import { CatWebRuntime } from '../src/runtime.js';

const page = () => [
  { class: 'TextLabel', globalid: 'aa', alias: 'title', text: 'Hi' },
  { class: 'TextButton', globalid: 'bb', alias: 'start', text: 'Start' },
  { class: 'TextBox', globalid: 'dd', alias: 'my input', text: '' }
];
const index = new DocumentIndex(page());

/** An event with these lines of code in it. */
const event = (code, head = 'when loaded:') => {
  const { events, errors } = compileCode(`${head}\n${code.trim().split('\n').map((line) => `  ${line}`).join('\n')}`, { index });
  if (errors.length) throw new Error(errors[0].message);
  return events[0].event;
};
const script = (...events) => ({ class: 'script', globalid: 's', enabled: 'true', content: events });
/** IDs of the blocks: "18 3 25" */
const ids = (blocks) => (blocks.actions ?? blocks).map((block) => block.id).join(' ');
const used = () => new Set();

describe('Blocks', () => {
  describe('1. The table of all blocks', () => {
    test('1.1 has every block of the game once, in a category that exists', () => {
      expect(new Set(ACTIONS.map((spec) => spec.id)).size).toBe(ACTIONS.length);
      expect(new Set(EVENTS.map((spec) => spec.id)).size).toBe(EVENTS.length);
      for (const spec of [...ACTIONS, ...EVENTS]) {
        expect(Boolean(CATEGORIES[spec.category])).toBe(true);
        expect(labelOf(spec).length > 0).toBe(true);
      }
    });

    test('1.2 sorts blocks like the game', () => {
      const name = (id, isEvent) => CATEGORIES[categoryOf({ id }, isEvent)].name;
      expect(['11', '31', '88', '18', '22', '5', '87', '115'].map((id) => name(id))).toEqual(['Variables', 'Looks', 'Looks', 'Logic', 'Loops', 'Sound', 'Functions', 'Functions']);
      expect(name('6', true)).toBe('Functions');
      expect(typeof categoryOf({ id: '99999' })).toBe('string');
    });

    test('1.3 knows what opens and closes a block', () => {
      for (const id of ['18', '19', '20', '37', '92']) expect([opens({ id }), isCondition({ id }), isLoop({ id })]).toEqual([true, true, false]);
      for (const id of ['22', '23', '113']) expect([opens({ id }), isLoop({ id })]).toEqual([true, true]);
      expect([opens({ id: 11 }), isEnd({ id: 25 }), isElse({ id: '112' })]).toEqual([false, true, true]);
    });

    test('1.4 makes new blocks that have all their slots', () => {
      const wait = makeAction('3', 'x1', ['2']);
      expect([wait.id, wait.globalid, valuesOf(wait)]).toEqual(['3', 'x1', ['2']]);
      expect(makeEvent('1', 'e1', ['bb']).text.some((slot) => slot?.value === 'bb')).toBe(true);
      wait.text[1].value = '9';
      expect(valuesOf(makeAction('3', 'x2'))[0] === '9').toBe(false);
    });
  });

  describe('2. Moving blocks', () => {
    const nested = () => event('a = 1\nif a > 0:\n  b = 1\n  repeat 3:\n    wait(1)\nelse:\n  b = 2\nc = 3');

    test('2.1 a list and its tree say the same', () => {
      const { actions } = nested();
      expect(ids(actions)).toBe('11 20 11 22 3 25 112 11 25 11');
      expect(ids(fromTree(toTree(actions)))).toBe(ids(actions));
      const tree = placedTree(actions);
      expect(tree.map((node) => [node.index, node.last])).toEqual([[0, 1], [1, 9], [9, 10]]);
      expect([tree[1].elseIndex, tree[1].endIndex]).toEqual([6, 8]);
    });

    test('2.2 takes what is below along, but stays inside of its list', () => {
      const { actions } = nested();
      expect(rangeOf(actions, 0)).toEqual([0, 10]);
      expect(rangeOf(actions, 0, { single: true })).toEqual([0, 1]);
      expect(rangeOf(actions, 1, { single: true })).toEqual([1, 9]);
      expect(rangeOf(actions, 2)).toEqual([2, 6]);
      expect(rangeOf(actions, 7)).toEqual([7, 8]);
      expect(rangeOf(actions, 0, { to: 4 })).toEqual([0, 9]);
    });

    test('2.3 inserts and removes', () => {
      const one = nested();
      expect(ids(insertAt(one, 4, makeBlocks('3', used()), used()))).toBe('11 20 11 22 3 3 25 112 11 25 11');
      expect(ids(removeRange(one, 1, 9))).toBe('11 11');
      expect(ids(one)).toBe('11 20 11 22 3 25 112 11 25 11');
    });

    test('2.4 closes what an old script left open before it adds something', () => {
      const open = { ...nested(), actions: nested().actions.slice(0, 5) };
      expect(ids(closed(open.actions, used()))).toBe('11 20 11 22 3 25 25');
      expect(ids(insertAt(open, 0, makeBlocks('3', used()), used()))).toBe('3 11 20 11 22 3 25 25');
    });

    test('2.5 puts a block around others and takes it away', () => {
      const flat = event('a = 1\nb = 2\nc = 3');
      const wrapped = wrapRange(flat, 1, 2, '18+else', used());
      expect(ids(wrapped)).toBe('11 18 11 112 25 11');
      expect(ids(unwrapBlock(wrapped, 1))).toBe('11 11 11');
      expect(unwrapBlock(flat, 0) === flat).toBe(true);
    });

    test('2.6 adds an else once and only to an If', () => {
      const plain = event('if a > 0:\n  b = 1\nrepeat 2:\n  c = 1');
      const both = toggleElse(plain, 0, used());
      expect(ids(both)).toBe('20 11 112 25 22 11 25');
      expect(ids(toggleElse(both, 0, used()))).toBe(ids(plain));
      expect(toggleElse(plain, 3, used()) === plain).toBe(true);
      expect([1, 2, 4].map((at) => takesElse(plain.actions, at))).toEqual([true, true, false]);
      expect(takesElse(both.actions, 2)).toBe(false);
    });

    test('2.7 copies get IDs of their own', () => {
      const { actions } = nested();
      const taken = new Set(actions.map((action) => action.globalid));
      const copies = copyBlocks(actions, taken);
      expect(ids(copies)).toBe(ids(actions));
      expect(new Set([...actions, ...copies].map((action) => action.globalid).filter(Boolean)).size >= actions.length).toBe(true);
    });

    test('2.8 turns a block into a similar one and keeps its values', () => {
      const compare = event('if score > 5:\n  pass').actions[0];
      const equal = turnBlock(compare, ACTION_BY_ID.get('18'));
      expect([equal.id, valuesOf(equal)]).toEqual(['18', ['{score}', '5']]);
      expect(familyOf(compare).includes('18')).toBe(true);
      const grow = event('score += 2').actions[0];
      const back = turnBlock(turnBlock(grow, ACTION_BY_ID.get('13')), ACTION_BY_ID.get(grow.id));
      expect(valuesOf(back)).toEqual(valuesOf(grow));
      for (const spec of ACTIONS) for (const id of familyOf({ id: spec.id })) expect(ACTION_BY_ID.has(id)).toBe(true);
    });

    test('2.9 only takes blocks from the clipboard', () => {
      const { actions } = nested();
      expect(ids(readBlocks(JSON.stringify(actions)).actions)).toBe(ids(actions));
      expect(ids(readBlocks(JSON.stringify(actions.slice(0, 5))).actions)).toBe('11 20 11 22 3 25 25');
      expect(readBlocks(JSON.stringify([nested()])).events.length).toBe(1);
      expect(readBlocks('hello')).toBe(null);
      expect(readBlocks('[{"class":"Frame"}]')).toBe(null);
      expect(readBlocks('[]')).toBe(null);
      expect(readBlocks('5')).toBe(null);
    });

    test('2.10 blocks that were left open are closed, wherever they go', () => {
      const open = event('if a > 0:\n  b = 1').actions.slice(0, 2);
      const target = event('c = 1\nc = 2');
      expect(ids(insertAt(target, 0, open, used()))).toBe('20 11 25 11 11');
      const broken = { ...target, actions: [...target.actions, ...open] };
      expect(ids(wrapRange(broken, 2, 4, '22', used()))).toBe('11 11 22 20 11 25 25');
      const both = toggleElse(broken, 2, used());
      expect(ids(both)).toBe('11 11 20 11 112 25');
      expect(ids(toggleElse({ ...both, actions: both.actions.slice(0, 5) }, 2, used()))).toBe('11 11 20 11');
      expect(ids(broken)).toBe('11 11 20 11');
    });

    test('2.11 the result of a function stays the result when it is protected', () => {
      const call = makeAction('132', 'a', ['f', ['1'], 'result']);
      const safe = turnBlock(call, ACTION_BY_ID.get('134'));
      const slots = (block) => Object.fromEntries(block.text.filter((part) => part.l?.endsWith('variable?')).map((part) => [part.l, part.value ?? '']));
      expect(slots(safe)).toEqual({ 'success_variable?': '', 'variable?': 'result' });
      const full = mapSlots(safe, (part) => (part.l === 'success_variable?' ? { ...part, value: 'ok' } : part));
      const back = turnBlock(full, ACTION_BY_ID.get('132'));
      expect([slots(back), valuesOf(back)]).toEqual([{ 'variable?': 'result' }, valuesOf(call)]);
    });

    test('2.12 only what grows is too large for the game', () => {
      const blocks = (n) => ({ ...event('a = 1'), actions: Array.from({ length: n }, () => makeAction('24', 'x')) });
      const events = (n) => Array.from({ length: n }, () => event('a = 1'));
      const full = events(90);
      expect(limitOf(full.slice(1), full)).toBe(null);
      expect(limitOf(full, [...full, event('a = 1')])).toContain('90 events');
      const more = events(95);
      expect([limitOf(more, more.slice(1)), limitOf(more, [...more.slice(1), { ...more[0] }])]).toEqual([null, null]);
      const large = blocks(400);
      expect(limitOf([large], [removeRange(large, 0, 1)])).toBe(null);
      expect(limitOf([large], [insertAt(large, 0, [makeAction('24', 'x')], used())])).toContain('360 blocks');
      expect(limitOf([], [blocks(361)])).toContain('360 blocks');
    });

    test('2.13 words that repeat a value follow it', () => {
      const block = { id: '11', globalid: 'a', text: ['Set (score)', { value: 'score', t: 'string', l: 'variable' }, 'to (all) (10)', { value: '10', t: 'string', l: 'any' }] };
      const words = (i, value) => mapSlots(block, (part, at) => (at === i ? { ...part, value } : part)).text.filter((part) => typeof part === 'string');
      expect(words(1, '25')).toEqual(['Set (score)', 'to (all) (25)']);
      expect(words(1, '')).toEqual(['Set (score)', 'to (all)']);
      expect(words(0, 'points')).toEqual(['Set (points)', 'to (all) (10)']);
      const hide = { id: '9', globalid: 'b', text: ['Hide (Object "title")', { value: 'aa', t: 'object' }] };
      expect(mapSlots(hide, (part) => ({ ...part, value: 'bb' })).text[0]).toBe('Hide');
      expect(mapSlots(block, (part) => part) === block).toBe(true);
      expect(block.text[2]).toBe('to (all) (10)');
    });

    test('2.14 from one block to another is always a range of whole blocks', () => {
      const { actions } = nested();
      const between = (from, to) => rangeOf(actions, from, { to });
      expect([between(2, 9), between(9, 2)]).toEqual([[1, 10], [1, 10]]);
      expect([between(7, 0), between(2, 7), between(4, 2), between(4, 7)]).toEqual([[0, 9], [1, 9], [2, 6], [1, 9]]);
      expect([between(4, 5), between(2, 2)]).toEqual([[3, 6], [2, 3]]);
    });

    test('2.15 knows which block comes next when others are gone', () => {
      const { actions } = nested();
      const next = (from, to) => neighborOf(actions, from, to);
      // 0 a, 1 if (2 b, 3 repeat (4 wait, 5 end), 6 else, 7 b, 8 end), 9 c
      expect([next(0, 1), next(1, 9), next(9, 10), next(0, 9), next(0, 10)]).toEqual([0, 1, 1, 0, null]);
      expect([next(2, 3), next(3, 6), next(4, 5)]).toEqual([2, 2, 3]);
      // The other part of the If, before the If itself
      expect([next(2, 6), next(7, 8)]).toEqual([3, 3]);
      expect(neighborOf(removeRange(nested(), 2, 6).actions, 3, 4)).toBe(1);
    });
  });

  describe('3. Variables', () => {
    test('3.1 finds them in every kind of slot', () => {
      const all = variablesOf([script(event('score = 1\npage.title.text = "Hi {name}: {score}"\nitems = {}\nitems["a"] = score'))]);
      expect([...all.keys()].sort()).toEqual(['items', 'name', 'score']);
      expect(all.get('score').count).toBe(3);
      expect([all.get('items').table, all.get('name').set]).toEqual([true, false]);
    });

    test('3.2 positions are not variables', () => {
      expect([...variablesOf([script(event('page.title.position = "{0,20},{0.5,3}"'))]).keys()]).toEqual([]);
    });

    test('3.3 numbers replace names everywhere', () => {
      const one = script(event('score = 1\nscore += 2\npage.title.text = "Now {score}!"\nitems = {}\nitems["a"] = score\nbest = items["a"]\nif score > 1:\n  log("{score}x{best}")'));
      const { scripts, names } = numberVariables([one]);
      expect(namedVariables([one]).length).toBe(3);
      expect(namedVariables(scripts)).toEqual([]);
      expect(new Set(names.values()).size).toBe(3);
      const text = JSON.stringify(scripts);
      expect(/score|items|best/.test(text)).toBe(false);
      expect(text).toContain(`Now {${names.get('score')}}!`);
      expect(JSON.stringify(one)).toContain('Now {score}!');
    });

    test('3.4 numbers that are in use stay free, and nothing changes twice', () => {
      const one = script(event('v1 = 5\nname = v1\nv3 = name'));
      const { scripts, names } = numberVariables([one]);
      expect(names.get('name')).toBe('2');
      const again = numberVariables(scripts);
      expect([again.names.size, again.scripts === scripts]).toEqual([0, true]);
    });

    test('3.5 parameters follow, what the game gives keeps its name', () => {
      const add = event('l!sum = a + b\nreturn l!sum', 'def add(a, b):');
      const chat = event('last = messageContent', 'when message:');
      const { scripts } = numberVariables([script(add, chat)]);
      const params = scripts[0].content[0].variable_overrides.map((param) => param.value);
      expect(params.every((name) => /^\d+$/.test(name))).toBe(true);
      expect(JSON.stringify(scripts[0].content[0].actions)).toContain(`{l!${params[0]}}`);
      expect(JSON.stringify(scripts[0].content[1])).toContain('messageContent');
    });

    test('3.6 names that are put together while running are left alone', () => {
      const one = script(event('item1x = 1\nvar("item{i}x") = 2\nother = 3'));
      const { names } = numberVariables([one]);
      expect([names.has('item1x'), names.has('other')]).toEqual([false, true]);
    });

    /** What a script logs, with names and with numbers instead. */
    const compare = (one) => {
      const prints = (scripts) => {
        const logs = [];
        const doc = { favicon: '1', title: 't', background: '#000000', webcontent: JSON.parse(JSON.stringify([...page(), ...scripts])) };
        new CatWebRuntime(doc, null, { onLog: (entry) => logs.push(entry.message) }).start();
        return logs;
      };
      const { scripts, names, kept } = numberVariables([one]);
      return { before: prints([one]), after: prints(scripts), names, kept };
    };

    test('3.7 names that are put together in a text, a value or an element stay too', () => {
      const text = (value, ...more) => compare(script(event(`item1 = "A"\nitem2 = "aa"\ni = 2\nother = 3\n${more.join('\n')}`.trim()), { ...event('a = 1'), actions: [makeAction('0', 'l', [value])] }));
      const inText = text('{item{i}} {other}');
      expect(inText.before).toEqual(['{item2} 3']); // the game reads a text once
      expect(inText.after).toEqual(['{item2} 3']);
      expect([inText.names.has('item1'), inText.names.has('item2'), inText.names.has('i'), inText.names.has('other'), inText.kept]).toEqual([false, false, true, true, true]);
      const inValue = compare(script(event('item1 = "A"\nitem2 = "B"\ni = 2\nshow("{item{i}}")'), event('log(l!text)', 'def show(text):')));
      expect([inValue.before, inValue.after, inValue.kept]).toEqual([['{item2}'], ['{item2}'], true]);
      const get = makeAction('39', 'g', ['Text', '{item{i}}', 'found']);
      const start = event('item1 = "dd"\nitem2 = "aa"\ni = 2');
      const inElement = compare(script({ ...start, actions: [...start.actions, get, makeAction('0', 'l', ['{found}'])] }));
      expect([inElement.before, inElement.after, inElement.kept]).toEqual([[], [], true]); // the game finds no element, that ends the event
    });

    test('3.8 an element in a variable keeps no names, other braces in braces keep all', () => {
      const start = event('target = "aa"\nother = 1');
      const show = (value) => numberVariables([script({ ...start, actions: [...start.actions, makeAction('9', 'h', [value])] })]);
      expect([show('{{target}}').names.size, show('{{target}}').kept]).toEqual([2, false]);
      const any = numberVariables([script({ ...start, actions: [...start.actions, makeAction('0', 'l', ['{{target}}'])] })]);
      expect([any.names.size, any.kept]).toEqual([0, true]);
      expect(numberVariables([script(start)]).kept).toBe(false);
    });

    test('3.9 words that repeat a name get the number as well', () => {
      const start = event('score = 1');
      const words = { ...start, actions: [{ ...start.actions[0], text: ['Set (score)', ...start.actions[0].text.slice(1)] }] };
      expect(numberVariables([script(words)]).scripts[0].content[0].actions[0].text[0]).toBe('Set (1)');
    });

    test('3.10 a new number is neither a variable nor a function', () => {
      const start = { ...makeEvent('0', 'e'), actions: [makeAction('11', 'a', ['1', 'x']), makeAction('11', 'b', ['o!3', 'x']), makeAction('87', 'c', ['4'])] };
      expect(freeNumber([script(start, makeEvent('6', 'f', ['2']))])).toBe('5');
      expect(freeNumber([])).toBe('1');
    });

    test('3.11 only braces around the whole name go away', () => {
      expect(['{score}', ' score ', 'item{2}', '{item{i}}', '{a}{b}', 'broken}', '{{x}}'].map(bareName)).toEqual(['score', 'score', 'item{2}', 'item{i}', '{a}{b}', 'broken', '{x}']);
    });

    test('3.12 the calls of a function follow its name', () => {
      const define = (name) => ({ ...makeEvent('6', name, [name]), actions: [] });
      const call = (name) => ({ ...event('a = 1'), actions: [makeAction('132', 'c', [name]), makeAction('63', 'd', [name])] });
      const called = (contents, one) => (contents.get(one) ?? one.content).flatMap((item) => item.actions).map((action) => action.text[1].value).join(' ');
      const add = define('add');
      const home = script(add, call('add'));
      const other = script(call('add'));
      const both = renameFunction([home, other], add, 'plus');
      expect([both.calls, both.lost, called(both.contents, home), called(both.contents, other)]).toEqual([4, 0, 'plus plus', 'plus plus']);
      expect(home.content[0].text[1].value).toBe('add');
      expect(renameFunction([home, other], add, 'add').contents.size).toBe(0);
      // Another script has a function with this name, so its calls mean that one
      const own = script(define('add'), call('add'));
      const only = renameFunction([home, own], add, 'plus');
      expect([only.calls, called(only.contents, home), only.contents.has(own)]).toEqual([2, 'plus plus', false]);
      // Two of them would be one afterwards
      const taken = script(add, define('plus'), call('add'));
      const none = renameFunction([taken], add, 'plus');
      expect([none.calls, none.lost, called(none.contents, taken)]).toEqual([0, 2, 'add add']);
      // "o!" functions belong to their script
      const secret = define('o!add');
      const hidden = [script(secret, call('o!add')), script(call('o!add'))];
      const kept = renameFunction(hidden, secret, 'o!plus');
      expect([kept.calls, kept.contents.has(hidden[1])]).toEqual([2, false]);
    });

    test('3.13 what a function does with a parameter follows its name', () => {
      const add = event('l!sum = a + b\nlog("{l!a} {a}")\nreturn l!sum', 'def add(a, b):');
      const next = renameParam(add, 0, 'first');
      expect(next.variable_overrides.map((param) => param.value)).toEqual(['first', 'b']);
      expect(JSON.stringify(next.actions)).toContain('{l!first} ');
      expect(JSON.stringify(next.actions).includes('l!a}')).toBe(false);
      // The function has a variable of this name: they would become one
      expect([renameParam(add, 0, 'sum'), renameParam(add, 0, 'b')]).toEqual([null, null]);
      // One that isn't used yet takes the name that the blocks have already
      const late = event('return l!n', 'def twice(value1):');
      const named = renameParam(late, 0, 'n');
      expect([named.variable_overrides[0].value, named.actions === late.actions]).toEqual(['n', true]);
    });

    test('3.14 the calls of a function lose the value of a parameter that goes away', () => {
      const define = (name, ...params) => ({ ...makeEvent('6', name, [name]), variable_overrides: params.map((value) => ({ value })), actions: [] });
      const call = (name, ...values) => ({ ...event('a = 1'), actions: ['132', '63', '134'].map((id) => makeAction(id, id, [name, values])) });
      const handed = (contents, one) => (contents.get(one) ?? one.content).flatMap((item) => item.actions).map((action) => action.text.find((part) => part.t === 'tuple').value.map((part) => part.value).join(' ')).join(' | ');
      const sub = define('sub', 'a', 'b', 'c');
      const home = script(sub, call('sub', '10', '3', '7'), call('other', '1', '2'));
      const other = script(call('sub', '1', '2'), call('sub', '1'));
      const next = removeParam([home, other], sub, 1);
      expect([next.calls, next.lost]).toEqual([6, 0]);
      expect(next.contents.get(home)[0].variable_overrides.map((param) => param.value)).toEqual(['a', 'c']);
      expect([handed(next.contents, home), handed(next.contents, other)]).toEqual(['10 7 | 10 7 | 10 7 | 1 2 | 1 2 | 1 2', '1 | 1 | 1 | 1 | 1 | 1']);
      expect(handed(new Map(), home)).toContain('10 3 7');
      // A script with a function of the same name means its own, and a third one could mean both
      const own = script(define('sub', 'x', 'y'), call('sub', '1', '2'));
      const some = removeParam([home, own, other], sub, 0);
      expect([some.calls, some.lost, some.contents.has(own), some.contents.has(other)]).toEqual([3, 6, false, false]);
      const secret = define('o!sub', 'a');
      const hidden = [script(secret, call('o!sub', '1')), script(call('o!sub', '1'))];
      const kept = removeParam(hidden, secret, 0);
      expect([kept.calls, kept.lost, kept.contents.has(hidden[1])]).toEqual([3, 0, false]);
    });

    test('3.15 no number is given twice, not even in another scope', () => {
      const add = event('o!sum = a + v1\nl!b = l!2\nsum = o!sum\nreturn l!b', 'def add(a, v3):');
      const { names, scripts } = numberVariables([script(add, event('a = 1\nlog("{sum} {a}")'))]);
      const numbers = [...names.values()].map((name) => name.replace(/^[lo]!/, ''));
      expect([...names.keys()].sort()).toEqual(['a', 'l!a', 'l!b', 'o!sum', 'sum']);
      expect(new Set([...numbers, '1', '2', '3']).size).toBe(8);
      // The game doesn't publish a function with a parameter {l!1} next to a variable {1}
      const params = scripts[0].content[0].variable_overrides.map((param) => param.value);
      const globals = [...variablesOf(scripts).keys()].filter((name) => /^\d+$/.test(name));
      expect([params[1], params.some((name) => globals.includes(name))]).toEqual(['3', false]);
    });

    test('3.16 the copy with numbers does the same with variables that are not set yet', () => {
      const early = compare(script(event('if open == 0:\n  log("closed")\nelse:\n  log("opened")\nif open < 1:\n  log("low")\nopen += 1\nlog(open)\nif not exists(o!name):\n  log("no name")\no!name = "a"')));
      expect([early.names.size, early.before]).toEqual([2, early.after]);
      expect(early.before).toEqual(['opened', 'low', '1', 'no name']);
    });
  });

  describe('4. Help while writing', () => {
    const suggest = (text, options = {}) => (complete(text, text.length, { index, ...options })?.items ?? []).map((item) => item.label.replace(/\(.*/, ''));

    test('4.1 suggests what fits the place', () => {
      expect(suggest('when loaded:\n  wa')).toContain('wait');
      expect(suggest('when loaded:\n  page.')).toContain('title');
      expect(suggest('when loaded:\n  page.title.te').length > 0).toBe(true);
      expect(suggest('score = 1\n  log("Hi {sc')).toEqual(['score']);
      expect(suggest('log("hello wor')).toEqual([]);
      expect(suggest('# wai')).toEqual([]);
    });

    test('4.2 knows variables and functions of the other scripts', () => {
      expect(suggest('when loaded:\n  hel', { variables: ['health'] })).toContain('health');
      expect(suggest('when loaded:\n  gre', { functions: new Map([['greet', ['name']]]) })).toContain('greet');
    });

    test('4.3 never breaks, wherever the caret is', () => {
      const text = 'when page.start.pressed:\n  page["my input"].text = "a{b}" + str(1.5) # x\n  def \\ "';
      for (let at = 0; at <= text.length; at++) complete(text, at, { index });
    });

    test('4.4 colors parts of the text in order', () => {
      for (const text of ['when loaded:\n  if a > 1 and "x{b}" == \'\':\n    pass # done\n', 'a = "open\nb = 2', '\t  ünïcode = 1 <b> & "\n\n', '']) {
        let end = 0;
        for (const { from, to, type } of highlight(text)) {
          expect(from >= end && to > from && to <= text.length && Boolean(type)).toBe(true);
          end = to;
        }
      }
      const types = highlight('if a: # "no"').map(({ from, to, type }) => `${type}:${from}-${to}`);
      expect(types).toContain('comment:6-12');
    });

    test('4.5 the list of commands has everything that blocks turn into', () => {
      const entries = guide().flatMap((section) => section.entries);
      const all = entries.map((entry) => entry.code).join('\n');
      expect(entries.length > 200).toBe(true);
      expect(entries.filter((entry) => !entry.insert || !entry.code || !entry.detail)).toEqual([]);
      const missing = [];
      for (const spec of ACTIONS.filter((one) => !one.legacy)) {
        const block = makeAction(spec.id, 'x');
        const line = printEvent({ id: '0', text: ['When website loaded...'], actions: opens(block) ? [block, makeAction('25', 'y')] : [block] }, { index });
        for (const [, name] of line.matchAll(/(?:^|[\s.=(])([a-z_]+)\(/g)) if (!all.includes(`${name}(`) && name !== 'block') missing.push(`${spec.id} ${name}`);
      }
      expect([...new Set(missing)]).toEqual([]);
    });
  });

  describe('5. Templates as code', () => {
    test('5.1 every script of a template can be read and written as code', () => {
      for (const { id } of SITES) {
        const doc = makeSite(id);
        const at = new DocumentIndex(doc);
        for (const node of at.scripts) {
          const { text } = scriptToCode(node, { index: at, functions: functionTable(at.scripts), cache: new SourceCache() });
          const { events, errors } = compileCode(text, { index: at });
          expect(errors.map((problem) => problem.message)).toEqual([]);
          expect(events.length).toBe(node.content.length);
          expect(text.split('\n').filter((line) => /^\s*(block|event)\(/.test(line))).toEqual([]);
        }
      }
    });

    test('5.2 the old "Add" and the new "Increase" read the same', () => {
      const old = { id: '12', globalid: 'x', text: ['Add', { value: '1', t: 'any' }, 'to', { value: 'n', t: 'string', l: 'variable' }] };
      const code = printEvent({ id: '0', text: ['When website loaded...'], actions: [old, makeAction('12', 'y', ['n', '1'])] }, { index });
      expect(code.match(/n \+= 1/g)?.length).toBe(2);
    });
  });
});
