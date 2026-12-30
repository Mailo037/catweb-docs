/**
 * Test Suite: editing blocks
 * The list of blocks and how they are changed, variables and their numbers, and what helps
 * while writing code.
 */

import { describe, expect, test } from './harness.js';
import { DocumentIndex } from '../src/model/document.js';
import { makeSite, SITES } from '../src/model/templates.js';
import {
  ACTION_BY_ID, ACTIONS, CATEGORIES, categoryOf, EVENTS, fromTree, isCondition, isElse, isEnd, isLoop, labelOf, makeAction, makeEvent, opens, toTree
} from '../src/scripting/blocks.js';
import {
  closed, copyBlocks, familyOf, insertAt, makeBlocks, placedTree, rangeOf, readBlocks, removeRange, takesElse, toggleElse, turnBlock, unwrapBlock, wrapRange
} from '../src/scripting/block_edit.js';
import { compileCode } from '../src/scripting/code_compiler.js';
import { complete } from '../src/scripting/code_complete.js';
import { guide } from '../src/scripting/code_guide.js';
import { highlight } from '../src/scripting/code_highlight.js';
import { printEvent, valuesOf } from '../src/scripting/code_printer.js';
import { scriptToCode, functionTable, SourceCache } from '../src/scripting/code_sync.js';
import { namedVariables, numberVariables, variablesOf } from '../src/scripting/variables.js';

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
