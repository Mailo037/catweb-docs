/**
 * Test Suite: opening, keeping and pasting
 * Nothing somebody worked on may get lost: not with a reload, a link, a second window, a full
 * browser, a mistake in the JSON or a paste at the wrong moment.
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect } from './harness.js';
import { INDEX, page, useEditor, works, inApp, inOtherWindow, load, element, tree, undo, frame, layoutPage } from './editor_page.js';

const LAST = 'catweb-runner:last-document';
const site = (title, ...webcontent) => ({ favicon: '1', title, background: '#000000', webcontent });
const box = (globalid, alias = globalid) => frame(globalid, alias, '{0, 0},{0, 0}', '{0, 100},{0, 100}');
const stored = (key) => page.run((name) => JSON.parse(localStorage.getItem(name)), key);
const kept = () => page.run(() => JSON.parse(localStorage.getItem('catweb-runner:sites') ?? '[]').map((entry) => entry.name));
const openName = () => inApp((app) => app.store.doc.title);
const toastText = () => page.run(() => [...document.querySelectorAll('.wr-toast')].at(-1)?.querySelector('span:not(.wr-icon)')?.textContent ?? '');
/** Opens the app like a new visit. Changing only the part after # would not load it again. */
const visit = async (address = INDEX) => {
  await page.open('about:blank');
  await page.open(address);
  await page.until(() => window.__CATWEB_APP__?.store.doc);
};
/** Starts with an empty browser and this site open, already changed by somebody. */
const workOn = async (doc) => {
  await inApp((app) => { app.documents.save.cancel(); app.documents.remember = () => {}; localStorage.clear(); });
  await visit();
  await inApp((app, json) => {
    app.loadDocument(json, { edit: true });
    app.store.commit({ ...app.store.doc, title: `${app.store.doc.title}!` });
    app.documents.remember();
  }, doc);
};
/** What another window with the same site would do: it keeps a newer version of it and goes on with something else. */
const keepElsewhere = (title) => page.run((last, name) => {
  const { id, json } = JSON.parse(localStorage.getItem(last));
  localStorage.setItem(`catweb-runner:site:${id}`, JSON.stringify({ ...JSON.parse(json), title: name }));
  localStorage.setItem('catweb-runner:sites', JSON.stringify([{ id, name, time: 5, size: 9 }]));
  localStorage.setItem(last, JSON.stringify({ id: 'elsewhere', name: 'Elsewhere', json: '{"title":"Elsewhere","webcontent":[{"class":"Frame","globalid":"e"}]}', edited: true }));
}, LAST, title);
const openFromList = async (name) => {
  await inApp((app) => app.documentMenu().find((item) => item.label === 'Your sites').action());
  await page.click('.wr-list .wr-row', name);
  await page.frames();
};
const jsonText = () => inApp((app) => app.editors.json.editor.text);
const link = (doc) => `${INDEX}#data=${Buffer.from(typeof doc === 'string' ? doc : JSON.stringify(doc)).toString('base64')}`;
const typeJson = (from, to) => inApp((app, a, b) => {
  const { editor } = app.editors.json;
  const at = editor.text.indexOf(a);
  editor.replace(at, at + a.length, b);
}, from, to);

