/**
 * How runs share the page: who runs when, tables that several variables hold, input events,
 * and what is left behind when objects are deleted.
 */

import { describe, test, expect, getDocument } from './harness.js';
import { ANY, OBJ, P, V, act, defineFunction, end, event, getProperty, onLoad, open, pause, script, setProperty, setVar } from './blocks.js';
import { renderCatWebTree } from '../src/elements.js';
import { copyTable, currentTable, robloxKeyName, setEntry, tableEntries } from '../src/script_values.js';

const wait = (seconds) => act(3, 'Wait', P(seconds, 'number'), 'seconds');
const log = (text) => act(0, 'Log', ANY(text));
const add = (name, by = '1') => act(12, 'Increase', V(name), 'by', ANY(by));
const repeat = (times, ...body) => [act(22, 'Repeat', P(String(times), 'number'), 'times'), ...body, end()];
const ifLess = (a, b, ...body) => [act(21, 'If', ANY(a), 'is lower than', ANY(b)), ...body, end()];
const FUNCTION = (name) => P(name, 'string', 'function');
const TUPLE = (...values) => ({ t: 'tuple', value: values.map(ANY) });
const run = (name, ...args) => act(132, 'Run function', FUNCTION(name), TUPLE(...args), '→', P('', 'string', 'variable?'));
const runInBackground = (name, ...args) => act(133, 'Run function in background', FUNCTION(name), TUPLE(...args));
const duplicate = (id, into) => act(49, 'Duplicate', OBJ(id), '→', V(into));
const remove = (id) => act(50, 'Delete', OBJ(id));
const messages = (logs) => logs.map((entry) => entry.message);

/** Calls the listeners of an element, with an event as a browser would send it. */
function send(el, type, props = {}) {
  const e = { type, target: el, preventDefault() {}, ...props };
  for (const listener of [...(el.listeners[type] || [])]) listener.call(el, e);
}

describe('Scheduling: only a Wait interrupts a script', () => {
  const manyInserts = [
    act(54, 'Create table', P('rows', 'string', 'table')),
    ...repeat(20000, act(89, 'Insert', ANY('x'), 'at', P('', 'string', 'number?'), 'of', P('rows', 'string', 'array')))
  ];
  const length = act(59, 'Get length of', P('rows', 'string', 'array'), '→', V('length'));

  test('an event sees all the work of the one before it, however long that took', async () => {
    const { finished, rt } = open([script('s1', onLoad(...manyInserts), onLoad(length))]);
    await finished;
    expect(rt.getVariable('length')).toBe(20000);
  });

  test('a caller goes on after its background function, up to that function\'s Wait', async () => {
    const { finished, logs } = open([script('s1',
      defineFunction('build', [], ...manyInserts, log('built'), wait('0'), log('waited')),
      onLoad(runInBackground('build'), length, log('caller {length}')),
      onLoad(log('second event'))
    )]);
    await finished;
    await pause(60);
    expect(messages(logs)).toEqual(['built', 'caller 20000', 'second event', 'waited']);
  });

  test('stopping the page in the middle of a calculation ends every event', async () => {
    const { finished, rt } = open([script('s1', onLoad(...manyInserts, setVar('done', 'yes')), onLoad(wait('5')))]);
    rt.stop();
    await finished;
    await pause(30);
    expect(rt.getVariable('done')).toBe(0);
  });

  test('a tween is over after a Wait of the same length', async () => {
    const { finished, rt } = open([
      { class: 'Frame', globalid: 'fr' },
      script('s1', onLoad(...repeat(8,
        act(88, 'Tween', P('Rotation', 'string', 'property'), 'of', OBJ('fr'), 'to', ANY('90'), 'for', P('0.03', 'number', 'time'), P('Linear', 'string', 'style'), P('Out', 'string', 'direction')),
        wait('0.03'), setProperty('Rotation', 'fr', '0'), wait('0.03'),
        getProperty('Rotation', 'fr', 'rotation'), add('sum', '{rotation}')
      )))
    ]);
    await finished;
    expect(rt.getVariable('sum')).toBe(0);
  });
});

