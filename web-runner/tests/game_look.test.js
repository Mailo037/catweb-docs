/** Does the engine draw what the game draws? See game/README.md for the pages and pictures. */

import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, test } from './harness.js';
import { validateInput } from './reference_adapter.js';

const GAME = fileURLToPath(new URL('./game/', import.meta.url));
const read = (name) => fs.readFileSync(GAME + name);
const [WIDTH, HEIGHT] = [1558, 871];
let browser, page;

const draw = async (doc) => {
  page.errors.length = 0;
  await page.run((site) => window.draw(site), doc);
  // Sizes are known one frame later, and some elements are drawn again with them
  await page.frames();
  await page.frames();
  expect(page.errors).toEqual([]);
};
const site = (...webcontent) => ({ title: 'Test', favicon: '0', background: '#dddddd', webcontent });
const frame = (globalid, size, more) => ({ class: 'Frame', globalid, size, ...more });
/** [left, top, width, height] of elements inside of the page */
const boxes = (...ids) => page.run((all) => all.map((id) => {
  const { x, y, width, height } = document.querySelector(`[data-globalid="${id}"]`).getBoundingClientRect();
  return [x, y, width, height].map(Math.round);
}), ids);
const row = (list, ...sizes) => site(frame('rt', '{0, 180},{0, 110}', { children: [
  { class: 'UIListLayout', globalid: 'll', direction: 'Horizontal', ...list },
  ...sizes.map(([w, h], i) => frame(`c${i}`, `{0, ${w}},{0, ${h}}`))
] }));
const THREE = [[30, 30], [40, 20], [20, 50]];
const lefts = async () => (await boxes('c0', 'c1', 'c2')).map(([x]) => x);
const tops = async () => (await boxes('c0', 'c1', 'c2')).map(([, y]) => y);
const style = (id, ...keys) => page.run((one, names) => {
  const look = getComputedStyle(document.querySelector(`[data-globalid="${one}"]`));
  return names.map((name) => look[name]);
}, id, keys);

/**
 * Share of the picture that looks different, in percent. Compared at half the size, because the
 * edges in the pictures of the game are softer.
 */
const difference = async (name) => {
  const ours = `data:image/png;base64,${(await page.picture()).toString('base64')}`;
  const game = `data:image/webp;base64,${read(`${name}.webp`).toString('base64')}`;
  return page.run(async (urls, width, height) => {
    const [a, b] = await Promise.all(urls.map(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const pen = canvas.getContext('2d');
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(image, 0, 0, width, height);
      return pen.getImageData(0, 0, width, height).data;
    }));
    const isNear = (one, other, x, y) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [from, to] = [(y * width + x) * 4, ((y + dy) * width + x + dx) * 4];
          if ([0, 1, 2].every((c) => Math.abs(one[from + c] - other[to + c]) <= 40)) return true;
        }
      }
      return false;
    };
    let wrong = 0;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        if (x > 750 && y < 30) continue; // the full screen button of the editor
        if (!isNear(a, b, x, y) || !isNear(b, a, x, y)) wrong++;
      }
    }
    return wrong / (width * height) * 100;
  }, [ours, game], WIDTH >> 1, HEIGHT >> 1);
};

