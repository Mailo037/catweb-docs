/**
 * Test Suite: writing code in a real browser
 * Suggestions, commands from the list, text that isn't blocks yet, changes on both sides,
 * comments that stay, and undo.
 */

import { PRELOADED_SAMPLES } from '../src/model/samples.js';
import { makeSite } from '../src/model/templates.js';
import { describe, expect } from './harness.js';
import { page, useEditor, works, inApp, inOtherWindow, load, script, code, undo, slot, layoutPage, set, log, loaded, pressed } from './editor_page.js';

const logic = (globalid, alias, content = []) => ({ class: 'script', globalid, alias, enabled: 'true', content });
/** Empties what the browser remembers. What the open site still has to save would come back. */
const forget = () => inApp((app) => { app.flush(); app.documents.save.cancel(); localStorage.clear(); });
/** Opens the page with these scripts as code. Nothing is known from before. */
const open = async (...scripts) => {
  await forget();
  await load([...layoutPage(), ...scripts], 'code');
  await page.click('.wr-code');
};
const openWith = (content) => open(logic('s1', 'logic', content));
/** Long enough for the blocks to follow the text */
const settle = (time = 400) => page.run((ms) => new Promise((done) => setTimeout(done, ms)), time);
/** Sets the whole text, in one step */
const write = async (text) => {
  await page.keys('Control+a');
  await inApp((app, value) => { const { editor } = app.editors.code; editor.replace(0, editor.text.length, value); }, text);
  await settle();
};
const end = () => page.keys('Control+End');
const mode = async (name) => {
  // Only a script has the buttons for blocks and code
  if (['blocks', 'code'].includes(name) && await inApp((app) => ['blocks', 'code'].includes(app.mode))) await page.click(`.wr-switch [data-mode="${name}"]`);
  else await inApp((app, wanted) => app.setMode(wanted), name);
  if (name === 'code') await page.click('.wr-code');
};
const status = () => page.run(() => document.querySelector('.wr-editor-status').textContent);
const pick = (alias) => inApp((app, name) => { const node = app.store.index.byAlias.get(name)[0]; app.openScript(window.CatWeb.keyOf(node)); }, alias);
const rename = (from, to) => inApp((app, alias, name) => { const node = app.store.index.byAlias.get(alias)[0]; app.edit.rename(window.CatWeb.keyOf(node), name); }, from, to);
/** What the blocks do, read without the texts that are kept beside them */
const values = () => inApp((app) => app.store.index.node(app.scriptKey).content.map((event) => event.actions.map((action) => action.text.filter((part) => typeof part === 'object').map((part) => part.value).join('=')).join(' ')).join(' | '));
/** Types into a slot of the block that starts with this text */
const change = async (text, kind, value) => {
  await page.click(await slot(text, kind));
  await page.keys('Control+a');
  await page.type(value);
  await page.keys('Enter');
  await page.frames();
};
const reload = async () => {
  await settle(500);
  await page.open(await page.run(() => location.href));
  await inApp((app) => app.setMode('code'));
  await page.frames();
};

const TWO = 'when loaded:\n    a = 1\n\nwhen page.go.pressed:\n    log("one")\n';