describe('Opening, keeping and pasting', () => {
  useEditor();

  describe('1. Your sites', () => {
    works('1.1 a site survives a reload and moves to the list when another one is opened', async () => {
      await workOn(site('Mine', box('a')));
      await visit();
      expect(await openName()).toBe('Mine!');
      expect(await kept()).toEqual([]);
      await inApp((app, doc) => app.documents.openSafely(doc), site('Other'));
      expect([await openName(), await kept()]).toEqual(['Other', ['Mine!']]);
    });

    works('1.2 a link doesn’t push out the saved site', async () => {
      await workOn(site('Mine', box('a')));
      const data = Buffer.from(JSON.stringify(site('Friend', box('b')))).toString('base64');
      await visit(`${INDEX}#data=${data}`);
      expect(await openName()).toBe('Friend');
      await page.until(() => localStorage.getItem('catweb-runner:last-document').includes('Friend'));
      expect(await kept()).toEqual(['Mine!']);
    });

    works('1.3 two windows with the same site keep both versions', async () => {
      await workOn(site('Mine', box('a')));
      const before = await stored(LAST);
      const other = { ...before, json: before.json.replace('Mine!', 'Mine in the other window'), name: 'Mine in the other window' };
      await page.run((key, entry) => localStorage.setItem(key, JSON.stringify(entry)), LAST, other);
      await inApp((app) => { app.store.commit({ ...app.store.doc, title: 'Mine here' }); app.documents.remember(); });
      expect(await kept()).toEqual(['Mine in the other window']);
      const now = await stored(LAST);
      expect([now.name, now.id === before.id]).toEqual(['Mine here', false]);
    });

    works('1.4 a window nobody touched doesn’t overwrite what is newer', async () => {
      await workOn(site('Mine', box('a')));
      await visit();
      await page.run((key) => localStorage.setItem(key, '{"json":"[]","edited":true,"name":"Newer"}'), LAST);
      await page.run(() => { window.dispatchEvent(new Event('pagehide')); });
      expect((await stored(LAST)).name).toBe('Newer');
    });

    works('1.5 a site from the list is updated and not doubled', async () => {
      await workOn(site('Mine', box('a')));
      for (const n of [1, 2, 3]) {
        await inApp((app, doc) => app.documents.openSafely(doc), site('Between'));
        await inApp((app) => app.documentMenu().find((item) => item.label === 'Your sites').action());
        await page.click('.wr-list .wr-row', 'Mine');
        await inApp((app, title) => { app.store.commit({ ...app.store.doc, title }); }, `Mine ${n}`);
        await page.frames();
      }
      await inApp((app, doc) => app.documents.openSafely(doc), site('Last'));
      expect(await kept()).toEqual(['Mine 3']);
    });

    works('1.6 asks when the browser is full, and leaves the other sites alone', async () => {
      await workOn(site('First', box('a')));
      await inApp((app, doc) => app.documents.openSafely(doc), site('Big', box('b')));
      await page.run(() => { for (let size = 1 << 20; size > 64; size >>= 1) for (let i = 0; i < 12; i++) try { localStorage.setItem(`fill${size}-${i}`, 'x'.repeat(size)); } catch { break; } });
      const answer = inApp((app) => { app.store.commit({ ...app.store.doc, title: 'Big'.repeat(3000) }); app.documents.openSafely([]).then((opened) => { window.opened = opened; }); });
      await answer;
      await page.click('.wr-dialog footer button', 'Cancel');
      expect(await page.until(() => ('opened' in window ? { opened: window.opened } : null))).toEqual({ opened: false });
      expect((await openName()).startsWith('BigBig')).toBe(true);
      expect(await kept()).toEqual(['First!']);
      expect(await inApp((app) => app.loadDocument([]))).toBe(false);
      await inApp((app) => { app.documents.save.cancel(); app.documents.remember = () => {}; localStorage.clear(); });
      await visit();
    });

    works('1.7 a window nobody touched doesn’t put its old version over a newer one in the list', async () => {
      await workOn(site('Mine', box('a')));
      await visit();
      await keepElsewhere('Mine, newer');
      await inApp((app, doc) => app.documents.openSafely(doc), site('Other', box('b')));
      expect([await openName(), await kept()]).toEqual(['Other', ['Elsewhere', 'Mine, newer']]);
      expect(await page.run(() => Object.keys(localStorage).filter((key) => localStorage.getItem(key).includes('Mine')).length)).toBe(2);
    });

    works('1.8 the newer version opens from the list, although an old one is open', async () => {
      await workOn(site('Mine', box('a')));
      await visit();
      await keepElsewhere('Mine, newer');
      await openFromList('Mine, newer');
      expect(await openName()).toBe('Mine, newer');
      await inApp((app) => app.documentMenu().find((item) => item.label === 'Your sites').action());
      expect(await page.run(() => document.querySelector('.wr-list [aria-current="true"]').textContent)).toBe('Mine, newerOpen');
      await page.keys('Escape');
    });

    works('1.9 changes on an old version become a site of their own', async () => {
      await workOn(site('Mine', box('a')));
      await visit();
      await keepElsewhere('Mine, newer');
      await inApp((app, doc) => { app.store.commit({ ...app.store.doc, title: 'Mine here' }); return app.documents.openSafely(doc); }, site('Other', box('b')));
      expect((await kept()).sort()).toEqual(['Elsewhere', 'Mine here', 'Mine, newer']);
    });

    works('1.10 the same with two real windows', async () => {
      await workOn(site('Mine', box('a')));
      const listed = () => page.run(() => Object.fromEntries(JSON.parse(localStorage.getItem('catweb-runner:sites') ?? '[]').map(({ id, name }) => [name, JSON.parse(localStorage.getItem(`catweb-runner:site:${id}`)).webcontent.length])));
      await inOtherWindow(async ({ here, there }) => {
        expect(await openName()).toBe('Mine!');
        await here();
        await inApp((app, doc) => { app.edit.paste(doc.webcontent); return app.documents.openSafely(doc); }, site('Next', box('x'), box('y')));
        expect(await listed()).toEqual({ 'Mine!': 3 });
        await there();
        await inApp((app, doc) => app.documents.openSafely(doc), site('Only looked', box('z')));
        expect(await listed()).toEqual({ 'Mine!': 3 });
        await openFromList('Mine!');
        expect(await tree()).toBe('a x y');
        // Now both change it
        await here();
        await openFromList('Mine!');
        await inApp((app) => { app.store.commit({ ...app.store.doc, title: 'First' }); app.documents.remember(); });
        await there();
        await inApp((app, doc) => { app.store.commit({ ...app.store.doc, title: 'Second' }); return app.documents.openSafely(doc); }, site('Last', box('z')));
      });
      await inApp((app, doc) => app.documents.openSafely(doc), site('Last', box('z')));
      expect(await listed()).toEqual({ First: 3, Second: 3 });
    });

    works('1.11 a new page can be started while the JSON is open', async () => {
      await load(site('Mine', box('a')), 'json');
      await inApp((app) => app.documentMenu().find((item) => item.label.startsWith('New')).action());
      await page.click('.wr-card', 'Blank');
      await page.until(() => window.__CATWEB_APP__.store.index.keys?.length === 0 || !window.__CATWEB_APP__.store.doc.webcontent.length);
      await page.frames();
      expect(await inApp((app) => [app.mode, document.querySelector('.wr-side h2')?.textContent ?? app.sideTitle.textContent])).toEqual(['page', 'Insert']);
      await inApp((app) => { app.edit.paste([{ class: 'Frame', globalid: 'n', alias: 'new' }]); app.setMode('json'); });
      expect(await jsonText()).toContain('"new"');
    });

    works('1.12 two windows with different sites that change in turns have one place each', async () => {
      const retitle = async (title) => {
        // What the other window has written needs a moment to get here
        await page.run(() => new Promise((done) => setTimeout(done, 60)));
        await inApp((app, name) => { app.store.commit({ ...app.store.doc, title: name }); app.documents.remember(); }, title);
      };
      await workOn(site('Apple', box('a')));
      await inApp((app) => { app.setMode('code'); });
      await inOtherWindow(async ({ here, there }) => {
        await inApp((app, doc) => { app.loadDocument(doc, { edit: true, edited: true }); }, site('Berry', box('b')));
        for (let i = 1; i <= 3; i++) {
          await here();
          await retitle(`Apple ${i}`);
          await there();
          await retitle(`Berry ${i}`);
        }
        expect((await kept()).sort()).toEqual(['Apple 3', 'Berry 2']);
      });
      await retitle('Apple 4');
      expect((await kept()).sort()).toEqual(['Apple 3', 'Berry 3']);
      await inApp((app, doc) => app.documents.openSafely(doc), site('Last', box('z')));
      expect((await kept()).sort()).toEqual(['Apple 4', 'Berry 3']);
    });

    works('1.13 a site that was left in one window and changed in another one stays one site', async () => {
      await workOn(site('Mine', box('a')));
      await inOtherWindow(async ({ here, there }) => {
        await here();
        await inApp((app, doc) => app.documents.openSafely(doc), site('Next', box('x')));
        await there();
        await inApp((app, doc) => { app.store.commit({ ...app.store.doc, title: 'Mine, changed' }); return app.documents.openSafely(doc); }, site('Last', box('z')));
      });
      expect(await kept()).toEqual(['Mine, changed']);
      // A page that a program draws in between doesn't double it either
      await workOn(site('Mine', box('a')));
      await inApp((app, doc) => { window.CatWebAPI.render(doc); }, site('Drawn', box('b')));
      expect(await kept()).toEqual(['Mine!']);
      await visit();
      expect(await openName()).toBe('Mine!');
      await inApp((app, doc) => { app.store.commit({ ...app.store.doc, title: 'Mine, changed' }); return app.documents.openSafely(doc); }, site('Last', box('z')));
      expect(await kept()).toEqual(['Mine, changed']);
    });

    works('1.14 Undo after removing a site doesn’t put its old version over the new one', async () => {
      await workOn(site('Mine', box('a')));
      await inApp((app, doc) => app.documents.openSafely(doc), site('Other', box('b')));
      await openFromList('Mine!');
      await inApp((app) => app.store.commit({ ...app.store.doc, title: 'An hour later' }));
      await inApp((app) => app.documentMenu().find((item) => item.label === 'Your sites').action());
      await page.click('.wr-list .wr-row .wr-icon-btn');
      expect(await kept()).toEqual([]);
      await inApp((app, doc) => app.documents.openSafely(doc), site('Other', box('b')));
      expect(await kept()).toEqual(['An hour later']);
      await page.click('.wr-toast button', 'Undo');
      expect(await kept()).toEqual(['An hour later']);
      await inApp(() => document.querySelector('.wr-dialog-back, .wr-dialog')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      // Without another version, it is back
      await inApp((app) => { for (const el of document.querySelectorAll('.wr-toast')) el.remove(); app.documentMenu().find((item) => item.label === 'Your sites').action(); });
      await page.click('.wr-list .wr-row .wr-icon-btn');
      expect(await kept()).toEqual([]);
      await page.click('.wr-toast button', 'Undo');
      expect(await kept()).toEqual(['An hour later']);
      await page.keys('Escape');
    });
  });

  describe('2. Text that isn’t finished', () => {
    works('2.1 what was typed a moment ago is part of the copy', async () => {
      await load(site('Before', box('a')), 'json');
      await typeJson('"Before"', '"After"');
      await inApp((app) => app.documents.copyForGame());
      expect(await openName()).toBe('After');
      await load(layoutPage());
      await inApp((app) => app.selection.set([window.CatWeb.keyOf(app.store.index.byAlias.get('go')[0])]));
      await page.click('.wr-props .wr-number-input[aria-label="Width"], .wr-props .wr-number-input');
      await page.keys('Control+a');
      await page.type('77');
      await inApp((app) => app.flush());
      expect(JSON.stringify(await element('go'))).toContain('77');
      await page.keys('Escape');
    });

    works('2.2 says when a mistake keeps the last changes out, and still has them after a reload', async () => {
      await workOn(site('Mine', box('a')));
      await inApp((app) => app.setMode('json'));
      await typeJson('"Mine!"', '"Changed" x');
      await page.until(() => window.__CATWEB_APP__.editors.json.draft);
      await inApp((app) => app.documents.copyForGame());
      expect(await toastText()).toBe('Copied without your last changes: the JSON isn’t finished');
      await page.until(() => localStorage.getItem('catweb-runner:last-document').includes('"draft"'));
      await visit();
      expect(await toastText()).toBe('The JSON you were writing isn’t finished');
      await page.click('.wr-toast button');
      expect(await inApp((app) => [app.mode, app.editors.json.editor.text.includes('"Changed" x'), document.querySelector('.wr-editor-status').textContent])).toEqual(['json', true, 'Line 3: “x” needs quotes']);
      await typeJson('"Changed" x', '"Changed"');
      await inApp((app) => app.flush());
      expect(await openName()).toBe('Changed');
    });

    works('2.3 repairing old JSON doesn’t take back what changed on the page', async () => {
      await load(site('Mine', box('a')), 'json');
      await typeJson('"Mine"', '"Mine" x');
      await inApp((app) => app.flush());
      await inApp((app) => { app.setMode('page'); app.edit.paste([{ class: 'Frame', globalid: 'n', alias: 'new' }]); app.setMode('json'); });
      await typeJson('"Mine" x', '"Repaired"');
      await inApp((app) => app.flush());
      expect([await openName(), await tree()]).toEqual(['Mine', 'a new']);
      await page.click('.wr-editor-note button', 'Show the site');
      expect(await inApp((app) => app.editors.json.editor.text.includes('"new"'))).toBe(true);
      expect(await inApp((app) => app.editors.json.draft)).toBe(null);
    });

    works('2.4 the text can win when somebody says so, and that can be undone', async () => {
      await load(site('Mine', box('a')), 'json');
      await typeJson('"Mine"', '"Mine" x');
      await inApp((app) => { app.flush(); app.store.commit({ ...app.store.doc, title: 'Elsewhere' }); });
      await typeJson('"Mine" x', '"Repaired"');
      await inApp((app) => app.flush());
      expect(await openName()).toBe('Elsewhere');
      await page.click('.wr-editor-note button', 'Keep this text');
      expect(await openName()).toBe('Repaired');
      await inApp((app) => app.undo());
      expect(await openName()).toBe('Elsewhere');
    });

    works('2.5 a file with a mistake opens once it is repaired, and the site before is kept', async () => {
      await workOn(site('Mine', box('a')));
      await inApp((app) => app.documents.openFile(new File(['{"title":"From a file" "background":"#000000","webcontent":[]}'], 'x.json')));
      expect([await openName(), await toastText()]).toEqual(['Mine!', 'x.json has a mistake in its JSON']);
      await typeJson('file" "', 'file", "');
      await inApp((app) => app.flush());
      expect([await openName(), await kept()]).toEqual(['From a file', ['Mine!']]);
    });

    works('2.6 another document takes the old mistake away', async () => {
      await load(site('One', box('a')), 'json');
      await inApp((app) => { app.loadDocument('[{"class":"Frame" "globalid":"f"}]'); });
      await inApp((app, doc) => { app.loadDocument(doc); app.setMode('json'); }, site('Two', box('b')));
      expect(await inApp((app) => [app.editors.json.draft, app.editors.json.editor.text.includes('"Two"')])).toEqual([null, true]);
    });

    works('2.7 unfinished code belongs to its site, not to a copy of it', async () => {
      const script = { class: 'script', globalid: 's1', alias: 'main', content: [] };
      const code = () => inApp((app) => app.editors.code.editor.text);
      await load(site('One', box('a'), script), 'code');
      await page.click('.wr-code');
      await page.type('when loaded:\nlog(');
      await inApp((app) => app.flush());
      const id = await inApp((app) => app.documents.id);
      const written = await code();
      await load(site('Two', box('a'), script), 'code');
      expect(await code()).not.toContain('log(');
      await inApp((app, first) => { app.documents.open(JSON.parse(localStorage.getItem(`catweb-runner:site:${first}`)), { id: first, edit: true }); app.setMode('code'); }, id);
      expect([await openName(), await code()]).toEqual(['One', written]);
      await inApp((app) => app.documents.copyForGame());
      expect(await toastText()).toBe('Copied without your last changes: the code of main isn’t finished');
    });

    works('2.8 says when names have to stay', async () => {
      const act = (id, ...text) => ({ id, globalid: `x${id}`, text });
      const name = (value) => ({ value, t: 'string', l: 'variable' });
      await load(site('One', { class: 'script', globalid: 's1', alias: 'main', content: [{ id: '0', globalid: 'e1', x: '0', y: '0', width: '350', text: ['When website loaded...'], actions: [act('11', 'Set', name('item1'), 'to', { value: '5', t: 'string', l: 'any' }), act('0', 'Log', { value: '{item{i}}', t: 'any' })] }] }));
      await inApp((app) => app.documents.copyForGame({ numbers: true }));
      expect(await toastText()).toContain('had to stay');
    });

    works('2.9 a mistake that is repaired after a reload doesn’t take back what changed since', async () => {
      await workOn(site('Mine', box('a')));
      await inApp((app) => app.setMode('json'));
      await typeJson('"Mine!"', '"Mine!" x');
      await inApp((app) => { app.flush(); app.edit.paste([{ class: 'Frame', globalid: 'n', alias: 'new' }]); app.documents.remember(); });
      await visit();
      await inApp((app) => app.setMode('json'));
      await typeJson('"Mine!" x', '"Repaired"');
      await inApp((app) => app.flush());
      expect([await openName(), await tree()]).toEqual(['Mine!', 'a new']);
      // The question is still there after another reload, with what was typed last
      await typeJson('"Repaired"', '"Repaired twice"');
      await inApp((app) => { app.flush(); app.documents.save.flush?.(); app.documents.remember(); });
      await visit();
      await inApp((app) => app.setMode('json'));
      expect([await openName(), await tree()]).toEqual(['Mine!', 'a new']);
      await page.click('.wr-editor-note button', 'Keep this text');
      expect([await openName(), await tree()]).toEqual(['Repaired twice', 'a']);
      await inApp((app) => app.undo());
      expect(await tree()).toBe('a new');
    });

    works('2.10 a broken file leaves the JSON alone that was being written', async () => {
      const broken = '{"title":"From a file" "background":"#000000","webcontent":[]}';
      const note = () => page.run(() => document.querySelector('.wr-editor-note').textContent);
      await workOn(site('Mine', box('a')));
      await inApp((app) => app.setMode('json'));
      await typeJson('"Mine!"', '"Mine!" own');
      await inApp((app, text) => { app.flush(); app.setMode('page'); return app.documents.openFile(new File([text], 'x.json')); }, broken);
      expect([await jsonText(), await note()]).toEqual([broken, 'This text has a mistake and isn’t open yet.Show the site']);
      await inApp((app) => app.documents.copyForGame());
      expect(await toastText()).toBe('Copied without the text in JSON, which has a mistake and isn’t open yet');
      await inApp((app) => app.documents.remember());
      await visit();
      await inApp((app) => app.setMode('json'));
      expect(await jsonText()).toBe(broken);
      await page.click('.wr-editor-note button', 'Show the site');
      expect([(await jsonText()).includes('"Mine!" own'), await page.run(() => document.querySelector('.wr-editor-note').hidden), await inApp((app) => app.validationResult.errors.length)]).toEqual([true, true, 0]);
      // Repairing the file opens it, and the site takes its unfinished text along
      await inApp((app, text) => app.documents.openFile(new File([text], 'x.json')), broken);
      await typeJson('file" "', 'file", "');
      await inApp((app) => app.flush());
      expect([await openName(), await kept()]).toEqual(['From a file', ['Mine!']]);
      await openFromList('Mine!');
      expect([await openName(), (await jsonText()).includes('"Mine!" own')]).toEqual(['Mine!', true]);
    });

    works('2.11 unfinished JSON stays with its site when a link is opened', async () => {
      await workOn(site('Mine', box('a')));
      await inApp((app) => app.setMode('json'));
      await typeJson('"Mine!"', '"Mine!" own');
      await inApp((app) => { app.flush(); app.documents.remember(); });
      await visit(link(site('Friend', box('b'))));
      await page.until(() => localStorage.getItem('catweb-runner:last-document').includes('Friend'));
      expect([await openName(), await kept(), await inApp((app) => app.editors.json.draft)]).toEqual(['Friend', ['Mine!'], null]);
      // And what is written into a site from a link comes back without the link
      await inApp((app) => app.setMode('json'));
      await typeJson('"Friend"', '"Friend" typed');
      await inApp((app) => app.flush());
      expect(await page.run(() => location.hash)).toBe('');
      await openFromList('Mine!');
      expect((await jsonText()).includes('"Mine!" own')).toBe(true);
      await openFromList('Friend');
      expect((await jsonText()).includes('"Friend" typed')).toBe(true);
    });

    works('2.12 another site that is pasted into the JSON doesn’t replace the open one', async () => {
      await workOn(site('Mine', box('a'), box('b'), box('c')));
      const id = await inApp((app) => app.documents.id);
      await inApp((app, doc) => { app.setMode('json'); app.editors.json.editor.input.select(); app.editors.json.editor.replace(0, app.editors.json.editor.text.length, JSON.stringify(doc)); app.flush(); }, site('From the game', box('a'), box('x'), box('y'), box('z')));
      expect([await openName(), await kept(), await toastText()]).toEqual(['From the game', ['Mine!'], 'Opened the pasted site. The one before is in “Your sites”.']);
      expect(await inApp((app) => app.documents.id) === id).toBe(false);
      await inApp((app) => app.undo());
      expect([await openName(), await tree()]).toEqual(['Mine!', 'a b c']);
    });

    works('2.13 changes in many places don’t make it another site', async () => {
      await workOn(site('Mine', box('a'), box('b'), box('c')));
      const id = await inApp((app) => app.documents.id);
      await inApp((app) => app.setMode('json'));
      for (const name of ['a', 'b', 'c']) await typeJson(`"globalid": "${name}"`, `"globalid": "${name}${name}"`);
      await inApp((app) => app.flush());
      expect([await inApp((app) => app.documents.id) === id, await kept(), await inApp((app) => app.store.doc.webcontent.length)]).toEqual([true, [], 3]);
      // Neither does another kind of element on a small page
      await load(site('Small', box('a')), 'json');
      const small = await inApp((app) => app.documents.id);
      await typeJson('"class": "Frame"', '"class": "TextButton"');
      await typeJson('"globalid": "a"', '"globalid": "q"');
      await inApp((app) => app.flush());
      expect(await inApp((app) => [app.documents.id, app.store.doc.webcontent[0].class])).toEqual([small, 'TextButton']);
    });

    works('2.14 values that CatWeb doesn’t know don’t stop the window', async () => {
      const label = { class: 'TextLabel', globalid: 't', alias: 'label', text: 'Hi', size: '{0, 100},{0, 100}', position: '{0, 0},{0, 0}' };
      const odd = [
        { ...label, align_x: 'Center Left', align_y: 'Top Left' }, { ...label, class: 'constructor' }, { ...label, class: 'toString', children: [{ ...label, globalid: 'u' }] },
        { ...label, class: 'Frame', children: [{ class: 'UIGridLayout', globalid: 'g', padding: { a: 1 }, size: 5 }, { ...label, globalid: 'u' }] },
        { class: 'script', globalid: 's', alias: 'main', content: [null, 5, { id: '0', globalid: 'e', actions: [null] }] },
        ...[5, 'x', {}, [5, 'x', null, []]].map((children) => ({ class: 'Folder', globalid: 'f', alias: 'group', children }))
      ];
      for (const node of odd) {
        const title = JSON.stringify(node).slice(0, 60);
        await load(site('Before', box('a')));
        await load(site(title, node, box('after')));
        await inApp((app) => { app.selection.set([window.CatWeb.keyOf(app.store.doc.webcontent[0])]); });
        await page.frames();
        expect([title, await openName(), await inApp((app) => document.querySelector('.wr-top').textContent.includes(app.store.doc.title.slice(0, 20)))]).toEqual([title, title, true]);
      }
      await load(site('Odd', odd[0]));
      expect(await page.run(() => { const el = document.querySelector('.cw-text-align-x-center.cw-text-align-y-center'); return el && getComputedStyle(el).textAlign; })).toBe('center');
    });

    works('2.15 whatever isn’t a block in a script stops neither view, and is not counted', async () => {
      const log = (globalid, value) => ({ id: '0', globalid, text: ['Log', { value, t: 'string', l: 'any' }] });
      const event = (globalid, actions) => ({ id: '0', globalid, text: ['When website loaded...'], x: '4800', y: '4800', width: '350', actions });
      await load(site('Odd', { class: 'script', globalid: 's', alias: 'main', content: [null, 5, 'x', [], event('e1', [null, log('a1', 'one'), 7, log('a2', 'two')]), {}, event('e2', 'x')] }));
      for (const mode of ['blocks', 'code', 'blocks', 'page']) await inApp((app, name) => app.setMode(name), mode);
      await inApp((app) => app.setMode('code'));
      expect((await page.run(() => document.querySelector('.wr-code textarea').value)).split('\n').slice(0, 3)).toEqual(['when loaded:', '    log("one")', '    log("two")']);
      await load(site('Odd', { class: 'script', globalid: 's', alias: 'main', content: [null, event('e1', [null, log('a1', 'one'), 7, log('a2', 'two')])] }), 'blocks');
      await inApp((app) => { app.editors.blocks.select({ event: window.CatWeb.keyOf(app.store.index.scripts[0].content.find((one) => one?.id)), from: 1 }); app.editors.blocks.remove(); });
      expect(await inApp((app) => app.store.index.scripts[0].content.map((one) => one.actions.map((block) => block.globalid)))).toEqual([['a1']]);
    });

    works('2.16 a window that only looked leaves the unfinished JSON of the other one alone', async () => {
      const drafts = () => page.run(() => Object.keys(localStorage).filter((key) => key.startsWith('catweb-runner:draft:')).map((key) => JSON.parse(localStorage.getItem(key)).text.includes('unfinished')));
      await workOn(site('Mine', box('a')));
      await inOtherWindow(async ({ here, there }) => {
        await here();
        await inApp((app) => app.setMode('json'));
        await typeJson('"title": "Mine!"', '"title": "Mine!" unfinished');
        await inApp((app, doc) => app.documents.openSafely(doc), site('Next', box('x')));
        expect([await kept(), await drafts()]).toEqual([['Mine!'], [true]]);
        await there();
        await openFromList('Mine!');
        expect(await jsonText()).toContain('unfinished');
        await visit();
        await inApp((app, doc) => app.documents.openSafely(doc), site('Last', box('z')));
        expect(await drafts()).toEqual([true]);
      });
    });

    works('2.17 what was repaired in a broken file is work, whatever another window does', async () => {
      const broken = '{"title":"From a file" "background":"#000000","webcontent":[]}';
      const openBroken = () => inApp((app, text) => app.documents.openFile(new File([text], 'x.json')), broken);
      const repair = async (from = 'From a file') => { await typeJson(from, 'Repaired a bit'); await inApp((app) => { app.flush(); app.documents.remember(); }); };
      const everywhere = () => page.run(() => Object.keys(localStorage).filter((key) => localStorage.getItem(key).includes('Repaired a bit')).map((key) => key.split(':')[1]));
      await workOn(site('Mine', box('a')));
      await inOtherWindow(async ({ here, there }) => {
        await inApp((app) => { app.store.commit({ ...app.store.doc, title: 'From the second window' }); app.documents.remember(); });
        await here();
        await openBroken();
        await repair();
        expect(await everywhere()).toEqual(['last-document']);
        await visit();
        expect(await jsonText()).toContain('Repaired a bit');
        // The other one needs the place, so it goes to the list, and nobody loses anything
        await there();
        await inApp((app) => { app.store.commit({ ...app.store.doc, title: 'Second window, later' }); app.documents.remember(); });
        expect(await everywhere()).toEqual(['draft']);
        await here();
        await repair('Repaired a bit');
        await there();
        await inApp((app, doc) => app.documents.openSafely(doc), site('Last', box('z')));
        await here();
        await inApp((app, doc) => app.documents.openSafely(doc), site('Last', box('z')));
      });
      expect([(await kept()).sort(), await everywhere()]).toEqual([['Mine!', 'Second window, later'], ['draft']]);

      // In a site that was only looked at
      await workOn(site('Mine', box('a')));
      await inApp((app) => app.documents.open(app.store.doc, { sampleKey: 'interactive_counter' }));
      await openBroken();
      await repair();
      await inOtherWindow(async () => {
        await inApp((app, doc) => app.loadDocument(doc, { edit: true, edited: true }), site('Another', box('y')));
        expect(await everywhere()).toEqual(['draft']);
      });

      // A link brings its own text again, but not over the repairs
      await workOn(site('Mine', box('a')));
      await visit(link(broken));
      expect(await jsonText()).toBe(broken);
      expect(await page.run(() => location.hash.length > 1)).toBe(true);
      await repair();
      expect(await page.run(() => location.hash)).toBe('');
      await visit();
      expect(await jsonText()).toContain('Repaired a bit');
    });

    works('2.18 Undo goes back to the site before a pasted one, with its unfinished code', async () => {
      const started = { class: 'script', globalid: 's', alias: 'main', content: [{ id: '0', globalid: 'e', text: ['When website loaded...'], actions: [], x: '0', y: '0', width: '350' }] };
      const other = JSON.stringify(site('Pasted', ...['p', 'q', 'r'].map((id) => ({ ...box(id), text: `${id} says something that nothing else on any site says, so it is not the same`.repeat(2) }))), null, 2);
      const ids = () => inApp((app) => [app.documents.id, app.store.doc.title]);
      for (const by of ['button', 'text']) {
        await workOn(site('Mine', box('a'), box('b'), started));
        await inApp((app) => app.setMode('code'));
        await page.run(() => { const field = document.querySelector('.wr-code textarea'); field.focus(); field.setSelectionRange(field.value.length, field.value.length); });
        await page.type('\nwhen loaded:\nlog("unfin');
        await inApp((app) => { app.flush(); app.documents.remember(); app.setMode('json'); });
        const [id] = await ids();
        const before = await jsonText();
        const write = (text) => inApp((app, value) => { const { editor } = app.editors.json; editor.replace(0, editor.text.length, value); app.flush(); }, text);
        await write(other);
        const [pasted, title] = await ids();
        expect([title, pasted === id, await kept()]).toEqual(['Pasted', false, ['Mine!']]);
        if (by === 'button') await inApp((app) => app.undo());
        else await write(before);
        expect([by, await ids(), await kept()]).toEqual([by, [id, 'Mine!'], ['Mine!']]);
        // And forth again
        if (by === 'button') {
          await inApp((app) => app.redo());
          expect(await ids()).toEqual([pasted, 'Pasted']);
          await inApp((app) => app.undo());
        } else {
          await inApp((app) => app.undo());
          expect(await ids()).toEqual([pasted, 'Pasted']);
          await inApp((app) => app.undo());
        }
        expect(await ids()).toEqual([id, 'Mine!']);
        await inApp((app) => app.documents.remember());
        await visit();
        expect(await ids()).toEqual([id, 'Mine!']);
        await inApp((app) => app.setMode('code'));
        expect(await page.run(() => document.querySelector('.wr-code textarea').value)).toContain('log("unfin');
      }
    });

    works('2.19 another site in “Keep this text” doesn’t stay with the old one', async () => {
      const other = JSON.stringify(site('Pasted', ...['p', 'q', 'r'].map((id) => ({ ...box(id), text: `${id} says something that nothing else on any site says, so it is not the same`.repeat(2) }))));
      await workOn(site('Mine', box('a')));
      await inApp((app) => app.setMode('json'));
      await typeJson('"title": "Mine!"', '"title": "Mine!" oops');
      await inApp((app) => { app.flush(); app.setMode('page'); app.store.commit({ ...app.store.doc, title: 'Changed on the page' }); app.setMode('json'); });
      await inApp((app, text) => { const { editor } = app.editors.json; editor.replace(0, editor.text.length, text); app.flush(); }, other);
      await page.click('.wr-editor-note button', 'Keep this text');
      expect([await openName(), await kept()]).toEqual(['Pasted', ['Changed on the page']]);
      await openFromList('Changed on the page');
      expect([await openName(), await inApp((app) => app.editors.json.draft)]).toEqual(['Changed on the page', null]);
    });

    works('2.20 unfinished JSON behind a broken file asks before it takes back what changed since', async () => {
      await workOn(site('Mine', box('a')));
      await inApp((app) => app.setMode('json'));
      await typeJson('"title": "Mine!"', '"title": "Mine!" oops');
      await inApp((app) => { app.flush(); return app.documents.openFile(new File(['{"title":"From a file" "webcontent":[]}'], 'x.json')); });
      await inApp((app) => { app.setMode('page'); app.store.commit({ ...app.store.doc, title: 'Changed on the page' }); app.setMode('json'); });
      await page.click('.wr-editor-note button', 'Show the site');
      expect(await jsonText()).toContain('oops');
      await typeJson(' oops', '');
      await inApp((app) => app.flush());
      expect([await openName(), await page.run(() => document.querySelector('.wr-editor-note').textContent)]).toEqual(['Changed on the page', 'The site has changed since you wrote this.Keep this textShow the site']);
      await page.click('.wr-editor-note button', 'Show the site');
    });

    works('2.21 says when there is no room for unfinished JSON', async () => {
      await workOn(site('Mine', ...Array.from({ length: 40 }, (_, i) => box(`n${i}`))));
      // Room for the site, but not for the text beside it
      await page.run(() => {
        let size = 1 << 20;
        let n = 0;
        while (size > 512) try { localStorage.setItem(`fill${n}`, 'x'.repeat(size)); n++; } catch { size >>= 1; }
        localStorage.setItem('fill0', localStorage.getItem('fill0').slice(6000));
      });
      try {
        await inApp((app) => { for (const el of document.querySelectorAll('.wr-toast')) el.remove(); app.setMode('json'); });
        await typeJson('"title": "Mine!"', '"title": "Mine!" oops');
        await inApp((app) => { app.flush(); app.documents.remember(); });
        expect([await toastText(), (await stored(LAST)).name, (await stored(LAST)).draft ?? null]).toEqual(['This browser has no room to remember the JSON you are writing', 'Mine!', null]);
      } finally {
        await page.run(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('fill')) localStorage.removeItem(key); });
      }
      await typeJson('oops', 'oops 2');
      await inApp((app) => { app.flush(); app.documents.remember(); });
      expect((await stored(LAST)).draft.text).toContain('oops 2');
    });
  });

  describe('3. Pasting and dropping', () => {
    works('3.1 an element goes into the open site, also while it runs', async () => {
      await load(layoutPage());
      await inApp((app) => { app.toggleRun(true); return app.documents.paste('[{"class":"Frame","globalid":"n1","alias":"new"}]'); });
      expect(await tree()).toBe('panel(title go) column(one two three) new');
      await undo();
      expect(await tree()).toBe('panel(title go) column(one two three)');
      await inApp((app) => { app.setMode('blocks'); return app.documents.paste('[{"class":"Frame","globalid":"n1","alias":"new"}]'); });
      expect(await toastText()).toBe('Added to the page');
      expect(await tree()).toBe('panel(title go) column(one two three) new');
    });

    works('3.2 whatever isn’t CatWeb changes nothing', async () => {
      await load(layoutPage());
      const before = await tree();
      for (const text of ['{"a":1}', '[1,2,3]', '[null]', '{}', '[]', '[hello] world', '{"id":"0"}']) {
        await inApp((app, value) => app.documents.paste(value), text);
        expect([text, await tree(), await toastText()]).toEqual([text, before, 'This is not CatWeb JSON']);
      }
      await inApp((app) => app.documents.openFile(new File(['{"name":"package"}'], 'package.json')));
      expect([await tree(), await toastText()]).toEqual([before, 'package.json is not a CatWeb file']);
      await inApp((app) => app.documents.paste('[{"id":"0","globalid":"x","text":["Log",{"value":"hi","t":"any"}]}]'));
      expect([await tree(), await toastText()]).toEqual([before, 'These are blocks. Paste them into Blocks.']);
    });

    works('3.3 dragging text inside of the app opens nothing, a text from outside does', async () => {
      await load(layoutPage(), 'json');
      const drop = (inside, selector, text) => page.run((own, css, content) => {
        const target = document.querySelector(css);
        const dataTransfer = new DataTransfer();
        dataTransfer.setData('text/plain', content);
        const fire = (type) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
        if (own) fire('dragstart');
        fire('dragover');
        const hint = !document.querySelector('.wr-drop-hint').hidden;
        fire('drop');
        return [hint, document.querySelector('.wr-drop-hint').hidden];
      }, inside, selector, text);
      const text = '{"class":"Frame","globalid":"n1","alias":"new"}';
      expect(await drop(true, '.wr-editor-pane textarea', text)).toEqual([false, true]);
      expect(await drop(true, '.wr-top', text)).toEqual([false, true]);
      expect(await drop(false, '.wr-editor-pane textarea', text)).toEqual([false, true]);
      expect(await tree()).toBe('panel(title go) column(one two three)');
      expect(await drop(false, '.wr-top', text)).toEqual([true, true]);
      await page.frames();
      expect(await tree()).toBe('panel(title go) column(one two three) new');
    });
  });

  describe('4. Other programs', () => {
    works('4.1 a page that a program draws leaves the saved site alone', async () => {
      await workOn(site('Mine', box('a')));
      await visit();
      const before = await stored(LAST);
      await page.run((json) => window.CatWebAPI.render(json).then((result) => result.success), site('Drawn', box('b')));
      expect(await openName()).toBe('Drawn');
      expect((await stored(LAST)).json).toBe(before.json);
      expect(await kept()).toEqual(['Mine!']);
    });

    works('4.2 another window can’t replace a site while somebody works on it', async () => {
      await load(site('Mine', box('a')));
      const send = (title) => page.run(async (json) => {
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'catweb:render', json }, origin: 'https://other.example' }));
        await new Promise((done) => setTimeout(done, 600));
      }, site(title, box('b')));
      await inApp((app) => app.store.commit({ ...app.store.doc, title: 'Working on it' }));
      await send('Other');
      expect(await openName()).toBe('Working on it');
      await load(site('Only looking', box('a')));
      await send('Other');
      expect(await openName()).toBe('Other');
    });

    works('4.4 a program can’t say that its page comes from the address', async () => {
      await workOn(site('Mine', box('a')));
      await visit();
      const before = await stored(LAST);
      await page.run((json) => window.CatWebAPI.render(json, { fromUrl: true }).then((result) => result.success), site('Drawn', box('b')));
      await inApp((app) => app.documents.remember());
      expect([await openName(), (await stored(LAST)).json === before.json]).toEqual(['Drawn', true]);
    });

    works('4.5 a link without a site says so and leaves the own site open', async () => {
      await workOn(site('Mine', box('a')));
      const damaged = 'A part of this link is missing or damaged, so its site can’t be opened';
      for (const [address, message] of [[`${INDEX}?json=5`, 'This link holds no CatWeb site'], [link('"hi"'), 'This link holds no CatWeb site'], [link('hi'), 'This link holds no CatWeb site'], [`${INDEX}#data=%%%`, damaged], [`${INDEX}#data=w6`, damaged]]) {
        await visit(address);
        expect([address.slice(INDEX.length), await openName(), await toastText()]).toEqual([address.slice(INDEX.length), 'Mine!', message]);
        expect(await page.run(() => [window.__CATWEB_RESULT__.success, window.__CATWEB_RESULT__.errors[0].message])).toEqual([false, message]);
      }
    });

    works('4.3 on the web, ?url= loads a file next to the app and the menu leads to the gallery', async () => {
      const root = fileURLToPath(new URL('..', import.meta.url));
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2' };
      const server = createServer(async (request, response) => {
        const name = decodeURIComponent(new URL(request.url, 'http://x').pathname);
        if (name === '/library/Müller & Co.json') {
          response.end(JSON.stringify(site('From the library', box('a'))));
          return;
        }
        const file = path.join(root, path.normalize(name));
        const content = name === '/library/index.html' ? 'The gallery' : await readFile(file).catch(() => null);
        response.writeHead(content ? 200 : 404, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
        response.end(content ?? 'Not here');
      });
      await new Promise((done) => server.listen(0, '127.0.0.1', done));
      try {
        await visit(`http://127.0.0.1:${server.address().port}/index.html?url=${encodeURIComponent('library/Müller & Co.json')}`);
        expect(await openName()).toBe('From the library');
        await inApp((app) => app.store.commit({ ...app.store.doc, title: 'Changed' }));
        expect(await page.run(() => location.search)).toBe('');
        await page.until(() => window.__CATWEB_APP__.links.library);
        expect(await inApp((app) => [app.links, app.appMenu().filter(Boolean).map((item) => item.label).includes('Template gallery')])).toEqual([{ docs: 'https://github.com/Mailo037/catweb-docs', library: 'library/', 'asset-library': null }, true]);
      } finally {
        await visit();
        server.closeAllConnections?.();
        server.close();
      }
    });
  });
});
