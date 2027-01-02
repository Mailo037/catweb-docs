/**
 * The app in a real browser, for the tests that use it like a person: pressing, dragging
 * and typing. Every `editor….test.js` starts one with `useEditor()`.
 */

import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from './harness.js';
import { openBrowser } from './browser.js';

/** Address of the app */
export const INDEX = pathToFileURL(fileURLToPath(new URL('../index.html', import.meta.url))).href;

let browser = null;
export let page = null;

/** Opens the app before the tests of this group and closes it afterwards. */
export function useEditor() {
  beforeAll(async () => {
    browser = await openBrowser({ offline: true });
    page = browser.page;
    await page.open(INDEX);
    if (page.errors.length) throw new Error(page.errors.join('\n'));
    // The places in the tests are the ones of a whole screen; without that the page fills its window
    await page.run(() => window.__CATWEB_APP__.setScreen({ id: 'desktop' }));
  });
  afterAll(() => browser?.close());
}

/** Does something in a second window of the same browser: there, `page` and everything below stand for it. */
export async function inOtherWindow(work) {
  const first = page;
  const other = await browser.openWindow();
  const swap = async (to) => {
    page = to;
    await to.send('Page.bringToFront');
    // What the window before has written needs a moment to get here, longer on a busy computer
    await new Promise((done) => setTimeout(done, 150));
  };
  await swap(other);
  try {
    await page.open(INDEX);
    await work({ there: () => swap(other), here: () => swap(first) });
    expect(other.errors).toEqual([]);
  } finally {
    await swap(first);
    await other.close();
  }
}

/** A test that fails when anything goes wrong inside of the page. */
export const works = (name, work) => test(name, async () => {
  page.errors.length = 0;
  // The test before can have left the focus somewhere, also in a panel that is still closing
  await page.run(() => document.activeElement?.blur());
  await page.resize(1440, 900);
  await work();
  expect(page.errors).toEqual([]);
});

/* ---------------- what the page says ---------------- */

export const inApp = (fn, ...args) => page.run(`(...args) => (${fn})(window.__CATWEB_APP__, ...args)`, ...args);
/** Opens a document that doesn't run. A script opens without the objects beside it, so that all of its events can be seen. */
export const load = async (doc, mode = 'page') => {
  await inApp((app, json, wanted) => {
    app.loadDocument(json);
    if (app.view.running) app.toggleRun(false);
    app.setMode(wanted);
    const narrow = ['blocks', 'code'].includes(wanted);
    if (narrow !== Boolean(window.narrowed) && innerWidth >= 1200) {
      window.narrowed = narrow;
      app.toggleSidebar(!narrow);
    }
  }, doc, mode);
  await page.frames();
};
/** Place on the screen and properties of the element with this name. */
export const element = (alias) => inApp((app, name) => {
  const node = app.store.index.byAlias.get(name)?.[0];
  if (!node) return null;
  const { keyOf } = window.CatWeb;
  const box = app.view.elementOf(keyOf(node)).getBoundingClientRect();
  const parent = app.store.index.parentOf(keyOf(node));
  return { ...node, children: undefined, parent: parent?.alias ?? null, middle: [box.x + box.width / 2, box.y + box.height / 2], box: { x: box.x, y: box.y, width: box.width, height: box.height } };
}, alias);
export const middle = async (alias) => (await element(alias)).middle;
/** "panel(title go) column(one two)" */
export const tree = () => inApp((app) => {
  const show = (nodes) => nodes.filter((node) => node.alias).map((node) => node.alias + (node.children?.some((child) => child.alias) ? `(${show(node.children)})` : '')).join(' ');
  return show(app.store.index.childrenOf(null));
});
export const selected = () => inApp((app) => app.selection.keys.map((key) => app.store.index.node(key).alias).join(' '));
/** "0: 11 3 | 1: 12" for the open script */
export const script = () => inApp((app) => (app.store.index.node(app.scriptKey).content ?? []).map((event) => `${event.id}: ${event.actions.map((action) => action.id).join(' ')}`.trim()).join(' | '));
export const code = () => inApp((app) => app.editors.code.editor.text);
export const orders = (alias) => inApp((app, name) => app.store.index.byAlias.get(name)[0].children.filter((node) => node.alias).sort((a, b) => a.order - b.order).map((node) => node.alias).join(' '), alias);
export const undo = () => page.keys('Control+z');
/** Left part of the block whose text starts like this, where there is no slot. */
export const block = (text, place = { x: 0, y: 0.5 }) => page.where('.wr-blocks .wr-block', text, place).then(([x, y]) => [x + 5, y]);
export const slot = (text, kind) => page.until((start, wanted) => {
  const el = [...document.querySelectorAll('.wr-blocks :is(.wr-block, .wr-hat)')].find((one) => one.textContent.startsWith(start.replaceAll(' ', '')))?.querySelector(`.wr-slot.is-${wanted}`);
  const box = el?.getBoundingClientRect();
  return box && [box.x + box.width / 2, box.y + box.height / 2];
}, text, kind);
export const menu = (label) => page.click('.wr-menu .wr-menu-item', label);
export const menuLabels = () => page.run(() => [...document.querySelectorAll('.wr-menu .wr-menu-item .wr-menu-label')].map((el) => el.firstChild.textContent));

/* ---------------- documents ---------------- */

export const frame = (globalid, alias, position, size, more) => ({ class: 'Frame', globalid, alias, position, size, background_color: '#333333', ...more });
export const layoutPage = () => [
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
export const set = (globalid, name, value) => ({ id: '11', globalid, text: ['Set', { value: name, t: 'string', l: 'variable' }, 'to', { value, t: 'string', l: 'any' }] });
export const log = (globalid, value) => ({ id: '0', globalid, text: ['Log', { value, t: 'any' }] });
export const loaded = (globalid, actions, more) => ({ id: '0', globalid, text: ['When website loaded...'], actions, x: '40', y: '40', width: '350', ...more });
export const pressed = (globalid, button, actions, more) => ({ id: '1', globalid, text: ['When', { value: button, t: 'object', l: 'button' }, 'pressed...'], actions, x: '460', y: '40', width: '350', ...more });
export const scriptPage = (content = [loaded('e1', [set('x1', 'count', '0')]), pressed('e2', 'a3', [set('x2', 'count', '5')])]) => [
  ...layoutPage(), { class: 'script', globalid: 's1', alias: 'logic', enabled: 'true', content }
];
