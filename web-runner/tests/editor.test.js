/**
 * Test Suite: the window of the Web Runner
 * Opens index.html in a real browser and uses it like a person: pressing, dragging and typing.
 */

import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from './harness.js';
import { openBrowser } from './browser.js';

const INDEX = pathToFileURL(fileURLToPath(new URL('../index.html', import.meta.url))).href;

let browser = null;
let page = null;

/* ---------------- what the page says ---------------- */

const inApp = (fn, ...args) => page.run(`(...args) => (${fn})(window.__CATWEB_APP__, ...args)`, ...args);
/** Opens a document that doesn't run. */
const load = async (doc, mode = 'page') => {
  await inApp((app, json, wanted) => {
    app.loadDocument(json);
    if (app.view.running) app.toggleRun(false);
    app.setMode(wanted);
  }, doc, mode);
  await page.frames();
};
/** Place on the screen and properties of the element with this name. */
const element = (alias) => inApp((app, name) => {
  const node = app.store.index.byAlias.get(name)?.[0];
  if (!node) return null;
  const { keyOf } = window.CatWeb;
  const box = app.view.elementOf(keyOf(node)).getBoundingClientRect();
  const parent = app.store.index.parentOf(keyOf(node));
  return { ...node, children: undefined, parent: parent?.alias ?? null, middle: [box.x + box.width / 2, box.y + box.height / 2], box: { x: box.x, y: box.y, width: box.width, height: box.height } };
}, alias);
const middle = async (alias) => (await element(alias)).middle;
/** "panel(title go) column(one two)" */
const tree = () => inApp((app) => {
  const show = (nodes) => nodes.filter((node) => node.alias).map((node) => node.alias + (node.children?.some((child) => child.alias) ? `(${show(node.children)})` : '')).join(' ');
  return show(app.store.index.childrenOf(null));
});
const selected = () => inApp((app) => app.selection.keys.map((key) => app.store.index.node(key).alias).join(' '));
/** "0: 11 3 | 1: 12" for the open script */
const script = () => inApp((app) => (app.store.index.node(app.scriptKey).content ?? []).map((event) => `${event.id}: ${event.actions.map((action) => action.id).join(' ')}`.trim()).join(' | '));
const code = () => inApp((app) => app.editors.code.editor.text);
const orders = (alias) => inApp((app, name) => app.store.index.byAlias.get(name)[0].children.filter((node) => node.alias).sort((a, b) => a.order - b.order).map((node) => node.alias).join(' '), alias);
const undo = () => page.keys('Control+z');
/** Left part of the block whose text starts like this, where there is no slot. */
const block = (text, place = { x: 0, y: 0.5 }) => page.where('.wr-blocks .wr-block', text, place).then(([x, y]) => [x + 5, y]);
const slot = (text, kind) => page.until((start, wanted) => {
  const el = [...document.querySelectorAll('.wr-blocks :is(.wr-block, .wr-hat)')].find((one) => one.textContent.startsWith(start.replaceAll(' ', '')))?.querySelector(`.wr-slot.is-${wanted}`);
  const box = el?.getBoundingClientRect();
  return box && [box.x + box.width / 2, box.y + box.height / 2];
}, text, kind);
const menu = (label) => page.click('.wr-menu .wr-menu-item', label);
const menuLabels = () => page.run(() => [...document.querySelectorAll('.wr-menu .wr-menu-item .wr-menu-label')].map((el) => el.firstChild.textContent));

/* ---------------- documents ---------------- */

