/**
 * Test Suite: building a page
 * Grouping, dragging, layers, copies and folders, in the situations that are easy to get wrong:
 * hidden elements, lists, sizes relative to the window and elements that scripts use.
 */

import { describe, expect } from './harness.js';
import { COMPONENTS } from '../src/model/templates.js';
import { page, useEditor, works, inApp, load, element, middle, tree, selected, undo, frame, layoutPage, loaded, pressed } from './editor_page.js';

/** Position and size of an element as the document has them. */
const numbers = async (alias) => { const { position, size } = await element(alias); return [position, size]; };
const select = (...names) => inApp((app, list) => app.selection.set(list.map((name) => window.CatWeb.keyOf(app.store.index.byAlias.get(name)[0]))), names);
const problems = () => inApp((app) => { app.validate(); return app.validationResult.errors.map((problem) => `${problem.code} ${problem.path}`); });
const near = (a, b, by = 3) => Math.abs(a - b) <= by;
/** What is on top at this place of the page */
const onTop = (point) => page.run((x, y) => document.elementsFromPoint(x, y).find((el) => el.closest('.cw-node'))?.closest('.cw-node')?.dataset.globalid, ...point);
/** Presses a tile in the insert panel, with nothing selected. */
const insert = async (name) => {
  await inApp((app) => { app.selection.clear(); app.openPanel('insert'); });
  await page.click('button.wr-tile', name);
};
const visible = (alias) => page.run((id) => document.querySelector(`#previewCanvas [data-globalid="${CSS.escape(id)}"]`).getClientRects().length > 0, alias);