describe('Scheduling: functions that call themselves', () => {
  test('there is no limit for functions with a Wait, and a high one without', async () => {
    const { finished, rt, logs } = open([script('s1',
      defineFunction('down', ['n'], add('calls'), ...ifLess('0', '{l!n}', act(11, 'Set', V('l!m'), 'to', ANY('{l!n}')), act(13, 'Decrease', V('l!m'), 'by', ANY('1')), run('down', '{l!m}'))),
      defineFunction('forever', [], run('forever')),
      onLoad(run('down', '3000')),
      onLoad(run('forever'), setVar('after', 'yes'))
    )]);
    await finished;
    expect(rt.getVariable('calls')).toBe(3001);
    expect(rt.getVariable('after')).toBe(0);
    expect(messages(logs).join()).toContain('calls itself too often without a Wait');
  });

  test('background calls that depend on a condition start at once and all count', async () => {
    const visit = (next) => [setVar('70', next), runInBackground('visit')];
    const double = [act(11, 'Set', V('l!a'), 'to', ANY('{l!n}')), act(14, 'Multiply', V('l!a'), 'by', ANY('2')), act(11, 'Set', V('l!b'), 'to', ANY('{l!a}')), add('l!b')];
    for (const pauseFirst of [[], [wait('0')]]) {
      const { finished, logs, rt } = open([script('s1',
        defineFunction('visit', [], setVar('l!n', '{70}'), log('{l!n}'), ...pauseFirst, ...ifLess('{l!n}', '4', ...double, ...visit('{l!a}'), ...visit('{l!b}'))),
        onLoad(setVar('70', '1'), runInBackground('visit'))
      )]);
      await finished;
      await pause(80);
      rt.stop();
      expect(messages(logs).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    }
  });

  test('a loop in the background ends with the script it belongs to', async () => {
    const { rt } = open([
      { class: 'Frame', globalid: 'fr', children: [script('s1', defineFunction('loop', [], add('rounds'), runInBackground('loop')), onLoad(runInBackground('loop')))] },
      script('s2', onLoad(wait('0.05'), remove('fr'), setVar('atDelete', '{rounds}')))
    ]);
    await pause(150);
    rt.stop();
    expect(rt.getVariable('rounds')).toBeGreaterThan(0);
    expect(rt.getVariable('rounds')).toBe(rt.getVariable('atDelete'));
  });

  test('"changed" events that set two values stay limited after a break for the browser', async () => {
    const { rt } = open([
      { class: 'TextLabel', globalid: 'tl', text: '' },
      script('s1',
        event(10, ['When', OBJ('tl'), 'changed'], add('n'), setProperty('Text', 'tl', '{n}'), ...repeat(300, add('work')), add('n'), setProperty('Rotation', 'tl', '{n}')),
        onLoad(setProperty('Text', 'tl', 'go')))
    ]);
    await pause(300);
    rt.stop();
    expect(rt.getVariable('n')).toBe(510);
  });
});

describe('Tables keep their identity', () => {
  test('a table that turns into an array while two variables hold it', async () => {
    const { rt } = open([script('s1', onLoad(
      act(54, 'Create table', P('player', 'string', 'table')),
      act(54, 'Create table', P('inventory', 'string', 'table')),
      act(55, 'Set entry', P('items', 'string', 'entry'), 'of', P('player', 'string', 'table'), 'to', ANY('{inventory}')),
      act(89, 'Insert', ANY('sword'), 'at', P('', 'string', 'number?'), 'of', P('inventory', 'string', 'array')),
      act(56, 'Get entry', P('items', 'string', 'entry'), 'of', P('player', 'string', 'table'), '→', V('items')),
      act(89, 'Insert', ANY('shield'), 'at', P('', 'string', 'number?'), 'of', P('items', 'string', 'array')),
      setVar('text', 'has {player}'), setVar('second', '{player.items.2}')
    ))]);
    expect(rt.getVariable('inventory')).toEqual(['sword', 'shield']);
    expect(rt.getVariable('text')).toBe('has {"items":["sword","shield"]}');
    expect(rt.getVariable('second')).toBe('shield');
  });

  test('a huge number as key turns an array into a table with number keys', () => {
    const array = setEntry({}, '1', 'a');
    expect(array).toEqual(['a']);
    const table = setEntry(array, '156000000', 'b');
    expect(tableEntries(table)).toEqual([['1', 'a'], ['156000000', 'b']]);
    expect(currentTable(array)).toBe(table);
    expect(setEntry([], 'name', 'x')).toEqual({ name: 'x' });
  });

  test('cookies are a copy, also of tables inside tables', async () => {
    const inner = { coins: 10 };
    const outer = { inner };
    outer.self = outer;
    const copy = copyTable(outer);
    inner.coins = 999;
    expect(copy.inner.coins).toBe(10);
    expect(copy.self).toBe(copy);

    const { rt } = open([script('s1', onLoad(
      act(54, 'Create table', P('save', 'string', 'table')),
      act(55, 'Set entry', P('coins', 'string', 'entry'), 'of', P('save', 'string', 'table'), 'to', ANY('10')),
      act(34, 'Set cookie', P('save'), 'to', ANY('{save}')),
      act(55, 'Set entry', P('coins', 'string', 'entry'), 'of', P('save', 'string', 'table'), 'to', ANY('999')),
      act(36, 'Get cookie', P('save'), '→', V('loaded'))
    ))]);
    expect(rt.getVariable('loaded')).toEqual({ coins: 10 });
  });
});

describe('Scripts are objects too', () => {
  test('Get parent, Parent and Delete work on scripts', async () => {
    const { rt, logs } = open([
      { class: 'Folder', globalid: 'fo', children: [script('s1',
        onLoad(act(97, 'Get parent of', OBJ('s1'), '→', V('parent')), getProperty('Name', '{parent}', 'name')),
        onLoad(act(23, 'Repeat forever'), add('rounds'), ...ifLess('3', '{rounds}', remove('s1')), wait('0'), end())
      )] },
      script('s2')
    ]);
    await pause(100);
    expect(rt.getVariable('parent')).toBe('fo');
    expect(rt.getVariable('name')).toBe('Folder');
    expect(rt.getVariable('rounds')).toBe(4);
    expect(logs.length).toBe(0);
    rt.stop();
  });

  test('a duplicate never gets the ID of a script, and its script knows its own ID', async () => {
    const { rt } = open([
      { class: 'Frame', globalid: 'fr', children: [script('s2', onLoad(act(97, 'Get parent of', OBJ('s2'), '→', V('o!parent')), setVar('o!name', 'copy')))] },
      script('~1', onLoad(setVar('o!name', 'original'), duplicate('fr', 'copy'), wait('0.03'), setVar('mine', '{o!name}')))
    ]);
    await pause(80);
    rt.stop();
    expect(rt.getVariable('mine')).toBe('original');
    const parents = rt.listVariables().filter((v) => v.name === 'o!parent').map((v) => v.value);
    expect(parents).toEqual(['fr', rt.getVariable('copy')]);
  });

  test('deleted duplicates leave nothing behind', async () => {
    const { rt, finished, find } = open([
      { class: 'TextButton', globalid: 'bt', children: [script('s1', onLoad(setVar('o!x', '1')))] },
      script('s2',
        event(1, ['When', P('bt', 'object'), 'pressed...'], log('pressed')),
        onLoad(...repeat(20, duplicate('bt', 'copy'), duplicate('{copy}', 'copy of copy'), remove('{copy}'), wait('0'), remove('{copy of copy}'))))
    ]);
    await finished;
    expect(rt.domListeners.size).toBe(2); // the page and bt
    expect(rt.domListeners.has(find('bt'))).toBe(true);
    expect(rt._clones.size).toBe(0);
    expect([...rt.objectVariables.keys()]).toEqual(['s1']);
    rt.stop();
    expect(rt.domListeners.size).toBe(0);
  });
});

describe('Input and messages', () => {
  test('a broadcast also reaches the older event "When global message received"', async () => {
    const { rt, logs } = open([script('s1',
      event(4, ['When message received...'], log('global {messageContent}')),
      event(9, ['When message received...'], log('page {messageContent}')),
      onLoad(act(32, 'Broadcast', P('hi'), 'across page'))
    )]);
    await pause(40);
    rt.stop();
    const heard = messages(logs);
    expect(heard).toContain('global hi');
    expect(heard).toContain('page hi');
  });

  const press = (id, name) => event(id, ['When', P('bt', 'object'), name], log(name));

  test('a button inside a button keeps the click for itself', () => {
    const { find, logs } = open([{ class: 'TextButton', globalid: 'bt' }, script('s1', press(1, 'pressed'))]);
    const outer = find('bt');
    const inner = {};
    outer.contains = (el) => el === inner;
    send(outer, 'click', { target: { closest: () => inner } });
    expect(messages(logs)).toEqual([]);
    send(outer, 'click', { target: { closest: () => outer } });
    expect(messages(logs)).toEqual(['pressed']);
  });

  test('mouse down and up are about the left button, and work while a finger is down', () => {
    const { find, logs } = open([
      { class: 'TextButton', globalid: 'bt' },
      script('s1', press(11, 'down'), press(12, 'up'), press(13, 'right'))
    ]);
    const el = find('bt');
    for (const type of ['mousedown', 'mouseup', 'contextmenu']) send(el, type, { button: 2 });
    expect(messages(logs)).toEqual(['right']);
    for (const type of ['mousedown', 'mouseup']) send(el, type, { button: 0 });
    expect(messages(logs)).toEqual(['right', 'down', 'up']);

    send(el, 'pointerdown', { button: 0, pointerType: 'mouse' }); // a mousedown follows
    expect(logs.length).toBe(3);
    send(el, 'pointerdown', { button: 0, pointerType: 'touch' });
    expect(messages(logs).slice(3)).toEqual(['down']);
    send(el, 'pointerup', { button: 0, pointerType: 'touch' });
    for (const type of ['mousedown', 'mouseup']) send(el, type, { button: 0 }); // sent by the browser after a touch
    expect(messages(logs).slice(3)).toEqual(['down', 'up']);
  });

  test('a key released after Shift is not stuck, and keeps its name while Shift is down', () => {
    expect(robloxKeyName({ key: '!', code: 'Digit1' })).toBe('One');
    expect(robloxKeyName({ key: '?', code: 'Slash' })).toBe('Slash');

    const page = getDocument().createElement('div');
    page.ownerDocument = getDocument().createElement('html');
    const { rt, logs } = open([script('s1',
      event(2, ['When', P('One', 'string', 'key'), 'pressed...'], log('one')),
      event(16, ['When any key pressed...'], log('{l!key}'))
    )], page);
    const key = (type, e) => send(page.ownerDocument, type, { target: null, ...e });
    key('keydown', { key: '1', code: 'Digit1' });
    key('keydown', { key: 'Shift', code: 'ShiftLeft' });
    expect(rt._isKeyDown('one')).toBe(true);
    key('keyup', { key: '!', code: 'Digit1' });
    expect(rt._isKeyDown('one')).toBe(false);
    expect(rt._isKeyDown('leftshift')).toBe(true);
    key('keydown', { key: '!', code: 'Digit1' });
    expect(messages(logs)).toEqual(['one', 'One', 'LeftShift', 'one', 'One']);
    expect(rt.listensForKey({ key: 'r', code: 'KeyR' })).toBe(true);
    rt.stop();
  });
});

describe('Rendering: values from scripts', () => {
  test('layers are whole numbers in the range of CSS', () => {
    const { find } = open(['450.7', '1e20', 'abc', '-0.4', '-3'].map((z_index, i) => ({ class: 'Frame', globalid: `f${i}`, z_index })));
    expect([0, 1, 2, 3, 4].map((i) => find(`f${i}`).style.zIndex)).toEqual(['450', '2147483647', '1', '0', '-3']);
  });

  test('the next document does not inherit the padding of the page', () => {
    const { page } = open([{ class: 'Frame', globalid: 'fr' }]);
    page.style.padding = '300px';
    renderCatWebTree([{ class: 'Frame', globalid: 'fr' }], page);
    expect(page.style.padding).toBe('');
    expect(page.style.isolation).toBe('isolate');
  });

  test('only colours can be the colour of a scrollbar', () => {
    const { find } = open([{ class: 'ScrollingFrame', globalid: 'sf', scrollbar_color: 'red;}*{x' }]);
    expect(find('sf').style.getPropertyValue('--cw-scrollbar-color')).toMatch(/^(#000000|rgba?\(0, 0, 0)/);
  });
});