const frame = (globalid, alias, position, size, more) => ({ class: 'Frame', globalid, alias, position, size, background_color: '#333333', ...more });
const layoutPage = () => [
  frame('a1', 'panel', '{0,100},{0,100}', '{0,600},{0,400}', { children: [
    { class: 'TextLabel', globalid: 'a2', alias: 'title', size: '{0,200},{0,40}', position: '{0,20},{0,20}', text: 'Hello' },
    { class: 'TextButton', globalid: 'a3', alias: 'go', size: '{0,120},{0,40}', position: '{0,20},{0,100}', text: 'Go' }
  ] }),
  frame('b1', 'column', '{0,900},{0,100}', '{0,300},{0,500}', { children: [
    { class: 'UIListLayout', globalid: 'b2', padding: '{0,10}' },
    frame('b3', 'one', undefined, '{1,0},{0,60}', { order: '1' }),
    frame('b4', 'two', undefined, '{1,0},{0,60}', { order: '2' }),
    frame('b5', 'three', undefined, '{1,0},{0,60}', { order: '3' })
  ] })
];
const set = (globalid, name, value) => ({ id: '11', globalid, text: ['Set', { value: name, t: 'string', l: 'variable' }, 'to', { value, t: 'string', l: 'any' }] });
const log = (globalid, value) => ({ id: '0', globalid, text: ['Log', { value, t: 'any' }] });
const loaded = (globalid, actions, more) => ({ id: '0', globalid, text: ['When website loaded...'], actions, x: '40', y: '40', width: '350', ...more });
const pressed = (globalid, button, actions, more) => ({ id: '1', globalid, text: ['When', { value: button, t: 'object', l: 'button' }, 'pressed...'], actions, x: '460', y: '40', width: '350', ...more });
const scriptPage = (content = [loaded('e1', [set('x1', 'count', '0')]), pressed('e2', 'a3', [set('x2', 'count', '5')])]) => [
  ...layoutPage(), { class: 'script', globalid: 's1', alias: 'logic', enabled: 'true', content }
];

