/** Pictures of Roblox, through the server of the app and without it. */

import { fileURLToPath } from 'node:url';
import { createSite } from '../../tools/serve.js';
import { describe, expect } from './harness.js';
import { INDEX, page, useEditor, works, inApp, menu } from './editor_page.js';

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

  works('1.1b cuts pictures out, mirrors, tiles and slices them, also while a script changes them', async () => {
    await served(async (ids) => Object.fromEntries(ids.map((id) => [id, RED])), async () => {
      await inApp((app, doc) => app.loadDocument(doc), [
        image('a', '111', { scale_type: 'Tile' }), image('b', '111'), image('c', '111', { scale_type: 'Fit' }), image('d', '111', { scale_type: 'Tile' }),
        image('e', '111', { scale_type: 'Slice', size: '{0, 100},{0, 160}' }), image('f', '111', { scale_type: 'Slice', slice_center: '256,256,768,768', slice_scale: '0.125' })
      ]);
      await page.until(() => document.querySelectorAll('.cw-image-picture').length === 6);
      await page.run(() => {
        const { runtime } = window.__CATWEB_APP__;
        const set = (id, key, value) => { const node = runtime.elementsByGlobalId.get(id); node[key] = value; runtime._redraw(node, key); };
        set('a', 'tile_size', '{0.5, 0},{0, 30}');
        set('b', 'image_rect_size', '-512, 1024');
        set('b', 'image_rect_offset', '1024, 0');
        set('c', 'image_rect_size', '1024, 512');
        set('d', 'image_rect_size', '512, 512');
      });
      await page.until(() => document.querySelector('[data-globalid=c] .cw-picture').style.width);
      const looks = (id) => page.run((name) => [...document.querySelectorAll(`[data-globalid=${name}] .cw-picture`)].map((el) => {
        const look = getComputedStyle(el);
        return [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight, look.backgroundSize, look.backgroundPosition, look.backgroundRepeat, look.transform].join(' | ');
      }), id);
      expect(await looks('a')).toEqual(['0 | 0 | 100 | 100 | 50% 30px | 0px 0px | repeat | none']);
      expect(await looks('b')).toEqual(['0 | 0 | 100 | 100 | 200% 100% | 100% 0% | no-repeat | matrix(-1, 0, 0, 1, 0, 0)']);
      expect(await looks('c')).toEqual(['0 | 25 | 100 | 50 | 100% 200% | 0% 0% | no-repeat | none']);
      // A cut-out is never tiled
      expect(await looks('d')).toEqual(['0 | 0 | 100 | 100 | 200% 200% | 0% 0% | no-repeat | none']);
      const boxes = async (id) => (await looks(id)).map((look) => look.split(' | ').slice(0, 4).join(' ')).filter((box) => !/ 0( \d+)?$/.test(box));
      // Without a slice center everything belongs to the corner at the bottom right
      expect(await boxes('e')).toEqual(['0 0 100 60', '0 60 100 100']);
      expect(await boxes('f')).toEqual(['0 0 32 32', '32 0 36 32', '68 0 32 32', '0 32 32 36', '32 32 36 36', '68 32 32 36', '0 68 32 32', '32 68 36 32', '68 68 32 32']);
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

  works('1.2b asks RoProxy where the app has no server, as on the website', async () => {
    await served(async () => ({}), async () => {
      await page.run((red) => {
        const real = window.fetch;
        window.asked = [];
        window.fetch = async (address, options) => {
          const url = String(address);
          if (url.startsWith('roblox/images')) return new Response('', { status: 404 });
          if (!url.includes('roproxy.com')) return real(address, options);
          window.asked.push([url.split('?')[0].split('/v1/')[1], options.credentials, options.referrerPolicy]);
          const ids = new URL(url).searchParams.get(url.includes('headshot') ? 'userIds' : 'assetIds').split(',');
          return Response.json({ data: ids.map((id) => ({ targetId: Number(id), state: id === '999' ? 'Blocked' : 'Completed', imageUrl: id === '999' ? '' : red })) });
        };
      }, RED);
      await inApp((app, doc) => app.loadDocument(doc), [image('a', '111'), image('b', 'avatar:1'), image('c', '999')]);
      await page.until(() => document.querySelectorAll('.cw-image-picture').length === 2 && document.querySelector('.cw-image-badge'));
      expect(await kinds()).toEqual(['cw-image-picture', 'cw-image-picture', 'cw-image-badge']);
      expect((await page.run(() => window.asked)).sort()).toEqual([['assets', 'omit', 'no-referrer'], ['users/avatar-headshot', 'omit', 'no-referrer']]);
    });
  });

  works('1.2c asks RoProxy from file:// as well, and once more when there was no answer', async () => {
    await page.open(INDEX);
    await page.until(() => window.__CATWEB_APP__?.store.doc);
    await page.run((red) => {
      const real = window.fetch;
      window.asked = [];
      window.fetch = async (address, options) => {
        const url = String(address);
        if (url.startsWith('data:')) return real(address, options);
        const ids = (new URL(url).searchParams.get('assetIds') ?? '').split(',');
        // The page that was open before has pictures too
        if (ids.includes('111')) window.asked.push(url.split('/v1/')[0]);
        if (window.asked.length === 1) return new Response('', { status: 429 });
        return Response.json({ data: ids.map((id) => ({ targetId: Number(id), state: 'Completed', imageUrl: red })) });
      };
    }, RED);
    await inApp((app, doc) => app.loadDocument(doc), [image('a', '111')]);
    await page.until(() => document.querySelector('.cw-image-picture'));
    expect(await page.run(() => window.asked)).toEqual(['https://thumbnails.roproxy.com', 'https://thumbnails.roproxy.com']);
  });

  works('1.2d waits for a picture that Roblox is still drawing, without holding up the others', async () => {
    let round = 0;
    await served(async (ids) => Object.fromEntries(ids.map((id) => [id, id === '222' && ++round < 3 ? '' : RED])), async () => {
      await inApp((app, doc) => app.loadDocument(doc), [image('a', '111'), image('b', '222')]);
      await page.until(() => document.querySelectorAll('.cw-image-picture').length === 1);
      expect(await kinds()).toEqual(['cw-image-picture']);
      await page.until(() => document.querySelectorAll('.cw-image-picture').length === 2);
      expect(round).toBe(3);
    });
  });

  works('1.3 picks a picture by its name instead of its ID', async () => {
    await served(async () => ({}), async () => {
      await inApp((app, doc) => { app.loadDocument(doc); app.setMode('page'); app.selection.set([window.CatWeb.keyOf(app.store.index.byId.get('a'))]); app.toggleProperties(true); }, [image('a', '111')]);
      await page.click('.wr-finding .wr-find');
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

  works('1.4 finds a sound for a block by category and name', async () => {
    await served(async () => ({}), async () => {
      const block = { id: '5', globalid: 'x1', text: ['Play audio', { value: '', t: 'string', l: 'id', assetbrowser: 'audio' }, '→', { value: '', t: 'string', l: 'variable?' }] };
      await inApp((app, doc) => { app.loadDocument(doc); app.openScript(window.CatWeb.keyOf(app.store.index.byId.get('s1')), 'blocks'); }, [{ class: 'script', globalid: 's1', alias: 'music', enabled: 'true', content: [{ id: '0', globalid: 'e1', text: ['When website loaded...'], actions: [block], x: '40', y: '40', width: '350' }] }]);
      await page.click('.wr-blocks .wr-slot-find');
      await page.click('.wr-find-bar .wr-select');
      await menu('Click');
      await page.click('.wr-dialog input');
      await page.type('bubble nonsense');
      // A word that nothing has doesn't hide the others
      await page.until(() => document.querySelector('.wr-sound b')?.textContent.includes('bubble'));
      await page.click('.wr-sound-pick');
      const value = () => inApp((app) => app.store.index.byId.get('s1').content[0].actions[0].text[1].value);
      expect(await value()).toMatch(/^\d{6,}$/);
      await page.keys('Control+z');
      expect(await value()).toBe('');
    });
  });
});
