/**
 * How runs share the page: who runs when, tables that several variables hold, input events,
 * and what is left behind when objects are deleted.
 */

import { describe, test, expect, getDocument } from './harness.js';
import { ANY, OBJ, P, V, act, defineFunction, end, event, getProperty, onLoad, open, pause, script, setProperty, setVar } from './blocks.js';
import { renderCatWebTree } from '../src/elements.js';
import { TEXT_EM, cssFont, fitTextSize, richTextPieces } from '../src/text.js';
import { copyTable, currentTable, describeValue, robloxKeyName, setEntry, tableEntries } from '../src/script_values.js';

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
    expect(messages(logs)).toEqual(['built', 'second event', 'caller 20000', 'waited']);
  });

  test('whoever calls a function queues up again behind everything else that is ready', async () => {
    const { finished, logs } = open([
      script('s1',
        defineFunction('f', [], log('in f')),
        defineFunction('h', [], log('in h'), run('f'), log('h end')),
        onLoad(log('A1'), run('f'), log('A2'), run('f'), log('A3')),
        onLoad(log('B')),
        onLoad(log('C1'), runInBackground('h'), log('C2'))),
      script('s2', onLoad(log('D')))
    ]);
    await finished;
    // As logged by the game
    expect(messages(logs)).toEqual(['A1', 'in f', 'B', 'C1', 'in h', 'in f', 'D', 'A2', 'in f', 'h end', 'C2', 'A3']);
  });

  test('a very long calculation only keeps the others waiting for a moment', async () => {
    const { rt } = open([script('s1',
      onLoad(...repeat(100000000, add('n'))),
      onLoad(setVar('other', 'yes'))
    )]);
    expect(rt.getVariable('other')).toBe(0);
    for (let i = 0; i < 60 && rt.getVariable('other') === 0; i++) await pause(50);
    rt.stop();
    expect(rt.getVariable('other')).toBe('yes');
  });

  test('a script that deleted itself still finishes its calculation', async () => {
    const { rt } = open([script('s1', onLoad(remove('s1'), ...manyInserts, length, setVar('done', '{length}')))]);
    await pause(300);
    rt.stop();
    expect(rt.getVariable('done')).toBe(20000);
  });

  test('stopping the page in the middle of a calculation ends every event', async () => {
    const { finished, rt } = open([script('s1', onLoad(...repeat(100000000, add('n')), setVar('done', 'yes')), onLoad(wait('5')))]);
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

  test('a game loop in the background runs once per frame, also with a condition that ends it', async () => {
    const loops = {
      ended: ifLess('{n}', '1000000', runInBackground('loop')),
      'one of two ways': [act(21, 'If', ANY('{n}'), 'is lower than', ANY('5')), runInBackground('loop'), act(112, 'else'), runInBackground('loop'), end()]
    };
    for (const body of Object.values(loops)) {
      const { rt } = open([script('s1', defineFunction('loop', [], add('n'), ...body), onLoad(runInBackground('loop')))]);
      await pause(200);
      rt.stop();
      expect(rt.getVariable('n')).toBeGreaterThan(4);
      expect(rt.getVariable('n')).toBeLessThan(400); // frames are shorter without a screen
    }
  });

  test('two background calls that never end do not lock the page', async () => {
    const { rt, logs } = open([script('s1',
      defineFunction('twice', [], add('n'), ...ifLess('0', '1', runInBackground('twice'), runInBackground('twice'))),
      onLoad(runInBackground('twice')),
      onLoad(wait('0'), setVar('other', 'yes'))
    )]);
    await pause(1500);
    rt.stop();
    expect(rt.getVariable('other')).toBe('yes');
    expect(messages(logs).join()).toContain('keeps starting itself in the background');
  });

  test('background calls read the global variables their caller has set, however deep they are', async () => {
    // Visits a chain of 300 rooms, and leaves a wrong number behind after each call.
    const { finished, rt } = open([script('s1',
      defineFunction('visit', [], setVar('l!room', '{next}'),
        act(56, 'Get entry', ANY('{l!room}'), 'of', P('rooms', 'string', 'table'), '→', V('l!count')), add('l!count'),
        act(55, 'Set entry', ANY('{l!room}'), 'of', P('rooms', 'string', 'table'), 'to', ANY('{l!count}')), add('visits'),
        ...ifLess('{l!room}', '300',
          act(11, 'Set', V('next'), 'to', ANY('{l!room}')), add('next'), runInBackground('visit'),
          setVar('next', '1000'), runInBackground('visit'))),
      onLoad(act(54, 'Create table', P('rooms', 'string', 'table')), setVar('next', '1'), runInBackground('visit'))
    )]);
    await finished;
    await pause(300);
    rt.stop();
    const rooms = Object.fromEntries(tableEntries(rt.getVariable('rooms')));
    expect([1, 2, 150, 299, 300].map((room) => rooms[room])).toEqual([1, 1, 1, 1, 1]);
    expect(rooms[1000]).toBe(299);
    expect(rt.getVariable('visits')).toBe(599);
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
    await pause(800);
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
    expect(describeValue(rt.getVariable('player'))).toBe('{"items":["sword","shield"]}');
    expect(rt.getVariable('text')).toBe('has <table>');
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

  test('a table with number keys is a list up to its first gap', () => {
    const { rt } = open([script('s1', onLoad(
      act(54, 'Create table', P('t', 'string', 'table')),
      ...['3', '1', '5'].map((key) => act(55, 'Set entry', P(key, 'string', 'entry'), 'of', P('t', 'string', 'table'), 'to', ANY(`v${key}`))),
      act(110, 'Join', P('t', 'string', 'array'), 'using', P(','), '→', V('first')),
      act(89, 'Insert', ANY('v2'), 'at', P('', 'string', 'number?'), 'of', P('t', 'string', 'array')),
      act(110, 'Join', P('t', 'string', 'array'), 'using', P(','), '→', V('second')),
      act(91, 'Remove entry at', P('1', 'string', 'number?'), 'of', P('t', 'string', 'array')),
      act(110, 'Join', P('t', 'string', 'array'), 'using', P(','), '→', V('third')),
      setVar('fifth', '{t.5}')
    ))]);
    expect(['first', 'second', 'third', 'fifth'].map((name) => rt.getVariable(name))).toEqual(['v1', 'v1,v2,v3', 'v2,v3', 'v5']);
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
    expect(String(rt.getVariable('parent'))).toBe('fo');
    expect(rt.getVariable('name')).toBe('WebRendererObject');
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
    const parents = rt.listVariables().filter((v) => v.name === 'o!parent').map((v) => String(v.value));
    expect(parents).toEqual(['fr', String(rt.getVariable('copy'))]);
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

describe('Objects that share an ID, and scripts that move', () => {
  const button = (id, ...children) => ({ class: 'TextButton', globalid: id, children });
  const onPress = (target) => event(1, ['When', P(target, 'object'), 'pressed'], log('pressed'));

  test('"(parent)" is the element a script was moved to', async () => {
    for (const isCopy of [false, true]) {
      const { rt, logs, find } = open([
        button('b1', script('sp', onPress('(parent)'))),
        button('b2'),
        script('s2',
          event(3, ['When', P('b2', 'object'), 'hovered'], log('hovered')),
          onLoad(...(isCopy ? [duplicate('sp', 'moved')] : []), act(58, 'Parent', OBJ(isCopy ? '{moved}' : 'sp'), 'under', OBJ('b2'))))
      ]);
      await pause(40);
      send(find('b1'), 'click');
      expect(messages(logs)).toEqual(isCopy ? ['pressed'] : []);
      send(find('b2'), 'click');
      expect(messages(logs)).toEqual(isCopy ? ['pressed', 'pressed'] : ['pressed']);
      rt.stop();
    }
  });

  test('deleting one of two objects with the same ID leaves the other one alone', () => {
    const { rt, logs, page } = open([
      { class: 'Frame', globalid: 'fr', children: [button('b1'), script('s1')] },
      button('b1'),
      script('s1', onPress('b1'), onLoad(setVar('o!n', '5'), remove('fr'), setVar('n', '{o!n}'))),
      script('s3', event(1, ['When', P('b1', 'object'), 'pressed'], log('also')))
    ]);
    expect(rt.getVariable('n')).toBe(5);
    send(page.querySelectorAll('[data-globalid="b1"]').at(-1), 'click');
    expect(messages(logs)).toEqual(['pressed', 'also']);
    rt.stop();
  });
});

describe('Input and messages', () => {
  test('a broadcast also reaches the older event "When global message received"', async () => {
    const { rt, logs } = open([script('s1',
      event(4, ['When message received...'], log('global {messageContent}')),
      event(9, ['When message received...'], log('page {l!messageContent}'), log('bare {messageContent}')),
      onLoad(act(32, 'Broadcast', P('hi'), 'across page'))
    )]);
    await pause(40);
    expect(messages(logs)).not.toContain('page hi'); // it is on its way for a moment
    await pause(250);
    rt.stop();
    const heard = messages(logs);
    expect(heard).toContain('global hi');
    expect(heard).toContain('page hi');
    // Without l! there is nothing in the game, and no error
    expect(heard).toContain('bare ');
    expect(heard.some((text) => text.includes('Write {l!messageContent}'))).toBe(true);
  });

  test('a broadcast carries a table, and its packing counts for the 979 bytes', async () => {
    const fill = (name, count) => [act(54, 'Create table', P(name, 'string', 'table')),
      ...repeat(count, act(89, 'Insert', ANY('abcd'), 'at', P('', 'string', 'number?'), 'of', P(name, 'string', 'array')))];
    const send = (text) => act(32, 'Broadcast', P(text), 'across page');
    const { rt, logs } = open([script('s1',
      event(9, ['When message received...'], log('first {l!messageContent.1}')),
      onLoad(...fill('small', 100), send('{small}'), ...fill('big', 200), send('{big}'), send('x'.repeat(979)), send('y'.repeat(980)))
    )]);
    await pause(300);
    rt.stop();
    const heard = messages(logs);
    expect(heard).toContain('first abcd');
    // 200 entries of 4 letters are 800 bytes, 1401 with the brackets, quotes and commas
    expect(heard.filter((text) => text.includes('A broadcast can have 979')).map((text) => /\d+/.exec(text)[0])).toEqual(['1401', '980']);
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

  test('a touch only presses what the finger was on', () => {
    const { page, find, logs, rt } = open([
      { class: 'TextButton', globalid: 'bt' },
      { class: 'TextButton', globalid: 'below' },
      script('s1', press(11, 'down'), press(1, 'pressed'), event(1, ['When', P('below', 'object'), 'pressed'], log('below')))
    ]);
    const [button, below] = [find('bt'), find('below')];
    let isPrevented = false;
    const touch = { pointerType: 'touch', button: 0, target: button, composedPath: () => [button, page] };
    const echo = { button: 0, target: below, preventDefault() { isPrevented = true; } };
    send(page, 'pointerdown', touch);
    send(button, 'pointerdown', touch); // hides the button
    send(page, 'mousedown', echo);
    send(below, 'click', echo);
    expect(messages(logs)).toEqual(['down']);
    expect(isPrevented).toBe(true); // or a text box under the finger would get the focus

    send(page, 'pointerdown', touch);
    send(button, 'click');
    expect(messages(logs)).toEqual(['down', 'pressed']);
    send(page, 'pointerdown', { pointerType: 'mouse', button: 0, target: below });
    send(below, 'click');
    expect(messages(logs)).toEqual(['down', 'pressed', 'below']);
    expect(button.classList.contains('cw-press-target')).toBe(true);
    rt.stop();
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
    expect([0, 1, 2, 3, 4].map((i) => find(`f${i}`).style.zIndex)).toEqual(['450', '2147483647', '0', '0', '-3']);
  });

  test('a size below zero is drawn to the other side, not with the size from before', async () => {
    const { rt, find } = open([{ class: 'Frame', globalid: 'bar', size: '{0,200},{0,30}' }, script('s1', onLoad(setProperty('Size', 'bar', '{0,-10},{0,30}')))]);
    expect(find('bar').style.width).toBe('10px');
    expect(find('bar').style.height).toBe('30px');
    rt.stop();
  });

  test('scaled rich text is measured as it is drawn', () => {
    const font = { family: 'Arial' };
    const fit = (text, width, options) => fitTextSize(text, width, 100, { font: cssFont(font), ...options });
    expect(richTextPieces('a <b>b</b>c<br/><uc>d</uc>', font)).toEqual([
      { text: 'a ', font: 'normal 400 {size} Arial' },
      { text: 'b', font: 'normal 700 {size} Arial' },
      { text: 'c', font: 'normal 400 {size} Arial' },
      { text: '\n', font: 'normal 400 {size} Arial' },
      { text: 'D', font: 'normal 400 {size} Arial' }
    ]);
    for (const width of [40, 90, 200]) {
      expect(fit(richTextPieces('Hello wo<b>rl</b>d<br/>and <i>more</i>', font), width)).toBe(fit('Hello world\nand more', width));
    }
    // Text that is a little wider than its box, because the box was made for it and rounded
    const width = fit('Start', 1000) * TEXT_EM * 5 * 0.55;
    expect(fit('Start', width - 0.4)).toBeLessThan(fit('Start', width));
    expect(fit('Start', width - 0.4, { slack: 0.5 })).toBe(fit('Start', width));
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
