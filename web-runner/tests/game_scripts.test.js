/** Do blocks do what they do in the game? See game/README.md for where the results come from. */

import { openBrowser } from './browser.js';
import { CHECKS, scriptPage } from './game/scripts.js';
import { afterAll, beforeAll, describe, expect, test } from './harness.js';

const ZONE = 'Europe/Berlin';
let browser;

describe('Scripts do what they do in the game', () => {
  beforeAll(async () => {
    browser = await openBrowser({ width: 1558, height: 871, offline: true });
    // The game showed dates in the time of the computer it ran on
    await browser.page.send('Emulation.setTimezoneOverride', { timezoneId: ZONE });
    await browser.page.open(new URL('../index.html', import.meta.url).href);
    await browser.page.until(() => window.__CATWEB_APP__?.store.doc);
    await browser.page.run(() => window.__CATWEB_APP__.setScreen({ id: 'own', width: 1558, height: 871 }));
  });
  afterAll(() => browser?.close());

  for (const [group, checks] of Object.entries(CHECKS)) {
    test(`${group}: ${Object.keys(checks).length} checks`, async () => {
      const { page } = browser;
      page.errors.length = 0;
      await page.run((doc) => window.__CATWEB_APP__.loadDocument(doc), scriptPage(group));
      const logs = await page.until(() => {
        const texts = window.__CATWEB_APP__.runtime?.logs.map((entry) => entry.message) ?? [];
        return texts.includes('END') && texts;
      });
      const found = {};
      for (const text of logs) {
        const [, name, result, worked] = /^(\w+)=\[([^]*?)\] (true|false)/.exec(text) ?? [];
        if (name) found[name] = worked === 'true' ? result : '!';
      }
      const list = (results) => Object.entries(checks).map(([name]) => `${name}=${results[name]}`);
      const game = Object.fromEntries(Object.entries(checks).map(([name, [result]]) => [name, result]));
      expect(list(found).filter((line, i) => line !== list(game)[i])).toEqual([]);
      expect(page.errors).toEqual([]);
    });
  }
});
