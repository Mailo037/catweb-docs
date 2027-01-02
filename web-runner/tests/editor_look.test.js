/**
 * Test Suite: how the window looks and answers
 * Sizes, contrast, fading, focus and the layout of narrow windows, in a real browser.
 */

import { describe, expect } from './harness.js';
import {
  page, useEditor, works, inApp, load, element, middle, tree, selected, code, undo, slot, menu, menuLabels, frame, layoutPage, set, log, loaded, pressed, scriptPage, script
} from './editor_page.js';

/* ---------------- sizes of the window ---------------- */

/** What the system says: { 'prefers-color-scheme': 'light' } */
const system = (features) => page.send('Emulation.setEmulatedMedia', { features: Object.entries(features).map(([name, value]) => ({ name, value })) });
/** Works in a window of this size, with short fades, so that there is nothing to wait for. */
const inSize = (width, height, touch) => async (work) => {
  await system({ 'prefers-reduced-motion': 'reduce' });
  await page.resize(width, height, { touch });
  await page.frames();
  try {
    await work();
  } finally {
    await page.resize(1440, 900);
    await system({});
    await page.until(() => innerWidth === 1440);
    await page.frames(); // the app answers to the new size one frame later
  }
};
const phone = inSize(390, 844, true);
const tablet = inSize(820, 1180, true);

/* ---------------- what can be seen ---------------- */

const box = (selector) => page.until((css) => {
  const el = document.querySelector(css);
  const { x, y, width, height, right, bottom } = el?.getBoundingClientRect() ?? {};
  return el && { x, y, width, height, right, bottom };
}, selector);
/** Is it there? What fades in counts from its first frame on, when it still has no opacity. */
const shown = (selector) => page.run((css) => {
  const el = document.querySelector(css);
  const fades = document.getAnimations().some((one) => one.playState === 'running' && one.effect.target?.contains(el));
  return Boolean(el?.checkVisibility({ visibilityProperty: true, opacityProperty: !fades }) && el.offsetWidth);
}, selector);
const hasClass = (name) => inApp((app, wanted) => app.app.classList.contains(wanted), name);
/** Waits until nothing moves any more. */
const still = () => page.until(() => document.getAnimations().every((one) => one.playState !== 'running'));
/** What fades or moves right now, as "opacity on wr-side" */
const moving = () => page.run(() => document.getAnimations().filter((one) => one.playState === 'running').map((one) => {
  const what = one.transitionProperty ?? Object.keys(one.effect.getKeyframes()[0]).filter((key) => ['opacity', 'transform'].includes(key)).join();
  return `${what} on ${one.effect.target.className}`;
}));
/** Opens "Open" with one of its tabs. */
const start = async (tab) => {
  await page.click('.wr-doc');
  await menu('New');
  if (tab) await page.click('.wr-dialog .wr-tabs button', tab);
  await still();
};
const closeDialog = async () => {
  await page.keys('Escape');
  await page.until(() => !document.querySelector('.wr-dialog'));
};

