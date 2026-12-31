/** Pictures of Roblox, through the server of the app and without it. */

import { fileURLToPath } from 'node:url';
import { createSite } from '../../tools/serve.js';
import { describe, expect } from './harness.js';
import { page, useEditor, works, inApp } from './editor_page.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** A red square, as Roblox would send it */
const RED = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>';
const image = (globalid, image_id, more) => ({ class: 'ImageLabel', globalid, image_id, size: '{0, 100},{0, 100}', background_transparency: '1', ...more });

async function served(ask, work) {
  const server = createSite(ROOT, { ask });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${server.address().port}/`;
  try {
    await page.open(`${address}index.html`);
    await page.until(() => window.__CATWEB_APP__?.store.doc);
    await work(address);
  } finally {
    await page.open('about:blank');
    server.closeAllConnections();
    server.close();
  }
}
const kinds = () => page.run(() => [...document.querySelectorAll('#previewCanvas .cw-image')].map((el) => el.className.replace('cw-image ', '')));

describe('Pictures of Roblox', () => {
  useEditor();

  works('1.1 shows the real ones, tinted and as large as they should be, and a placeholder for the rest', async () => {
    const asked = [];
    await served(async (ids) => { asked.push(...ids); return Object.fromEntries(ids.filter((id) => id !== '999').map((id) => [id, RED])); }, async () => {
      await inApp((app, doc) => app.loadDocument(doc), [
        image('a', '111'), image('b', '999'), image('c', '111', { image_color: '#00ff00', scale_type: 'Fit' }), image('d', '128490289676597', { scale_type: 'Tile', tile_size: '{0, 20},{0.5, 0}' })
      ]);
      await page.until(() => document.querySelectorAll('.cw-image-picture').length === 3 && document.querySelector('.cw-image-badge'));
      expect(await kinds()).toEqual(['cw-image-picture', 'cw-image-badge', 'cw-image-picture cw-image-tinted', 'cw-image-picture']);
      expect(await page.run(() => [...document.querySelectorAll('.cw-picture')].map((el) => { const look = getComputedStyle(el); return [look.backgroundSize, look.backgroundBlendMode]; })))
        .toEqual([['100% 100%', 'normal'], ['contain, auto, auto', 'multiply'], ['20px 50%', 'normal']]);
      // Everything only once, however often it is drawn
      expect(new Set(asked).size).toBe(asked.length);
      // They are part of a picture of the page
      const shot = await page.run(async (doc) => {
        const { image: url } = await window.CatWebAPI.render(doc);
        const img = new Image();
        img.src = url;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const pen = canvas.getContext('2d');
        pen.drawImage(img, 0, 0);
        return [...pen.getImageData(50, 50, 1, 1).data];
      }, [image('a', '222')]);
      expect(shot).toEqual([255, 0, 0, 255]);
    });
  });

  works('1.2 goes on with placeholders when Roblox doesn’t answer', async () => {
    await served(async () => { throw new Error('gone'); }, async (address) => {
      await inApp((app, doc) => app.loadDocument(doc), [image('a', '111')]);
      await page.until(() => document.querySelector('.cw-image-badge svg'));
      expect(await kinds()).toEqual(['cw-image-badge']);
      const status = async (name) => (await fetch(address + name)).status;
      expect([await status('roblox/images?ids=1,x'), await status('roblox/images?ids=1'), await status('..%2fpackage.json'), await status('nothing'), await status('css')]).toEqual([400, 502, 404, 404, 404]);
      expect(await status('..%5cpackage.json') >= 400).toBe(true);
      expect(await (await fetch(`${address}index.html`)).text()).toContain('bundle.js');
    });
  });

  works('1.3 picks a picture by its name instead of its ID', async () => {
    await served(async () => ({}), async () => {
      await inApp((app, doc) => { app.loadDocument(doc); app.setMode('page'); app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a'))]); app.toggleProperties(true); }, [image('a', '111')]);
      await page.click('.wr-picture');
      await page.until(() => document.querySelectorAll('.wr-icon-tile').length === 120);
      await page.run(() => { document.querySelector('.wr-icons-scroll').scrollTop = 1e6; });
      await page.until(() => document.querySelectorAll('.wr-icon-tile').length > 120);
      await page.click('.wr-dialog input');
      await page.type('zzzz');
      await page.until(() => !document.querySelector('.wr-icon-tile') && document.querySelector('.is-icons .wr-hint').checkVisibility());
      await page.run(() => { document.querySelector('.wr-dialog input').value = ''; });
      await page.type('home');
      await page.until(() => document.querySelector('.wr-icon-tile')?.title === 'home');
      await page.click('.wr-icon-tile');
      const id = await inApp((app) => app.store.index.byId.get('a').image_id);
      expect(/^\d{5,}$/.test(id) && id !== '111').toBe(true);
      expect(await inApp((app) => app.store.index.byId.get('a').image)).toBe(`rbxassetid://${id}`);
      // The library has a picture of it, also without an answer of Roblox
      await page.until(() => document.querySelector('.wr-picture img') && document.querySelector('.cw-image-picture'));
      await page.run(() => window.__CATWEB_APP__.undo());
      expect(await inApp((app) => app.store.index.byId.get('a').image_id)).toBe('111');
    });
  });
});
