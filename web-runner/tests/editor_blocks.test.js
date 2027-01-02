/**
 * Test Suite: the block editor and the console
 * What happens to a script when blocks are dragged, changed and run, in a real browser.
 */

import { describe, expect } from './harness.js';
import { page, useEditor, works, inApp, load, middle, script, undo, block, slot, menu, menuLabels, set, log, loaded, pressed, scriptPage } from './editor_page.js';

const act = (globalid, id, ...text) => ({ id: String(id), globalid, text });
const text = (value, more) => ({ value, t: 'string', ...more });
const end = (globalid) => act(globalid, 25, 'end');
const equal = (globalid, value) => act(globalid, 18, 'If', text(value, { l: 'any' }), 'is equal to', text('1', { l: 'any' }));
const define = (globalid, name, actions, params = [], more = {}) => ({
  id: '6', globalid, text: ['Define function', text(name, { l: 'function' })], variable_overrides: params.map((value) => ({ value })), actions, x: '460', y: '40', width: '350', ...more
});
const call = (globalid, name, ...values) => act(globalid, 132, 'Run function', text(name, { l: 'function' }), { t: 'tuple', value: values.map((value) => text(value, { l: 'any' })) }, '→', text('', { l: 'variable?' }));
const open = async (content, extra = []) => {
  await inApp((app) => { app.dock.close(); });
  await load([...scriptPage(content), ...extra], 'blocks');
};
/** Where to take a block to move it: its corner goes to where it is dropped. */
const grab = (name) => block(name, { x: 0, y: 0 }).then(([x, y]) => [x, y + 8]);
/** "0: 11(a 1) 25" with the values in the blocks, for the open script */
const values = () => inApp((app) => app.store.index.node(app.scriptKey).content.map((event) => `${event.id}: ${event.actions.map((action) => {
  const slots = action.text.filter((part) => part && typeof part === 'object').map((part) => (Array.isArray(part.value) ? `[${part.value.map((one) => one.value).join(',')}]` : part.value ?? ''));
  return action.id + (slots.length ? `(${slots.join(' ')})` : '');
}).join(' ')}`.trim()).join(' | '));
const ids = () => inApp((app) => app.store.index.node(app.scriptKey).content.flatMap((event) => event.actions.map((action) => action.globalid)));
/** Places of the selected blocks: "1-5", or "event" */
const chosen = () => inApp((app) => { const { selected } = app.editors.blocks; return selected && (selected.from === null ? 'event' : `${selected.from}-${selected.to}`); });
const toast = () => page.until(() => document.querySelector('.wr-toast')?.textContent);
const wait = (ms) => page.run((time) => new Promise((done) => setTimeout(done, time)), ms);
/** Closes every message, so that the next one is the one that is read. */
const quiet = () => page.run(() => { for (const el of document.querySelectorAll('.wr-toast')) el.remove(); });