describe('The window', () => {
  beforeAll(async () => {
    browser = await openBrowser();
    ({ page } = browser);
    await page.open(INDEX);
    if (page.errors.length) throw new Error(page.errors.join('\n'));
  });
  afterAll(() => browser?.close());

  const works = (name, work) => test(name, async () => {
    page.errors.length = 0;
    await page.resize(1440, 900);
    await work();
    expect(page.errors).toEqual([]);
  });

  describe('1. Opening documents', () => {
    works('1.1 starts with a page that runs', async () => {
      expect(await inApp((app) => app.view.running)).toBe(true);
      expect(await page.run(() => document.querySelectorAll('#previewCanvas .cw-node').length > 3)).toBe(true);
    });

    works('1.2 shows title and address of a site, also when the title is a number', async () => {
      const bar = () => inApp((app) => [app.stage.title.textContent, app.stage.url.textContent]);
      const open = (key) => inApp((app, name) => { app.loadDocument(window.CatWeb.PRELOADED_SAMPLES[name]); return [app.currentFormat, app.validationResult.valid]; }, key);
      expect(await open('minimal_site')).toEqual(['site', true]);
      expect(await bar()).toEqual(['Minimal CatWeb Site', 'catweb://minimal-catweb-site.rbx']);
      expect(await open('user_snippet')).toEqual(['snippet', true]);
      expect(await bar()).toEqual(['Snippet', 'catweb://snippet.rbx']);
      await load({ title: 123, favicon: '1', background: '#000000', webcontent: [] });
      expect(await bar()).toEqual(['123', 'catweb://123.rbx']);
    });

    works('1.3 draws a document with mistakes and lists them', async () => {
      const [errors, codes] = await inApp((app) => { app.loadDocument(window.CatWeb.PRELOADED_SAMPLES.invalid_examples); const { errors: list } = app.validationResult; return [list.length, list.map((problem) => problem.code)]; });
      expect(errors).toBe(12);
      for (const name of ['INVALID_UDIM2', 'DUPLICATE_GLOBALID', 'NESTED_CONTROL_FLOW_ACTIONS']) expect(codes).toContain(name);
      expect(await page.run(() => Boolean(document.querySelector('#previewCanvas .cw-node')))).toBe(true);
      await page.click('.wr-btn.is-problems', '12');
      expect(await page.run(() => document.querySelector('.wr-dock').textContent.includes('Invalid UDim2'))).toBe(true);
      await page.keys('d');
    });

    works('1.4 lets scripts work on a copy', async () => {
      await inApp((app, doc) => app.loadDocument(doc), [
        { class: 'TextLabel', globalid: 'lb', alias: 'label', text: 'original' },
        { class: 'script', globalid: 'sc', content: [loaded('e1', [{ id: '31', globalid: 'x', text: ['Set', { value: 'Text', t: 'string', l: 'property' }, 'of', { value: 'lb', t: 'object' }, 'to', { value: 'changed', t: 'any' }] }])] }
      ]);
      expect(await page.run(() => document.querySelector('#previewCanvas [data-globalid="lb"]').textContent)).toBe('changed');
      expect((await element('label')).text).toBe('original');
      await page.click('.wr-run');
      expect(await page.run(() => document.querySelector('#previewCanvas [data-globalid="lb"]').textContent)).toBe('original');
    });

    works('1.5 keeps text that is not JSON where it can be repaired', async () => {
      await load(layoutPage());
      const broken = '[{"class":"Frame" "globalid":"f1"}]';
      const state = () => inApp((app) => ({ first: app.store.doc[0].globalid, text: app.editors.json.editor.text, says: document.querySelector('.wr-editor-status.is-problem, .wr-editor-status .is-problem, .wr-editor-status button')?.textContent ?? '' }));
      expect(await inApp((app, text) => app.loadDocument(text), broken)).toBe(false);
      expect((await state()).first).toBe('a1');
      expect((await state()).text).toBe(broken);
      await inApp((app) => app.restart());
      expect((await state()).text).toBe(broken);
      expect(await inApp((app) => app.mode)).toBe('json');
      expect((await state()).says).toContain('Line 1');
      expect(await inApp((app) => app.loadDocument([{ class: 'Frame', globalid: 'f1' }]))).toBe(true);
      expect((await state()).text).toContain('"f1"');
    });

    works('1.6 leaves a broken share link in the address until it is repaired', async () => {
      await inApp((app) => app.loadDocument('[{"class":x}]', { fromUrl: true }));
      expect(await inApp((app) => Boolean(app._urlDocument))).toBe(true);
      // Some browsers don't say where the mistake is
      const says = await inApp((app) => {
        const { parse } = JSON;
        JSON.parse = () => { throw new SyntaxError('Unexpected token'); };
        app.loadDocument('[{"class":y}]', { fromUrl: true });
        JSON.parse = parse;
        app.restart();
        return [app.editors.json.editor.text, document.querySelector('.wr-editor-status').textContent];
      });
      expect(says[0]).toBe('[{"class":y}]');
      expect(says[1]).toContain('Unexpected token');
      await inApp((app) => app.loadDocument([{ class: 'Frame', globalid: 'f1' }]));
      expect(await inApp((app) => app._urlDocument)).toBe(null);
    });

    works('1.7 comes back with the last document after a reload', async () => {
      await load(layoutPage());
      await inApp((app) => { const { keyOf } = window.CatWeb; app.edit.set({ text: 'Kept' }, { keys: [keyOf(app.store.index.byAlias.get('title')[0])] }); });
      await page.run(() => new Promise((done) => setTimeout(done, 700)));
      await page.open(INDEX);
      expect((await element('title')).text).toBe('Kept');
    });

    works('1.8 doesn’t overwrite a saved document that it can’t read', async () => {
      const key = await page.run(() => Object.keys(localStorage).find((name) => localStorage.getItem(name).includes('"Kept')|| localStorage.getItem(name).includes('Kept')));
      await inApp((app) => app._save.cancel());
      await page.run((name) => { window.onpagehide = null; localStorage.setItem(name, '{"json": "[{]"}'); }, key);
      await inApp((app) => { app._persist = () => {}; });
      await page.open(INDEX);
      await inApp((app) => app.restart());
      expect(await page.run((name) => localStorage.getItem(name), key)).toBe('{"json": "[{]"}');
      await load(layoutPage());
      expect(await page.run((name) => localStorage.getItem(name).includes('panel'), key)).toBe(true);
    });

    works('1.9 shows markup in values as text', async () => {
      const markup = '1"><img src=x onerror="window.hacked=1">';
      await load([frame('xf', markup, markup, markup, { z_index: markup, order: [markup], children: [{ class: 'UICorner', globalid: markup, radius: markup }, { class: 'UIGradient', globalid: 'xg', rotation: [markup] }] }),
        { class: 'script', globalid: 'sc', alias: markup, content: [loaded('e1', [set('x1', markup, markup)])] }]);
      await inApp((app) => app.selection.set([app.store.index.places.keys().next().value]));
      for (const mode of ['page', 'blocks', 'code', 'json']) {
        await page.click(`[data-mode="${mode}"]`);
        await page.frames();
      }
      expect(await page.run(() => [document.querySelectorAll('.wr-app img[src="x"]').length, window.hacked])).toEqual([0, null]);
    });

    works('1.10 starts from a finished page', async () => {
      await page.click('.wr-doc');
      await menu('New');
      await page.click('.wr-card b', 'Clicker game');
      await page.until(() => !document.querySelector('.wr-dialog'));
      expect(await tree()).toBe('points click upgrade game');
      await page.click('.wr-run');
      for (let i = 0; i < 3; i++) await page.click(await middle('click'));
      await page.until(() => document.querySelector('#previewCanvas .cw-textlabel').textContent === '3');
      await page.click('.wr-run');
    });
  });

  describe('2. Building a page', () => {
    works('2.1 selects, shows the properties and changes them live', async () => {
      await load(layoutPage());
      await page.click(await middle('go'));
      expect(await selected()).toBe('go');
      const field = (label) => page.where('.wr-side.is-right .wr-prop', label, { x: 0.8 });
      await page.click(await field('Rotation'));
      await page.keys('Control+a');
      await page.type('15');
      await page.keys('Enter');
      expect((await element('go')).rotation).toBe('15');
      expect(await page.run(() => document.querySelector('[data-globalid="a3"]').style.transform.includes('15deg'))).toBe(true);
      await undo();
      expect((await element('go')).rotation).toBe(undefined);
    });

    works('2.2 changes corners and padding live', async () => {
      const box = frame('f1', 'card', '{0,100},{0,100}', '{0,300},{0,200}', { children: [{ class: 'UICorner', globalid: 'c1', radius: '0,16' }, { class: 'UIPadding', globalid: 'p1', top: '0,10', bottom: '0,12', left: '0,14', right: '0,16' }] });
      await load([box]);
      const change = (id, changes) => inApp((app, key, props) => { const { keyOf } = window.CatWeb; app.edit.set(props, { keys: [keyOf(app.store.index.byId.get(key))] }); }, id, changes);
      await change('c1', { radius: '0,24' });
      await change('p1', { top: '0,20', bottom: '0,25', left: '0,30', right: '0,35' });
      await page.frames();
      expect(await page.run(() => { const style = getComputedStyle(document.querySelector('[data-globalid="f1"]')); return [style.borderRadius, style.paddingTop, style.paddingBottom, style.paddingLeft, style.paddingRight]; })).toEqual(['24px', '20px', '25px', '30px', '35px']);
    });

    works('2.3 drags with guides, and without them while Alt is held', async () => {
      await load(layoutPage());
      const from = await middle('go');
      const [x, y] = await middle('panel');
      await page.drag(from, [x + 3, y - 3]);
      expect((await element('go')).position).toBe('{0, 240},{0, 180}');
      await undo();
      expect((await element('go')).position).toBe('{0,20},{0,100}');
      await page.drag(from, [x + 3, y - 3], { hold: ['Alt'] });
      const free = (await element('go')).position;
      expect(free === '{0, 240},{0, 180}' || free === '{0,20},{0,100}').toBe(false);
    });

    works('2.4 resizes at the corner and moves with the arrow keys', async () => {
      await load(layoutPage());
      await page.click(await middle('go'));
      const { box } = await element('go');
      await page.drag([box.x + box.width, box.y + box.height], [box.x + box.width + 40, box.y + box.height + 20], { hold: ['Alt'] });
      const sized = await element('go');
      expect(sized.box.width > box.width + 35 && sized.box.height > box.height + 15).toBe(true);
      expect(sized.position).toBe('{0,20},{0,100}');
      await undo();
      await page.keys('ArrowRight', 'Shift+ArrowDown');
      expect((await element('go')).position).toBe('{0, 21},{0, 110}');
    });

    works('2.5 sorts a list by dragging, and Ctrl puts something into it', async () => {
      await load(layoutPage());
      const last = await element('three');
      await page.drag(await middle('one'), [last.middle[0], last.middle[1] + 6]);
      expect(await orders('column')).toBe('two three one');
      expect(await tree()).toBe('panel(title go) column(one two three)');
      await undo();
      const { box: second } = await element('two');
      const { box: third } = await element('three');
      await page.drag(await middle('go'), [second.x + 40, (second.y + second.height + third.y) / 2], { hold: ['Control'] });
      expect(await orders('column')).toBe('one two go three');
      expect((await element('go')).position).toBe('{0,20},{0,100}');
      await undo();
      expect(await tree()).toBe('panel(title go) column(one two three)');
    });

    works('2.6 selects with a frame, wraps, unwraps, duplicates, copies and deletes', async () => {
      await load(layoutPage());
      const from = (await element('panel')).box;
      const to = (await element('column')).box;
      await page.drag([from.x - 20, from.y - 10], [to.x + 30, to.y + 30]);
      expect(await selected()).toBe('panel column');
      await page.click(await middle('title'));
      await page.keyDown('Shift');
      await page.click(await middle('go'));
      await page.keyUp('Shift');
      expect(await selected()).toBe('title go');
      await page.keys('Control+g');
      expect(await tree()).toBe('panel(group(title go)) column(one two three)');
      expect((await element('go')).position).toBe('{0, 0},{0, 80}');
      await page.keys('Control+Shift+g');
      expect(await tree()).toBe('panel(title go) column(one two three)');
      expect((await element('go')).position).toBe('{0, 20},{0, 100}');
      await page.keys('Control+d');
      expect(await tree()).toBe('panel(title title2 go go2) column(one two three)');
      await page.keys('Delete');
      expect(await tree()).toBe('panel(title go) column(one two three)');
      await inApp((app) => app.pasteText(JSON.stringify([{ class: 'Frame', globalid: 'a1', alias: 'panel' }])));
      expect(await tree()).toBe('panel(title go) panel2 column(one two three)');
      expect(await inApp((app) => new Set([...app.store.index.places.values()].map((place) => place.node.globalid)).size === app.store.index.places.size)).toBe(true);
    });

    works('2.7 writes text right on the page', async () => {
      await load(layoutPage());
      await page.doubleClick(await middle('title'));
      await page.keys('Control+a');
      await page.type('New title');
      await page.keys('Control+Enter');
      expect((await element('title')).text).toBe('New title');
    });

    works('2.8 inserts by pressing and by dragging', async () => {
      await load(layoutPage());
      await inApp((app) => { app.selection.clear(); app.openPanel('insert'); });
      await page.click('button.wr-tile', 'Card');
      expect((await tree()).includes(' card(')).toBe(true);
      const canvas = await page.run(() => { const box = document.querySelector('#previewCanvas').getBoundingClientRect(); return [box.x + 80, box.y + box.height - 60]; });
      await page.drag(await page.where('button.wr-tile', 'Text'), canvas);
      const text = await element('text');
      expect(Math.abs(text.middle[0] - canvas[0]) < 40).toBe(true);
      expect(await inApp((app) => app.validationResult.errors.length)).toBe(0);
    });

    works('2.9 renames, sorts and moves layers', async () => {
      await load(layoutPage());
      await inApp((app) => { app.openPanel('layers'); });
      const row = (name, y = 0.5) => page.where('.wr-tree-row', name, { x: 0.5, y });
      await page.drag(await row('go'), await row('column'));
      expect(await tree()).toBe('panel(title) column(one two three go)');
      await undo();
      await page.drag(await row('go'), await row('title', 0.05));
      expect(await tree()).toBe('panel(go title) column(one two three)');
      await undo();
      await page.doubleClick(await row('go'));
      await page.keys('Control+a');
      await page.type('start');
      await page.keys('Enter');
      expect(await tree()).toBe('panel(title start) column(one two three)');
    });

    works('2.10 zooms the page and not its title bar', async () => {
      await load(layoutPage());
      const size = () => page.run(() => { const box = document.querySelector('.wr-canvas-box').getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height), document.querySelector('.wr-window-bar').offsetHeight]; });
      await inApp((app) => app.stage.setZoom(0.5));
      expect(await size()).toEqual([960, 540, 32]);
      await inApp((app) => app.stage.setZoom(1));
      expect(await size()).toEqual([1920, 1080, 32]);
      await inApp((app) => app.stage.setZoom('fit'));
    });

    works('2.11 opens menus where there is space for them', async () => {
      await load(layoutPage());
      await page.click(await middle('go'));
      await page.click('.wr-side.is-right button', 'Add an effect');
      const box = await page.run(() => { const rect = document.querySelector('.wr-menu').getBoundingClientRect(); return [rect.top >= 0, rect.bottom <= innerHeight, document.querySelector('.wr-menu-list').scrollHeight - document.querySelector('.wr-menu-list').clientHeight]; });
      expect(box).toEqual([true, true, 0]);
      await menu('Outline');
      expect(await inApp((app) => app.store.index.byAlias.get('go')[0].children.map((child) => child.class))).toEqual(['UIStroke']);
      await page.keys('Escape');
    });
  });

  describe('3. Blocks', () => {
    const open = (content) => load(scriptPage(content), 'blocks');

    works('3.1 snaps a block from the list into a script', async () => {
      await open();
      expect(await script()).toBe('0: 11 | 1: 11');
      const [x, y] = await block('Set count to 0');
      await page.drag(await page.where('.wr-palette-item', 'Wait', { x: 0.1 }), [x, y + 24]);
      expect(await script()).toBe('0: 11 3 | 1: 11');
      await page.drag(await page.where('.wr-palette-item', 'Repeat forever', { x: 0.1 }), [x, y + 20]);
      expect(await script()).toBe('0: 11 23 25 3 | 1: 11');
    });

    works('3.2 moves blocks into a loop, out of it and into the bin', async () => {
      await open([loaded('e1', [set('x1', 'count', '0'), { id: '23', globalid: 'x2', text: ['Repeat forever'] }, { id: '25', globalid: 'x3', text: ['end'] }, { id: '3', globalid: 'x4', text: ['Wait', { value: '1', t: 'number' }, 'seconds'] }])]);
      const inside = await page.until(() => { const box = document.querySelector('.wr-blocks .wr-block-body').getBoundingClientRect(); return [box.x + 12, box.y + 8]; });
      await page.drag(await block('Wait'), inside);
      expect(await script()).toBe('0: 11 23 3 25');
      const [x, y] = await block('Wait');
      await page.drag([x, y], [x + 20, y + 260]);
      expect(await script()).toBe('0: 11 23 25 | 6: 3');
      await undo();
      expect(await script()).toBe('0: 11 23 3 25');
      await page.drag(await block('Wait'), [150, 500]);
      expect(await script()).toBe('0: 11 23 25');
    });

    works('3.3 takes everything below along, with Shift only the one', async () => {
      const actions = () => [set('x1', 'a', '1'), set('x2', 'b', '2'), set('x3', 'c', '3')];
      await open([loaded('e1', actions())]);
      const values = () => inApp((app) => app.store.index.node(app.scriptKey).content.map((event) => event.actions.map((action) => action.text[1].value).join('')).join(' '));
      const [x, y] = await block('Set b');
      await page.drag([x, y], [x + 20, y + 260]);
      expect(await values()).toBe('a bc');
      await undo();
      await page.keyDown('Shift');
      await page.drag([x, y], [x + 20, y + 260]);
      await page.keyUp('Shift');
      expect(await values()).toBe('ac b');
    });

    works('3.4 types values and offers variables', async () => {
      await open();
      await page.click(await slot('Set count to 0', 'text'));
      await page.type('Hi {co');
      await page.keys('Enter', 'Enter');
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content[0].actions[0].text[3].value)).toBe('Hi {count}');
      await page.click(await slot('Set count', 'variable'));
      await page.type('score');
      await page.keys('Enter');
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content[0].actions[0].text[1].value)).toBe('score');
    });

    works('3.5 picks an element on the page', async () => {
      await open();
      await page.click(await slot('When go', 'object'));
      await page.click('.wr-menu .wr-menu-item', 'Pick it on the page');
      await page.click(await middle('title'));
      expect(await inApp((app) => app.store.index.node(app.scriptKey).content[1].text[1].value)).toBe('a2');
    });

    works('3.6 changes blocks with the menu', async () => {
      await open([loaded('e1', [set('x1', 'count', '0'), log('x2', '{count}')])]);
      const at = await block('Log');
      await page.click(at, null, { button: 'right' });
      expect((await menuLabels()).slice(0, 4)).toEqual(['Cut', 'Copy', 'Paste', 'Duplicate']);
      await menu('Duplicate');
      expect(await script()).toBe('0: 11 0 0');
      await page.click(await block('Log'), null, { button: 'right' });
      await page.mouse('mouseMoved', await page.where('.wr-menu .wr-menu-item', 'Put into'));
      await page.click('.wr-menu:last-of-type .wr-menu-item', 'Repeat');
      expect(/^0: 11 2[23] 0 25 0$/.test(await script())).toBe(true);
    });

    works('3.7 runs one event', async () => {
      await open([loaded('e1', [log('x1', 'first')]), loaded(undefined, [log('x2', 'second')], { x: '460' })]);
      const count = (text) => inApp((app, wanted) => app.runtime?.logs.filter((entry) => entry.message === wanted).length ?? 0, text);
      await inApp((app) => app.runEvent(app.store.index.node(app.scriptKey).content[1]));
      expect(await count('first')).toBe(1);
      expect(await count('second')).toBe(2);
      await page.keys('c');
    });

    works('3.8 shows names, sounds and an empty script', async () => {
      await open([loaded('e1', [{ id: '5', globalid: 'x1', text: ['Play audio', { value: '9114223170', t: 'string', l: 'id', assetbrowser: 'audio' }, '→', { value: '', t: 'string', l: 'variable?' }] }]), pressed('e2', 'a3', [])]);
      expect(await page.run(() => [document.querySelector('.wr-blocks .is-object').textContent, document.querySelector('.wr-blocks .is-audio').textContent.trim()])).toEqual(['go', '9114223170']);
      await open([]);
      expect(await page.run(() => [...document.querySelectorAll('.wr-blocks-empty')].some((el) => el.offsetParent))).toBe(true);
    });

    works('3.9 draws every block of the examples', async () => {
      // The one with mistakes has a loop without an end, which is drawn with one
      const all = await inApp((app) => Object.entries(window.CatWeb.PRELOADED_SAMPLES).filter(([name]) => name !== 'invalid_examples').map(([, doc]) => {
        app.loadDocument(doc);
        if (app.view.running) app.toggleRun(false);
        return app.store.index.scripts.map((node) => {
          app.openScript(window.CatWeb.keyOf(node), 'blocks');
          const shown = [...document.querySelectorAll('.wr-blocks .wr-block')].reduce((sum, el) => sum + 1 + (el.classList.contains('is-c') ? 1 + el.querySelectorAll(':scope > .wr-block-else').length : 0), 0);
          return [node.content.reduce((sum, event) => sum + event.actions.length, 0), shown];
        });
      }).flat());
      expect(all.length > 0).toBe(true);
      for (const [wanted, shown] of all) expect(shown).toBe(wanted);
    });
  });

  describe('4. Code', () => {
    const open = (content) => load(scriptPage(content), 'code');

    works('4.1 shows the script and turns what is typed into blocks', async () => {
      await open();
      expect(await code()).toBe('when loaded:\n    count = 0\n\nwhen page.go.pressed:\n    count = 5\n');
      await page.click('.wr-code', null);
      await page.keys('Control+End');
      await page.type('    if count > 3:\nlog("Hi {co');
      await page.keys('Tab');
      await page.type('")');
      await page.run(() => new Promise((done) => setTimeout(done, 400)));
      expect(await script()).toBe('0: 11 | 1: 11 20 0 25');
      await page.click('[data-mode="blocks"]');
      expect(await page.run(() => [...document.querySelectorAll('.wr-blocks .wr-block')].some((el) => el.textContent.startsWith('LogHi')))).toBe(true);
    });

    works('4.2 keeps the blocks while the code has a mistake', async () => {
      await open();
      await page.click('.wr-code');
      await page.keys('Control+End');
      await page.type('    wait(');
      await page.run(() => new Promise((done) => setTimeout(done, 400)));
      expect(await script()).toBe('0: 11 | 1: 11');
      expect(await page.run(() => document.querySelector('.wr-editor-status').textContent)).toContain('Fix 1 problem');
      await page.type('2)');
      await page.run(() => new Promise((done) => setTimeout(done, 400)));
      expect(await script()).toBe('0: 11 | 1: 11 3');
    });

    works('4.3 puts a command from the list into the code', async () => {
      await open();
      await page.click('.wr-code');
      await page.keys('Control+End');
      await page.click('.wr-side input[placeholder="Find a command"]');
      await page.type('random');
      await page.keys('Enter');
      await page.type('1');
      expect(await code()).toContain('    number = random(1, )');
    });
  });

  describe('5. JSON, copies and links', () => {
    works('5.1 applies what is typed into the JSON', async () => {
      await load(layoutPage(), 'json');
      await inApp((app) => { const { editor } = app.editors.json; const at = editor.text.indexOf('Hello'); editor.select(at, at + 5); });
      await page.type('Bye');
      await page.run(() => new Promise((done) => setTimeout(done, 700)));
      expect((await element('title')).text).toBe('Bye');
    });

    works('5.2 copies with numbers instead of names', async () => {
      await load(scriptPage());
      const copied = await inApp(async (app) => {
        let text = '';
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value) => { text = value; } } });
        await app.copyForGame({ numbers: true });
        return JSON.parse(text).at(-1).content.map((event) => event.actions[0].text[1].value);
      });
      expect(copied).toEqual(['1', '1']);
      expect(await inApp((app) => app.store.index.scripts[0].content[0].actions[0].text[1].value)).toBe('count');
    });
  });

  describe('6. Links and tools from outside', () => {
    const data = (doc) => `#data=${Buffer.from(typeof doc === 'string' ? doc : JSON.stringify(doc)).toString('base64')}`;
    /** A new hash alone doesn't load the page again. */
    const visit = async (rest) => {
      await page.open('about:blank');
      await page.open(INDEX + rest);
      await page.until(() => window.__CATWEB_APP__?.store.doc);
      await page.frames();
    };

    works('6.1 opens a shared link, and forgets the address with the first change', async () => {
      await visit(data({ title: 'Shared ünï', favicon: '1', background: '#101014', webcontent: layoutPage() }));
      expect(await inApp((app) => [app.documentName(), app.view.running])).toEqual(['Shared ünï', true]);
      expect(await tree()).toBe('panel(title go) column(one two three)');
      expect(await page.run(() => location.hash.length > 10)).toBe(true);
      await page.click('.wr-run');
      await page.click(await middle('go'));
      await page.keys('Delete');
      expect(await tree()).toBe('panel(title) column(one two three)');
      expect(await page.run(() => location.hash)).toBe('');
      expect(await page.run(() => window.__CATWEB_RESULT__.success)).toBe(true);
    });

    works('6.2 opens a shared document with mistakes and shows them', async () => {
      await visit(data([{ class: 'Frame', globalid: 'f1', size: 'big' }]));
      expect(await page.run(() => [window.__CATWEB_RESULT__.success, document.querySelector('.wr-dock').textContent.includes('Invalid UDim2')])).toEqual([false, true]);
      expect(await inApp((app) => app.store.doc[0].globalid)).toBe('f1');
    });

    works('6.3 opens a shared text that is not JSON where it can be repaired', async () => {
      await visit(data('[{"class":x}]'));
      expect(await inApp((app) => [app.mode, app.editors.json.editor.text])).toEqual(['json', '[{"class":x}]']);
    });

    works('6.4 a link that leads nowhere opens the last document', async () => {
      await visit(`?url=${encodeURIComponent('file:///not/there.json')}`);
      expect(await page.until(() => document.querySelector('.wr-toast')?.textContent)).toContain('Could not load');
      expect(await page.run(() => Boolean(document.querySelector('#previewCanvas .cw-node')))).toBe(true);
    });

    works('6.5 draws for other tools', async () => {
      await visit('');
      const result = await page.run(async (doc) => {
        const { success, image, mime, width, elementCount } = await window.CatWebAPI.render(doc);
        const broken = await window.CatWebAPI.render('{');
        const answer = new Promise((done) => addEventListener('message', (e) => { if (e.data.type === 'catweb:render_result') done(e.data); }));
        postMessage({ type: 'catweb:render', requestId: 7, json: doc, options: { width: 960, height: 540 } }, '*');
        const { requestId, width: small } = await answer;
        return [success, mime, width, elementCount, image.length > 2000, broken.success, broken.errors[0].code, requestId, small];
      }, layoutPage());
      expect(result).toEqual([true, 'image/png', 1920, 8, true, false, 'JSON_SYNTAX_ERROR', 7, 960]);
    });
  });

  describe('7. On a phone', () => {
    const phone = async (work) => {
      await page.resize(390, 800, { touch: true });
      await page.frames();
      try {
        await work();
      } finally {
        await page.resize(1440, 900);
      }
    };

    works('7.1 inserts from a drawer that closes again', () => phone(async () => {
      await load(layoutPage());
      await page.tap('.wr-phone-bar button', 'Insert');
      await page.tap('button.wr-tile', 'Frame');
      expect(await tree()).toBe('panel(title go) column(one two three) frame');
      expect(await page.run(() => document.querySelector('.wr-app').classList.contains('has-drawer'))).toBe(false);
    }));

    works('7.2 drags a held block into a script and out to the bin', () => phone(async () => {
      await load(scriptPage(), 'blocks');
      const to = await page.until(() => { const box = document.querySelector('.wr-blocks .wr-block').getBoundingClientRect(); return [box.x + 24, box.bottom + 12]; });
      await page.tap('.wr-phone-bar button', 'Insert');
      const from = await page.where('.wr-palette-item', 'Wait', { x: 0.2 });
      await page.swipe(from, to, { hold: 400 });
      expect(await script()).toBe('0: 11 3 | 1: 11');
      await page.swipe(await block('Wait'), await page.where('.wr-phone-bar'));
      expect(await script()).toBe('0: 11 | 1: 11');
    }));

    works('7.3 has buttons that are big enough for a finger', () => phone(async () => {
      await load(layoutPage());
      const small = await page.run(() => [...document.querySelectorAll('.wr-top button, .wr-phone-bar button')].filter((el) => el.offsetParent && el.offsetHeight < 36).map((el) => el.textContent || el.getAttribute('aria-label')));
      expect(small).toEqual([]);
      expect(await page.run(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }));
  });
});