/** Everything that can be pressed, and is lower or narrower than 40 px for a finger. */
const smallTargets = () => page.run(() => {
  const small = [];
  const layers = '.wr-shade, .wr-side, .wr-side-shade, .wr-menu, .wr-dialog, .wr-toast';
  for (const el of document.querySelectorAll('button, input, textarea, [role=switch], [role=slider], .wr-row[tabindex], .wr-dock-grip')) {
    // The page and the blocks can be made larger, and a drawing of a block is one button
    if (el.disabled || el.closest('.wr-canvas, .wr-blocks, .wr-palette-item *, .wr-thumb') || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const at = el.getBoundingClientRect();
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    const hits = (px, py) => { const hit = document.elementFromPoint(px, py); return Boolean(hit) && (el.contains(hit) || Boolean(hit.closest('label')?.contains(el))); };
    if (!hits(x, y)) {
      const top = document.elementFromPoint(x, y)?.closest(layers);
      if (top && !top.contains(el)) continue;
    }
    // The properties are flatter, because there are many of them below each other
    const least = el.closest('.wr-props, .wr-props-head') ? 28 : 39;
    if ([[-19.5, 0], [19.5, 0], [0, -19.5], [0, 19.5]].every(([dx, dy]) => hits(x + dx, y + dy))) continue;
    const reach = (dx, dy) => { let n = 0; while (n < 24 && hits(x + dx * (n + 0.5), y + dy * (n + 0.5))) n += 0.5; return n; };
    const width = reach(-1, 0) + reach(1, 0);
    const height = reach(0, -1) + reach(0, 1);
    if (width < least || height < least) small.push(`${el.className} "${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 24)}" ${width}x${height}`);
  }
  return small;
});

/** Colours as the browser mixes them. Runs in the page. */
const COLORS = `{
  const pixel = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  /** Colours on top of each other, from the back to the front, as [colour, opacity] */
  const paint = (...layers) => {
    for (const [color, opacity = 1] of [['#000'], ...layers]) {
      pixel.globalAlpha = opacity;
      pixel.fillStyle = color;
      pixel.fillRect(0, 0, 1, 1);
    }
    return pixel.getImageData(0, 0, 1, 1).data;
  };
  const light = ([r, g, b]) => { const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
  window.contrastOf = (text, ...behind) => {
    const [a, b] = [light(paint(...behind, text)), light(paint(...behind))].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  };
}`;
const width = (selector) => page.run((css) => Math.round(document.querySelector(css).getBoundingClientRect().width), selector);
/** Text on the screen with less than 4.5 between it and what is behind it. */
const weakText = () => page.run(() => {
  const weak = new Set();
  for (const el of document.querySelectorAll('.wr-app *, .wr-menu *, .wr-dialog *, .wr-toast *')) {
    const text = [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data.trim()).join('');
    if (!text || el.closest('.wr-canvas, .wr-thumb, .wr-code-input, :disabled') || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const behind = [];
    let opacity = 1;
    for (let at = el; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      behind.unshift([style.backgroundColor]);
      opacity *= Number(style.opacity);
    }
    const contrast = window.contrastOf([getComputedStyle(el).color, opacity], ...behind);
    if (contrast < 4.5) weak.add(`${el.className || el.parentElement.className} "${text.slice(0, 24)}" ${contrast.toFixed(2)}`);
  }
  return [...weak];
});
const theme = (name) => inApp((app, wanted) => app.setTheme(wanted), name);

/** Frames inside of each other: d1(d2(d3…)) */
const nested = (levels) => {
  let node = null;
  for (let i = levels; i > 0; i--) node = frame(`n${i}`, `layer_on_level_${i}`, undefined, '{1,-10},{1,-10}', { children: node ? [node] : [] });
  return [node];
};
/** Warnings, errors, something that is off, and a name that is too long for a list. */
const troublePage = () => [
  ...scriptPage([loaded('e1', [log('x1', 'Hello'), { id: '1', globalid: 'x2', text: ['Warn', { value: 'Careful', t: 'any' }] }, { id: '2', globalid: 'x3', text: ['Error', { value: 'Broken', t: 'any' }] }]), pressed('e2', 'a3', [set('x4', 'count', '5'), set('x5', '', '')])]),
  frame('q1', 'the_name_of_this_element_is_far_too_long_for_a_list', 'nowhere', '{0,50},{0,50}', { visible: 'false' }),
  { class: 'script', globalid: 's2', alias: 'sleeping', enabled: 'false', content: [] }
];

describe('The look', () => {
  useEditor();

  describe('1. Dialogs', () => {
    works('1.1 fits every dialog into a phone', () => phone(async () => {
      await load(scriptPage([loaded('e1', []), pressed('e2', 'a3', []), pressed('e3', 'a3', [])]));
      const fits = async () => {
        await still();
        const { x, y, right, bottom } = await box('.wr-dialog');
        expect([x >= 8, y >= 8, right <= 382, bottom <= 836]).toEqual([true, true, true, true]);
        expect(await page.run(() => {
          const { x: left, right: end } = document.querySelector('.wr-dialog').getBoundingClientRect();
          return [...document.querySelectorAll('.wr-dialog :is(button, p, h3, kbd, .wr-thumb, .wr-snippet)')].filter((el) => { const at = el.getBoundingClientRect(); return at.width && (at.x < left || at.right > end); }).map((el) => el.textContent);
        })).toEqual([]);
      };
      for (const tab of ['New', 'Your sites', 'Examples']) {
        await start(tab);
        await fits();
        await page.tap('.wr-dialog [aria-label="Close"]');
        await page.until(() => !document.querySelector('.wr-dialog'));
      }
      for (const name of ['Shortcuts', 'Use it from a script']) {
        await page.tap('[aria-label="More"]');
        if (name !== 'Shortcuts') await page.tap('.wr-menu-item', 'Help');
        await page.tap('.wr-menu-item', name);
        await fits();
        await closeDialog();
      }
      await inApp((app) => { app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('s1'))]); app.setMode('page'); });
      await page.tap('.wr-phone-bar button', 'Objects');
      await still();
      await page.where('.wr-tree-row.is-selected').then((at) => page.swipe(at, at, { hold: 540 }));
      await page.tap('.wr-menu-item', 'Delete');
      await fits();
      await closeDialog();
      await inApp((app) => app.toggleSidebar(false));
    }));

    works('1.2 draws the templates as wide as their cards', () => phone(async () => {
      await start('New');
      expect(await page.run(() => [...document.querySelectorAll('.wr-thumb')].every((el) => Math.abs(el.firstElementChild.getBoundingClientRect().width - el.clientWidth) < 1))).toBe(true);
      await closeDialog();
    }));

    works('1.3 removes a remembered site with the keyboard or its menu, and takes that back', async () => {
      for (const name of ['One', 'Two']) await inApp((app, title, json) => { app.documents.open({ title, favicon: '1', background: '#000000', webcontent: json }, { edit: true, edited: true }); app.documents.keep(); }, name, [frame('k1', name, '{0,0},{0,0}', '{0,9},{0,9}')]);
      const names = () => page.run(() => [...document.querySelectorAll('.wr-dialog .wr-row .wr-row-label')].map((el) => el.textContent));
      await start('Your sites');
      const before = await names();
      expect(before.slice(0, 2)).toEqual(['Two', 'One']);
      await page.run(() => document.querySelector('.wr-dialog .wr-row [aria-label="Remove"]').focus());
      await page.keys('Enter');
      expect(await names()).toEqual(before.slice(1));
      expect(await page.run(() => document.activeElement.textContent.startsWith('One'))).toBe(true);
      await page.click('.wr-toast button', 'Undo');
      expect(await names()).toEqual(before);
      await page.click('.wr-dialog .wr-row', 'One', { button: 'right' });
      expect(await menuLabels()).toEqual(['Open', 'Remove from this browser']);
      await menu('Remove');
      expect(await names()).toEqual(before.filter((name) => name !== 'One'));
      await page.keys('Tab', 'Escape');
      expect(await page.until(() => !document.querySelector('.wr-dialog'))).toBe(true);
    });

    works('1.4 has the keys also after a click on its text, and a menu above it has them first', async () => {
      const inside = () => page.run(() => document.querySelector('.wr-dialog').contains(document.activeElement));
      await page.keys('?');
      for (const key of ['Tab', 'Shift+Tab']) {
        await page.click('.wr-dialog h3');
        expect(await inside()).toBe(false);
        await page.keys(key);
        expect(await inside()).toBe(true);
      }
      await page.click('.wr-dialog h3');
      await closeDialog();
      await inApp((app, json) => { app.documents.open({ title: 'Kept', favicon: '1', background: '#000000', webcontent: json }, { edit: true, edited: true }); app.documents.keep(); }, layoutPage());
      await start('Your sites');
      await page.click('.wr-dialog .wr-row', 'Kept', { button: 'right' });
      await page.keys('Escape');
      await page.until(() => !document.querySelector('.wr-menu'));
      expect(await inside()).toBe(true);
      await closeDialog();
    });
  });

  describe('2. Keys and the focus', () => {
    const focus = (selector, text = '') => page.run((css, wanted) => {
      const el = [...document.querySelectorAll(css)].find((one) => one.textContent.trim().startsWith(wanted));
      el.focus();
      return document.activeElement === el;
    }, selector, text);

    works('2.1 Enter and Space press the button with the focus', async () => {
      await load(layoutPage());
      await page.click(await middle('go'));
      await page.keys('Tab');
      expect(await focus('.wr-run')).toBe(true);
      await page.keys(' ');
      expect(await inApp((app) => app.view.running)).toBe(true);
      await page.keys('Enter');
      expect(await inApp((app) => app.view.running)).toBe(false);
      expect(await selected()).toBe('go');
      expect(await page.run(() => Boolean(document.querySelector('.wr-text-edit')))).toBe(false);
      await inApp((app) => app.setMode('blocks'));
      await focus('.wr-switch button', 'Code');
      await page.keys('Enter');
      expect([await inApp((app) => app.mode), await page.run(() => document.activeElement.textContent)]).toEqual(['code', 'Code']);
      await focus('.wr-back');
      await page.keys(' ');
      expect([await inApp((app) => app.mode), await page.run(() => document.activeElement.className)]).toEqual(['page', 'wr-row wr-page-row']);
    });

    works('2.2 other keys of a button leave the page alone', async () => {
      await load(layoutPage());
      await page.click(await middle('go'));
      const at = (await element('go')).position;
      await page.keys('Tab');
      await focus('.wr-props .wr-select');
      await page.keys('Backspace', 'Delete', 'ArrowRight');
      expect(await tree()).toBe('panel(title go) column(one two three)');
      expect((await element('go')).position).toBe(at);
    });

    works('2.3 after a click on a button the keys still work on the page', async () => {
      await load(layoutPage());
      await page.click(await middle('go'));
      await page.click('.wr-stage-bar button', '');
      await page.click('.wr-stage-bar button', '');
      expect(await selected()).toBe('go');
      expect(await page.run(() => document.activeElement.matches('.wr-stage-bar button'))).toBe(true);
      await page.keys('ArrowRight');
      expect((await element('go')).position).toBe('{0, 21},{0, 100}');
      // Also when a menu was open in between
      await page.click('[aria-label="More"]');
      await page.keys('Escape', 'Delete');
      expect(await tree()).toBe('panel(title) column(one two three)');
    });

    works('2.4 a running page gets its key, also after a click on Run', async () => {
      await load([...layoutPage(), { class: 'script', globalid: 's1', content: [{ id: '2', globalid: 'e1', text: ['When', { value: 'Space', t: 'key' }, 'pressed...'], actions: [log('x1', 'jump')], x: '0', y: '0', width: '350' }] }]);
      const running = () => inApp((app) => app.view.running);
      await page.click('.wr-run');
      await page.keys(' ');
      expect(await running()).toBe(true);
      expect(await page.until(() => window.__CATWEB_APP__.dock.entries.some((entry) => entry.message === 'jump'))).toBe(true);
      await page.click('.wr-run');
      expect(await running()).toBe(false);
    });

    works('2.5 turns a script off in the list of objects', async () => {
      await load(scriptPage());
      await inApp((app) => app.openPanel('layers'));
      const row = await page.where('.wr-tree-row', 'logic');
      await page.mouse('mouseMoved', row);
      const enabled = () => inApp((app) => [app.mode, app.store.index.byId.get('s1').enabled]);
      await page.click('.wr-tree-row [aria-label="Turn off"]');
      expect(await enabled()).toEqual(['page', 'false']);
      await page.frames();
      await page.click('.wr-tree-row [aria-label="Turn on"]');
      expect(await enabled()).toEqual(['page', 'true']);
    });

    works('2.6 the layers get the focus, and nothing has a ring because of it', async () => {
      await load(layoutPage());
      await inApp((app) => app.openPanel('layers'));
      await page.click('.wr-tree-row', 'column');
      await page.click('.wr-panel-search input');
      await page.keys('Tab');
      expect(await page.run(() => document.activeElement.textContent)).toBe('Snippet');
      await page.keys('Tab');
      expect(await page.run(() => [document.activeElement.className.includes('wr-tree'), [...document.querySelectorAll('.wr-tree, .wr-tree-row')].some((el) => getComputedStyle(el).outlineStyle !== 'none')])).toEqual([true, false]);
      for (let i = 0; i < 12; i++) {
        await page.keys('Tab');
        expect(await page.run(() => getComputedStyle(document.activeElement).outlineStyle)).toBe('none');
      }
    });

    works('2.7 the Tab key goes past the text boxes of the page while it is edited', async () => {
      await load([{ class: 'TextBox', globalid: 't', alias: 'name', size: '{0, 200},{0, 40}', position: '{0, 20},{0, 20}' }]);
      const field = () => page.run(() => document.querySelector('#previewCanvas input').tabIndex);
      expect(await field()).toBe(-1);
      await inApp((app) => app.toggleRun(true));
      expect(await field()).toBe(0);
      await inApp((app) => app.toggleRun(false));
      expect(await field()).toBe(-1);
    });

    /** What has the focus: "Grid in Content" */
    const focused = () => page.run(() => {
      const el = document.activeElement;
      return [el.getAttribute('aria-label') ?? el.textContent, el.closest('.wr-prop-section')?.querySelector('.wr-prop-title').textContent].filter(Boolean).join(' in ');
    });
    const whole = 'panel(title go) column(one two three)';

    works('2.8 the focus stays on a control of the properties when they are drawn again', async () => {
      await load(layoutPage());
      await inApp((app) => app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a1'))]));
      await page.frames();
      await page.keys('Tab');
      const use = async (selector, text) => {
        await focus(`.wr-props ${selector}`, text);
        await page.keys('Enter');
        await page.frames();
        const now = await focused();
        await page.keys('Backspace', 'Delete');
        expect(await tree()).toBe(whole);
        return now;
      };
      expect(await use('.wr-segmented button', 'Grid')).toBe('Grid in Content');
      expect(await inApp((app) => app.store.index.byId.get('a1').children.map((node) => node.class))).toContain('UIGridLayout');
      await page.keys('Tab');
      expect(await focused()).toContain('in Content');
      expect(await use('[aria-label="Height fits the content"]')).toBe('Height fits the content in Layout');
      // What is gone hands it to its section
      expect(await use('.wr-prop-section button.is-quiet', 'Add')).toBe('Content in Content');
      expect(await use('[aria-label="Remove padding"]')).toBe('Content in Content');
      await focus('.wr-prop-title', 'Attributes');
      await page.keys('Enter');
      for (const count of [1, 2]) {
        expect(await use('button', 'Add an attribute')).toBe('Add an attribute in Attributes');
        expect(await inApp((app) => app.store.index.byId.get('a1').attributes.length)).toBe(count);
      }
      expect(await use('[aria-label="Remove the attribute"]')).toBe('Remove the attribute in Attributes');
      await focus('.wr-props-head [aria-label="Kind"]');
      await page.keys('Enter', 'ArrowDown', 'Enter');
      await page.frames();
      expect([await focused(), (await element('panel')).class]).toEqual(['Kind', 'ScrollingFrame']);
      await page.keys('Backspace');
      expect(await tree()).toBe(whole);
      await focus('.wr-prop-title', 'Attributes');
      await page.keys('Enter');
    });

    works('2.9 after a click in the properties the arrows move the element, but nothing there deletes it', async () => {
      await load(layoutPage());
      await inApp((app) => app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a1'))]));
      await page.click('.wr-props .wr-segmented button', 'List');
      await page.frames();
      expect(await focused()).toBe('List in Content');
      await page.keys('ArrowRight', 'Backspace', 'Delete');
      expect((await element('panel')).position).toBe('{0, 101},{0, 100}');
      expect(await tree()).toBe(whole);
      await page.click(await middle('panel'));
      await page.keys('Delete');
      expect(await tree()).toBe('column(one two three)');
    });

    works('2.10 the focus goes on when its button closes, hides or is used up', async () => {
      await load(layoutPage());
      await inApp((app) => { app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a3'))]); app.dock.open('console'); app.dock.add({ level: 'log', message: 'Hello', time: 0 }); });
      await page.where('.wr-dock-tools button', 'Clear');
      await page.keys('Tab');
      await focus('.wr-dock-tools button', 'Clear');
      await page.keys('Enter');
      expect(await page.run(() => document.activeElement.className)).toContain('wr-dock-body');
      await focus('.wr-dock [aria-label="Close"]');
      await page.keys('Enter');
      expect([await focused(), await shown('.wr-dock :focus')]).toEqual(['Logs', false]);
      await page.keys('Backspace');
      expect(await tree()).toBe(whole);
      await inApp((app) => app.edit.nudge(5, 0));
      await page.frames();
      await focus('[aria-label="Undo"]');
      await page.keys('Enter');
      expect(await focused()).toBe('Redo');
      await page.keys('Enter');
      expect([await focused(), (await element('go')).position]).toEqual(['Undo', '{0, 25},{0, 100}']);
      // With the mouse the keys still belong to the page
      await page.click('[aria-label="Undo"]');
      await page.keys('ArrowRight');
      expect((await element('go')).position).toBe('{0, 21},{0, 100}');
    });

    works('2.11 colors that are opened with the keyboard have the focus and give it back', async () => {
      await load(layoutPage());
      await inApp((app) => app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a3'))]));
      const swatch = '.wr-props .wr-select.is-color';
      await page.where(swatch);
      await focus(swatch);
      const before = (await element('go')).background_color;
      await page.keys('Enter');
      expect(await focused()).toBe('Saturation and brightness');
      await page.keys('Tab', 'ArrowRight');
      await page.keys('Escape');
      expect([await page.run((css) => document.activeElement.matches(css), swatch), (await element('go')).background_color === before]).toEqual([true, true]);
      // After a click the keys still belong to the page
      await page.click(swatch);
      expect(await focused()).not.toBe('Saturation and brightness');
      await page.keys('Escape');
    });
  });

  describe('3. Narrow windows', () => {
    works('3.1 has undo and redo on a phone', () => phone(async () => {
      await load(layoutPage());
      await inApp((app) => app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a3'))]));
      await page.keys('Delete');
      expect(await tree()).toBe('panel(title) column(one two three)');
      await page.tap('[aria-label="More"]');
      expect((await menuLabels()).slice(0, 2)).toEqual(['Undo', 'Redo']);
      await page.tap('.wr-menu-item', 'Undo');
      expect(await tree()).toBe('panel(title go) column(one two three)');
      await still();
      await page.tap('[aria-label="More"]');
      await page.tap('.wr-menu-item', 'Redo');
      expect(await tree()).toBe('panel(title) column(one two three)');
    }));

    works('3.2 shows one panel beside the page, and the console can be closed', async () => {
      await inSize(780, 900, false)(async () => {
        await load(layoutPage());
        expect(await inApp((app) => { app.openPanel('layers'); return [app._sidebarOpen(), app.app.classList.contains('no-properties')]; })).toEqual([true, true]);
        await page.keys('Control+Shift+b');
        await still();
        expect([await shown('.wr-side.is-left'), await shown('.wr-side.is-right')]).toEqual([false, true]);
        await page.keys('c');
        await still();
        expect((await box('.wr-stage')).width).toBeGreaterThan(400);
        const header = await box('.wr-dock > header');
        expect(header.right <= (await box('.wr-side.is-right')).x).toBe(true);
        await page.click('.wr-dock [aria-label="Close"]');
        expect(await inApp((app) => app.dock.isOpen)).toBe(false);
        await page.keys('Control+Shift+b');
        await still();
        expect((await box('.wr-stage')).width).toBeGreaterThan(680);
      });
      // What a narrow window hides comes back in a wide one
      await still();
      expect([await shown('.wr-side.is-left'), await shown('.wr-side.is-right')]).toEqual([true, true]);
    });

    works('3.3 can hide the properties and the preview, and remembers it', async () => {
      await load(layoutPage());
      const side = '.wr-side-button';
      expect(await page.run((css) => document.querySelector(css).dataset.tip, side)).toBe('Hide the properties');
      await page.click(side);
      await still();
      expect(await shown('.wr-side.is-right')).toBe(false);
      await inApp((app) => app.setMode('code'));
      await still();
      expect(await shown('.wr-stage')).toBe(true);
      await page.click(side);
      await still();
      expect(await shown('.wr-stage')).toBe(false);
      expect(await page.run(() => { const kept = JSON.parse(localStorage.getItem('catweb-runner:window')); return [kept.properties, kept.preview, kept.sidebar]; })).toEqual([false, false, true]);
      await page.click(side);
      await inApp((app) => app.setMode('page'));
      await page.click(side);
      await still();
      expect(await shown('.wr-side.is-right')).toBe(true);
    });

    works('3.4 keeps the page in sight above the properties of a phone', () => phone(async () => {
      await load(layoutPage());
      await page.tap(await middle('go'));
      await page.tap('.wr-phone-bar button', 'Edit');
      await still();
      await page.frames();
      const sheet = await box('.wr-side.is-right');
      const { y, bottom } = await box('.wr-window');
      expect([y > 50, bottom <= sheet.y]).toEqual([true, true]);
      // Something else can be edited right away
      await page.tap(await middle('one'));
      expect(await page.run(() => document.querySelector('.wr-props-name').value)).toBe('one');
      await page.tap('.wr-side.is-right [aria-label="Close"]');
      await still();
      expect(await hasClass('has-properties')).toBe(false);
      expect(await shown('.wr-stage-bar')).toBe(true);
      // On its side there is only space beside the page
      await page.resize(667, 375, { touch: true });
      await inApp((app) => app.toggleProperties(true));
      await still();
      await page.frames();
      const beside = await box('.wr-window');
      expect([beside.width > 280, beside.right <= (await box('.wr-side.is-right')).x]).toEqual([true, true]);
      await inApp((app) => app.toggleProperties(false));
    }));

    works('3.5 puts messages above the bar of a phone', () => phone(async () => {
      await load(layoutPage());
      await page.tap('.wr-export');
      await page.tap('.wr-menu-item', 'Copy a link');
      await still();
      const { x, right, bottom, height } = await box('.wr-toast');
      expect([x >= 8, right <= 382, bottom <= (await box('.wr-phone-bar')).y, height < 70]).toEqual([true, true, true, true]);
    }));

    for (const [number, name, size] of [['3.6', 'phone', phone], ['3.7', 'tablet', tablet]]) {
      works(`${number} has nothing on a ${name} that is too small for a finger`, () => size(async () => {
        const small = {};
        const check = async (place) => {
          await still();
          const list = await smallTargets();
          if (list.length) small[place] = list;
        };
        await load(troublePage());
        await inApp((app) => { app.selection.clear(); app.toggleSidebar(false); });
        await check('page');
        for (const id of ['a1', 'a3', 's1']) {
          await inApp((app, wanted) => { app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get(wanted))]); app.toggleProperties(true); }, id);
          await page.frames();
          await check(`properties of ${id}`);
        }
        await inApp((app) => app.toggleProperties(false));
        for (const panel of ['insert', 'layers']) {
          await inApp((app, wanted) => app.openPanel(wanted), panel);
          await check(panel);
        }
        await inApp((app) => { app.toggleSidebar(false); app.toggleRun(true); app.dock.open('console'); });
        await page.until(() => document.querySelectorAll('.wr-log').length > 2);
        await check('console');
        await inApp((app) => { app.toggleRun(false); app.dock.open('problems'); });
        await check('problems');
        await inApp((app) => { app.dock.close(); app.setMode('blocks'); app.openPanel('insert'); });
        await check('blocks');
        await inApp((app) => { app.toggleSidebar(false); app.setMode('code'); });
        await check('code');
        await inApp((app) => app.setMode('page'));
        await start('Examples');
        await check('dialog');
        await closeDialog();
        expect(small).toEqual({});
      }));
    }

    works('3.8 has larger blocks where a finger uses them', async () => {
      const heights = () => page.run(() => ['.wr-block', '.wr-slot'].map((css) => document.querySelector(`.wr-blocks ${css}`).offsetHeight));
      await load(scriptPage(), 'blocks');
      const [block, slot] = await heights();
      expect(block).toBeLessThan(36);
      await tablet(async () => {
        await page.frames();
        const [larger, wider] = await heights();
        expect([larger >= 44, wider >= 34, wider > slot]).toEqual([true, true, true]);
      });
    });

    /** Is what has the focus in a menu, and can all of it be seen above this height? */
    const typesAbove = (height) => page.until((bottom) => {
      const el = document.querySelector('.wr-menu :focus');
      const [field, menu] = [el, el?.closest('.wr-menu')].map((one) => one?.getBoundingClientRect());
      return el && field.top >= menu.top && field.bottom <= menu.bottom && menu.top >= 0 && menu.bottom <= bottom;
    }, height);
    const variables = async () => {
      await page.click('.wr-blocks .wr-slot.is-variable');
      await page.until(() => document.querySelector('.wr-picker input') === document.activeElement);
      await still();
    };

    for (const [number, name, width, height] of [['3.9', 'phone', 390, 844], ['3.10', 'tablet', 820, 1180]]) {
      works(`${number} the keyboard of a ${name} leaves lists and colors open, above it`, () => inSize(width, height, true)(async () => {
        const type = async () => {
          for (const left of [0.6, 0.45, 1]) {
            await page.resize(width, Math.round(height * left), { touch: true });
            expect(await typesAbove(Math.round(height * left))).toBe(true);
          }
        };
        await load(scriptPage(), 'blocks');
        await variables();
        await type();
        await page.keys('Escape');
        await inApp((app) => { app.setMode('page'); app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a1'))]); app.toggleProperties(true); });
        await still();
        await page.tap('.wr-props .wr-select.is-color');
        await still();
        await page.tap('.wr-color input');
        await type();
        // Another way of holding it changes the whole window
        await page.resize(height, width, { touch: true });
        await page.until(() => !document.querySelector('.wr-menu'));
        await page.resize(width, height, { touch: true });
        await inApp((app) => app.toggleProperties(false));
      }));
    }

    works('3.11 stays above a keyboard that lies on top of the window', () => phone(async () => {
      await load(scriptPage(), 'blocks');
      await page.run(() => {
        window.realArea = Object.getOwnPropertyDescriptor(window, 'visualViewport');
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: Object.assign(new EventTarget(), { offsetTop: 0, height: 844, scale: 1 }) });
      });
      try {
        await variables();
        await page.run(() => { visualViewport.height = 500; visualViewport.dispatchEvent(new Event('resize')); });
        expect(await typesAbove(500)).toBe(true);
        await page.keys('Escape');
      } finally {
        await page.run(() => { Object.defineProperty(window, 'visualViewport', window.realArea); });
      }
    }));

    works('3.12 a phone has room for the name of the site, and counts the problems at the console', () => inSize(360, 740, true)(async () => {
      await load({ title: 'Cats', favicon: '1', background: '#000000', webcontent: troublePage() });
      await inApp((app) => { app.validate(); app.dock.clear(); app.setMode('blocks'); });
      await page.frames();
      const button = () => page.run(() => { const el = document.querySelector('.wr-phone-bar [data-panel="console"]'); return [el.querySelector('.wr-count').textContent, el.getAttribute('aria-pressed')]; });
      const count = await inApp((app) => app.dock.problems.errors.length);
      expect(count).toBeGreaterThan(0);
      expect(await page.run(() => { const el = document.querySelector('.wr-doc > span'); return el.scrollWidth <= el.clientWidth; })).toBe(true);
      expect(await shown('.is-problems')).toBe(false);
      expect(await button()).toEqual([String(count), 'false']);
      await page.tap('.wr-phone-bar button', 'Logs');
      expect(await inApp((app) => [app.dock.isOpen, app.dock.tab])).toEqual([true, 'problems']);
      await inApp((app) => app.setMode('code'));
      expect(await button()).toEqual([String(count), 'true']);
      // The tabs go on at the side: the open one can be seen, the others fade out
      expect(await page.until(() => {
        const list = document.querySelector('.wr-dock .wr-tabs');
        const [at, open] = [list, list.querySelector('[aria-selected="true"]')].map((el) => el.getBoundingClientRect());
        const style = getComputedStyle(list);
        return open.left >= at.left && open.right <= at.right + 1 && Number.parseFloat(style.getPropertyValue('--fade-a')) > 0 && style.maskImage.includes('to right');
      })).toBe(true);
      await page.tap('.wr-phone-bar button', 'Logs');
      expect([await inApp((app) => app.dock.isOpen), await button()]).toEqual([false, [String(count), 'false']]);
    }));

    works('3.13 keeps the two answers about changed JSON side by side', () => inSize(360, 740, true)(async () => {
      await load(layoutPage(), 'json');
      await inApp((app) => { const { editor } = app.editors.json; const at = editor.text.indexOf('"Go"'); editor.replace(at, at + 4, 'Go'); app.setMode('page'); app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a1'))]); app.edit.nudge(5, 0); app.setMode('json'); });
      await page.where('.wr-editor-note button');
      const [text, keep, show] = await page.run(() => [...document.querySelectorAll('.wr-editor-note :is(span, button)')].map((el) => el.getBoundingClientRect().toJSON()));
      expect([keep.top === show.top, show.left > keep.right, text.bottom <= keep.top, show.right < 360]).toEqual([true, true, true, true]);
      await page.click('.wr-editor-note button', 'Show the site');
    }));

    works('3.14 pulls the sheets of a phone up, down and away', () => phone(async () => {
      await load(layoutPage());
      await page.tap('.wr-phone-bar button', 'Objects');
      await still();
      const left = '.wr-side.is-left';
      const bar = await box('.wr-phone-bar');
      const normal = await box(left);
      expect([normal.x, normal.right, normal.bottom]).toEqual([0, 390, bar.y]);
      const pull = async (selector, dy) => {
        const { x, width, y } = await box(`${selector} .wr-grip`);
        await page.swipe([x + width / 2, y + 10], [x + width / 2, y + 10 + dy], { hold: 20 });
        await still();
        // Chrome takes a tap right after a swipe as the end of it
        await new Promise((done) => setTimeout(done, 600));
      };
      await pull(left, 40);
      expect((await box(left)).y).toBe(normal.y);
      await pull(left, -260);
      expect((await box(left)).y).toBe(12);
      await pull(left, 260);
      expect((await box(left)).y).toBe(normal.y);
      // The bar stays in reach and shows which one is open
      const pressed = () => page.run(() => [...document.querySelectorAll('.wr-phone-bar [aria-pressed="true"]')].map((el) => el.dataset.panel).join());
      expect(await pressed()).toBe('layers');
      await page.tap('.wr-phone-bar button', 'Edit');
      await still();
      expect([await pressed(), await shown(left)]).toEqual(['properties', false]);
      await pull('.wr-side.is-right', 300);
      expect([await pressed(), await shown('.wr-side.is-right')]).toEqual(['', false]);
      await page.tap('[aria-label="More"]');
      await still();
      await pull('.wr-menu', 300);
      await page.until(() => !document.querySelector('.wr-menu, .wr-shade'));
      await start('New');
      await pull('.wr-dialog', 400);
      await page.until(() => !document.querySelector('.wr-dialog'));
    }));
  });

  describe('4. Text that can be read', () => {
    works('4.1 leaves space for names deep inside of the page', async () => {
      await load(nested(14));
      await inApp((app) => { app.openPanel('layers'); app.panels.layers.reveal(window.CatWeb.keyOf(app.store.index.byId.get('n14'))); });
      await page.frames();
      const labels = () => page.run(() => [...document.querySelectorAll('.wr-tree-row .wr-row-label')].map((el) => el.clientWidth));
      const wide = await labels();
      expect(wide.length).toBe(14);
      expect(Math.min(...wide)).toBeGreaterThan(70);
      await inSize(1024, 700, false)(async () => {
        await inApp((app) => app.panels.layers.render());
        await page.frames();
        expect(Math.min(...await labels())).toBeGreaterThan(70);
      });
      // Few levels keep the distance that is easy to see
      await load(layoutPage());
      await page.frames();
      expect(await page.run(() => { const [a, b] = [...document.querySelectorAll('.wr-tree-row')].map((el) => Number.parseFloat(el.style.paddingLeft)); return b - a; })).toBe(14);
    });

    works('4.2 tells the whole text where something is cut off', async () => {
      await load(troublePage());
      await inApp((app) => app.openPanel('layers'));
      await page.mouse('mouseMoved', await page.where('.wr-tree-row .wr-row-label', 'the_name'));
      expect(await page.until(() => document.querySelector('.wr-tooltip')?.textContent)).toBe('the_name_of_this_element_is_far_too_long_for_a_list');
      await page.mouse('mouseMoved', await page.where('.wr-tree-row .wr-row-label', 'panel'));
      expect(await page.until(() => !document.querySelector('.wr-tooltip'))).toBe(true);
    });

    works('4.3 calls elements in events by their name', async () => {
      await load(scriptPage([pressed('e1', 'a3', [set('x1', 'count', '1')]), pressed('e2', '(parent)', []), pressed('e3', 'gone', [])]));
      const rows = () => page.run(() => [...document.querySelectorAll('.wr-props .wr-row .wr-row-label')].map((el) => el.textContent));
      await inApp((app) => app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('s1'))]));
      await page.frames();
      expect(await rows()).toEqual(['When go pressed', 'When Around the script pressed', 'When Missing element pressed']);
      await inApp((app) => { app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a3'))]); });
      await page.frames();
      expect(await rows()).toContain('When go pressed');
      await inApp((app) => app.edit.rename(app.selection.last, 'start'));
      await page.frames();
      expect(await rows()).toContain('When start pressed');
    });

    works('4.4 keeps numbers and notes of the code in sight', async () => {
      await load(scriptPage(), 'code');
      await page.click('.wr-code-input');
      await page.keys('Control+End');
      await page.type('\nfoo');
      await page.send('Input.insertText', { text: ' long'.repeat(40) });
      await page.type('er');
      await page.until(() => document.querySelector('.wr-code-note'));
      const places = () => page.run(() => {
        const at = (css) => document.querySelector(css).getBoundingClientRect();
        const code = at('.wr-code');
        const note = at('.wr-code-note');
        return { scrolled: document.querySelector('.wr-code').scrollLeft, number: at('.wr-code-gutter > div').x - code.x, note: note.x >= code.x && note.right <= code.right };
      });
      const end = await places();
      expect(end.scrolled).toBeGreaterThan(100);
      expect([end.number, end.note]).toEqual([0, true]);
      // The first column doesn't stay below the numbers
      await page.keys('Home');
      await page.frames();
      expect((await places()).scrolled).toBe(0);
      await page.keys('Control+Home');
      expect((await places()).note).toBe(true);
      expect(await code()).toContain('foo long');
    });

    works('4.5 shows whole colours, and names that don’t push the message away', async () => {
      await inSize(1024, 700, false)(async () => {
        await load(troublePage().map((node) => (node.globalid === 'a1' ? { ...node, background_color: '#dfe6f0', background_transparency: '0.5' } : node)));
        await inApp((app) => { app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a1'))]); app.toggleProperties(true); });
        await still();
        const field = await page.run(() => { const el = document.querySelector('.wr-props .is-color > button'); return [el.textContent.trim(), [...el.querySelectorAll('span')].some((one) => one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).textOverflow === 'ellipsis')]; });
        expect(field).toEqual(['DFE6F0', false]);
        await inApp((app) => app.dock.open('problems'));
        expect(await page.run(() => [...document.querySelectorAll('.wr-problem')].every((row) => { const [text, note] = [row.querySelector('span:not(.wr-icon, .wr-row-note)'), row.querySelector('.wr-row-note')]; return !note || text.clientWidth > row.clientWidth / 2; }))).toBe(true);
        await inApp((app) => app.dock.close());
      });
    });

    works('4.6 has colours with enough contrast in both themes', async () => {
      await page.run(`() => ${COLORS}`);
      for (const name of ['dark', 'light']) {
        await theme(name);
        const weak = await page.run(() => {
          const probe = document.body.appendChild(document.createElement('i'));
          const token = (css, cat) => {
            probe.dataset.cat = cat ?? '';
            probe.style.color = `var(--${css})`;
            return getComputedStyle(probe).color;
          };
          const list = [];
          const check = (label, text, opacity, ...behind) => {
            const contrast = window.contrastOf([text, opacity], ...behind.map((color) => [color]));
            if (contrast < 4.5) list.push(`${label} ${contrast.toFixed(2)}`);
          };
          const on = (text, surfaces, ...between) => { for (const n of surfaces) check(`${text} on main-${n} ${between}`, token(text), 1, token(`main-${n}`), ...between.map((one) => token(one))); };
          on('text', [0, 1, 2, 3, 4]);
          on('text-2', [0, 1, 2, 3, 4]);
          on('text-3', [0, 1, 2, 3, 4]);
          on('accent', [0, 1, 2, 3]);
          on('danger', [0, 1, 2, 3]);
          on('warn', [0, 1, 2, 3]);
          on('danger', [1, 2], 'danger-soft');
          on('danger', [1], 'danger-hover');
          on('warn', [0, 1, 2], 'warn-soft');
          on('warn', [0], 'warn-hover');
          on('text-3', [1], 'danger-soft');
          on('text-3', [1], 'warn-soft');
          for (const part of ['keyword', 'event', 'function', 'element', 'property', 'string', 'number', 'local']) on(`code-${part}`, [1, 2, 3]);
          check('accent-ink', token('accent-ink'), 1, token('accent'));
          check('warn-ink', token('warn-ink'), 1, token('warn'));
          for (const cat of window.CatWeb.CATEGORIES ? Object.keys(window.CatWeb.CATEGORIES) : ['events', 'logic', 'loops', 'variables', 'looks', 'functions', 'tables', 'strings', 'input', 'audio', 'navigation', 'hierarchy', 'cookies', 'network', 'time', 'color', 'console']) {
            const [ink, block, slot] = ['block-ink', 'block', 'block-slot'].map((one) => token(one, cat));
            check(`${cat} block`, ink, 1, block);
            check(`${cat} slot`, ink, 1, block, slot);
            check(`${cat} empty slot`, ink, 0.75, block, slot);
          }
          probe.remove();
          return list;
        });
        expect([name, ...weak]).toEqual([name]);
      }
      await theme('system');
    });

    works('4.7 has nothing on the screen that is too weak to read', () => inSize(1440, 900, false)(async () => {
      await page.run(`() => ${COLORS}`);
      const weak = {};
      for (const name of ['dark', 'light']) {
        await theme(name);
        const check = async (place) => {
          await still();
          const list = await weakText();
          if (list.length) weak[`${name}, ${place}`] = list;
        };
        await load(troublePage());
        await inApp((app) => { app.openPanel('layers'); app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a3'))]); app.toggleRun(true); app.dock.open('console'); });
        await page.until(() => document.querySelectorAll('.wr-log').length > 2);
        await check('page and console');
        await inApp((app) => { app.toggleRun(false); app.dock.open('problems'); app.openPanel('layers'); });
        await check('problems and objects');
        await page.click('.wr-tree-row', 'logic', { button: 'right' });
        await page.mouse('mouseMoved', await page.where('.wr-menu .is-danger'));
        await check('menu');
        await page.keys('Escape');
        await inApp((app) => { app.dock.close(); app.setMode('blocks'); app.openPanel('insert'); });
        await check('blocks');
        await inApp((app) => app.setMode('code'));
        await page.click('.wr-code-input');
        await page.keys('Control+End');
        await page.type('\nfoo');
        await page.until(() => document.querySelector('.wr-code-note'));
        await check('code');
        await inApp((app) => app.setMode('json'));
        await check('json');
        await inApp((app) => app.setMode('page'));
        await start('Examples');
        await check('dialog');
        await closeDialog();
      }
      await theme('system');
      expect(weak).toEqual({});
    }));

    works('4.8 follows the system while it is running', async () => {
      const now = () => page.run(() => document.documentElement.dataset.theme);
      try {
        await theme('system');
        await system({ 'prefers-color-scheme': 'light' });
        expect(await page.until(() => document.documentElement.dataset.theme === 'light')).toBe(true);
        await system({ 'prefers-color-scheme': 'dark' });
        expect(await page.until(() => document.documentElement.dataset.theme === 'dark')).toBe(true);
        await theme('light');
        await system({ 'prefers-color-scheme': 'light' });
        await system({ 'prefers-color-scheme': 'dark' });
        expect(await now()).toBe('light');
      } finally {
        await theme('system');
        await system({});
      }
    });

    works('4.9 a note never covers the mistake, and the head of the code says what is wrong where', () => phone(async () => {
      await load(scriptPage(), 'code');
      await page.click('.wr-code-input');
      const write = (...lines) => inApp((app, text) => { const { editor } = app.editors.code; editor.replace(0, editor.text.length, text); }, lines.join('\n'));
      const says = () => page.run(() => document.querySelector('.wr-editor-status').textContent);
      const notes = () => page.run(() => [...document.querySelectorAll('.wr-code-note')].filter((el) => el.checkVisibility()).map((el) => {
        const line = el.parentElement.getBoundingClientRect();
        return [el.textContent, el.getBoundingClientRect().top >= line.bottom];
      }));
      await write('when loaded:', '    count = 0 +', '', 'when page.go.pressed:', '    count = 5', '');
      const text = 'Expected a value at the end of this line';
      await page.until(() => document.querySelector('.wr-editor-status button'));
      expect(await says()).toBe(`Line 2: ${text}`);
      expect(await notes()).toEqual([]);
      await page.tap('.wr-editor-status button');
      expect(await notes()).toEqual([[text, true]]);
      await write('when loaded:', '    count = 0 +', '    count = 1 +', '');
      await page.until(() => document.querySelector('.wr-editor-status').textContent.startsWith('2'));
      expect(await says()).toBe(`2 problems, line 2: ${text}`);
      // Suggestions come at the same place
      const seen = () => page.run(() => [...document.querySelectorAll('.wr-code-note')].filter((el) => el.checkVisibility({ visibilityProperty: true })).length);
      await write('when loaded:', '    page');
      await inApp((app) => { const { editor } = app.editors.code; editor.select(editor.text.length); });
      await page.type('.');
      await page.until(() => document.querySelector('.wr-suggest') && document.querySelector('.wr-code-note'));
      expect(await seen()).toBe(0);
      await page.keys('Escape');
      expect(await seen()).toBe(1);
      await write('');
    }));
  });

  describe('5. Fading and menus', () => {
    works('5.1 fades what comes and goes', async () => {
      await load(scriptPage());
      await inApp((app) => { app.openPanel('layers'); app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a3'))]); });
      await still();
      const fades = async (what, work) => {
        await inApp(work);
        const now = await moving();
        if (!now.some((one) => one.includes(what))) throw new Error(`${what} doesn't fade, only: ${now.join('; ') || 'nothing'}`);
        await still();
      };
      await fades('opacity on wr-panel-body', (app) => app.openPanel('insert'));
      // Panels at the side come and go at once
      const atOnce = async (selector, work, visible) => {
        await inApp(work);
        expect([await shown(selector), (await moving()).filter((one) => /wr-(side|stage|center)/.test(one))]).toEqual([visible, []]);
        await still();
      };
      await atOnce('.wr-side.is-left', (app) => app.toggleSidebar(false), false);
      await atOnce('.wr-side.is-left', (app) => app.toggleSidebar(true), true);
      await atOnce('.wr-side.is-right', (app) => app.toggleProperties(false), false);
      await atOnce('.wr-side.is-right', (app) => app.toggleProperties(true), true);
      await atOnce('.wr-prop-section .wr-prop-list', () => document.querySelector('.wr-prop-title').click(), false);
      await atOnce('.wr-prop-section .wr-prop-list', () => document.querySelector('.wr-prop-title').click(), true);
      await fades('opacity on wr-editor-pane', (app) => app.setMode('blocks'));
      await still();
      await atOnce('.wr-stage', (app) => app.togglePreview(false), false);
      await atOnce('.wr-stage', (app) => app.togglePreview(true), true);
      await fades('opacity on wr-stage', (app) => app.setMode('page'));
      await start('New');
      await fades('opacity on wr-list', () => [...document.querySelectorAll('.wr-dialog .wr-tabs button')].at(-1).click());
      await closeDialog();
    });

    works('5.2 moves nothing for people who don’t want that', async () => {
      await load(layoutPage());
      await still();
      try {
        await system({ 'prefers-reduced-motion': 'reduce' });
        await page.frames();
        await inApp((app) => { app.toggleProperties(false); app.setMode('blocks'); });
        const long = await page.run(() => document.getAnimations().filter((one) => one.playState === 'running' && one.effect.getComputedTiming().duration > 100).map((one) => one.effect.target.className));
        expect(long).toEqual([]);
      } finally {
        await system({});
        await inApp((app) => { app.setMode('page'); app.toggleProperties(true); });
      }
    });

    works('5.3 doesn’t fade again while somebody is typing or dragging', async () => {
      await load(layoutPage());
      await page.click(await middle('go'));
      await still();
      const at = await middle('go');
      const during = [];
      await page.drag(at, [at[0] + 40, at[1] + 30], { before: async () => { during.push(...await moving()); } });
      expect(during.filter((one) => /wr-(stage|side|props|panel)/.test(one))).toEqual([]);
      await page.click('.wr-props-name');
      await still();
      await page.type('x');
      expect((await moving()).filter((one) => /wr-(stage|side|props|panel|prop)/.test(one))).toEqual([]);
    });

    works('5.4 has a menu for a right click everywhere', async () => {
      await load(layoutPage());
      await inApp((app) => { app.openPanel('layers'); app.selection.clear(); });
      const first = async (selector, place) => {
        await page.click(await page.where(selector, null, place), null, { button: 'right' });
        const labels = await menuLabels();
        await page.keys('Escape');
        await page.until(() => !document.querySelector('.wr-menu'));
        return labels;
      };
      expect(await first('.wr-top')).toContain('Shortcuts');
      expect(await first('.wr-doc')).toContain('Your sites');
      expect(await first('.wr-rail', { y: 0.5 })).toContain('Shortcuts');
      expect(await first('.wr-side.is-right header')).toContain('Copy a link');
      expect(await first('.wr-tree', { y: 0.9 })).toContain('Select everything');
      expect(await selected()).toBe('');
      expect(await first('.wr-tree-row')).toContain('Delete');
      expect(await selected()).toBe('panel');
      expect(await first('.wr-side.is-right header', { x: 0.05 })).toContain('Delete');
    });

    works('5.5 opens the menu of the row a finger holds, not the one around it', () => tablet(async () => {
      await load(layoutPage());
      await inApp((app) => app.openPanel('layers'));
      await still();
      const at = await page.where('.wr-tree-row', 'column');
      const holding = page.swipe(at, at, { hold: 540 });
      // What is held shows it before the menu opens
      expect(await page.until(() => document.querySelector('.is-held')?.textContent.trim())).toBe('column');
      await holding;
      expect(await selected()).toBe('column');
      expect(await menuLabels()).toContain('Rename');
      await page.keys('Escape');
      await page.until(() => !document.querySelector('.wr-menu'));
      expect(await page.run(() => document.querySelectorAll('.is-held').length)).toBe(0);
      // Text has the menu of the system, and what is dragged has none
      const field = await page.where('.wr-panel-search input');
      await page.swipe(field, field, { hold: 540 });
      expect(await menuLabels()).toEqual([]);
      await inApp((app) => app.toggleProperties(true));
      const label = await page.where('.wr-props .wr-number-label');
      await page.swipe(label, label, { hold: 540 });
      expect(await menuLabels()).toEqual([]);
    }));
  });

  describe('6. Properties', () => {
    const select = async (id) => {
      await inApp((app, wanted) => { app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get(wanted))]); app.toggleProperties(true); }, id);
      await page.frames();
    };
    /** The fields for the padding: "Padding left in pixels" is "left px" */
    const padding = () => page.run(() => Object.fromEntries([...document.querySelectorAll('.wr-props [aria-label^="Padding "]')].map((el) => [el.getAttribute('aria-label').replace('Padding ', '').replace(' in pixels', ' px').replace(' in percent', ' %'), el.value])));

    works('6.1 shows the padding of every element that is selected', async () => {
      const inner = (id, sides) => ({ children: [{ class: 'UIPadding', globalid: id, ...sides }] });
      await load([
        frame('a1', 'even', '{0,0},{0,0}', '{0,300},{0,300}', inner('p1', { left: '0, 24', right: '0, 25', top: '0, 16', bottom: '0, 17' })),
        frame('b1', 'share', '{0,400},{0,0}', '{0,300},{0,300}', inner('p2', { left: '0.05, 10', bottom: '0.1, 0' }))
      ]);
      const even = { 'left px': '24px', 'right px': '25px', 'top px': '16px', 'bottom px': '17px' };
      for (let i = 0; i < 2; i++) {
        await select('b1');
        expect(await padding()).toEqual({ 'left %': '5%', 'left px': '10px', 'right %': '0%', 'right px': '0px', 'top %': '0%', 'top px': '0px', 'bottom %': '10%', 'bottom px': '0px' });
        await select('a1');
        expect(await padding()).toEqual(even);
      }
      await page.click('[aria-label="Padding left in pixels"]');
      await page.keys('ArrowUp');
      const left = () => inApp((app) => ['p1', 'p2'].map((id) => app.store.index.byId.get(id).left));
      expect(await left()).toEqual(['0, 25', '0.05, 10']);
      await page.keys('Escape');
      await undo();
      expect(await padding()).toEqual(even);
      // Every letter starts a row or a half of one
      await select('b1');
      const starts = await page.run(() => [...document.querySelectorAll('.wr-props [aria-label^="Padding "][aria-label$="percent"]')].map((el) => el.closest('.wr-number').getBoundingClientRect().left));
      expect(new Set(starts).size).toBe(1);
      // A percentage that was taken away and comes back can be seen
      await page.click('[aria-label="Padding left in percent"]');
      await page.keys('Control+a');
      await page.type('0\n');
      await page.click('[aria-label="Padding bottom in percent"]');
      await page.keys('Control+a');
      await page.type('0\n');
      await select('a1');
      await select('b1');
      expect(Object.keys(await padding()).length).toBe(4);
      await inApp((app) => app.undo());
      await page.until(() => document.querySelector('[aria-label="Padding bottom in percent"]')?.value === '10%');
    });

    works('6.2 cuts off no choice and no hint', async () => {
      await load([
        { class: 'TextButton?donation', globalid: 'd1', alias: 'give', size: '{0,200},{0,40}', product: '1', product_type: 'GamePass', children: [
          { class: 'UISizeConstraint', globalid: 'd2' }, { class: 'UIStroke', globalid: 'd3' }, { class: 'UITextSizeConstraint', globalid: 'd4' }
        ] },
        { class: 'ImageLabel', globalid: 'i1', alias: 'photo', size: '{0,200},{0,40}' }
      ]);
      for (const width of [1440, 1024, 780]) {
        await inSize(width, 900, false)(async () => {
          for (const id of ['d1', 'i1']) {
            await select(id);
            const cut = await page.run(() => [...document.querySelectorAll('.wr-props :is(.wr-segmented button, .wr-number-input)')].filter((el) => {
              if (el.tagName !== 'INPUT') {
                const words = document.createRange();
                words.selectNodeContents(el);
                return words.getBoundingClientRect().width > el.clientWidth;
              }
              if (el.value) return false;
              el.value = el.placeholder;
              const tooLong = el.scrollWidth > el.clientWidth;
              el.value = '';
              return tooLong;
            }).map((el) => el.textContent || el.placeholder));
            expect([width, id, ...cut]).toEqual([width, id]);
          }
        });
      }
      await select('d1');
      expect(await page.run(() => document.querySelector('.wr-props [aria-label="Product type"]').textContent)).toBe('Game pass');
    });

    works('6.3 follows undo with the fields that come and go', async () => {
      await load([{ class: 'ScrollingFrame', globalid: 's1', alias: 'scroll', size: '{0,300},{0,300}', canvassize: 'auto_y', children: [{ class: 'UICorner', globalid: 'c1', radius: '0, 8' }] }]);
      await select('s1');
      const fields = () => page.run(() => document.querySelectorAll('.wr-props [aria-label^="Top left in"], .wr-props [aria-label^="Content size X"], .wr-props [aria-label^="Content size Y"]').length);
      expect(await fields()).toBe(0);
      await page.click('.wr-props [aria-label="Every corner on its own"]');
      await page.frames();
      expect(await fields()).toBe(2);
      await page.click('.wr-props [aria-label="Content size"]');
      await menu('Fixed size');
      await page.frames();
      expect(await fields()).toBe(6);
      await undo();
      await undo();
      await page.frames();
      expect(await fields()).toBe(0);
    });
  });

  describe('7. An element picked on the page', () => {
    const hide = () => scriptPage([loaded('e1', [{ id: '9', globalid: 'x1', text: ['Hide', { value: 'a3', t: 'object' }] }, log('x2', 'Hi')])]);
    const picks = () => page.until(() => document.querySelector('.wr-pick-hint') && window.__CATWEB_APP__.stage.picking);
    const ended = () => page.until(() => !document.querySelector('.wr-pick-hint') && !window.__CATWEB_APP__.stage.picking);
    const ask = async () => {
      await page.click(await slot('Hide', 'object'));
      await menu('Pick it on the page');
      await picks();
      await still();
    };
    const target = () => inApp((app) => app.store.index.byId.get('s1')?.content[0].actions[0].text[1].value);

    works('7.1 waits for it no longer after another mode, a start or another site', async () => {
      const ways = [
        (app) => app.setMode('page'), (app) => app.setMode('code'), (app) => app.toggleRun(true), (app) => app.restart(), (app) => app.loadDocument(app.store.doc),
        (app) => app.editors.blocks.remove({ event: app.editors.blocks.selected.event, from: 0, to: 1 }), (app) => app.newScript()
      ];
      for (const way of ways) {
        await load(hide(), 'blocks');
        await ask();
        await inApp(way);
        await ended();
        await inApp((app) => { app.toggleRun(false); app.setMode('page'); });
        await still();
        const before = await target();
        await page.click(await middle('title'));
        expect([await selected(), await target()]).toEqual(['title', before]);
      }
      // An edit of something else doesn't disturb it
      await load(hide(), 'blocks');
      await ask();
      await inApp((app) => app.edit.rename(window.CatWeb.keyOf(app.store.index.byId.get('b1')), 'other'));
      await page.frames();
      await page.click(await middle('title'));
      await ended();
      expect(await target()).toBe('a2');
    });

    works('7.2 puts the panels back that were open', async () => {
      const sides = () => inApp((app) => app._sides());
      const both = async (before) => {
        await load(hide(), 'blocks');
        await inApp((app) => { app.toggleSidebar(true); app.togglePreview(false); app.toggleSidebar(true); });
        await still();
        expect(await sides()).toEqual(before);
        for (const answer of [() => page.keys('Escape'), async () => page.click(await middle('title')), () => page.click('.wr-back').then(() => page.keys('2'))]) {
          await ask();
          expect((await sides()).right).toBe(true);
          await answer();
          await ended();
          await still();
          expect(await sides()).toEqual(before);
        }
        await inApp((app) => app.togglePreview(true));
      };
      await both({ left: true, right: false });
      await inSize(820, 900, false)(() => both({ left: true, right: false }));
    });

    works('7.3 fades its hint in and out', async () => {
      await load(hide(), 'blocks');
      await page.click(await slot('Hide', 'object'));
      await inApp(() => { [...document.querySelectorAll('.wr-menu-item')].find((el) => el.textContent.startsWith('Pick it')).click(); });
      const fades = async () => (await moving()).some((one) => /opacity.* on wr-pick-hint/.test(one));
      expect(await fades()).toBe(true);
      await still();
      expect(await fades()).toBe(false);
      await inApp((app) => app.stage.endPick());
      expect(await fades()).toBe(true);
      await ended();
    });
  });

  describe('9. Sections, export and only the code', () => {
    const names = () => page.run(() => [...document.querySelectorAll('.wr-props > .wr-prop-section')].map((el) => el.dataset.name));
    const loose = () => page.run(() => [...document.querySelectorAll('.wr-loose > .wr-prop-section')].map((el) => el.dataset.name));
    const title = (name) => page.where(`.wr-prop-section[data-name="${name}"] > .wr-prop-title`);
    const open = async () => {
      await load(layoutPage());
      await inApp((app) => { app.toggleProperties(true); app.properties.cards.reset(); app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a2'))]); });
      await page.frames();
    };

    works('9.1 moves a section to another place in the panel, for every element', async () => {
      await open();
      const before = await names();
      expect(before.slice(0, 3)).toEqual(['Layout', 'Text', 'Fill']);
      const [x, y] = await title('Layout');
      await page.drag(await title('Text'), [x, y - 6]);
      await page.frames();
      expect((await names()).slice(0, 3)).toEqual(['Text', 'Layout', 'Fill']);
      expect((await names()).sort()).toEqual([...before].sort());
      // An element without texts has the others in the same order, and nothing was folded
      await inApp((app) => app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a1'))]));
      await page.frames();
      expect((await names())[0]).toBe('Layout');
      expect(await page.run(() => document.querySelector('[data-name="Layout"]').classList.contains('is-folded'))).toBe(false);
      await page.click(await title('Layout'), null, { button: 'right' });
      await menu('Everything as it was');
      await inApp((app) => app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a2'))]));
      await page.frames();
      expect(await names()).toEqual(before);
    });

    works('9.2 takes a section out and back, and it goes on working above the page', async () => {
      await open();
      const before = await names();
      await page.drag(await title('Layout'), [620, 400]);
      await page.frames();
      expect([await loose(), (await names()).includes('Layout')]).toEqual([['Layout'], false]);
      await inApp((app) => app.toggleProperties(false));
      const field = await page.where('.wr-loose .wr-place .wr-number:nth-child(2) input');
      await page.click(field);
      await page.keys('Control+a');
      await page.type('77');
      await page.keys('Enter');
      expect((await element('title')).position).toBe('{0, 77},{0, 20}');
      expect(await loose()).toEqual(['Layout']);
      await inApp((app) => app.setMode('code'));
      expect(await shown('.wr-loose')).toBe(false);
      await inApp((app) => app.setMode('page'));
      await page.click('.wr-card-dock');
      await page.frames();
      expect([await loose(), await names(), await shown('.wr-side.is-right')]).toEqual([[], before, true]);
    });

    works('9.3 a finger holds a title to move it, and a tap folds it', () => tablet(async () => {
      await open();
      await still();
      const [x, y] = await title('Layout');
      const from = await title('Text');
      const at = [from[0] - 40, from[1]];
      await page.touch('touchStart', [at]);
      await page.run(() => new Promise((done) => setTimeout(done, 450)));
      for (let i = 1; i <= 6; i++) await page.touch('touchMove', [[at[0] + (x - at[0]) * i / 6, at[1] + (y - 6 - at[1]) * i / 6]]);
      await page.touch('touchEnd');
      await page.frames();
      expect((await names()).slice(0, 2)).toEqual(['Text', 'Layout']);
      expect(await menuLabels()).toEqual([]);
      expect(await page.run(() => document.querySelectorAll('.wr-card-ghost, .wr-card-line, .is-lifted').length)).toBe(0);
      const folded = () => page.run(() => document.querySelector('[data-name="Text"]').classList.contains('is-folded'));
      await page.tap('.wr-prop-section[data-name="Text"] > .wr-prop-title');
      expect(await folded()).toBe(true);
      await page.tap('.wr-prop-section[data-name="Text"] > .wr-prop-title');
      await inApp((app) => app.properties.cards.reset());
    }));

    works('9.7 a section can be taken at every empty place, and a panel be moved to the other side', async () => {
      await open();
      const x = (selector) => page.run((css) => Math.round(document.querySelector(css).getBoundingClientRect().left), selector);
      const label = await page.where('.wr-prop-section[data-name="Layout"] .wr-prop-label');
      await page.drag(label, [620, 400]);
      await page.frames();
      expect(await loose()).toEqual(['Layout']);
      const work = async () => [await x('.wr-side.is-left') < await x('.wr-center'), await x('.wr-side.is-right') < await x('.wr-center')];
      expect(await work()).toEqual([true, false]);
      await page.drag(await page.where('.wr-side.is-left header h2'), [1300, 300]);
      expect(await work()).toEqual([false, false]);
      expect(await x('.wr-rail') > await x('.wr-side.is-left')).toBe(true);
      await page.drag(await page.where('.wr-props-head > .wr-icon'), [100, 300]);
      expect(await work()).toEqual([false, true]);
      // The bar beside it makes it wider in the other direction
      const before = await width('.wr-side.is-right');
      const at = await page.where('.wr-main > .wr-divider.is-right');
      await page.drag(at, [at[0] + 40, at[1]]);
      expect(await width('.wr-side.is-right')).toBe(before + 40);
      await inApp((app) => { app.setMode('blocks'); app.togglePreview(true); });
      await page.drag(await page.where('.wr-window-bar > .wr-icon'), [100, 300]);
      expect(await x('.wr-stage') < await x('.wr-editor')).toBe(true);
      expect(await page.run(() => document.querySelectorAll('.wr-card-ghost, .wr-panel-mark, .is-lifted').length)).toBe(0);
      await inApp((app) => app.setMode('page'));
      await page.click('[aria-label="More"]');
      await menu('Everything back in its place');
      expect([await work(), await loose()]).toEqual([[true, false], []]);
    });

    works('9.4 has the JSON behind Export, and a way back to the page', async () => {
      await load(layoutPage());
      await page.click('.wr-export');
      expect(await menuLabels()).toEqual(['Copy for CatWeb', 'Copy with less text', 'Copy as page code', 'Save as a file', 'Copy a link', 'Save a picture', 'Edit the JSON']);
      await menu('Edit the JSON');
      expect(await inApp((app) => app.mode)).toBe('json');
      await page.click('.wr-back');
      expect(await inApp((app) => app.mode)).toBe('page');
    });

    works('9.5 the code has the window for itself', async () => {
      await load(scriptPage());
      await inApp((app) => { app.setMode('blocks'); app.toggleSidebar(true); app.setMode('code'); app.toggleSidebar(false); app.togglePreview(true); });
      expect(await shown('.wr-side.is-left')).toBe(false);
      await page.click('.wr-stage-close');
      expect([await shown('.wr-side.is-left'), await shown('.wr-stage'), await width('.wr-editor') > 1250]).toEqual([false, false, true]);
      await page.click('.wr-editor [aria-label="List of commands"]');
      expect([await shown('.wr-palette-side'), await shown('.wr-side.is-left')]).toEqual([true, false]);
      await page.click('.wr-palette-side header [aria-label="Close"]');
      expect(await shown('.wr-palette-side')).toBe(false);
      await inApp((app) => { app.togglePreview(true); app.toggleSidebar(true); });
    });

    works('9.9 goes from the objects to a script and back', async () => {
      await load(scriptPage());
      await inApp((app) => app.openPanel('layers'));
      expect([await shown('.wr-palette-side'), await page.run(() => [...document.querySelectorAll('.wr-rail > :not(span)')].map((el) => el.textContent).filter(Boolean))]).toEqual([false, ['Objects', 'Logs', 'Templates', 'Assets']]);
      await page.click('.wr-tree-row', 'logic');
      // The objects stay, and the blocks have a list of their own beside them
      expect([await inApp((app) => app.mode), await shown('.wr-tree'), await shown('.wr-palette-side .wr-palette')]).toEqual(['blocks', true, true]);
      await page.drag(await page.where('.wr-palette-item', 'When any key'), await page.where('.wr-blocks', undefined, { x: 0.5, y: 0.9 }));
      expect(await script()).toBe('0: 11 | 1: 11 | 16:');
      await page.click('.wr-switch button', 'Code');
      expect([await shown('.wr-code'), await shown('.wr-palette-side')]).toEqual([true, false]);
      await page.click('.wr-switch button', 'Blocks');
      await page.drag(await page.where('.wr-palette-side header h2'), [1300, 400]);
      const x = (css) => page.run((one) => document.querySelector(one).getBoundingClientRect().left, css);
      expect(await x('.wr-palette-side') > await x('.wr-editor')).toBe(true);
      await inApp((app) => app.resetLayout());
      expect(await x('.wr-palette-side') < await x('.wr-editor')).toBe(true);
      await page.click('.wr-page-row');
      expect([await inApp((app) => app.mode), await selected(), await shown('.wr-side.is-right')]).toEqual(['page', '', true]);
      await page.click('.wr-panel-foot .wr-btn', 'Add');
      expect(await shown('.wr-tile')).toBe(true);
      await page.click('.wr-side-back');
      expect(await shown('.wr-tree')).toBe(true);
    });

    works('9.6 the page fills its window until somebody wants another size', async () => {
      await page.run(() => { const kept = JSON.parse(localStorage.getItem('catweb-runner:window')); delete kept.screen; localStorage.setItem('catweb-runner:window', JSON.stringify(kept)); });
      await inApp((app) => app.stage.setScreen(undefined));
      expect(await inApp((app) => [app.stage.screen.id, app.stage.scale])).toEqual(['fill', 1]);
      await inApp((app) => app.setScreen({ id: 'desktop' }));
    });
  });

  describe('8. Panels, screens and layers', () => {
    const kept = () => page.run(() => JSON.parse(localStorage.getItem('catweb-runner:window')));
    const pull = async (selector, dx) => {
      const [x, y] = await page.where(selector);
      await page.drag([x, y], [x + dx, y]);
      await page.frames();
    };

    works('8.1 makes the panels wider and narrower, and a double click takes that back', async () => {
      await load(layoutPage());
      await inApp((app) => { app.openPanel('layers'); app.toggleProperties(true); });
      expect([await width('.wr-side.is-left'), await width('.wr-side.is-right')]).toEqual([252, 292]);
      await pull('.wr-divider.is-left', 100);
      await pull('.wr-divider.is-right', -60);
      expect([await width('.wr-side.is-left'), await width('.wr-side.is-right')]).toEqual([352, 352]);
      expect([(await kept()).leftWidth, (await kept()).rightWidth]).toEqual([352, 352]);
      // They stop where they would be of no use
      await pull('.wr-divider.is-left', -340);
      expect(await width('.wr-side.is-left')).toBe(190);
      await page.run(() => document.querySelector('.wr-divider.is-left').focus());
      await page.keys('ArrowRight');
      expect(await width('.wr-side.is-left')).toBe(206);
      for (const side of ['.is-left', '.is-right']) await page.doubleClick(await page.where(`.wr-divider${side}`));
      expect([await width('.wr-side.is-left'), await width('.wr-side.is-right')]).toEqual([252, 292]);
      expect((await kept()).leftWidth).toBe(undefined);
    });

    works('8.2 leaves space for the page in a window that got smaller', async () => {
      await load(layoutPage());
      await inApp((app) => { app._setWidth('leftWidth', 520); app._setWidth('rightWidth', 520); });
      await page.resize(1040, 800);
      await page.frames();
      expect(await width('.wr-stage') >= 300).toBe(true);
      await page.resize(1440, 900);
      await inApp((app) => { app._setWidth('leftWidth', null); app._setWidth('rightWidth', null); app._saveWindow(); });
    });

    works('8.3 shows the page as other screens have it, and pictures for programs stay the same', async () => {
      await load(layoutPage());
      const size = () => page.run(() => { const el = document.querySelector('#previewCanvas'); return [el.clientWidth, el.clientHeight]; });
      const pick = async (name) => { await page.click('.wr-screen'); await menu(name); await page.frames(); };
      expect(await size()).toEqual([1920, 1080]);
      await pick('Tablet');
      expect(await size()).toEqual([1024, 768]);
      expect((await kept()).screen).toEqual({ id: 'tablet' });
      expect(await page.run(async () => { const { width: w, height: h } = await window.CatWebAPI.render([{ class: 'Frame', globalid: 'f1' }]); return [w, h]; })).toEqual([1920, 1080]);
      expect(await size()).toEqual([1024, 768]);
      await pick('Fill this window');
      expect(await inApp((app) => app.stage.scale)).toBe(1);
      const [wide] = await size();
      await inApp((app) => app.toggleProperties(false));
      await page.until((before) => document.querySelector('#previewCanvas').clientWidth > before, wide);
      await inApp((app) => app.toggleProperties(true));
      await pick('Own size');
      await page.run(() => { const [w, h] = document.querySelectorAll('.wr-screen-fields input'); w.value = '600'; h.value = '500'; });
      await page.click('.wr-dialog footer button', 'Apply');
      expect(await size()).toEqual([600, 500]);
      await pick('Desktop');
      expect(await size()).toEqual([1920, 1080]);
    });

    works('8.4 closes the preview and opens it again where it was', async () => {
      await load(scriptPage());
      await inApp((app) => { app.setMode('code'); app.togglePreview(true); });
      await still();
      await page.click('.wr-stage-close');
      expect([await shown('.wr-stage'), await shown('.wr-reopen')]).toEqual([false, true]);
      await page.click('.wr-reopen');
      expect([await shown('.wr-stage'), await shown('.wr-reopen')]).toEqual([true, false]);
      await inApp((app) => app.setMode('page'));
      expect(await shown('.wr-stage-close')).toBe(false);
    });

    works('8.5 keeps the blocks in sight and goes back to their normal size', async () => {
      await load(scriptPage([loaded('e1', [log('x1', 'Hello')])]));
      await inApp((app) => app.openScript(app.store.index.scripts.map(window.CatWeb.keyOf)[0], 'blocks'));
      await still();
      const inside = () => page.run(() => { const a = document.querySelector('.wr-stack').getBoundingClientRect(); const b = document.querySelector('.wr-blocks').getBoundingClientRect(); return a.right > b.left + 40 && a.left < b.right - 40 && a.bottom > b.top + 40 && a.top < b.bottom - 40; });
      const start = await box('.wr-stack');
      await inApp((app) => { const { blocks } = app.editors; blocks.view.x -= 9000; blocks.view.y += 9000; blocks._applyView(); });
      expect(await inside()).toBe(true);
      await inApp((app) => app.editors.blocks.zoomTo(2));
      await page.click('.wr-blocks ~ .wr-stage-bar [aria-label="Normal size"]');
      expect(await inApp((app) => app.editors.blocks.view.scale)).toBe(1);
      expect(await box('.wr-stack')).toEqual(start);
    });

    works('8.6 opens a layer where it can be changed', async () => {
      await load(scriptPage());
      await inApp((app) => { app.setMode('page'); app.openPanel('layers'); });
      const row = (name) => page.where('.wr-tree-row', name);
      const state = () => inApp((app) => [app.mode, app.panel]);
      await page.click(await row('logic'));
      expect(await state()).toEqual(['blocks', 'layers']);
      await page.click(await row('go'));
      expect(await state()).toEqual(['page', 'layers']);
      expect(await selected()).toBe('go');
      expect(await shown('.wr-side.is-right')).toBe(true);
      await page.doubleClick(await row('go'));
      expect(await page.run(() => document.activeElement.className)).toContain('wr-text-edit');
      await page.keys('Control+a');
      await page.type('Written');
      await page.keys('Control+Enter');
      expect((await element('go')).text).toBe('Written');
    });

    works('8.7 opens the properties of a layer on a phone', () => phone(async () => {
      await load(layoutPage());
      await inApp((app) => app.openPanel('layers'));
      await still();
      await page.tap('.wr-tree-row', 'column');
      await page.until(() => document.querySelector('.wr-app').classList.contains('has-properties'));
      expect(await selected()).toBe('column');
    }));
  });
});
