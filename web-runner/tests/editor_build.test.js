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
/** Middle of elements on the page, in page pixels */
const places = (...names) => inApp((app, list) => list.map((name) => {
  const box = app.stage.boxOf(window.CatWeb.keyOf(app.store.index.byAlias.get(name)[0]));
  return `${Math.round(box.x + box.width / 2)},${Math.round(box.y + box.height / 2)} ${Math.round(box.width)}x${Math.round(box.height)}`;
}), names);
/** The same places, up to a pixel that rounding takes */
const alike = (one, two) => one.every((text, i) => { const [a, b] = [text, two[i]].map((place) => place.split(/[ ,x]/)); return a.every((n, j) => near(n, b[j], 1)); });
const top = async (alias) => (await onTop(await middle(alias)));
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
      expect(await inApp((app) => app.store.index.byAlias.get('zebra').map((node) => Math.round(app.stage.boxOf(window.CatWeb.keyOf(node)).x)))).toEqual([145, 145]);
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

    works('1.6 only a frame with something in it can be taken away', async () => {
      const corner = (id) => ({ class: 'UICorner', globalid: id });
      const button = (id, alias, more = []) => ({ class: 'TextButton', globalid: id, alias, text: alias, position: '{0, 20},{0, 20}', size: '{0, 120},{0, 40}', children: [corner(`${id}c`), ...more] });
      await load([
        frame('f1', 'card', '{0, 40},{0, 40}', '{0, 300},{0, 200}', { children: [button('b1', 'save'), button('b2', 'cancel')] }),
        frame('f2', 'other', '{0, 400},{0, 40}', '{0, 300},{0, 200}', { children: [button('b3', 'buy', [{ class: 'ImageLabel', globalid: 'i', alias: 'icon' }])] }),
        frame('f3', 'empty', '{0, 800},{0, 40}', '{0, 300},{0, 200}', { children: [] })
      ]);
      await select('card', 'other');
      await page.keys('Control+Shift+g');
      expect([await tree(), await selected()]).toEqual(['save cancel buy(icon) empty', 'save cancel buy']);
      await page.keys('Control+Shift+g');
      await select('empty');
      await page.keys('Control+Shift+g');
      expect(await tree()).toBe('save cancel buy(icon) empty');
      await select('buy');
      expect(await inApp((app) => app.elementMenu().some((item) => item?.label === 'Take out of the frame'))).toBe(false);
    });

    works('1.7 what is in front stays in front', async () => {
      const photo = (more) => frame('p', 'photo', '{0, 100},{0, 200}', '{0, 600},{0, 400}', more);
      await load([frame('t', 'title', '{0, 100},{0, 50}', '{0, 300},{0, 60}'), photo(), frame('c', 'caption', '{0, 150},{0, 500}', '{0, 200},{0, 50}')]);
      await select('title', 'caption');
      await page.keys('Control+g');
      expect([await tree(), await top('caption')]).toEqual(['photo group(title caption)', 'c']);
      await load([frame('a', 'chip', '{0, 150},{0, 250}', '{0, 100},{0, 40}', { z_index: '10' }), frame('b', 'chip2', '{0, 300},{0, 250}', '{0, 100},{0, 40}', { z_index: '10' }), photo({ z_index: '5' })]);
      await select('chip', 'chip2');
      await page.keys('Control+g');
      expect([await top('chip'), await top('chip2')]).toEqual(['a', 'b']);
      // One layer around several: what is in it keeps the order it had, and nothing gets in front of the rest
      const inner = [frame('a', 'chip', '{0, 0},{0, 0}', '{0, 100},{0, 40}', { z_index: '7' }), frame('b', 'chip2', '{0, 0},{0, 0}', '{0, 100},{0, 40}')];
      await load([frame('g', 'bar', '{0, 150},{0, 250}', '{0, 200},{0, 40}', { children: inner }), frame('o', 'cover', '{0, 150},{0, 250}', '{0, 40},{0, 40}')]);
      await select('bar');
      await page.keys('Control+Shift+g');
      expect([await tree(), await top('chip2'), await top('cover')]).toEqual(['chip2 chip cover', 'a', 'o']);
      // Also when something in it has no look
      for (const nothing of [{ class: 'script', globalid: 's', alias: 'code', content: [] }, { class: 'Folder', globalid: 's', alias: 'code', children: [] }]) {
        await load([frame('g', 'bar', '{0, 150},{0, 250}', '{0, 200},{0, 40}', { children: [...inner, nothing] })]);
        await select('bar');
        await page.keys('Control+Shift+g');
        expect(await top('chip2')).toBe('a');
      }
    });

    works('1.8 a scroll area keeps the size of its content', async () => {
      const area = frame('s', 'feed', '{0, 200},{0, 200}', '{0, 500},{0, 300}', { class: 'ScrollingFrame', canvassize: '{0, 0},{2, 0}', children: [frame('m', 'post', '{0, 10},{0.5, 0}', '{0, 400},{0.1, 0}')] });
      await load([area, frame('b', 'box', '{0, 900},{0, 200}', '{0, 600},{0, 500}')]);
      const before = await places('feed', 'post');
      await select('feed');
      await page.keys('Control+g');
      await page.frames();
      expect(await places('feed', 'post')).toEqual(before);
      await page.keys('Control+Shift+g');
      await page.frames();
      expect(await places('feed', 'post')).toEqual(before);
      await select('feed', 'box');
      await page.keys('Control+g');
      await page.frames();
      expect(await places('feed', 'post')).toEqual(before);
      await inApp((app) => { const [feed, box] = ['feed', 'box'].map((name) => window.CatWeb.keyOf(app.store.index.byAlias.get(name)[0])); app.panels.layers._move([feed], { parent: box, position: 0 }); });
      await page.frames();
      expect([await tree(), await places('feed', 'post')]).toEqual(['group(box(feed(post)))', before]);
    });

    works('1.9 the others in a list stay when one with a fixed ratio gets a frame', async () => {
      const icon = (id) => frame(id, id, undefined, '{1, 0},{1, 0}', { children: [{ class: 'UIAspectRatioConstraint', globalid: `${id}r`, ratio: '1' }] });
      await load([frame('r', 'row', '{0, 100},{0, 100}', '{0, 1000},{0, 200}', { children: [{ class: 'UIListLayout', globalid: 'l', direction: 'Horizontal', padding: '0, 10' }, icon('i1'), icon('i2'), icon('i3')] })]);
      const before = await places('i1', 'i2', 'i3');
      await select('i1');
      await page.keys('Control+g');
      expect(await places('i1', 'i2', 'i3')).toEqual(before);
    });

    works('1.10 elements stay where a list or grid has put them when it goes', async () => {
      const kids = ['k0', 'k1', 'k2'].map((id) => frame(id, id, undefined, '{1, 0},{0, 60}'));
      const holder = (layout) => [frame('f', 'list', '{0, 100},{0, 100}', '{0, 500},{0, 400}', { children: [layout, ...kids] })];
      for (const layout of [{ class: 'UIListLayout', globalid: 'l', padding: '0, 10' }, { class: 'UIGridLayout', globalid: 'l', size: '{0, 150},{0, 90}', padding: '0, 0' }]) {
        await load(holder(layout));
        const before = await places('k0', 'k1', 'k2');
        await select('list');
        await page.click('.wr-props .wr-segmented button', 'Free');
        await page.frames();
        expect(await places('k0', 'k1', 'k2')).toEqual(before);
        expect((await element('k1')).size).toBe(layout.class === 'UIGridLayout' ? '{0, 150},{0, 90}' : '{1, 0},{0, 60}');
        await undo();
        await inApp((app) => { app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('l'))]); });
        await page.keys('Delete');
        expect(await places('k0', 'k1', 'k2')).toEqual(before);
      }
    });

    works('1.11 in and out of something rotated nothing moves', async () => {
      const kid = frame('k', 'kid', '{0, 200},{0, 200}', '{0, 100},{0, 60}');
      const holder = (rotation, children = []) => frame('g', 'holder', '{0, 900},{0, 300}', '{0, 600},{0, 300}', { rotation, children });
      for (const rotation of ['30', '90', '180']) {
        await load([kid, holder(rotation)]);
        const [before] = await places('kid');
        await inApp((app) => { const [own, into] = ['kid', 'holder'].map((name) => window.CatWeb.keyOf(app.store.index.byAlias.get(name)[0])); app.panels.layers._move([own], { parent: into, position: 0 }); });
        await page.frames();
        expect([await tree(), alike(await places('kid'), [before]), (await element('kid')).rotation]).toEqual(['holder(kid)', true, `-${rotation}`]);
        await load([holder(rotation, [frame('k', 'kid', '{0, 20},{0, 20}', '{0, 200},{0, 100}', { children: [frame('d', 'dot', '{0, 10},{0, 10}', '{0, 40},{0, 40}')] }), frame('o', 'other', '{0, 300},{0, 150}', '{0, 100},{0, 60}')])]);
        const inside = await places('kid', 'dot', 'other');
        await select('kid', 'other');
        await page.keys('Control+g');
        expect(alike(await places('kid', 'dot', 'other'), inside)).toBe(true);
        await undo();
        await select('holder');
        await page.keys('Control+Shift+g');
        expect([alike(await places('kid', 'dot', 'other'), inside), (await element('kid')).rotation]).toEqual([true, rotation]);
      }
    });

    works('1.12 text that fits an element which fits its text is as large as the limits allow', async () => {
      await load([{ class: 'TextLabel', globalid: 't', alias: 'text', text: 'Welcome', font_size: 'scaled', size: 'auto', position: '{0, 100},{0, 100}', children: [{ class: 'UISizeConstraint', globalid: 'l', max_size: 'inf, 60' }] }]);
      await page.frames();
      const [before] = await places('text');
      expect(near(Number(before.split('x')[1]), 60, 2)).toBe(true);
      await select('text');
      await page.keys('ArrowRight', 'ArrowLeft');
      await page.frames();
      expect(await places('text')).toEqual([before]);
    });

    works('1.13 a text keeps its size in a group that is just as wide', async () => {
      // Letters move closer to the space next to them: words measured alone are wider than the line
      await load([{ class: 'TextLabel', globalid: 't', alias: 'text', text: 'Welcome, {user}! To Yours, Tom', font_weight: 'Heavy', font_size: 'scaled', size: 'auto', position: '{0.5, 0},{0, 100}', anchor: '0.5, 0', children: [{ class: 'UITextSizeConstraint', globalid: 'l', max_text_size: '70' }] }]);
      await page.frames();
      const before = await places('text');
      await select('text');
      await page.keys('Control+g');
      await page.frames();
      expect([await tree(), await places('text')]).toEqual(['group(text)', before]);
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

    works('2.6 sections of a page with a list are sorted, not put into each other', async () => {
      await load([{ class: 'UIListLayout', globalid: 'l' }, ...['s1', 's2', 's3'].map((id) => frame(id, id, undefined, '{0, 900},{0, 250}'))]);
      const [x, y] = await middle('s2');
      await page.drag(await middle('s1'), [x, y + 40], { hold: ['Alt'] });
      expect([await tree(), (await places('s1', 's2', 's3')).map((place) => place.split(/[, ]/)[1])]).toEqual(['s1 s2 s3', ['380', '125', '635']]);
    });

    works('2.7 a list with several lines takes elements in every line', async () => {
      const names = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
      const list = (more) => [frame('f', 'list', '{0, 100},{0, 100}', '{0, 700},{0, 700}', { children: [{ class: 'UIListLayout', globalid: 'l', padding: '0, 10', wrap_list: 'true', ...more }, ...names.map((id, i) => frame(id, id, undefined, '{0, 200},{0, 100}', { order: String(i + 1), visible: i === 1 && more.hides ? 'false' : 'true' }))] })];
      const order = () => inApp((app) => app.store.index.byAlias.get('list')[0].children.filter((node) => node.alias).sort((a, b) => a.order - b.order).map((node) => node.alias).join(' '));
      await load(list({ direction: 'Horizontal' }));
      const [x, y] = await middle('c4');
      await page.drag(await middle('c0'), [x + 30, y], { hold: ['Alt'] });
      expect(await order()).toBe('c1 c2 c3 c4 c0 c5 c6');
      await load(list({ direction: 'Horizontal' }));
      const [left, line] = await middle('c3');
      await page.drag(await middle('c6'), [left - 30, line], { hold: ['Alt'] });
      expect(await order()).toBe('c0 c1 c2 c6 c3 c4 c5');
    });

    works('2.8 a hidden element of a list doesn’t shift the place of a drop', async () => {
      await load([frame('f', 'list', '{0, 100},{0, 100}', '{0, 300},{0, 700}', { children: [{ class: 'UIListLayout', globalid: 'l' }, ...['c0', 'c1', 'c2', 'c3'].map((id, i) => frame(id, id, undefined, '{0, 200},{0, 100}', { order: String(i + 1), ...(i === 0 ? { visible: 'false' } : {}) }))] })]);
      const [x, y] = await middle('c2');
      await page.drag(await middle('c1'), [x, y + 20], { hold: ['Alt'] });
      expect(await inApp((app) => app.store.index.byAlias.get('list')[0].children.filter((node) => node.alias).sort((a, b) => a.order - b.order).map((node) => node.alias).join(' '))).toBe('c0 c2 c1 c3');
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
      // Back where it was, and the second one beside it
      expect(await tree()).toBe('go go2 main');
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

    works('4.6 what was cut comes back to where it was', async () => {
      const icon = { class: 'ImageLabel', globalid: 'i', alias: 'icon', position: '{0, 10},{0, 10}', size: '{0, 20},{0, 20}' };
      await load([{ class: 'TextButton', globalid: 'b', alias: 'buy', text: 'Buy', position: '{0, 300},{0, 300}', size: '{0, 200},{0, 60}', children: [icon, frame('o', 'other', '{0, 60},{0, 10}', '{0, 20},{0, 20}')] }]);
      const cutAndPaste = async () => { await inApp(async (app) => { await app.edit.cut(); app.documents.paste(app.edit.clipboard); }); };
      await select('icon');
      await cutAndPaste();
      expect(await tree()).toBe('buy(icon other)');
      await load([frame('a', 'frame', '{0, 100},{0, 100}', '{0, 400},{0, 400}', { children: [frame('b', 'frame2', '{0, 10},{0, 10}', '{0, 100},{0, 100}')] }), frame('c', 'last', '{0, 600},{0, 100}', '{0, 100},{0, 100}')]);
      await select('frame2');
      await cutAndPaste();
      expect(await tree()).toBe('frame(frame2) last');
      // Somewhere else as soon as something else is selected
      await select('frame2');
      await inApp(async (app) => { await app.edit.cut(); app.selection.set([window.CatWeb.keyOf(app.store.index.byAlias.get('last')[0])]); app.documents.paste(app.edit.clipboard); app.documents.paste(app.edit.clipboard); });
      expect(await tree()).toBe('frame last(frame2 frame3)');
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

    works('6.3 the Delete key takes away the stop, never the element', async () => {
      const stops = () => inApp((app) => { const node = app.store.index.byId.get('g'); return node && [JSON.parse(node.gradient_color).length, JSON.parse(node.gradient_transparency).length]; });
      const open = async () => {
        await load([frame('a', 'box', '{0, 100},{0, 100}', '{0, 300},{0, 200}', { children: [{ class: 'UIGradient', globalid: 'g', gradient_color: '[[0,"ff0000"],[0.5,"00ff00"],[1,"0000ff"]]', gradient_transparency: '[[0,0],[0.5,0.5],[1,0]]' }] })]);
        await select('box');
        await page.frames();
      };
      const stop = (bar) => page.where(`${bar ? '.wr-prop.is-wide ~ ' : ''}.wr-prop.is-wide .wr-stop ~ .wr-stop`);
      for (const [bar, left] of [[0, [2, 3]], [1, [3, 2]]]) {
        await open();
        await page.click(await stop(bar));
        await page.keys('Delete', 'Delete', 'Backspace');
        expect(await stops()).toEqual(left);
        await open();
        const [x, y] = await stop(bar);
        await page.drag([x, y], [x + 12, y]);
        await page.keys('Backspace', 'Backspace');
        expect(await stops()).toEqual(left);
      }
      // The same while a color is picked
      await open();
      await page.click('.wr-props .wr-select.is-color');
      await page.click('.wr-popover .wr-color-area');
      await page.keys('Delete');
      expect(await tree()).toBe('box');
      await page.keys('Escape');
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

  describe('8. Several elements at once', () => {
    const input = (name) => `.wr-props input[aria-label="${name}"]`;
    const each = (key) => inApp((app, name) => app.selection.keys.map((item) => app.store.index.node(item)[name]), key);

    works('8.1 a step changes each of them by the same', async () => {
      await load([100, 300, 500].map((x, i) => frame(`f${i}`, `f${i}`, `{${i / 10}, ${x}},{0, 100}`, `{0, ${100 + i * 20}},{0, 60}`, { rotation: String(i * 10) })));
      await page.keys('Control+a');
      await page.click(input('X in pixels'));
      await page.keys('ArrowUp', 'ArrowUp', 'ArrowDown');
      expect(await each('position')).toEqual(['{0, 101},{0, 100}', '{0.1, 301},{0, 100}', '{0.2, 501},{0, 100}']);
      await page.click(input('Width in pixels'));
      await page.keys('Shift+ArrowDown');
      expect(await each('size')).toEqual(['{0, 90},{0, 60}', '{0, 110},{0, 60}', '{0, 130},{0, 60}']);
      await page.click(input('Rotation'));
      await page.keys('ArrowUp');
      expect(await each('rotation')).toEqual(['1', '11', '21']);
      const label = await page.where('.wr-props .wr-number-label', 'X');
      await page.drag(label, [label[0] + 20, label[1]]);
      expect(await each('position')).toEqual(['{0.1, 101},{0, 100}', '{0.2, 301},{0, 100}', '{0.3, 501},{0, 100}']);
      await page.click(input('X in pixels'));
      await page.keys('Control+a');
      await page.type('7');
      await page.keys('Enter');
      expect(await each('position')).toEqual(['{0.1, 7},{0, 100}', '{0.2, 7},{0, 100}', '{0.3, 7},{0, 100}']);
    });

    works('8.2 one part of a size leaves the others as they are', async () => {
      const area = (id, canvassize) => frame(id, id, '{0, 100},{0, 100}', '{0, 200},{0, 200}', { class: 'ScrollingFrame', canvassize });
      await load([area('a', '{0, 0},{2, 40}'), area('b', '{0, 0},{0, 1500}')]);
      await page.keys('Control+a');
      await page.click(input('Content size Y in percent'));
      await page.type('300');
      await page.keys('Enter');
      expect(await each('canvassize')).toEqual(['{0, 0},{3, 40}', '{0, 0},{3, 1500}']);
    });
  });
});