describe('Blocks and the console', () => {
  useEditor();

  describe('1. Moving blocks', () => {
    works('1.1 the keyboard waits while blocks are held', async () => {
      await open([loaded('e1', [log('x1', 'a'), equal('x2', 'a'), log('x3', 'in'), end('x4')]), pressed('e2', 'a3', [log('x5', 'other')])]);
      const [x, y] = await block('Log a');
      await page.drag(await page.where('.wr-palette-item', 'Wait', { x: 0.1 }), [x, y + 24]);
      const before = await values();
      const [tx, ty] = await block('Log other', { x: 0, y: 1 });
      await page.drag(await grab('If'), [tx, ty + 8], { before: () => page.keys('Control+z', 'Delete', 'Control+d') });
      expect([before, await values()]).toEqual(['0: 0(a) 3(1) 18(a 1) 0(in) 25 | 1: 0(other)', '0: 0(a) 3(1) | 1: 0(other) 18(a 1) 0(in) 25']);
      expect(new Set(await ids()).size).toBe(6);
      await undo();
      expect(await values()).toBe(before);
      // Escape still puts them back
      await page.drag(await grab('If'), [tx, ty + 8], { before: () => page.keys('Escape') });
      expect(await values()).toBe(before);
    });

    works('1.2 an If that was left open takes nothing in', async () => {
      const content = () => [loaded('e1', [log('x1', 'a'), equal('x2', 'a'), log('x3', 'in')]), pressed('e2', 'a3', [log('x4', 'b'), log('x5', 'c')])];
      await open(content());
      await page.drag(await grab('If'), await grab('Log b'));
      expect(await values()).toBe('0: 0(a) | 1: 18(a 1) 0(in) 25 0(b) 0(c)');
      await open(content());
      const [x, y] = await block('If', { x: 0, y: 1 });
      await page.drag(await grab('Log b'), [x, y + 10]);
      expect(await values()).toBe('0: 0(a) 18(a 1) 0(in) 25 0(b) | 1: 0(c)');
      await open(content());
      await page.click(await block('If'));
      await page.keys('Alt+ArrowUp');
      expect(await values()).toBe('0: 18(a 1) 0(in) 25 0(a) | 1: 0(b) 0(c)');
      await page.keys('Control+d');
      expect(await script()).toBe('0: 18 0 25 18 0 25 0 | 1: 0 0');
    });

    works('1.3 what is picked on the page goes into its block, wherever that is now', async () => {
      const hide = act('x2', 9, 'Hide', { value: 'a3', t: 'object' });
      const pick = async (meanwhile) => {
        await open([loaded('e1', [log('x1', 'first'), hide, log('x3', 'second')])]);
        await page.click(await slot('Hide', 'object'));
        await menu('Pick it on the page');
        await inApp((app, from) => {
          const { blocks } = app.editors;
          blocks.remove({ event: blocks.selected.event, from, to: from + 1 });
        }, meanwhile);
        await page.click(await middle('title'));
        return values();
      };
      expect(await pick(0)).toBe('0: 9(a2) 0(second)');
      expect(await pick(1)).toBe('0: 0(first) 0(second)');
    });

    works('1.4 a folded event takes blocks at its end', async () => {
      await open([loaded('e1', [log('x1', 'a')]), pressed('e2', 'a3', [log('x2', 'b'), equal('x3', 'b')])]);
      await page.click(await page.where('.wr-hat', 'When go', { x: 0.7 }), null, { button: 'right' });
      await menu('Fold');
      expect(await page.run(() => document.querySelectorAll('.wr-blocks .wr-block').length)).toBe(1);
      const [x, y] = await page.where('.wr-hat', 'When go', { x: 0, y: 1 });
      await page.drag(await grab('Log a'), [x + 8, y]);
      expect(await values()).toBe('0: | 1: 0(b) 18(b 1) 25 0(a)');
      expect(await page.run(() => document.querySelector('.wr-hat.is-selected').textContent)).toContain('3 blocks');
      await page.drag(await page.where('.wr-palette-item', 'Wait', { x: 0.1 }), [x + 40, y - 10]);
      expect(await values()).toBe('0: | 1: 0(b) 18(b 1) 25 0(a) 3(1)');
      // Pasted or brought back with Undo, they are in there, too. Nothing that can't be seen is selected or moved
      const selected = () => page.run(() => [...document.querySelectorAll('.wr-blocks .is-selected')].map((el) => el.className.split(' ')[0]).join());
      await inApp((app, copied) => app.editors.blocks.paste(JSON.stringify([copied])), log('x9', 'c'));
      expect(await selected()).toBe('wr-hat');
      const now = await values();
      for (const keys of ['Alt+ArrowDown', 'Alt+ArrowUp', 'Control+z', 'Control+y', 'Alt+ArrowUp']) {
        await page.keys(keys);
        expect(await selected()).toBe('wr-hat');
      }
      expect(await values()).toBe(now);
      expect(now).toContain('0(c)');
    });

    works('1.5 else belongs to the selected If', async () => {
      await open([loaded('e1', [equal('x1', 'out'), equal('x2', 'in'), log('x3', 'in'), end('x4'), log('x5', 'after'), end('x6')])]);
      await page.click(await block('If in'));
      await page.click('.wr-palette-item', 'else');
      expect(await script()).toBe('0: 18 18 0 112 25 0 25');
      await page.click(await block('If in'));
      await page.click('.wr-palette-item', 'else');
      expect(await script()).toBe('0: 18 18 0 112 25 0 25');
      expect(await toast()).toContain('has an else already');
      await page.click(await block('Log after'));
      await page.click('.wr-palette-item', 'else');
      expect(await script()).toBe('0: 18 18 0 112 25 0 112 25');
      await quiet();
    });

    works('1.6 the limits of the game hold for every way to add something', async () => {
      const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
      await open([loaded('e1', many(359, (i) => log(`x${i}`, 'a')))]);
      const size = () => inApp((app) => app.store.index.node(app.scriptKey).content.map((event) => event.actions.length).join(' '));
      const from = async (...path) => {
        await quiet();
        await page.click(await block('Log'), null, { button: 'right' });
        for (const label of path.slice(0, -1)) await page.mouse('mouseMoved', await page.where('.wr-menu .wr-menu-item', label));
        await page.click('.wr-menu:last-of-type .wr-menu-item', path.at(-1));
      };
      await from('Put into', 'If');
      expect([await size(), await toast()]).toEqual(['359', 'CatWeb allows 360 blocks in one event. Move some into a function.']);
      await from('Add a comment above');
      await page.keys('Escape');
      expect(await size()).toBe('360');
      await from('Add a comment above');
      expect([await size(), await toast()]).toEqual(['360', 'CatWeb allows 360 blocks in one event. Move some into a function.']);
      expect(await page.run(() => document.querySelector('.wr-slot-input'))).toBe(null);
      // It can still get smaller
      await page.keys('Delete');
      expect(await size()).toBe('359');

      const events = many(89, (i) => loaded(`v${i}`, [], { x: String(40 + 400 * i) }));
      await open(events);
      const count = () => inApp((app) => app.store.index.node(app.scriptKey).content.length);
      const paste = (n) => inApp((app, list) => app.editors.blocks.paste(JSON.stringify(list)), events.slice(0, n));
      await quiet();
      expect(await paste(3)).toBe(true);
      expect([await count(), await toast()]).toEqual([89, 'CatWeb allows 90 events in one script. Add another script.']);
      await paste(1);
      expect(await count()).toBe(90);
      await quiet();
      await inApp((app) => app.addEventFor(app.store.index.byAlias.get('go')[0], '1'));
      expect([await count(), await toast()]).toEqual([90, 'CatWeb allows 90 events in one script. Add another script.']);
      await quiet();
    });

    works('1.7 makes a script for the first block on an empty canvas', async () => {
      await load(scriptPage().slice(0, 2), 'blocks');
      const [x, y] = await page.where('.wr-blocks', null, { x: 0.4, y: 0.7 });
      await page.drag(await page.where('.wr-palette-item', 'Wait', { x: 0.1 }), [x, y]);
      expect(await script()).toBe('0: 3');
      await undo();
      await undo();
      expect(await inApp((app) => app.store.index.scripts.length)).toBe(0);
    });

    works('1.8 the selection stays on the same blocks, whatever changes the script', async () => {
      const nested = () => [loaded('e1', [equal('x1', 'out'), equal('x2', 'in'), log('x3', 'a'), end('x4'), log('x5', 'b'), end('x6')])];
      // An If that gets an else is still selected as a whole
      for (const add of [() => page.click('.wr-palette-item', 'else'), async () => { await page.click(await block('If in'), null, { button: 'right' }); await menu('Add else'); }]) {
        await open(nested());
        await page.click(await block('If in'));
        await add();
        expect([await script(), await chosen()]).toEqual(['0: 18 18 0 112 25 0 25', '1-5']);
        await page.keys('Delete');
        expect(await values()).toBe('0: 18(out 1) 0(b) 25');
      }
      await open([loaded('e1', [equal('x1', 'a'), log('x2', 'b'), act('x3', 112, 'else'), log('x4', 'c'), end('x5'), log('x6', 'd')])]);
      await page.click(await block('If'), null, { button: 'right' });
      await menu('Remove else');
      expect(await chosen()).toBe('0-3');

      // Undo brings back other places, but no other selection
      const flat = () => [loaded('e1', [log('x1', 'a'), log('x2', 'b'), equal('x3', 'c'), log('x4', 'in'), end('x5'), log('x6', 'z')]), pressed('e2', 'a3', [log('x7', 'other')])];
      await open(flat());
      await page.click(await block('Log b'));
      await page.keys('Control+d', 'Control+z', 'Delete');
      expect([await values(), await chosen()]).toEqual(['0: 0(a) 0(b) 18(c 1) 0(in) 25 0(z) | 1: 0(other)', null]);
      await page.click(await block('Log b'));
      await page.keys('Alt+ArrowUp', 'Control+z');
      expect(await chosen()).toBe('1-2');
      await page.click(await block('If'));
      await page.keys('Alt+ArrowDown', 'Control+z');
      expect(await chosen()).toBe('2-5');
      const [x, y] = await block('Log other', { x: 0, y: 1 });
      await page.keyDown('Shift');
      await page.drag(await grab('Log b'), [x, y + 8]);
      await page.keyUp('Shift');
      expect([await values(), await chosen()]).toEqual(['0: 0(a) | 1: 0(other) 0(b) 18(c 1) 0(in) 25 0(z)', '1-6']);
      await undo();
      await page.keys('Delete');
      expect(await values()).toBe('0: 0(a) | 1: 0(other)');

      // The code, too
      await undo();
      await page.click(await block('If'));
      await page.click('.wr-switch [data-mode="code"]');
      await page.click('.wr-code');
      await page.keys('Control+Home', 'End');
      await page.type('\nlog("new")');
      await page.click('.wr-switch [data-mode="blocks"]');
      await page.frames();
      expect([(await values()).split(' |')[0], await chosen()]).toEqual(['0: 0(new) 0(a) 0(b) 18(c 1) 0(in) 25 0(z)', '3-6']);
      await quiet();
    });

    works('1.9 what comes out of a block is selected', async () => {
      await open([loaded('e1', [log('x1', 'a'), equal('x2', 'b'), log('x3', 'c'), act('x4', 112, 'else'), log('x5', 'd'), end('x6'), log('x7', 'e'), log('x8', 'f')])]);
      await page.click(await block('If'), null, { button: 'right' });
      await menu('Take out what is inside');
      expect([await values(), await chosen()]).toEqual(['0: 0(a) 0(c) 0(d) 0(e) 0(f)', '1-3']);
      await page.keys('Delete');
      expect(await values()).toBe('0: 0(a) 0(e) 0(f)');
    });

    works('1.10 Delete goes on with the next block and never takes the block around it', async () => {
      const content = () => [loaded('e1', [log('x1', 'a'), equal('x2', 'b'), log('x3', 'x'), log('x4', 'y'), act('x5', 112, 'else'), log('x6', 'z'), end('x7'), log('x8', 'w')])];
      await open(content());
      await page.click(await block('Log x'));
      const steps = [];
      for (let i = 0; i < 4; i++) {
        await page.keys('Delete');
        steps.push(await values());
      }
      expect(steps).toEqual(['0: 0(a) 18(b 1) 0(y) 112 0(z) 25 0(w)', '0: 0(a) 18(b 1) 112 0(z) 25 0(w)', '0: 0(a) 18(b 1) 112 25 0(w)', '0: 0(a) 0(w)']);
      // The If around them is selected in the end, and the next one still goes into its else
      for (let i = 0; i < 2; i++) await undo();
      await page.click(await block('Log z'));
      await page.keys('Delete');
      expect(await chosen()).toBe('1-4');
      await page.click('.wr-palette-item', 'Wait');
      expect(await values()).toBe('0: 0(a) 18(b 1) 112 3(1) 25 0(w)');
      // An empty If that is selected gets it inside
      await undo();
      await page.click(await block('If'));
      await page.click('.wr-palette-item', 'Wait');
      expect(await values()).toBe('0: 0(a) 18(b 1) 3(1) 112 25 0(w)');

      // A key that is held stops at a block with others in it, and at the event
      await quiet();
      await open(content());
      await page.click(await block('Log w'));
      await page.keyDown('Delete');
      for (let i = 0; i < 4; i++) await page.repeat('Delete');
      await page.keyUp('Delete');
      expect(await values()).toBe('0: 0(a) 18(b 1) 0(x) 0(y) 112 0(z) 25');
      expect(await page.run(() => document.querySelector('.wr-toast'))).toBe(null);
      await page.keys('Delete');
      expect([await values(), await toast()]).toEqual(['0: 0(a)', 'Deleted 4 blocksUndo']);
      await page.click('.wr-toast button', 'Undo');
      expect(await values()).toBe('0: 0(a) 18(b 1) 0(x) 0(y) 112 0(z) 25');
      // One press cuts once, or the clipboard would lose what was cut first
      await page.click(await block('Log x'));
      await page.keyDown('Control');
      await page.keyDown('x');
      await page.repeat('x');
      await page.keyUp('x');
      await page.keyUp('Control');
      expect([await values(), await inApp((app) => JSON.parse(app.editors.blocks.clipboard)[0].text[1].value)]).toEqual(['0: 0(a) 18(b 1) 0(y) 112 0(z) 25', 'x']);
      await quiet();
    });

    works('1.11 Shift selects up to the block that was clicked, also out of an If', async () => {
      await open([loaded('e1', [log('x1', 'a'), equal('x2', 'b'), log('x3', 'x'), log('x4', 'y'), end('x5'), log('x6', 'w'), log('x7', 'v')])]);
      const extend = async (from, to) => {
        await page.click(await block(from));
        await page.keyDown('Shift');
        await page.click(await block(to));
        await page.keyUp('Shift');
        return chosen();
      };
      expect(await extend('Log x', 'Log w')).toBe('1-6');
      expect(await extend('Log w', 'Log x')).toBe('1-6');
      expect(await extend('Log y', 'Log a')).toBe('0-5');
      expect(await extend('Log x', 'Log y')).toBe('2-4');
      expect(await extend('Log x', 'Log x')).toBe('2-3');
    });
  });

  describe('2. Values', () => {
    works('2.1 a value that was added by mistake goes away again', async () => {
      await open([loaded('e1', [call('x1', 'sum', '9')])]);
      const before = await inApp((app) => app.store.canUndo);
      await page.click('.wr-blocks .wr-slot-add');
      await page.keys('Escape');
      expect(await values()).toBe('0: 132(sum [9] )');
      expect([before, await inApp((app) => app.store.canUndo)]).toEqual([false, false]);
      await page.click('.wr-blocks .wr-slot-add');
      await page.type('5');
      await page.keys('Enter');
      expect(await values()).toBe('0: 132(sum [9,5] )');
      await page.click(await page.where('.wr-tuple .wr-slot', '9'), null, { button: 'right' });
      await menu('Remove this value');
      expect(await values()).toBe('0: 132(sum [5] )');
      await undo();
      expect(await values()).toBe('0: 132(sum [9,5] )');
      // An empty text is a value too
      await page.click(await page.where('.wr-tuple .wr-slot', '9'));
      await page.keys('Backspace', 'Enter');
      expect(await values()).toBe('0: 132(sum [,5] )');
    });

    works('2.1b the buttons on the card and behind a value do what they show', async () => {
      await open([loaded('e1', [call('x1', 'sum', '9')]), define('e2', 'sum', [], ['a', 'b'])]);
      await page.click('.wr-tuple .wr-slot-less');
      expect(await values()).toContain('0: 132(sum [] )');
      await undo();
      await page.click('.wr-param .wr-slot-less');
      expect(await page.run(() => [...document.querySelectorAll('.wr-param .wr-slot')].map((el) => el.textContent).join())).toBe('b');
      await undo();
      const cards = () => page.run(() => document.querySelectorAll('.wr-blocks .wr-stack').length);
      await page.click('.wr-hat-tool[data-act="duplicate"]');
      expect(await cards()).toBe(3);
      await undo();
      await page.click('.wr-hat-tool[data-act="trash"]');
      expect(await cards()).toBe(1);
    });

    works('2.1d a long block stays one line, and a value that is cut off comes into view when it is written', async () => {
      const long = act('x1', 88, 'Tween', text('Background Color', { l: 'property' }), 'of', { value: 'a3', t: 'object' }, 'to', { value: '#ff0000', t: 'any' }, '-', text('0.15', { l: 'time', t: 'number' }), text('Quad', { l: 'style' }), text('a long text that has no room here', { l: 'any' }));
      await open([loaded('e1', [long, log('x2', 'line one\nline two '.repeat(9))])]);
      const heights = () => page.run(() => [...document.querySelectorAll('.wr-blocks .wr-block')].map((el) => el.offsetHeight));
      const [one, two] = await heights();
      expect([one < 36, one === two]).toEqual([true, true]);
      await inApp((app) => { const { blocks } = app.editors; blocks.slots.open({ event: [...blocks.stacks.keys()][0], index: 0, slot: 5 }); });
      expect(await page.until(() => { const a = document.querySelector('.wr-slot-input')?.getBoundingClientRect(); const b = document.querySelector('.wr-blocks .wr-block').getBoundingClientRect(); return a && a.left >= b.left && a.left < b.right - 20; })).toBe(true);
    });

    works('2.1c an old block has a grey icon', async () => {
      await open([loaded('e1', [set('x1', 'a', '1'), act('x2', 87, 'Run function', text('f', { l: 'function' }))])]);
      expect(await page.run(() => [...document.querySelectorAll('.wr-blocks .wr-block-icon')].map((el) => el.classList.contains('is-old')))).toEqual([false, true]);
    });

    works('2.2 a color can come from a variable', async () => {
      const paint = (value) => [loaded('e1', [set('x0', 'theme', 'x'), act('x1', 31, 'Set', text('Background Color', { l: 'property' }), 'of', { value: 'a3', t: 'object' }, 'to', { value, t: 'any' })])];
      const last = () => inApp((app) => app.store.index.node(app.scriptKey).content[0].actions[1].text.at(-1).value);
      await open(paint('#ff0000'));
      await page.click(await slot('SetBackground', 'color'));
      await page.click('.wr-popover .wr-btn', 'Use a variable');
      expect(await menuLabels()).toEqual(['theme']);
      await page.type('theme.accent');
      await page.keys('Enter', 'Enter');
      expect(await last()).toBe('{theme.accent}');
      await open(paint(''));
      await page.click(await slot('SetBackground', 'color'));
      await page.click('.wr-popover input[aria-label="Color as hex"]');
      await page.keys('Control+a');
      await page.type('{the');
      await page.keys('Enter', 'Enter');
      expect(await last()).toBe('{theme}');
      // Colors are still picked as before, in one step
      await open(paint('#ff0000'));
      await page.click(await slot('SetBackground', 'color'));
      await page.click('.wr-popover input[aria-label="Color as hex"]');
      await page.keys('Control+a');
      await page.type('00ff00');
      await page.keys('Escape');
      expect(await last()).toBe('#00ff00');
      await undo();
      expect(await last()).toBe('#ff0000');
    });

    works('2.3 new functions and variables get a number nothing else has', async () => {
      await open([loaded('e1', [set('x1', '1', '0'), set('x2', '', '0')]), define('e2', '2', [])]);
      await page.click(await page.where('.wr-block .wr-slot.is-variable', '<variable>'));
      expect((await menuLabels())[0]).toBe('New variable 3');
      await page.keys('Enter');
      await page.click('.wr-palette-item', 'Define function');
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content.at(-1).text[1].value)).toBe('4');
    });

    works('2.4 finds every variable in the list', async () => {
      await open([loaded('e1', Array.from({ length: 120 }, (_, i) => set(`x${i}`, `name${i}`, '0')))]);
      const chips = () => page.run(() => [...document.querySelectorAll('.wr-palette-var')].filter((el) => el.offsetParent).length);
      expect(await page.until(() => document.querySelectorAll('.wr-palette-var').length)).toBe(120);
      await page.click('.wr-palette-side input');
      await page.type('name11');
      expect(await chips()).toBe(11);
      await page.drag(await page.where('.wr-palette-var', 'name119'), await slot('Set name0', 'text'));
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content[0].actions[0].text[3].value)).toBe('{name119}');
      await page.click('.wr-palette-side input');
      await page.keys('Escape');
      expect(await chips()).toBe(120);
    });

    works('2.5 words that repeat a value follow it', async () => {
      await open([loaded('e1', [{ ...set('x1', 'score', '10'), text: ['Set (score)', text('score', { l: 'variable' }), 'to (10)', text('10', { l: 'any' })] }])]);
      await page.click(await page.where('.wr-block .wr-slot.is-text', '10'));
      await page.type('25');
      await page.keys('Enter');
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content[0].actions[0].text.map((part) => part.value ?? part))).toEqual(['Set (score)', 'score', 'to (25)', '25']);
    });

    works('2.6 what may stay empty can be emptied, and put together names keep their braces', async () => {
      await open([loaded('e1', [act('x1', 107, 'Set', { value: 'a3', t: 'object' }, 'image to avatar of', { value: '1', t: 'number', l: 'userid' }, text('150x150', { l: 'resolution?' })), set('x2', 'a', '0')])]);
      await page.click('.wr-block .wr-slot.is-resolution');
      await menu('Nothing');
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content[0].actions[0].text.at(-1).value)).toBe('');
      await page.click(await slot('Set a', 'variable'));
      await page.type('item{2}');
      await page.keys('Enter');
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content[0].actions[1].text[1].value)).toBe('item{2}');
    });

    works('2.7 the calls follow the name of a function, and its blocks a parameter', async () => {
      const other = { class: 'script', globalid: 's2', alias: 'second', enabled: 'true', content: [loaded('f1', [call('y1', 'add', '1')])] };
      await open([loaded('e1', [call('x1', 'add', '2')]), define('e2', 'add', [log('x2', '{l!value} of {value}')], ['value'])], [other]);
      const names = () => inApp((app) => app.store.index.scripts.flatMap((node) => node.content.flatMap((event) => [event, ...event.actions])).filter((item) => ['6', '132'].includes(item.id)).map((item) => item.text[1].value).join(' '));
      await quiet();
      await page.click(await page.where('.wr-hat .wr-slot.is-function'));
      await page.keys('Control+a');
      await page.type('plus');
      await page.keys('Enter');
      expect([await names(), await toast()]).toEqual(['plus plus plus', 'Changed 2 calls of the function too']);
      await undo();
      expect(await names()).toBe('add add add');
      await page.click('.wr-hat [data-p="0"]');
      await page.keys('Control+a');
      await page.type('amount');
      await page.keys('Enter');
      expect(await inApp((app) => { const event = app.store.index.node(app.scriptKey).content[1]; return [event.variable_overrides[0].value, event.actions[0].text[1].value]; })).toEqual(['amount', '{l!amount} of {value}']);
      await undo();
      expect(await values()).toBe('0: 132(add [2] ) | 6: 0({l!value} of {value})');
      await quiet();
    });

    works('2.8 a function takes six values, each with a name of its own', async () => {
      await open([define('e2', 'add', [], ['a', 'b', 'c', 'd', 'e'])]);
      const params = () => inApp((app) => app.store.index.node(app.scriptKey).content[0].variable_overrides.map((param) => param.value).join(' '));
      const add = async () => {
        await page.click(await page.where('.wr-hat'), null, { button: 'right' });
        await menu('Add a parameter');
      };
      await add();
      await page.keys('Control+a');
      await page.type('b');
      await page.keys('Enter');
      expect([await params(), await toast()]).toEqual(['a b c d e value6', 'This function has a parameter called b already']);
      await quiet();
      await add();
      expect([await params(), await toast()]).toEqual(['a b c d e value6', 'A function takes 6 values at most. Hand over a table for more.']);
      await quiet();
    });

    works('2.9 opens the page to pick an element on it', async () => {
      await open([loaded('e1', [act('x1', 9, 'Hide', { value: '', t: 'object' })])]);
      await inApp((app) => app.togglePreview(false));
      await page.click(await slot('Hide', 'object'));
      await menu('Pick it on the page');
      await page.until(() => document.querySelector('.wr-stage').offsetParent && document.querySelector('.wr-pick-hint'));
      await wait(300);
      await page.click(await middle('go'));
      expect(await values()).toBe('0: 9(a3)');
    });

    works('2.10 only looking at a text keeps its line breaks, and typing keeps the others', async () => {
      const split = act('x2', 57, 'Split', text('{list}'), text('\r\n', { l: 'separator' }), '→', text('t', { l: 'table' }));
      const all = () => inApp((app) => app.store.index.node(app.scriptKey).content[0].actions.flatMap((action) => action.text).filter((part) => part.value !== undefined).map((part) => part.value));
      const old = ['list', 'one\r\ntwo\r\nthree\rfour', '{list}', '\r\n', 't'];
      await open([loaded('e1', [set('x1', 'list', old[1]), split])]);
      for (const leave of ['Escape', 'Enter', 'Tab']) {
        await page.click('.wr-block .wr-slot', 'one');
        await page.keys(leave, 'Escape');
        expect([await all(), await inApp((app) => app.store.canUndo)]).toEqual([old, false]);
      }
      await page.click('.wr-block .wr-slot', 'one');
      await page.keys('Tab', 'Tab', 'Tab', 'Escape');
      expect([await all(), await inApp((app) => app.store.canUndo)]).toEqual([old, false]);
      await page.click('.wr-block .wr-slot', 'one');
      await inApp((app) => app.editors.blocks.slots.input.setSelectionRange(7, 7));
      await page.type(' and');
      await page.keys('Shift+Enter');
      await page.type('more');
      await page.keys('Enter');
      expect((await all())[1]).toBe('one\r\ntwo and\r\nmore\r\nthree\rfour');
      await undo();
      expect(await all()).toEqual(old);
    });

    works('2.11 a parameter that goes away takes its values out of the calls', async () => {
      const other = { class: 'script', globalid: 's2', alias: 'second', enabled: 'true', content: [loaded('f1', [call('y1', 'sub', '10', '3')])] };
      const back = act('x2', 115, 'Return', text('{l!n}', { l: 'any' }));
      const calls = () => inApp((app) => app.store.index.scripts.flatMap((node) => node.content.flatMap((event) => event.actions)).filter((item) => item.id === '132').map((item) => item.text[2].value.map((part) => part.value).join(',')).join(' '));
      const params = () => inApp((app) => app.store.index.node(app.scriptKey).content[1].variable_overrides.map((param) => param.value).join(','));
      const rename = async (p, name) => {
        await quiet();
        await page.click(`.wr-hat [data-p="${p}"]`);
        await page.keys('Control+a', 'Backspace');
        await page.type(name);
        await page.keys('Enter');
      };
      await open([loaded('e1', [call('x1', 'sub', '10', '3')]), define('e2', 'sub', [back], ['unused', 'n'])], [other]);
      await rename(0, '');
      expect([await params(), await calls(), await toast()]).toEqual(['n', '3 3', 'Changed 2 calls of the function too']);
      await undo();
      expect([await params(), await calls()]).toEqual(['unused,n', '10,3 10,3']);
      expect(await inApp((app) => app.store.canUndo)).toBe(false);

      // Tab goes on with the parameter behind it
      await open([define('e2', 'sub', [back], ['unused', 'n', 'last'])]);
      await page.click('.wr-hat [data-p="0"]');
      await page.keys('Control+a', 'Backspace', 'Tab', 'Control+a');
      await page.type('m');
      await page.keys('Enter');
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content[0].variable_overrides.map((param) => param.value).join(','))).toBe('m,last');

      // A name that the function uses for something else would mix up both
      await open([define('e1', 'none', []), define('e2', 'sq', [set('x1', 'l!x', '1'), back], ['n'], { x: '900' })]);
      await rename(0, 'x');
      expect([await params(), await toast(), await inApp((app) => app.store.canUndo)]).toEqual(['n', 'This function uses l!x already', false]);
      // It is fine when only the new name is used
      await open([define('e1', 'none', []), define('e2', 'sq', [back], ['value1'], { x: '900' })]);
      await rename(0, 'n');
      expect([await params(), await values()]).toEqual(['n', '6: | 6: 115({l!n})']);
      await quiet();
    });

    works('2.12 a value that is being typed stays when the script changes somewhere else', async () => {
      await open([loaded('e1', [set('x1', 'a', '1'), log('x2', 'b')])]);
      await page.click('.wr-block .wr-slot', '1');
      await page.keys('Control+a');
      await page.type('77');
      await inApp((app) => {
        const node = app.store.index.node(app.scriptKey);
        const [event] = node.content;
        const { keyOf, documents: { editNodes, patched } } = window.CatWeb;
        app.store.commit(editNodes(app.store.doc, [keyOf(node)], (one) => patched(one, { content: [patched(event, { actions: event.actions.slice(0, 1) })] })));
      });
      const shown = () => page.run(() => [...document.querySelectorAll('.wr-blocks .wr-block')].map((el) => el.textContent.trim()).join(' | '));
      const drawn = await shown();
      expect([await values(), drawn.includes('77'), drawn.includes('Log')]).toEqual(['0: 11(a 77)', true, false]);
    });

    works('2.13 what is put in after deleting or undoing goes where the blocks were', async () => {
      const insert = async (name) => { await page.click('.wr-palette-item', name); };
      const cutAndPaste = async () => { await page.keys('Control+x'); await inApp((app) => app.editors.blocks.paste(app.editors.blocks.clipboard)); };
      const three = () => open([loaded('e1', [log('x1', 'a'), log('x2', 'b'), log('x3', 'c')]), pressed('e2', 'a3', [log('x4', 'other')])]);
      const branches = () => open([loaded('e1', [equal('x1', 'q'), log('x2', 'yes'), act('x3', 112, 'else'), log('x4', 'no'), end('x5')])]);
      await three();
      await page.click(await block('Log b'));
      await cutAndPaste();
      expect(await values()).toBe('0: 0(a) 0(b) 0(c) | 1: 0(other)');
      await page.keys('Delete');
      await insert('Wait');
      expect(await values()).toBe('0: 0(a) 3(1) 0(c) | 1: 0(other)');

      // Both parts of an If
      for (const [name, wanted] of [['Log yes', '0: 18(q 1) 3(1) 112 0(no) 25'], ['Log no', '0: 18(q 1) 0(yes) 112 3(1) 25']]) {
        await branches();
        const before = await values();
        await page.click(await block(name));
        await cutAndPaste();
        expect(await values()).toBe(before);
        await page.keys('Delete');
        await insert('Wait');
        expect(await values()).toBe(wanted);
      }

      // A press on another block is where it goes on
      await three();
      await page.click(await block('Log a'));
      await page.keys('Delete');
      await page.click(await block('Log c'));
      await insert('Wait');
      expect(await values()).toBe('0: 0(b) 0(c) 3(1) | 1: 0(other)');

      // Undo takes a new block away, and the next one stays in the event
      await three();
      await page.click(await block('Log a'));
      await insert('Wait');
      await page.keys('Control+z');
      expect(await chosen()).toBe(null);
      await insert('Repeat');
      expect(await values()).toBe('0: 0(a) 22(10) 25 0(b) 0(c) | 1: 0(other)');
      await page.keys('Control+z', 'Control+Shift+z');
      expect(await chosen()).toBe('1-3');
      await page.keys('Control+z', 'Control+z');
      expect(await values()).toBe('0: 0(a) 0(b) 0(c) | 1: 0(other)');

      // Undo brings deleted blocks back, and they are selected again
      await page.click(await block('Log b'));
      await page.keys('Delete');
      expect(await chosen()).toBe('1-2');
      await page.keys('Control+z');
      expect([await values(), await chosen()]).toEqual(['0: 0(a) 0(b) 0(c) | 1: 0(other)', '1-2']);
      await page.keys('Delete');
      await page.click(await page.where('.wr-blocks', undefined, { x: 0.5, y: 0.8 }));
      expect(await chosen()).toBe(null);
      await insert('Wait');
      expect(await values()).toBe('0: 0(a) 0(c) | 1: 0(other) 3(1)');
    });

    works('2.14 a click opens the value it was on, also when a parameter goes away with it', async () => {
      const back = act('x2', 115, 'Return', text('{l!c}', { l: 'any' }));
      const start = async () => {
        await open([define('e2', 'sub', [back], ['a', 'b', 'c']), loaded('e1', [call('x1', 'sub', '1', '2', '3')], { x: '900' })]);
        await page.click('.wr-hat [data-p="0"]');
        await page.keys('Control+a', 'Backspace');
      };
      const field = () => page.run(() => document.querySelector('.wr-slot-input')?.value ?? null);
      await start();
      await page.click('.wr-block .wr-slot', '2');
      expect(await field()).toBe('2');
      await page.keys('Control+a');
      await page.type('22');
      await page.keys('Enter');
      expect(await values()).toBe('6: 115({l!c}) | 0: 132(sub [22,3] )');
      await start();
      await page.click('.wr-block .wr-slot', '1');
      expect([await field(), await values()]).toEqual([null, '6: 115({l!c}) | 0: 132(sub [2,3] )']);
      await start();
      await page.click('.wr-hat [data-p="1"]');
      expect(await field()).toBe('b');
      await page.keys('Escape');
      await quiet();

      // Tab passes a parameter that never had a name
      await open([define('e2', 'sub', [back], ['a', '', 'c'])]);
      await page.click('.wr-hat [data-p="0"]');
      await page.keys('Tab', 'Tab');
      expect([await field(), await inApp((app) => app.store.canUndo)]).toEqual(['c', false]);
      await page.keys('Escape');
    });
  });

  describe('3. While the page runs', () => {
    works('3.1 a selected block gets the keys before the page', async () => {
      await open([loaded('e1', [log('x1', 'a'), log('x2', 'b')]), { ...loaded('e2', [log('x3', 'key')]), id: '16', text: ['When any key pressed...'], x: '460' }]);
      await inApp((app) => app.toggleRun(true));
      const count = () => inApp((app) => app.runtime.logs.filter((entry) => entry.message === 'key').length);
      await page.click(await block('Log a'));
      await page.keys('ArrowDown', 'Delete');
      expect(await values()).toBe('0: 0(a) | 16: 0(key)');
      await page.keys('Escape');
      expect(await inApp((app) => app.editors.blocks.selected)).toBe(null);
      const before = await count();
      await page.keys('k');
      expect(await count() - before).toBe(1);
      await inApp((app) => app.toggleRun(false));
    });

    works('3.2 the buttons of the console work while a script prints', async () => {
      await open([loaded('e1', [act('x1', 23, 'Repeat forever'), act('x2', 12, 'Increase', text('n', { l: 'variable' }), 'by', { value: '1', t: 'number' }), log('x3', 'n {n}'), act('x4', 3, 'Wait', { value: '0.02', t: 'number' }, 'seconds'), end('x5')])]);
      await inApp((app) => { app.toggleRun(true); app.dock.open('console'); });
      const long = async (target, name) => {
        await page.press(await page.where(target, name));
        await wait(260);
        await page.release();
        await page.frames();
      };
      await wait(400);
      await long('.wr-log:nth-of-type(2) .wr-log-where');
      expect(await inApp((app) => app.editors.blocks.selected)).toEqual({ event: await inApp((app) => window.CatWeb.keyOf(app.store.index.node(app.scriptKey).content[0])), from: 2, to: 3 });
      // Text that is marked and buttons with the focus stay
      const kept = await page.run(async () => {
        const row = document.querySelectorAll('.wr-log')[1];
        getSelection().selectAllChildren(row.querySelector('.wr-log-text'));
        document.querySelector('.wr-dock-tools .wr-btn').focus();
        const marked = String(getSelection());
        await new Promise((done) => setTimeout(done, 300));
        return [marked !== '' && String(getSelection()) === marked, document.activeElement.textContent, row.isConnected];
      });
      expect(kept).toEqual([true, 'Clear', true]);
      const rows = await page.run(() => document.querySelectorAll('.wr-log').length);
      await long('.wr-dock-tools .wr-btn', 'Clear');
      expect(await page.run(() => document.querySelectorAll('.wr-log').length) < rows).toBe(true);
      await long('.wr-dock-tools [aria-label="Close"]');
      expect(await inApp((app) => app.dock.isOpen)).toBe(false);
      await inApp((app) => app.toggleRun(false));
    });

    works('3.3 shows the block that ran, also when IDs are shared or missing', async () => {
      const run = (id, name) => act(id, 132, 'Run function', text(name, { l: 'function' }), { t: 'tuple', value: [] });
      const second = { class: 'script', globalid: 's2', alias: 'second', enabled: 'true', content: [loaded('e1', [log('x1', 'fine too'), run('x2', 'missing')])] };
      await open([loaded('e1', [log('x1', 'fine'), log('x2', 'never failed')])], [second]);
      const where = () => inApp((app) => [app.store.index.node(app.scriptKey).alias, app.editors.blocks.selected?.from, [...document.querySelectorAll('.wr-blocks .wr-block-mark')].map((el) => el.closest('[data-i]').dataset.i).join(' ')]);
      const show = async (message) => page.click(await page.until((wanted) => {
        const box = [...document.querySelectorAll('.wr-log')].find((el) => el.textContent.includes(wanted))?.querySelector('.wr-log-where')?.getBoundingClientRect();
        return box && !document.querySelector('.wr-dock').getAnimations().length && [box.x + box.width / 2, box.y + box.height / 2];
      }, message));
      // It failed while the page was in front
      await inApp((app) => { app.setMode('page'); app.toggleRun(true); app.dock.open('console'); });
      await show('"missing" is not defined');
      expect(await where()).toEqual(['second', 1, '1']);
      await show('fine too');
      expect(await where()).toEqual(['second', 0, '1']);
      await inApp((app) => app.toggleRun(false));

      const bare = (value) => ({ id: '31', text: ['Set', { value: 'Background Color', t: 'string', l: 'property' }, 'of', { value: 'Page', t: 'object' }, 'to', { value, t: 'string', l: 'any' }] });
      await open([loaded(undefined, [bare('no1'), bare('no2')])]);
      await inApp((app) => { app.toggleRun(true); app.dock.open('console'); });
      expect(await page.until(() => document.querySelectorAll('.wr-log.is-warn').length)).toBe(2);
      await show('"no2"');
      expect((await where()).slice(0, 2)).toEqual(['logic', 1]);
      // The link still leads there after an edit
      await inApp((app) => { app.toggleRun(false); app.editors.blocks.select({ event: app.editors.blocks.selected.event, from: 0 }); app.editors.blocks.remove(); });
      await show('"no2"');
      expect((await where())[1]).toBe(0);
      await show('"no1"');
      expect(await toast()).toBe('This block is not there any more');
      await page.keys('c');
      await quiet();
    });

    works('3.4 only the blocks that run light up', async () => {
      const loop = (id, more) => [act('x1', 23, 'Repeat forever'), log('x2', id), act('x3', 3, 'Wait', { value: '0.03', t: 'number' }, 'seconds'), end('x4'), ...more];
      const second = { class: 'script', globalid: 's2', alias: 'second', enabled: 'true', content: [loaded('e1', loop('two', []))] };
      await open([pressed('e1', 'a3', loop('one', []))], [second]);
      await inApp((app) => app.toggleRun(true));
      const lit = () => page.run(async () => {
        const found = new Set();
        for (let i = 0; i < 12; i++) {
          for (const el of document.querySelectorAll('.wr-blocks .wr-block')) if (el.getAnimations().length || el.firstElementChild.getAnimations().length) found.add(el.textContent.slice(0, 6));
          await new Promise((done) => setTimeout(done, 30));
        }
        return [...found].sort().join(' ');
      });
      expect(await lit()).toBe('');
      await inApp((app) => app.openScript(window.CatWeb.keyOf(app.store.index.scripts[1])));
      expect(await lit()).toContain('Logtwo');
      await inApp((app) => app.toggleRun(false));
    });

    works('3.5 the dock slides, its tabs fade', async () => {
      await open();
      const height = () => page.run(() => Math.round(document.querySelector('.wr-dock').getBoundingClientRect().height));
      const between = () => page.run(async () => {
        const all = [];
        for (let i = 0; i < 40; i++) {
          await new Promise((done) => requestAnimationFrame(done));
          all.push(document.querySelector('.wr-dock').offsetHeight);
        }
        const last = all.at(-1);
        return [all.some((one) => one > 0 && one < 220 && one !== last), last];
      });
      expect(await height()).toBe(0);
      const stage = await page.run(() => document.querySelector('.wr-work').offsetHeight);
      await inApp((app) => app.dock.toggle('console'));
      expect(await between()).toEqual([true, 220]);
      const fades = await inApp((app) => { app.dock.open('problems'); return document.querySelector('.wr-dock-body').getAnimations().length; });
      expect(fades).toBe(1);
      await inApp((app) => app.dock.toggle('problems'));
      expect(await between()).toEqual([true, 0]);
      expect(await page.run(() => [document.querySelector('.wr-work').offsetHeight, getComputedStyle(document.querySelector('.wr-dock')).visibility])).toEqual([stage, 'hidden']);
      // Its height is kept
      await inApp((app) => app.dock.open('variables'));
      await between();
      const [x, y] = await page.where('.wr-dock-grip', null);
      await page.drag([x, y], [x, y - 100]);
      expect(await height()).toBe(320);
      await page.drag([x, y - 100], [x, y + 50], { before: () => page.keys('Escape') });
      expect((await between())[1]).toBe(320);
      await page.drag([x, y - 100], [x, y]);
      expect(await height()).toBe(220);
      await inApp((app) => app.dock.close());
    });

    works('3.6 a line of the console has a menu', async () => {
      await open([loaded('e1', [log('x1', 'one'), log('x2', 'two')])]);
      await inApp((app) => { app.toggleRun(true); app.dock.open('console'); });
      await page.until(() => [...document.querySelectorAll('.wr-log')].some((row) => row.textContent.includes('two')));
      await wait(300);
      await page.click('.wr-log:last-child .wr-log-text', null, { button: 'right' });
      expect(await menuLabels()).toEqual(['Copy', 'Show the block', 'Copy everything', 'Clear', 'Close']);
      await menu('Show the block');
      expect(await inApp((app) => app.editors.blocks.selected.from)).toBe(1);
      await inApp((app) => app.toggleRun(false));
    });

    works('3.7 an event that is run right after an edit runs to its end', async () => {
      const event = pressed('e2', 'a3', [log('x1', 'pressed'), act('x2', 3, 'Wait', { value: '0.6', t: 'number' }, 'seconds'), call('x3', 'o!f'), log('x4', 'later {o!n}')]);
      await open([loaded('e1', [set('x5', 'o!n', '5'), log('x6', 'start')]), event, define('e3', 'o!f', [log('x7', 'in the function')], [], { x: '900' })]);
      await inApp((app) => app.toggleRun(true));
      await page.click(await slot('Log pressed', 'text'));
      await page.keys('Control+a');
      await page.type('new');
      await page.keys('Enter');
      const logs = () => inApp((app) => app.dock.entries.map((entry) => entry.message));
      // The menu could be slower than the restart, so this doesn't take the way through it
      await inApp((app) => { const { blocks } = app.editors; app.runEvent(blocks.script.content[1]); });
      await page.until(() => window.__CATWEB_APP__.dock.entries.some((entry) => entry.message.startsWith('later')));
      expect((await logs()).filter((message) => message !== 'start')).toEqual(['new', 'in the function', 'later 5']);
      await inApp((app) => app.toggleRun(false));
    });
  });

  describe('4. With a finger', () => {
    works('4.0 the view stays where it is while something is dragged past its edge, and follows only when it is held there', async () => {
      await load(scriptPage(), 'blocks');
      await page.frames();
      const view = () => inApp((app) => Math.round(app.editors.blocks.view.x));
      const { left, right, top } = await page.run(() => { const { left, right, top } = document.querySelector('.wr-blocks').getBoundingClientRect(); return { left, right, top }; });
      const before = await view();
      await page.press(await page.where('.wr-palette-item', 'Wait'));
      for (const x of [left - 5, left + 8, left + 200, right - 10, right - 200]) { await page.mouse('mouseMoved', [x, top + 300]); await page.frames(); }
      expect(await view()).toBe(before);
      await page.mouse('mouseMoved', [right - 8, top + 300]);
      await page.until((x) => window.__CATWEB_APP__.editors.blocks.view.x < x - 10, before);
      await page.keys('Escape');
      await page.release();
      const after = await view();
      await page.frames();
      expect(await view()).toBe(after);
    });

    works('4.1 moves blocks into a folded event, removes a value and picks a variable as color', async () => {
      await page.resize(390, 844, { touch: true });
      try {
        await open([
          loaded('e1', [log('x1', 'a'), call('x2', 'sum', '9', '5'), act('x3', 31, 'Set', text('Background Color', { l: 'property' }), 'of', { value: 'a3', t: 'object' }, 'to', { value: '#ff0000', t: 'any' })]),
          pressed('e2', 'a3', [set('x4', 'theme', '0')], { x: '40', y: '400' })
        ]);
        const hold = (at) => page.swipe(at, at, { hold: 700 });
        await hold(await page.where('.wr-hat', 'When go', { x: 0.7 }));
        await page.tap('.wr-menu .wr-menu-item', 'Fold');
        await hold(await page.where('.wr-tuple .wr-slot', '9'));
        await page.tap('.wr-menu .wr-menu-item', 'Remove this value');
        expect(await values()).toBe('0: 0(a) 132(sum [5] ) 31(Background Color a3 #ff0000) | 1: 11(theme 0)');
        await page.tap('.wr-block .wr-slot.is-color');
        await page.tap('.wr-popover .wr-btn', 'Use a variable');
        await page.tap('.wr-menu-item', 'theme');
        await page.keys('Enter');
        expect(await values()).toBe('0: 0(a) 132(sum [5] ) 31(Background Color a3 {theme}) | 1: 11(theme 0)');
        const [x, y] = await page.where('.wr-hat', 'When go', { x: 0, y: 1 });
        await page.swipe(await block('Set'), [x + 6, y + 4]);
        expect(await values()).toBe('0: 0(a) 132(sum [5] ) | 1: 11(theme 0) 31(Background Color a3 {theme})');
      } finally {
        await page.resize(1440, 900);
      }
    });

    works('4.2 two fingers zoom wherever they are, and change nothing', async () => {
      await page.resize(390, 844, { touch: true });
      try {
        const all = '0: 0(a) 0(b) 0(c) 0(d) 0(e) 0(f) 0(g) 0(h)';
        await open([loaded('e1', [...'abcdefgh'].map((name) => log(`x${name}`, name)))]);
        const view = () => inApp((app) => ({ ...app.editors.blocks.view }));
        /** What would still lie around after a drag that didn't end. */
        const left = () => page.run(() => document.querySelectorAll('.wr-blocks-ghost, .wr-insert-mark, .is-lifted, .is-moving, .is-panning, .has-bin').length);
        const empty = [300, 700];
        const head = await page.where('.wr-hat', 'When website', { x: 0.7 });
        const b = await block('Log b');
        const g = await block('Log g');
        for (const [one, two, first] of [[b, g, false], [b, g, true], [b, empty, true], [head, g, true], [empty, b, false], [empty, [40, 720], false]]) {
          await inApp((app) => { app.editors.blocks.select(null); app.editors.blocks.showAll(); });
          const { scale } = await view();
          let [x, y] = one;
          await page.touch('touchStart', [[x, y, 1]]);
          // The first finger may have taken something already
          if (first) for (let i = 0; i < 3; i++) await page.touch('touchMove', [[x += 6, y += 6, 1]]);
          if (first && one !== empty) expect(await left() > 0).toBe(true);
          await page.touch('touchStart', [[x, y, 1], [...two, 2]]);
          expect(await left()).toBe(0);
          const apart = Math.hypot(two[0] - x, two[1] - y);
          for (let i = 1; i <= 5; i++) await page.touch('touchMove', [[x + (x - two[0]) * i / 10, y + (y - two[1]) * i / 10, 1], [...two, 2]]);
          await page.frames();
          const zoomed = await view();
          if (apart > 40) expect(Math.abs(zoomed.scale / scale - 1.5) < 0.05).toBe(true);
          // The finger that stays moves the view from where it is
          await page.touch('touchEnd', [[...two, 2]]);
          const [ox, oy] = [x + (x - two[0]) / 2, y + (y - two[1]) / 2];
          await page.touch('touchMove', [[ox + 30, oy + 20, 1]]);
          await page.frames();
          const moved = await view();
          expect([moved.scale === zoomed.scale, Math.round(moved.x - zoomed.x), Math.round(moved.y - zoomed.y)]).toEqual([true, 30, 20]);
          await page.touch('touchEnd');
          await page.frames();
          expect([await values(), await left(), await inApp((app) => app.store.canUndo)]).toEqual([all, 0, false]);
          expect(await chosen()).toBe(null);
        }

        // Also when the first one is on the open field
        await inApp((app) => app.editors.blocks.showAll());
        await page.tap('.wr-block .wr-slot.is-text', 'b');
        await page.until(() => document.activeElement.matches('.wr-slot-input'));
        const { scale } = await view();
        const [fx, fy] = await page.where('.wr-slot-input');
        const [sx, sy] = await block('Log f');
        await page.touch('touchStart', [[fx, fy, 1]]);
        await page.touch('touchStart', [[fx, fy, 1], [sx, sy, 2]]);
        for (let i = 1; i <= 5; i++) await page.touch('touchMove', [[fx, fy, 1], [sx, sy - i * 14, 2]]);
        await page.touch('touchEnd');
        await page.frames();
        expect([(await view()).scale < scale, await values(), await left(), await inApp((app) => app.store.canUndo)]).toEqual([true, all, 0, false]);
        await inApp((app) => { app.editors.blocks.slots.close(); app.editors.blocks.select(null); });

        // One finger still moves the view and the blocks, and a drag that is taken away leaves nothing
        await inApp((app) => app.editors.blocks.showAll());
        const before = await view();
        await page.swipe(empty, [empty[0] - 40, empty[1] - 60]);
        const after = await view();
        expect([after.x - before.x, after.y - before.y].map(Math.round)).toEqual([-40, -60]);
        await inApp((app) => app.editors.blocks.showAll());
        const [x, y] = await grab('Log b');
        await page.touch('touchStart', [[x, y]]);
        for (let i = 1; i <= 3; i++) await page.touch('touchMove', [[x + i * 10, y + i * 40]]);
        expect(await left() > 0).toBe(true);
        await page.touch('touchCancel');
        await page.frames();
        expect([await values(), await left(), await chosen()]).toEqual([all, 0, null]);
        await page.swipe(await grab('Log h'), await grab('Log b'));
        expect(await values()).toBe('0: 0(a) 0(h) 0(b) 0(c) 0(d) 0(e) 0(f) 0(g)');
      } finally {
        await page.touch('touchCancel').catch(() => {});
        await page.resize(1440, 900);
      }
    });

    works('4.3 a long press right after typing has the menu of its block', async () => {
      await page.resize(390, 844, { touch: true });
      try {
        await open([loaded('e1', [log('x1', 'a'), log('x2', 'b')])]);
        await page.tap('.wr-block .wr-slot.is-text', 'a');
        await page.until(() => document.activeElement.matches('.wr-slot-input'));
        await page.type('new');
        const at = await block('Log b');
        await page.touch('touchStart', [at]);
        await page.until(() => document.querySelector('.wr-menu'));
        await page.touch('touchEnd');
        expect(await menuLabels()).toContain('Add a comment above');
        expect([await values(), await chosen()]).toEqual(['0: 0(new) 0(b)', '1-2']);
        await page.keys('Escape');
      } finally {
        await page.touch('touchCancel').catch(() => {});
        await page.resize(1440, 900);
      }
    });
  });
});