describe('Writing code', () => {
  useEditor();

  describe('1. Suggestions and commands', () => {
    works('1.1 leaves a finished word alone when Enter is pressed', async () => {
      await openWith([]);
      await page.type('when loaded:\npoints = 1\nw = page.title.size\npage.go.visible = page.title.visible\ny = p\nn = t\nx = page.title.text\npass\n');
      expect(await code()).toBe('when loaded:\n    points = 1\n    w = page.title.size\n    page.go.visible = page.title.visible\n    y = p\n    n = t\n    x = page.title.text\n    pass\n    ');
    });

    works('1.2 takes what somebody means or picks', async () => {
      await openWith([]);
      await page.type('when loaded:\npoints = 1\ny = poi\n');
      expect(await code()).toBe('when loaded:\n    points = 1\n    y = points');
      await page.type('\nx = page.title.tex');
      await page.keys('ArrowDown', 'Enter');
      expect(/x = page\.title\.text_\w+$/.test(await code())).toBe(true);
      await page.type('\nz = ran');
      await page.keys('Tab');
      expect(await code()).toContain('\n    z = random(');
    });

    works('1.3 puts a command with lines of its own where they belong', async () => {
      const insert = (text) => inApp((app, value) => app.editors.code.insert(value), text);
      await openWith([]);
      await page.type('when loaded:');
      await insert('forever:\n    |\n    wait(1)');
      await page.type('a = 1');
      expect(await code()).toBe('when loaded:\n    forever:\n        a = 1\n        wait(1)');
      await write('when loaded:  # start');
      await end();
      await insert('if |:\n    pass');
      await page.type('a > 1');
      expect(await code()).toBe('when loaded:  # start\n    if a > 1:\n        pass');
      await write('when loaded:\n    if a:\n        b = 1\n');
      await end();
      await insert('log(|)');
      expect(await code()).toBe('when loaded:\n    if a:\n        b = 1\n        log()');
    });
  });

  describe('2. Text that is not blocks yet', () => {
    const broken = 'when loaded:\n    a = 1\n    log("one"\n\n# later\nwhen page.go.pressed:\n    b = 2';

    works('2.1 stays while another script is open, and after a reload', async () => {
      await open(logic('s1', 'first'), logic('s2', 'second'));
      await write(broken);
      expect(await status()).toContain('Line 3: Expected');
      await pick('second');
      expect(await code()).toBe('');
      expect(await status()).toBe('');
      await pick('first');
      expect(await code()).toBe(broken);
      expect(await status()).toContain('Line 3: Expected');
      await reload();
      expect(await code()).toBe(broken);
      expect(await status()).toContain('Line 3: Expected');
      expect(await script()).toBe('');
      // Once it can be read it belongs to the blocks
      await write(broken.replace('"one"', '"one")'));
      expect(await script()).toBe('0: 11 0 | 1: 11');
      expect(await inApp((app) => [...app.sources.drafts.keys()].filter((key) => key.startsWith(app.documents.id)).length)).toBe(0);
    });

    works('2.2 stays when it is nothing but comments', async () => {
      await open(logic('s1', 'first', [loaded('e1', [log('x1', 'hi')])]), logic('s2', 'second'));
      await page.keys('Control+a', 'Control+/');
      await settle();
      expect(await code()).toBe('# when loaded:\n#     log("hi")\n');
      expect(await script()).toBe('');
      await pick('second');
      await pick('first');
      expect(await code()).toBe('# when loaded:\n#     log("hi")\n');
      await reload();
      expect(await code()).toBe('# when loaded:\n#     log("hi")\n');
      expect(await status()).toBe('');
    });

    works('2.3 is known to the rest of the app', async () => {
      await open(logic('s1', 'first'), logic('s2', 'second'));
      const unfinished = () => inApp((app) => { app.flush(); const { unfinished: found } = app.editors.code; return found && [app.store.index.node(found.key).alias, found.count]; });
      expect(await unfinished()).toBe(null);
      await pick('second');
      await page.click('.wr-code');
      await page.type('when loaded:\nlog(');
      expect(await unfinished()).toEqual(['second', 1]);
      await pick('first');
      await mode('page');
      expect(await unfinished()).toEqual(['second', 1]);
      await reload();
      expect(await unfinished()).toEqual(['second', 1]);
      await pick('second');
      await write('# nothing yet');
      expect(await unfinished()).toBe(null);
    });
  });

  describe('3. Changes in the blocks', () => {
    const start = () => openWith([loaded('e1', [set('x1', 'a', '1')]), pressed('e2', 'a3', [log('x2', 'one')])]);

    works('3.1 are kept while another event has a mistake', async () => {
      await start();
      await end();
      await page.type('    x = ');
      await mode('blocks');
      await change('Set a to 1', 'text', '777');
      await mode('code');
      expect(await code()).toBe(`${TWO.replace('a = 1', 'a = 777')}    x = `);
      await end();
      await page.type('5');
      await settle();
      expect(await values()).toBe('a=777 | one x=5');
    });

    works('3.2 are not put back by the text after an undo', async () => {
      await start();
      await write(TWO.replace('a = 1', 'a = 1\n    b = 2'));
      await end();
      await page.type('    x = ');
      await settle();
      await inApp((app) => app.undo());
      await page.frames();
      expect(await code()).toBe(`${TWO}    x = `);
      await page.type('3');
      await settle();
      expect(await values()).toBe('a=1 | one x=3');
    });

    for (const [number, answer, text, blocks] of [
      ['3.3', 'Keep the code', 'when loaded:\n    a = 1\n    b = 5\n', 'a=1 b=5 | one'],
      ['3.4', 'Use the blocks', 'when loaded:\n    a = 777\n', 'a=777 | one']
    ]) {
      works(`${number} in the same event leave the choice: ${answer}`, async () => {
        await start();
        await write(TWO.replace('a = 1', 'a = 1\n    b = '));
        await mode('blocks');
        await change('Set a to 1', 'text', '777');
        await mode('code');
        expect(await status()).toContain('“when loaded” has also changed in the blocks');
        await write(TWO.replace('a = 1', 'a = 1\n    b = 5'));
        expect(await values()).toBe('a=777 | one');
        expect(await inApp((app) => app.editors.code.unfinished.count)).toBe(1);
        await page.click('.wr-editor-status .wr-btn', answer);
        await settle();
        expect(await code()).toBe(text + TWO.slice(TWO.indexOf('\nwhen')));
        expect(await values()).toBe(blocks);
        expect(await status()).toBe('');
        expect(await inApp((app) => app.editors.code.unfinished)).toBe(null);
      });
    }

    works('3.5 leave comments, empty lines and formulas alone', async () => {
      const text = '# above\nwhen page.go.pressed:\n    a += 1  # count\n\n    total = (a + 2) * b / 2  # price\n    log("v {a}")\n';
      await open(logic('s1', 'first'), logic('s2', 'second'));
      await write(text);
      await mode('blocks');
      await change('Increase a by 1', 'number', '5');
      await mode('code');
      expect(await code()).toBe(text.replace('+= 1', '+= 5'));
      // The same event without comments is another one
      await pick('second');
      await write('when page.go.pressed:\n    a += 5\n    total = (a + 2) * b / 2\n    log("v {a}")\n');
      await reload();
      await pick('first');
      expect(await code()).toBe(text.replace('+= 1', '+= 5'));
      await pick('second');
      expect(await code()).not.toContain('#');
    });

    works('3.6 of an element: the code follows its name', async () => {
      const text = 'when loaded:\n    # greets\n    page.title.text = "Hi"  # "page.title"\n    page["go"].visible = (a + 1) * 2 > 3\n';
      await openWith([]);
      await write(text);
      const blocks = await values();
      await mode('page');
      await rename('title', 'old');
      await rename('go', 'title');
      await mode('code');
      const renamed = text.replace('page.title.text', 'page.old.text').replace('page["go"]', 'page.title');
      expect(await code()).toBe(renamed);
      await end();
      await page.type('    log(1)');
      await settle();
      expect(await status()).toBe('');
      expect(await values()).toBe(`${blocks} 1`);
      // Also the text that is kept for later, and when the element is gone
      await mode('page');
      await inApp((app) => { app.selection.set([window.CatWeb.keyOf(app.store.index.byAlias.get('old')[0])]); app.edit.remove(); });
      await reload();
      expect(await code()).toBe(`${renamed.replace('page.old', 'page["a2"]')}    log(1)\n`);
      expect(await values()).toBe(`${blocks} 1`);
    });

    for (const [number, name, typed] of [
      ['3.7', 'closing quotes are missing', TWO.replace('a = 1', 'a = 1\n    x = """Welcome')],
      ['3.8', 'a bracket of JSON is missing', TWO.replace('a = 1', 'a = json({')]
    ]) {
      works(`${number} only concern their event, also when ${name} and the mistake goes on below it`, async () => {
        await start();
        await write(`${typed}\n# new\nwhen message:\n    log("three")\n`);
        await mode('blocks');
        await change('Set a to 1', 'text', '777');
        await mode('code');
        expect(await status()).toContain('“when loaded” has also changed in the blocks');
        await page.click('.wr-editor-status .wr-btn', 'Use the blocks');
        await settle();
        expect(await code()).toBe(`${TWO.replace('a = 1', 'a = 777')}\n# new\nwhen message:\n    log("three")\n`);
        expect(await values()).toBe('a=777 | one | three');
      });
    }

    works('3.9 leave the comments beside an event that is deleted there', async () => {
      const [title, off, first, second, last] = ['# Shop, version 3', '# when message:\n#     log("off")', '# starts\nwhen loaded:\n    a = 1', 'when page.go.pressed:\n    log("one")', '# when page.title.mouse_entered:\n#     log("also off")'];
      const text = (...parts) => `${parts.join('\n\n')}\n`;
      const remove = async (name) => { await page.click(await page.where('.wr-hat', name, { x: 0.12 })); await page.keys('Delete'); };
      for (const looks of [true, false]) {
        await start();
        await write(text(title, off, first, second, last));
        expect(await status()).toBe('');
        await mode('blocks');
        await remove('When website loaded');
        if (looks) await mode('code');
        if (looks) expect(await code()).toBe(text(title, off, second, last));
        await reload();
        expect(await code()).toBe(text(title, off, second, last));
        await mode('blocks');
        await remove('When go');
        if (looks) await mode('code');
        await reload();
        expect(await code()).toBe(text(title, off, last));
        expect(await status()).toBe('');
      }
    });

    works('3.10 leave a title once when an event goes and comes back', async () => {
      const [title, first, second] = ['# Shop, version 3\n\n# when message:\n#     log("off")', '# starts\nwhen loaded:\n    a = 1', 'when page.go.pressed:\n    b = 2'];
      const text = (...parts) => `${parts.join('\n\n')}\n`;
      const hat = async () => page.click(await page.where('.wr-hat', 'When website loaded', { x: 0.12 }));
      await openWith([]);
      await write(text(title, first, second));
      // Two changes in the blocks, and one of them is taken back
      await mode('blocks');
      await change('Set b to 2', 'text', '7');
      await hat();
      await page.keys('Delete');
      await mode('code');
      expect(await code()).toBe(text(title, second.replace('2', '7')));
      await mode('blocks');
      await undo();
      await mode('code');
      expect(await code()).toBe(text(title, first, second.replace('2', '7')));
      // Cut, with a look at the code, and pasted: it stands behind the others now
      await mode('blocks');
      const event = await inApp((app) => { const { blocks } = app.editors; const [first] = app.store.index.node(app.scriptKey).content; blocks.select({ event: window.CatWeb.keyOf(first), from: null }); return first; });
      await page.keys('Delete');
      await mode('code');
      await mode('blocks');
      await inApp((app, copied) => app.editors.blocks.paste(JSON.stringify([copied])), event);
      await mode('code');
      expect(await code()).toBe(text(title, second.replace('2', '7'), first));
      expect(await status()).toBe('');
      await reload();
      expect(await code()).toBe(text(title, second.replace('2', '7'), first));
    });
  });

  describe('4. Undo', () => {
    works('4.1 works after a look at the blocks', async () => {
      await openWith([loaded('e1', [set('x1', 'a', '1')])]);
      await end();
      await page.type('    b = 2');
      await settle();
      await mode('blocks');
      await mode('code');
      await undo();
      expect(await code()).toBe('when loaded:\n    a = 1\n');
      expect(await values()).toBe('a=1');
      await page.keys('Control+y');
      expect(await code()).toBe('when loaded:\n    a = 1\n    b = 2');
      expect(await values()).toBe('a=1 b=2');
      await page.keys('Control+z');
      await page.keys('Control+Shift+z');
      expect(await values()).toBe('a=1 b=2');
    });

    works('4.2 works after another script was open', async () => {
      await open(logic('s1', 'first'), logic('s2', 'second'));
      await page.type('when loaded:');
      await settle(1100);
      await page.type('\na = 1');
      await settle();
      await pick('second');
      await page.click('.wr-code');
      await page.type('when message:');
      await settle();
      await pick('first');
      await page.click('.wr-code');
      await undo();
      expect(await code()).toBe('when loaded:');
      await undo();
      expect(await code()).toBe('');
      await pick('second');
      expect(await code()).toBe('when message:');
    });

    works('4.3 takes back pasted lines with tabs', async () => {
      await openWith([]);
      await page.type('when loaded:\nb = 2');
      await page.run(() => {
        const box = document.createElement('textarea');
        document.body.append(box);
        box.value = '\n\tif b:\n\t\tc = 3';
        box.select();
      });
      const press = (key, command) => page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: 2, commands: [command] });
      await press('c', 'copy');
      await page.run(() => document.activeElement.remove());
      await inApp((app) => app.editors.code.editor.input.focus());
      await press('v', 'paste');
      await page.frames();
      expect(await code()).toBe('when loaded:\n    b = 2\n    if b:\n        c = 3');
      await undo();
      expect(await code()).toBe('when loaded:\n    b = 2');
    });

    works('4.4 goes back through mistakes and then on through the document', async () => {
      await openWith([loaded('e1', [set('x1', 'a', '1')])]);
      await mode('page');
      await rename('title', 'headline');
      await mode('code');
      await end();
      await page.type('    log(');
      await settle(1100);
      await page.type('page.headline.text)');
      await settle();
      expect(await values()).toBe('a=1 l!9001=Text=a2 {l!9001}'.replace('l!9001=Text=a2', 'Text=a2=l!9001'));
      await undo();
      expect(await code()).toBe('when loaded:\n    a = 1\n    log(');
      expect(await values()).toBe('a=1');
      expect(await status()).toContain('Line 3: Expected');
      await undo();
      expect(await code()).toBe('when loaded:\n    a = 1\n');
      expect(await status()).toBe('');
      const names = () => inApp((app) => ['title', 'headline'].filter((name) => app.store.index.byAlias.has(name)).join());
      expect(await names()).toBe('headline');
      await undo();
      expect(await names()).toBe('title');
      await undo();
      expect(await names()).toBe('title');
      await page.keys('Control+y');
      expect(await names()).toBe('headline');
    });

    works('4.5 has the changes of the blocks as steps too', async () => {
      await openWith([loaded('e1', [set('x1', 'a', '1')])]);
      await end();
      await page.type('    b = 2');
      await mode('blocks');
      await change('Set a to 1', 'text', '7');
      await mode('code');
      const seen = [];
      const look = async () => seen.push(`${(await code()).replace(/\s+/g, ' ').trim()} / ${await values()}`);
      await look();
      for (const key of ['z', 'z', 'z', 'y', 'y', 'y']) {
        await page.keys(`Control+${key}`);
        await look();
      }
      const [none, typed, both] = ['when loaded: a = 1 / a=1', 'when loaded: a = 1 b = 2 / a=1 b=2', 'when loaded: a = 7 b = 2 / a=7 b=2'];
      expect(seen).toEqual([both, typed, none, none, typed, both, both]);
      // The buttons of the window go the same way
      await inApp((app) => { app.undo(); app.undo(); });
      await look();
      await inApp((app) => { app.redo(); app.redo(); });
      await look();
      expect(seen.slice(-2)).toEqual([none, both]);
    });

    works('4.6 goes back over several changes of the blocks at once, and brings everything again', async () => {
      await openWith([loaded('e1', [set('x1', 'a', '1'), set('x2', 'b', '2')])]);
      await end();
      await page.type('    log("typed")');
      await mode('blocks');
      await change('Set a to 1', 'text', '5');
      await change('Set b to 2', 'text', '7');
      // Something else has changed in between, too
      await inApp((app) => app.edit.set({ text: 'New' }, { keys: [window.CatWeb.keyOf(app.store.index.byAlias.get('title')[0])] }));
      await mode('code');
      await end();
      await page.type('\nlog("later")  # a comment');
      await settle();
      const [all, seen] = [await code(), []];
      const look = async () => seen.push(`${(await code()).replace(/\s+/g, ' ').trim()} / ${await values()}`);
      for (const key of ['z', 'z', 'z', 'z', 'y', 'y', 'y', 'y']) {
        await page.keys(`Control+${key}`);
        await look();
      }
      const before = 'when loaded: a = 1 b = 2 / a=1 b=2';
      const typed = 'when loaded: a = 1 b = 2 log("typed") / a=1 b=2 typed';
      const both = 'when loaded: a = 5 b = 7 log("typed") / a=5 b=7 typed';
      const later = 'when loaded: a = 5 b = 7 log("typed") log("later") # a comment / a=5 b=7 typed later';
      seen.forEach((line, i) => expect(`${i} ${line}`).toBe(`${i} ${[both, typed, before, before, typed, both, later, later][i]}`));
      expect(await code()).toBe(all);
      expect(await inApp((app) => app.store.index.byAlias.get('title')[0].text)).toBe('New');
    });

    works('4.7 belongs to the JSON too', async () => {
      await load(layoutPage(), 'json');
      await inApp((app) => { const { editor } = app.editors.json; const at = editor.text.indexOf('Hello'); editor.select(at, at + 5); });
      const text = await inApp((app) => app.editors.json.editor.text);
      await page.type('Bye');
      expect(await inApp((app) => app.editors.json.editor.text)).toBe(text.replace('Hello', 'Bye'));
      await undo();
      expect(await inApp((app) => app.editors.json.editor.text)).toBe(text);
      await undo();
      expect(await inApp((app) => app.editors.json.editor.text)).toBe(text);
    });
  });

  describe('5. What the browser remembers', () => {
    const lines = 'when loaded:\n    a = 1\n';
    const stored = () => page.run(() => JSON.stringify(Object.entries(localStorage)));
    /** Names and IDs of "Your sites" */
    const kept = () => page.run(() => JSON.parse(localStorage.getItem('catweb-runner:sites') ?? '[]').map((entry) => entry.id));
    const siteId = () => inApp((app) => app.documents.id);
    const openKept = (id) => inApp((app, site) => app.documents.openSafely(JSON.parse(localStorage.getItem(`catweb-runner:site:${site}`)), { id: site, edit: true }).then(() => app.setMode('code')), id);
    /** A site that both windows show, with changes in the first one */
    const shared = async () => {
      await openWith([loaded('e1', [set('x1', 'a', '1')])]);
      await end();
      await page.type('    b = 2');
      await saved();
    };
    const saved = () => page.until(() => { const app = window.__CATWEB_APP__; app.flush(); return !app.documents.save.pending(); });

    works('5.1 unfinished code of one window survives when the other one goes on', async () => {
      await shared();
      const first = await siteId();
      const typed = '    # note of the other window\n    total = (a + b) * 2  # price\n    log("not finished"';
      await inOtherWindow(async () => {
        await mode('code');
        expect(await siteId()).toBe(first);
        await end();
        await page.type(typed.replace(/\n +/g, '\n'));
        await saved();
      });
      await end();
      await page.type('\nc = 3  # note of this window');
      await saved();
      expect(await code()).toBe(`${lines}    b = 2\n    c = 3  # note of this window`);
      expect([await kept(), await siteId() === first]).toEqual([[first], false]);
      // Both are complete, and the one with the same blocks doesn't push out the other
      await openKept(first);
      expect(await code()).toBe(`${lines}    b = 2\n${typed}`);
      const [second] = (await kept()).filter((id) => id !== first);
      await openKept(second);
      expect(await code()).toBe(`${lines}    b = 2\n    c = 3  # note of this window\n`);
      expect(await status()).toBe('');
    });

    works('5.2 comments stay with the version of the window they were written in', async () => {
      await shared();
      const first = await siteId();
      await inOtherWindow(async () => {
        await mode('code');
        await end();
        await page.type('    total = (a + b) * 2  # price');
        await saved();
      });
      await end();
      await page.type('\nc = 3  # note of this window\nlog(');
      await saved();
      expect(await kept()).toEqual([first]);
      await openKept(first);
      expect([await code(), await status()]).toEqual([`${lines}    b = 2\n    total = (a + b) * 2  # price\n`, '']);
    });

    works('5.3 unfinished code survives when the site changes in another window', async () => {
      await shared();
      const first = await siteId();
      await inOtherWindow(async ({ here, there }) => {
        await here();
        await end();
        await page.type('\nlog("not finished"');
        await saved();
        await there();
        await inApp((app) => app.store.commit([...app.store.doc, { class: 'Frame', globalid: 'n1', alias: 'new' }]));
        await saved();
        expect([await kept(), await siteId() === first]).toEqual([[first], false]);
        await mode('code');
        expect(await code()).toBe(`${lines}    b = 2\n`);
        await openKept(first);
        expect(await code()).toBe(`${lines}    b = 2\n    log("not finished"`);
      });
    });

    works('5.4 says once when there is no room, and saves what was typed when there is', async () => {
      await shared();
      await page.run(() => { for (let size = 1 << 20; size > 4; size >>= 1) for (let i = 0; i < 12; i++) try { localStorage.setItem(`fill${size}-${i}`, 'x'.repeat(size)); } catch { break; } });
      const toasts = () => page.run(() => [...document.querySelectorAll('.wr-toast')].map((el) => el.querySelector('span:not(.wr-icon)').textContent));
      await end();
      await page.type('\n# a note about the shop\nlog("not finished"');
      await saved();
      expect((await toasts()).at(-1)).toContain('no room to remember');
      expect((await toasts()).at(-1)).toContain('code');
      await page.run(() => { for (const el of document.querySelectorAll('.wr-toast')) el.remove(); });
      await page.type(' + 1');
      await saved();
      expect(await toasts()).toEqual([]);
      const text = await code();
      await page.run(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('fill')) localStorage.removeItem(key); });
      await page.type(' + 2');
      await saved();
      await reload();
      expect(await code()).toBe(`${text} + 2`);
    });

    works('5.5 a new site has no comments of another one, but a site that comes back has its own', async () => {
      const comment = '# For the birthday of Mia\n';
      const open = async (doc, meta) => { await inApp((app, json, more) => app.documents.openSafely(json, { edit: true, ...more }).then(() => app.setMode('code')), doc, meta); return code(); };
      const sampleKey = 'interactive_counter';
      await forget();
      for (const [doc, again, meta] of [[makeSite('clicker'), makeSite('clicker')], [PRELOADED_SAMPLES[sampleKey], PRELOADED_SAMPLES[sampleKey], { sampleKey }]]) {
        const before = await open(doc, meta);
        await inApp((app, text) => { app.editors.code.editor.replace(0, 0, text); }, comment);
        await saved();
        const written = await inApp((app) => app.store.doc);
        expect(await code()).toBe(comment + before);
        expect(await open(again, meta)).toBe(before);
        await open(layoutPage());
        expect(await open(written)).toBe(comment + before);
      }
    });

    works('5.6 events without an ID of their own keep their comments too', async () => {
      const bare = (event) => ({ ...event, globalid: undefined, actions: event.actions.map((action) => ({ ...action, globalid: undefined })) });
      await openWith([bare(loaded('', [set('', 'a', '1')])), loaded('e1', [log('x1', 'one')]), loaded('e1', [log('x2', 'two')])]);
      const text = '# above\nwhen loaded:\n    a = 1  # first\n\nwhen loaded:\n    log("one")  # second\n\nwhen loaded:\n    log("two")  # third\n# below\n';
      await write(text);
      await saved();
      await reload();
      expect(await code()).toBe(text);
      await mode('blocks');
      await change('Set a to 1', 'text', '7');
      await saved();
      await reload();
      expect(await code()).toBe(text.replace('a = 1', 'a = 7'));
    });
  });
});