describe('Building a page', () => {
  useEditor();

  describe('1. Frames around elements', () => {
    works('1.1 a group keeps hidden elements and sizes that belong to the window', async () => {
      const popup = { position: '{0.5, 0},{0.5, 0}', size: '{0, 400},{0, 300}', anchor: '0.5, 0.5', visible: 'false' };
      await load([
        frame('a', 'nav', '{0, 0},{0, 0}', '{1, 0},{0, 56}'),
        frame('b', 'content', '{0, 40},{0, 100}', '{0, 300},{0, 200}'),
        frame('c', 'popup', popup.position, popup.size, { anchor: popup.anchor, visible: 'false' })
      ]);
      const before = (await element('nav')).box;
      await page.keys('Control+a', 'Control+g');
      expect(await tree()).toBe('group(nav content popup)');
      expect(await numbers('nav')).toEqual(['{0, 0},{0, 0}', '{1, 0},{0, 56}']);
      expect(await numbers('popup')).toEqual([popup.position, popup.size]);
      expect((await element('nav')).box).toEqual(before);
      await page.keys('Control+Shift+g');
      expect(await tree()).toBe('nav content popup');
      expect([...await numbers('popup'), (await element('popup')).anchor]).toEqual([popup.position, popup.size, popup.anchor]);
      expect(await numbers('nav')).toEqual(['{0, 0},{0, 0}', '{1, 0},{0, 56}']);
    });

    works('1.2 taking a frame away inside of a list keeps the order', async () => {
      const list = [{ class: 'UIListLayout', globalid: 'l', padding: '0, 10' }, ...[1, 2, 3, 4].map((n) => frame(`x${n}`, `x${n}`, undefined, '{0, 200},{0, 40}', { order: String(n) }))];
      await load([frame('a', 'list', '{0, 40},{0, 40}', '{0, 300},{0, 400}', { children: list })]);
      const heights = async () => { const all = []; for (const name of ['x1', 'x2', 'x3', 'x4']) all.push((await element(name)).box.y); return all; };
      const before = await heights();
      await select('x3', 'x4');
      await inApp((app) => app.edit.wrap('UIListLayout'));
      expect(await tree()).toBe('list(x1 x2 group(x3 x4))');
      await inApp((app) => app.edit.unwrap());
      await page.frames();
      expect(await tree()).toBe('list(x1 x2 x3 x4)');
      expect(await heights()).toEqual(before);
    });

    works('1.3 elements in a frame that is hidden keep their sizes', async () => {
      await load([frame('a', 'dialog', '{0, 100},{0, 50}', '{0, 200},{0, 100}', { visible: 'false', children: [frame('b', 'box', '{0, 10},{0, 20}', '{1, -20},{0, 40}')] })]);
      await select('dialog');
      await page.keys('Control+Shift+g');
      expect([...await numbers('box'), (await element('box')).visible]).toEqual(['{0, 110},{0, 70}', '{0, 180},{0, 40}', 'false']);
    });

    works('1.4 a group in a list keeps its place, and so does what comes out of it', async () => {
      const row = (sort, more) => frame('a', 'list', '{0, 40},{0, 40}', '{0, 600},{0, 100}', { children: [{ class: 'UIListLayout', globalid: 'l', direction: 'Horizontal', sort }, ...more] });
      const across = async (...names) => { const all = []; for (const name of names) all.push(Math.round((await element(name)).box.x)); return all; };
      await load([row('Name', ['ant', 'zebra'].map((name) => frame(name, name, undefined, '{0, 100},{1, 0}')))]);
      const before = await across('ant', 'zebra');
      await select('zebra');
      await page.keys('Control+g');
      expect(await inApp((app) => app.store.index.byAlias.get('zebra').map((node) => Math.round(app.stage.boxOf(window.CatWeb.keyOf(node)).x)))).toEqual([140, 140]);
      await undo();
      expect(await across('ant', 'zebra')).toEqual(before);
      // Shown as two, one: they come out of the group the way they lie in it
      await load([row(undefined, [frame('b', 'one', undefined, '{0, 100},{1, 0}', { order: '2' }), frame('c', 'two', undefined, '{0, 100},{1, 0}', { order: '1' })])]);
      const places = await across('one', 'two');
      await select('one', 'two');
      await page.keys('Control+g');
      expect(await across('one', 'two')).toEqual(places);
      await page.keys('Control+Shift+g');
      expect(await across('one', 'two')).toEqual(places);
    });

    works('1.5 a centered text that takes the size of its words stays on one line', async () => {
      const text = { class: 'TextLabel', globalid: 't', alias: 'text', text: 'Welcome to this place', size: 'auto', position: '{0.5, 0},{0, 50}', anchor: '0.5, 0' };
      await load([text]);
      const before = (await element('text')).box;
      await select('text');
      await page.keys('Control+g');
      const now = (await element('text')).box;
      expect([near(now.x, before.x, 1), near(now.width, before.width, 1), near(now.height, before.height, 1)]).toEqual([true, true, true]);
    });
  });

  describe('2. Moving and resizing', () => {
    works('2.1 an element from a list lands where it is dropped', async () => {
      await load([...layoutPage(), frame('f', 'free', '{0, 100},{0, 560}', '{0, 700},{0, 400}')]);
      const from = await element('three');
      const goal = await middle('free');
      await page.drag(from.middle, goal, { hold: ['Alt'] });
      expect(await tree()).toBe('panel(title go) column(one two) free(three)');
      const to = await element('three');
      expect(near(to.middle[0], goal[0]) && near(to.middle[1], goal[1]) && near(to.box.width, from.box.width)).toBe(true);
    });

    works('2.2 an element with a fixed ratio grows at every edge', async () => {
      await load([frame('a', 'box', '{0, 600},{0, 400}', '{0, 400},{0, 400}', { children: [{ class: 'UIAspectRatioConstraint', globalid: 'r', ratio: '2' }] })]);
      await page.click(await middle('box'));
      const { box } = await element('box');
      await page.drag([box.x + box.width / 2, box.y], [box.x + box.width / 2, box.y - 40], { hold: ['Alt'] });
      const now = (await element('box')).box;
      expect(near(now.height, box.height + 40) && near(now.width / now.height, 2, 0.05) && near(now.y + now.height, box.y + box.height)).toBe(true);
    });

    works('2.3 a folder moves and hides what is in it', async () => {
      await load([{ class: 'Folder', globalid: 'f', alias: 'folder', children: [frame('a', 'one', '{0, 100},{0, 100}', '{0, 200},{0, 100}'), frame('b', 'two', '{0, 400},{0, 100}', '{0, 200},{0, 100}')] }]);
      await select('folder');
      await page.keys('ArrowRight', 'Shift+ArrowDown');
      expect([(await element('one')).position, (await element('two')).position]).toEqual(['{0, 101},{0, 110}', '{0, 401},{0, 110}']);
      await page.keys(']', 'Control+d');
      await inApp((app) => app.edit.toggleVisible());
      expect(await visible('a')).toBe(true);
      await select('folder');
      await inApp((app) => app.edit.toggleVisible());
      await page.frames();
      expect(await visible('a')).toBe(false);
      expect(await inApp((app) => Object.keys(app.store.index.byAlias.get('folder')[0]).sort().join())).toBe('alias,children,class,globalid');
      expect(await problems()).toEqual([]);
    });

    works('2.4 changing the zoom ends writing on the page', async () => {
      await load(layoutPage());
      await page.doubleClick(await middle('title'));
      await page.type('Hi');
      await inApp((app) => app.stage.setZoom(1));
      expect(await page.run(() => document.querySelectorAll('.wr-text-edit').length)).toBe(0);
      expect((await element('title')).text).toBe('Hi');
      await inApp((app) => app.stage.setZoom('fit'));
    });

    works('2.5 a drag that is cancelled leaves what can be repeated alone', async () => {
      await load(layoutPage());
      await select('go');
      await page.keys('ArrowRight', 'Control+z');
      const from = await middle('go');
      await page.press(from);
      await page.mouse('mouseMoved', [from[0] + 40, from[1] + 40]);
      await page.mouse('mouseMoved', [from[0] + 60, from[1] + 50]);
      await page.keys('Escape');
      await page.release();
      expect((await element('go')).position).toBe('{0,20},{0,100}');
      await page.keys('Control+Shift+z');
      expect((await element('go')).position).toBe('{0, 21},{0, 100}');
    });
  });

  describe('3. Layers', () => {
    works('3.1 Ctrl and a click add a layer to the selection and take it away', async () => {
      await load(layoutPage());
      await inApp((app) => { app.openPanel('layers'); });
      const row = (name) => page.where('.wr-tree-row', name);
      await page.click(await row('one'));
      await page.keyDown('Control');
      await page.click(await row('two'));
      await page.click(await row('three'));
      expect(await selected()).toBe('one two three');
      await page.click(await row('two'));
      await page.keyUp('Control');
      expect(await selected()).toBe('one three');
      await page.click(await row('three'));
      expect(await selected()).toBe('three');
    });

    works('3.2 one step forward is one step, and undoing it shows', async () => {
      await load(['a', 'b', 'c'].map((id, i) => frame(id, id, `{0, ${100 + i * 20}},{0, ${100 + i * 20}}`, '{0, 300},{0, 300}')));
      const point = await inApp((app) => { const box = app.view.elementOf(window.CatWeb.keyOf(app.store.doc[2])).getBoundingClientRect(); return [box.x + 20, box.y + 20]; });
      await select('a');
      await page.keys(']');
      expect(await onTop(point)).toBe('c');
      await page.keys(']');
      expect(await onTop(point)).toBe('a');
      await undo();
      await undo();
      expect(await onTop(point)).toBe('c');
      await select('a', 'b');
      await inApp((app) => app.edit.restack('front'));
      await page.frames();
      expect(await onTop(point)).toBe('b');
    });
  });

  describe('4. Copies', () => {
    const buttonPage = () => [
      { class: 'TextButton', globalid: 'bt', alias: 'go', text: 'Go', position: '{0, 40},{0, 40}', size: '{0, 120},{0, 40}' },
      { class: 'script', globalid: 's1', alias: 'main', enabled: 'true', content: [pressed('e1', 'bt', [{ id: '31', globalid: 'x1', text: ['Set', { value: 'Text', t: 'string', l: 'property' }, 'of', { value: 'bt', t: 'object' }, 'to', { value: 'Pressed', t: 'any' }] }])] }
    ];

    works('4.1 scripts still find a button that was cut and pasted', async () => {
      await load(buttonPage());
      await select('go');
      await inApp(async (app) => { await app.edit.cut(); app.documents.paste(app.edit.clipboard); });
      expect((await element('go')).globalid).toBe('bt');
      expect(await problems()).toEqual([]);
      await inApp((app) => app.documents.paste(app.edit.clipboard));
      expect(await tree()).toBe('main go go2');
      expect((await element('go2')).globalid === 'bt').toBe(false);
    });

    works('4.2 a script that is copied with its button uses the new button', async () => {
      await load(buttonPage());
      await select('go', 'main');
      await page.keys('Control+d');
      const [copy, slots] = await inApp((app) => { const script = app.store.index.byAlias.get('main2')[0]; return [app.store.index.byAlias.get('go2')[0].globalid, [script.content[0].text[1].value, script.content[0].actions[0].text[3].value]]; });
      expect(slots).toEqual([copy, copy]);
    });

    works('4.3 copies made together get different names', async () => {
      await load([frame('a', 'box', '{0, 0},{0, 0}', '{0, 100},{0, 100}'), frame('b', 'box2', '{0, 200},{0, 0}', '{0, 100},{0, 100}')]);
      await page.keys('Control+a', 'Control+d');
      expect(await inApp((app) => app.store.doc.map((node) => node.alias).sort().join(' '))).toBe('box box2 box3 box4');
    });

    works('4.4 names inside of a copy stay when a script looks for them', async () => {
      const find = { id: '99', globalid: 'x', text: ['Find child named', { value: 'price', t: 'string' }, 'in', { value: 'c1', t: 'object' }, '→', { value: 'found', t: 'string', l: 'variable' }] };
      const card = frame('c1', 'card', '{0, 0},{0, 0}', '{0, 200},{0, 100}', { children: [{ class: 'TextLabel', globalid: 'p', alias: 'price', text: '5' }] });
      await load([card, { class: 'script', globalid: 's', alias: 'main', content: [loaded('e', [find])] }]);
      await select('card');
      await page.keys('Control+d');
      expect(await tree()).toBe('card(price) card2(price) main');
    });

    works('4.5 a pasted element never ends up inside of a button or a text', async () => {
      await load(layoutPage());
      await select('go');
      await inApp((app) => app.documents.paste('[{"class":"Frame","globalid":"n1","alias":"new"}]'));
      expect(await tree()).toBe('panel(title go new) column(one two three)');
    });
  });

  describe('5. Templates', () => {
    works('5.1 every component runs without errors', async () => {
      for (const { name } of COMPONENTS) {
        await load({ favicon: '1', title: name, background: '#111114', webcontent: [] });
        await insert(name);
        expect(await problems()).toEqual([]);
        await inApp((app) => app.toggleRun(true));
        const buttons = await inApp((app) => [...app.store.index.places.values()].filter(({ node }) => node.class.startsWith('TextButton')).map(({ node }) => node.globalid));
        for (const button of buttons) if (await visible(button)) await page.run((wanted) => { document.querySelector(`#previewCanvas [data-globalid="${CSS.escape(wanted)}"]`).click(); }, button);
        await page.frames();
        expect(await inApp((app) => app.dock.entries.filter((entry) => entry.level === 'error').map((entry) => entry.message))).toEqual([]);
      }
    });

    works('5.2 the tabs switch, also in a copy', async () => {
      await load({ favicon: '1', title: 'Tabs', background: '#111114', webcontent: [] });
      await insert('Tabs');
      await insert('Tabs');
      await inApp((app) => app.toggleRun(true));
      const shown = () => inApp((app) => app.store.index.childrenOf(null).map((tabs) => {
        const pages = tabs.children.find((node) => node.alias?.startsWith('tab_pages')).children;
        return pages.findIndex((node) => document.querySelector(`#previewCanvas [data-globalid="${CSS.escape(node.globalid)}"]`).getClientRects().length > 0) + 1;
      }).join(' '));
      const press = (box, tab) => inApp((app, i, k) => {
        const bar = app.store.index.childrenOf(null)[i].children.find((node) => node.alias?.startsWith('tab_bar'));
        document.querySelector(`#previewCanvas [data-globalid="${CSS.escape(bar.children.filter((node) => node.alias)[k].globalid)}"]`).click();
      }, box, tab).then(() => page.frames());
      expect(await shown()).toBe('1 1');
      await press(0, 1);
      expect(await shown()).toBe('2 1');
      await press(1, 2);
      expect(await shown()).toBe('2 3');
    });
  });

  describe('6. Gradients', () => {
    works('6.1 whatever is done with the stops, the gradient is one the game reads', async () => {
      await load([frame('a', 'box', '{0, 100},{0, 100}', '{0, 300},{0, 200}', { children: [{ class: 'UIGradient', globalid: 'g', gradient_color: '[[0,"ff0000"],[0.5,"00ff00"],[1,"0000ff"]]' }] })]);
      await select('box');
      const stops = () => inApp((app) => JSON.parse(app.store.index.byId.get('g').gradient_color));
      const first = await page.where('.wr-stop');
      await page.drag(first, [first[0] + 60, first[1]]);
      const moved = await stops();
      expect([moved.length, moved[0], moved.at(-1)]).toEqual([4, [0, 'ff0000'], [1, '0000ff']]);
      expect(moved[1][0] > 0.1).toBe(true);
      expect(await problems()).toEqual([]);
      await undo();
      expect(await stops()).toEqual([[0, 'ff0000'], [0.5, '00ff00'], [1, '0000ff']]);
    });

    works('6.2 a color that is none never reaches the styles', async () => {
      await load({ favicon: '1', title: 'x', background: 'url(https://example.com/x)', webcontent: [frame('a', 'box', '{0, 0},{0, 0}', '{0, 100},{0, 100}', { background_color: 'url(https://example.com/y)' })] });
      await select('box');
      await page.frames();
      expect(await page.run(() => [...document.querySelectorAll('*')].filter((el) => /url\(["']?https?:/.test(el.getAttribute('style') ?? '')).length)).toBe(0);
    });
  });

  describe('7. Settings', () => {
    works('7.1 the picture of a site has the same number in both of its keys', async () => {
      await load({ title: 'x', favicon: '1', background: '#000000', thumbnail_id: '111111', thumbnail: 'rbxassetid://111111', webcontent: [] });
      await page.click('.wr-props input[aria-label="Thumbnail"]');
      await page.keys('Control+a');
      await page.type('222222');
      await page.keys('Enter');
      expect(await inApp((app) => [app.store.doc.thumbnail_id, app.store.doc.thumbnail])).toEqual(['222222', 'rbxassetid://222222']);
      await undo();
      expect(await inApp((app) => [app.store.doc.thumbnail_id, app.store.doc.thumbnail])).toEqual(['111111', 'rbxassetid://111111']);
    });
  });
});