describe('The look of the game', () => {
  beforeAll(async () => {
    browser = await openBrowser({ width: WIDTH, height: HEIGHT, offline: true });
    page = browser.page;
    await page.open(pathToFileURL(`${GAME}sheet.html`).href);
    await page.until(() => window.draw);
  });
  afterAll(() => browser?.close());

  for (const [i, name] of ['styles', 'layout'].entries()) {
    test(`1.${i + 1} ${name}: the picture is the one of the game`, async () => {
      await draw(JSON.parse(read(`${name}.json`)));
      expect(await difference(name)).toBeLessThan(0.5);
    });
  }

  test('1.3 what the game imported, the validator accepts too', async () => {
    for (const name of ['styles', 'layout', 'text', 'images', 'mixed', 'defaults']) {
      const doc = JSON.parse(read(`${name}.json`));
      await draw(doc);
      // The game takes a colour without its #, but it isn't written like that anywhere else
      const errors = validateInput(JSON.stringify(doc)).errors.filter((error) => error.code !== 'INVALID_HEX_COLOR');
      expect([name, errors]).toEqual([name, []]);
    }
  });

  test('2.1 an element without keys is white, 100 x 100, and a text says Text at the top left', async () => {
    await draw(site({ class: 'Frame', globalid: 'fr' }, { class: 'TextLabel', globalid: 'tl' }, { class: 'TextBox', globalid: 'tb' }, { class: 'ImageLabel', globalid: 'im' }));
    expect(await boxes('fr', 'tl', 'im')).toEqual([[0, 0, 100, 100], [0, 0, 100, 100], [0, 0, 100, 100]]);
    expect(await style('fr', 'backgroundColor', 'zIndex')).toEqual(['rgb(255, 255, 255)', '0']);
    expect(await style('im', 'backgroundColor')).toEqual(['rgb(255, 255, 255)']);
    expect(await style('tl', 'fontSize', 'color', 'textAlign')).toEqual(['14px', 'rgb(0, 0, 0)', 'left']);
    expect(await page.run(() => [document.querySelector('[data-globalid="tl"]').textContent, document.querySelector('[data-globalid="tb"] textarea, [data-globalid="tb"] input, textarea, input')?.value])).toEqual(['Text', '']);
  });

  test('2.2 a list has a gap of 5 pixels, and corners a radius of a tenth', async () => {
    await draw(row({}, ...THREE));
    expect(await lefts()).toEqual([0, 35, 80]);
    await draw(site(frame('fr', '{0, 200},{0, 100}', { children: [{ class: 'UICorner', globalid: 'uc' }] })));
    expect(await style('fr', 'borderTopLeftRadius')).toEqual(['10px']);
  });

  test('2.3 an automatic side without its other side is 0 there', async () => {
    await draw(site(frame('ay', 'auto_y', { children: [frame('c1', '{0, 50},{0, 40}')] }), frame('ax', 'auto_x', { children: [frame('c2', '{0, 50},{0, 40}')] })));
    expect((await boxes('ay', 'ax')).map(([, , w, h]) => [w, h])).toEqual([[0, 40], [50, 0]]);
  });

  test('3.1 SpaceAround and SpaceEvenly go down to the padding of the list, then stay in the middle', async () => {
    await draw(row({ horizontal_flex: 'SpaceAround' }, ...THREE));
    expect(await lefts()).toEqual([15, 75, 145]);
    await draw(row({ horizontal_flex: 'SpaceAround', padding: '0, 40' }, ...THREE));
    expect(await lefts()).toEqual([5, 75, 155]);
    await draw(row({ horizontal_flex: 'SpaceEvenly' }, ...THREE));
    expect(await lefts()).toEqual([23, 75, 138]);
  });

  test('3.2 alignment_item_line lines elements up with the highest one', async () => {
    await draw(row({ alignment_item_line: 'End' }, ...THREE));
    expect(await tops()).toEqual([20, 30, 0]);
    await draw(row({ alignment_item_line: 'Center', alignment_vertical: 'Bottom' }, ...THREE));
    expect(await tops()).toEqual([70, 75, 60]);
  });

  test('4.1 content is cut off at the box, not at round corners, and never while it is turned', async () => {
    const big = (more, corner) => site(frame('fr', '{0, 100},{0, 100}', { canvas: 'true', ...more, children: [...corner ? [{ class: 'UICorner', globalid: 'uc', radius: '0, 40' }] : [], { class: 'TextButton', globalid: 'ch', size: '{0, 300},{0, 300}' }] }));
    const hit = (x, y) => page.run((...at) => document.elementFromPoint(...at)?.closest('[data-globalid]')?.dataset.globalid ?? null, x, y);
    await draw(big({}, true));
    expect([await hit(2, 2), await hit(150, 50)]).toEqual(['ch', null]);
    await draw(big({ rotation: '10' }, false));
    expect(await hit(200, 100)).toBe('ch');
  });

  test('4.2 without a canvas a ScrollingFrame cuts off, but doesn’t scroll', async () => {
    const scroller = (more) => site({ class: 'ScrollingFrame', globalid: 'sf', size: '{0, 100},{0, 100}', ...more, children: [frame('ch', '{0, 50},{0, 300}')] });
    await draw(scroller({}));
    expect(await style('sf', 'overflowY')).toEqual(['hidden']);
    await draw(scroller({ canvassize: '{0, 0},{2, 0}' }));
    expect(await style('sf', 'overflowY')).toEqual(['auto']);
  });

  test('5.1 wrapped text loses whole lines, a single line ends at a word', async () => {
    const text = (more) => site({ class: 'TextLabel', globalid: 'tl', size: '{0, 120},{0, 50}', font_size: '20', text: 'The quick brown fox jumps over the lazy dog', ...more });
    const shown = () => page.run(() => { const el = document.querySelector('.cw-text'); return [el.textContent, Math.round(el.getBoundingClientRect().height)]; });
    await draw(text());
    expect(await shown()).toEqual(['The quick brown fox jumps over the lazy dog', 40]);
    await draw(text({ wrap: 'false' }));
    expect((await shown())[0]).toMatch(/^The( quick)?…$/);
    await draw(text({ wrap: 'false', truncate: 'None' }));
    expect((await shown())[0]).toBe('The quick brown fox jumps over the lazy dog');
  });

  test('5.2 a colour may miss its #, and its transparency doesn’t count', async () => {
    await draw(site(frame('a1', '{0, 9},{0, 9}', { background_color: '00ff00' }), frame('a2', '{0, 9},{0, 9}', { background_color: '#ff000080' })));
    expect([...await style('a1', 'backgroundColor'), ...await style('a2', 'backgroundColor')]).toEqual(['rgb(0, 255, 0)', 'rgb(255, 0, 0)']);
  });
});
