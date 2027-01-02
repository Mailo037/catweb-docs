/**
 * Test Suite: page code
 * Whole pages as text: what every line becomes, what a mistake says, and that a document can go
 * to code and back without losing anything.
 */

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test, expect } from './harness.js';
import { run } from '../../tools/catweb.js';
import { compilePage, isPageCode, problemText } from '../src/language/page_compiler.js';
import { printPage, splitPage } from '../src/language/page_printer.js';
import { collectIds, rootsOf } from '../src/model/document.js';
import { open } from './blocks.js';
import { validateCatWeb } from '../src/validator.js';

const ROOT = new URL('../../', import.meta.url);
const read = (name) => readFileSync(new URL(name, ROOT), 'utf8').replace(/\r\n/g, '\n');

/** The elements of some code without their IDs. */
function build(code, options) {
  const { doc, errors } = compilePage(code, options);
  if (errors.length) throw new Error(errors.map((error) => problemText(error)).join('\n'));
  const plain = ({ globalid, children, ...rest }) => ({ ...rest, ...(children && { children: children.map(plain) }) });
  return Array.isArray(doc) ? doc.map(plain) : { ...doc, webcontent: doc.webcontent.map(plain) };
}
const first = (code) => build(code)[0];
const problems = (code, options) => compilePage(code, options).errors.map((error) => problemText(error));
/** One value of an element. */
const value = (text, key = text.split('=')[0], cls = 'Frame') => first(`${cls}(${text})`)[key];

describe('Page code', () => {
  describe('1. Elements', () => {
    test('1.1 a page, its elements and what is inside of them', () => {
      expect(build('site("Shop", icon=5, background=#123)\nFrame card(size=(320, 44)):\n  Text("Hi")\nscript:\n  when loaded:\n    log("x")').webcontent.length).toBe(2);
      const { title, favicon, background, webcontent: [card] } = build('site("Shop", icon=5, background=#123)\nFrame card(size=(320, 44)):\n  Text("Hi")');
      expect([title, favicon, background]).toEqual(['Shop', '5', '#112233']);
      expect(card).toEqual({ class: 'Frame', alias: 'card', size: '{0,320},{0,44}', children: [{ class: 'TextLabel', text: 'Hi', background_transparency: '1' }] });
    });

    test('1.2 short names and the names of CatWeb mean the same', () => {
      expect(first('Button a("x", fill=#fff, color=#000, layer=2)')).toEqual(first('TextButton a(text="x", background_color=#ffffff, font_color="#000000", z_index=2)'));
      expect(first('Link("x", href="a.rbx")').class).toBe('TextButton?link');
      expect(first('Input("Name")').placeholder).toBe('Name');
    });

    test('1.3 every ID is there once, and the same code gives the same ones', () => {
      const code = 'for i in range(300):\n  Frame()\nscript:\n  when loaded:\n    log("x")\nFrame(id="bb")';
      const { doc } = compilePage(code);
      expect(collectIds(doc).size).toBe(304);
      expect([...collectIds(doc)].every((id) => /^[!-~]{2,3}$/.test(id))).toBe(true);
      expect(compilePage(code).doc).toEqual(doc);
    });

    test('1.4 values over several lines, comments and colors', () => {
      expect(first('Frame(  # a box\n  size=(10, 20),  # small\n\n  # fill=#000\n  fill=#abc,\n) # end')).toEqual({ class: 'Frame', size: '{0,10},{0,20}', background_color: '#aabbcc' });
      expect(JSON.parse(value('gradient=[#fff, #000]', 'children')[0].gradient_color)).toEqual([[0, 'ffffff'], [1, '000000']]);
      const made = (use) => compilePage(`component dot(paint, size=8):\n    Frame(size=size, fill=paint)\ndot a(${use})`).doc[0];
      for (const use of ['#abc', '#aabbcc, size=4', '\n  # the color\n  #aabbcc,\n  #size=3\n']) expect([use, made(use).background_color]).toEqual([use, '#aabbcc']);
    });

    test('1.5 texts', () => {
      expect(value('"a\\nb \\"c\\" \\\\n \\u{41}"', 'text', 'Text')).toBe('a\nb "c" \\n A');
      expect(value('"""one\ntwo"""', 'text', 'Text')).toBe('one\ntwo');
      expect(value('"costs $5 or ${coins}"', 'text', 'Text')).toBe('costs $5 or ${coins}');
    });
  });

  describe('2. Values', () => {
    test('2.1 sizes', () => {
      const size = (text) => { const { class: _, ...rest } = first(`Frame(${text})`); return rest; };
      expect(size('size=(100% - 32, 50%)')).toEqual({ size: '{1,-32},{0.5,0}' });
      expect(size('size=full')).toEqual({ size: '{1,0},{1,0}' });
      expect(size('size=24')).toEqual({ size: '{0,24},{0,24}' });
      expect(size('size=(100%, auto)')).toEqual({ size: 'auto_y', width: '1,0' });
      expect(size('size=(auto, 32)')).toEqual({ size: 'auto_x', height: '0,32' });
      expect(size('size=auto')).toEqual({ size: 'auto' });
      expect(size('width=50%, height=10')).toEqual({ size: '{0.5,0},{0,10}' });
      expect(size('size="{1, 0},{0, 5}"')).toEqual({ size: '{1,0},{0,5}' });
    });

    test('2.2 places bring their anchor along', () => {
      const place = (text) => { const { position, anchor } = first(`Frame(${text})`); return [position, anchor]; };
      expect(place('position=(16, 80)')).toEqual(['{0,16},{0,80}', undefined]);
      expect(place('position=center')).toEqual(['{0.5,0},{0.5,0}', '0.5,0.5']);
      expect(place('position=(center, 80)')).toEqual(['{0.5,0},{0,80}', '0.5,0']);
      expect(place('position=(right - 16, bottom - 8)')).toEqual(['{1,-16},{1,-8}', '1,1']);
      expect(place('position=bottom')).toEqual(['{0.5,0},{1,0}', '0.5,1']);
      expect(place('position=center, anchor=(0, 0)')).toEqual(['{0.5,0},{0.5,0}', '0,0']);
      expect(place('anchor=center')).toEqual([undefined, '0.5,0.5']);
    });

    test('2.3 words, numbers and colors', () => {
      expect(value('align_x=CENTER', 'align_x', 'Text')).toBe('Center');
      expect(value('font="Builder Sans"', 'font', 'Text')).toBe('BuilderSans');
      expect(value('truncate=none', 'truncate', 'Text')).toBe('None');
      expect(value('visible=false')).toBe('false');
      expect(value('background_transparency=30%')).toBe('0.3');
      expect(value('fill=rgb(1, 2, 3)', 'background_color')).toBe('#010203');
      expect(value('fill=none', 'background_transparency')).toBe('1');
      expect(value('rotation=0.1 + 0.2')).toBe('0.3');
      expect(value('font_size=scaled', 'font_size', 'Text')).toBe('scaled');
    });

    test('2.4 pictures have a number for the asset and one for the picture in it', () => {
      const picture = (text) => { const { image_id: id, image } = first(`Image(${text})`); return [id, image]; };
      expect(picture('77')).toEqual(['77', 'rbxthumb://type=Asset&id=77&w=420&h=420']);
      expect(picture('(77, 88)')).toEqual(['77', 'rbxassetid://88']);
      expect(picture('"rbxassetid://88", image_id=77')).toEqual(['77', 'rbxassetid://88']);
    });

    test('2.5 short forms become modifiers', () => {
      const made = (text) => first(`Frame(${text})`).children;
      expect(made('corner=12')).toEqual([{ class: 'UICorner', radius: '0,12' }]);
      expect(made('padding=(1, 2)')).toEqual([{ class: 'UIPadding', top: '0,1', bottom: '0,1', left: '0,2', right: '0,2' }]);
      expect(made('padding=(1, 2, 3, 4)')).toEqual([{ class: 'UIPadding', top: '0,1', right: '0,2', bottom: '0,3', left: '0,4' }]);
      expect(made('stroke=(#fff, 2)')).toEqual([{ class: 'UIStroke', stroke_color: '#ffffff', stroke_thickness: '2', stroke_mode: 'Border' }]);
      expect(made('layout=row, gap=8, align=(right, center), spread=between')).toEqual([{ class: 'UIListLayout', direction: 'Horizontal', padding: '0,8', sort: 'LayoutOrder', horizontal_flex: 'SpaceBetween', alignment_horizontal: 'Right', alignment_vertical: 'Center' }]);
      expect(made('layout=grid, cell=(40, 30)')).toEqual([{ class: 'UIGridLayout', size: '{0,40},{0,30}', padding: '0,5', sort: 'LayoutOrder' }]);
      expect(made('aspect=16 / 9')[0].ratio).toBe('1.777778');
      expect(made('gradient=([#fff, #888 30%, #000], 90)')).toEqual([{ class: 'UIGradient', gradient_color: '[[0,"ffffff"],[0.3,"888888"],[1,"000000"]]', rotation: '90' }]);
    });
  });

  describe('3. What is done for you', () => {
    test('3.1 order in lists, unless an element says it itself', () => {
      const orders = (code) => first(`Frame(layout=column):\n  ${code}`).children.slice(1).map((child) => child.order);
      expect(orders('Text()\n  Shadow()\n  Text()\n  Text()')).toEqual(['1', undefined, '2', '3']);
      expect(orders('Text(order=5)\n  Text()')).toEqual(['5', undefined]);
      expect(first('Frame():\n  Text()').children[0].order).toBe(undefined);
    });

    test('3.2 nothing white behind texts and pictures, and areas scroll', () => {
      expect(first('Text()').background_transparency).toBe('1');
      expect(first('Text(fill=#fff)').background_transparency).toBe(undefined);
      expect(first('Scroll()').canvassize).toBe('auto_y');
      expect('canvassize' in first('Scroll(canvassize=none)')).toBe(false);
      expect(first('Frame():\n  Grid(cell=(1, 1))').children[0].padding).toBe('0,5');
    });

    test('3.4 the text of a button is in its middle, unless the code says more', () => {
      const sides = (code) => { const { align_x: x, align_y: y } = first(code); return [x, y]; };
      expect(sides('Button("a")')).toEqual(['Center', 'Center']);
      expect(sides('Input("a")')).toEqual([undefined, 'Center']);
      expect(sides('Button("a", align_x=left)')).toEqual(['Left', undefined]);
      expect(sides('Button("a", align=(right, top))')).toEqual(['Right', 'Top']);
      expect(sides('Text("a")')).toEqual([undefined, undefined]);
      for (const cls of ['TextButton', 'TextBox']) for (const x of [undefined, 'Left', 'Center', 'Right']) for (const y of [undefined, 'Top', 'Center', 'Bottom']) for (const children of [[], [{ class: 'UIListLayout', globalid: 'b1' }]]) {
        const again = compilePage(printPage([{ class: cls, globalid: 'aa', ...(x && { align_x: x }), ...(y && { align_y: y }), children }])).doc[0];
        expect([again.align_x ?? 'Left', again.align_y ?? 'Top']).toEqual([x ?? 'Left', y ?? 'Top']);
      }
    });

    test('3.3 variables get numbers for the game', () => {
      const code = 'script:\n  when loaded:\n    coins = 5\n    log("{coins}")';
      expect(JSON.stringify(compilePage(code).doc).includes('coins')).toBe(true);
      expect(JSON.stringify(compilePage(code, { numbers: true }).doc).includes('coins')).toBe(false);
    });
  });

  describe('4. While the page is built', () => {
    test('4.1 names for values and styles', () => {
      const code = 'accent = #ff0000\nstyle Text(font_size=20, color=accent)\nstyle small(font_size=10)\nText()\nText(style=small)\nText(style=small, font_size=30)';
      expect(build(code).map((one) => [one.font_size, one.font_color])).toEqual([['20', '#ff0000'], ['10', '#ff0000'], ['30', '#ff0000']]);
    });

    test('4.2 loops, conditions and values in names', () => {
      const code = 'for i in range(3):\n  if i % 2 == 0:\n    Text a_$i("${i + 1}")\n  else:\n    Frame b_$i()';
      expect(build(code).map((one) => [one.class, one.alias, one.text])).toEqual([['TextLabel', 'a_0', '1'], ['Frame', 'b_1', undefined], ['TextLabel', 'a_2', '3']]);
      expect(build('for name, n in [("x", 1), ("y", 2)]:\n  Text $name("$n")').map((one) => one.alias + one.text)).toEqual(['x1', 'y2']);
      expect(build('for x in range(2):\n  Frame c_$x_$x(fill=#fff if x == 1 else #000)').map((one) => one.alias + one.background_color)).toEqual(['c_0_0#000000', 'c_1_1#ffffff']);
    });

    test('4.3 components, their names and their slot', () => {
      const code = 'component card(title, big=false):\n  Frame(size=(1, 2) if big else (3, 4)):\n    Text t_$name("$title")\n    slot\ncard one("A"):\n  Button x()\ncard two("B", big=true)';
      const [one, two] = build(code);
      expect([one.alias, one.size, one.children.map((child) => child.alias)]).toEqual(['one', '{0,3},{0,4}', ['t_one', 'x']]);
      expect([two.alias, two.size, two.children[0].text]).toEqual(['two', '{0,1},{0,2}', 'B']);
    });

    test('4.4 values in scripts, beside the variables of the script', () => {
      const code = 'for i in range(2):\n  Button b_$i()\n  script:\n    when page.b_$i.pressed:\n      page.b_$i.text = "$i {n} ${n}"';
      const { doc } = compilePage(code);
      const [button, script] = doc.slice(2);
      const { text, actions } = script.content[0];
      expect([text[1].value, actions[0].text[3].value, actions[0].text[5].value]).toEqual([button.globalid, button.globalid, '1 {n} ${n}']);
    });

    test('4.5 files', () => {
      const files = { 'a.catweb': 'style s(font_size=9)\nText a()', 'b.catweb': 'Text b(style=s)\nscript:\n  when loaded:\n    page.a.hide()', 'loop.catweb': 'include "loop.catweb"', 'bad.catweb': '\nFrame(sise=5)' };
      expect(build('include "a.catweb"\nFrame():\n  include "./b.catweb"', { files })[1].children[0].font_size).toBe('9');
      expect(problems('include "loop.catweb"', { files })).toEqual(['loop.catweb:1:1: “loop.catweb” includes itself']);
      expect(problems('include "bad.catweb"', { files })).toEqual(['bad.catweb:2:7: Frame has no “sise”. Did you mean size?']);
      expect(problems('include "x.catweb"', { files })[0]).toContain('There is no file “x.catweb”');
    });

    test('4.5b folders, and files that are only a script', () => {
      const files = { 'scripts/b.catweb': 'when loaded:\n    page.shop.hide()', 'scripts/a/shop.catweb': '# What the shop does\ndef open():\n  page.shop.show()', 'scripts/notes.txt': 'no', 'scripts2/c.catweb': 'Text()' };
      for (const name of ['scripts', './scripts/']) {
        const [, ...scripts] = build(`Frame shop()\ninclude "${name}"`, { files });
        expect(scripts.map((script) => [script.class, script.alias])).toEqual([['script', 'shop_script'], ['script', 'b_script']]);
      }
      expect(problems('Frame()\ninclude "scripts"', { files: { 'scripts/a.catweb': '\nwhen loaded:\n  page.nope.hide()', 'scripts/b.catweb': 'Frame(sise=5)' } })).toEqual(['scripts/a.catweb:3:8: No element is called nope.', 'scripts/b.catweb:1:7: Frame has no “sise”. Did you mean size?']);
      expect(problems('include "scripts/shp.catweb"', { files: { 'scripts/shop.catweb': '' } })[0]).toContain('Did you mean scripts/shop.catweb?');
      expect(problems('include "scripts"', { files: { 'scripts/all.catweb': 'include "scripts"' } })[0]).toContain('includes itself');
    });

    test('4.5c a page that is split is the same page', () => {
      const long = (head, pad = '') => `${pad}script${head}:\n${pad}  when loaded:\n${`${pad}    page.a.text = "x"\n`.repeat(12)}`;
      const code = `site("x")\nFrame box():\n  Text a()\n${long('(name="Main Loop", enabled=false)', '  ')}${long(' main_loop')}${long(' con')}script short:\n  when loaded:\n    page.a.hide()`;
      const { doc } = compilePage(code);
      const { text, files } = splitPage(doc);
      expect(Object.keys(files)).toEqual(['scripts/Main_Loop.catweb', 'scripts/main_loop_2.catweb', 'scripts/script_con.catweb']);
      expect(text).toContain('    include "scripts/Main_Loop.catweb"');
      expect(text).toContain('script short:');
      expect(compilePage(text, { files }).doc).toEqual(doc);
      for (const name of readdirSync(new URL('library', ROOT))) {
        const file = new URL(`library/${name}/content.json`, ROOT);
        if (!existsSync(file)) continue;
        const template = JSON.parse(readFileSync(file, 'utf8'));
        const split = splitPage(template);
        expect([name, JSON.stringify(compilePage(split.text, { files: split.files }).doc)]).toEqual([name, JSON.stringify(compilePage(printPage(template)).doc)]);
      }
    });

    test('4.6 a function in one script can be used in another', () => {
      expect(problems('script a:\n  when loaded:\n    greet("x")\nscript b:\n  def greet(who):\n    log("{who}")')).toEqual([]);
    });
  });

  describe('5. Mistakes', () => {
    const says = (code, ...wanted) => {
      const found = problems(code);
      expect(found.length).toBe(wanted.length);
      wanted.forEach((text, i) => expect(found[i]).toContain(text));
    };

    test('5.1 names of other languages lead to the right one', () => {
      says('div()', '1:1: There is no element “div”. Use Frame');
      says('Buton("x")', 'Did you mean Button?');
      says('Frame(border_radius=5)', 'Write corner=12');
      says('Frame(margin=5)', 'gap and padding');
      says('Frame(font_size=5)', 'Frame has no “font_size”');
      says('Text(align_x=middle)', 'one of Left, Center, Right');
      says('Text(fill=accent)', 'There is no value called “accent”');
      says('Frame(size=10px)', 'without “px”');
      says('Frame(fill: #fff)', 'Write fill=…');
    });

    test('5.2 all of them at once, each in its line', () => {
      says('Frame a(x=1):\n  Text(y=2)\n\nscript:\n  when loaded:\n    page.b.hide()\n    page.a.hide()\n    page.c.hide()', '1:9:', '2:8:', '6:10:', '8:10:');
      says('Frame(:\n  Text()\nText(nope=1)', '1:7:', '3:6:');
    });

    test('5.3 lines at the wrong place', () => {
      says('when loaded:\n  log("x")', 'belongs into a script');
      says('Frame()\n  Text()', '2:3: This line is further right');
      says('Text("a) b', 'no closing quote');
      says('Frame(size=(1, 2)', 'never closed');
      says('Frame() Text()', 'line of its own');
      says('gap = 5\nFrame(gap=gap)', 'needs a layout beside it');
      says('slot', 'belongs into a component');
      says('', 'There is no element');
    });

    test('5.4 components say what they take, and nothing runs forever', () => {
      says('component c(a, b=1):\n  Frame()\nc()', 'c needs “a”');
      says('component c(a):\n  Frame()\nc(1, d=2)', 'c takes a, not “d”');
      says('component c():\n  Frame():\n    c()\nc()', 'without an end');
      says('for a in range(1000):\n  for b in range(1000):\n    Frame()', 'more elements than CatWeb can show');
      says('for a in range(1000000000):\n  Frame()', 'too long');
      says(`a = "xxxxxxxxxx"\nfor i in range(40):\n  a = a + a`, 'too long');
      says(`Frame(size=${'('.repeat(5000)}`, 'too deep');
    });

    test('5.5 what the validator finds has a line, too', () => {
      says('Frame(id="aa")\nFrame(id="aa")', '2:10: The ID “aa” is there twice');
      const { warnings } = compilePage('Frame()\nFrame(size=auto_y)');
      expect(warnings.map((one) => [one.code, one.line])).toEqual([['MISSING_AUTO_SIDE', 2]]);
    });

    test('5.6 values can be called like parts of JavaScript', () => {
      says('constructor()', 'There is no element');
      says('Frame(constructor=1)', 'has no “constructor”');
      says('Frame(toString=1, __proto__=2)', 'has no “toString”', 'has no “__proto__”');
      says('Frame(size=constructor)', 'size needs a length');
      says('site("x", constructor=1)', 'site has no “constructor”');
    });
  });

  describe('6. JSON as page code', () => {
    test('6.1 says the same in fewer words', () => {
      const code = 'Frame card(size=(100%, auto), position=(center, 8), fill=#18181b, layout=row, gap=8, align=(left, center), corner=12):\n    Text("Hi", font=BuilderSans, color=#ffffff)\n    Button buy("Buy", stroke=(#27272a, 1))\n\n    script:\n        when page.buy.pressed:\n            page.buy.text = "Sold"\n';
      expect(printPage(compilePage(code).doc)).toBe(code);
    });

    test('6.2 the templates come back as they were', () => {
      const names = readdirSync(new URL('library/', ROOT)).filter((name) => existsSync(new URL(`library/${name}/content.json`, ROOT)));
      let same = 0;
      for (const name of names) {
        const doc = JSON.parse(read(`library/${name}/content.json`));
        const code = printPage(doc);
        const { doc: again, errors } = compilePage(code);
        // Elements that scripts look for and that aren't there stay a mistake
        if (!again) {
          expect([name, errors.every((error) => error.code === 'UNRESOLVED_OBJECT_REFERENCE')]).toEqual([name, true]);
          continue;
        }
        const size = (nodes) => nodes.filter((node) => node && typeof node === 'object').reduce((sum, node) => sum + 1 + size(Array.isArray(node.children) ? node.children : []), 0);
        expect([name, size(rootsOf(again))]).toEqual([name, size(rootsOf(doc))]);
        // An ID that happens to be a word of a script is written out, so a few may differ
        if (printPage(again) === code) same++;
      }
      expect(same > names.length * 0.85).toBe(true);
    });
  });

  describe('7. Around it', () => {
    test('7.1 tells page code from everything else', () => {
      for (const text of ['site("x")', '# hi\nFrame a():\n  Text()', 'a = 1\nText("x")', 'script main:\n  when loaded:\n    pass', 'include "a.catweb"']) expect([text, isPageCode(text)]).toEqual([text, true]);
      for (const text of ['{"class":"Frame"}', '[]', 'hello world', 'Frame', 'when loaded:\n  log("x")', '', null, undefined, 'Image of a cat', '<Text("x")>']) expect([text, isPageCode(text)]).toEqual([text, false]);
    });

    test('7.2 every example of docs/PAGE_CODE.md is right', () => {
      const examples = [...read('docs/PAGE_CODE.md').matchAll(/```catweb\n(.*?)```/gs)].map((match) => match[1]);
      expect(examples.length > 5).toBe(true);
      for (const code of examples) {
        const { doc, errors, warnings } = compilePage(code, { numbers: true });
        expect([...errors, ...warnings].map((one) => problemText(one))).toEqual([]);
        expect(validateCatWeb(doc).errors).toEqual([]);
      }
    });

    test('7.2a the page for many things reads the address, also a wrong one', async () => {
      const code = [...read('docs/PAGE_CODE.md').matchAll(/```catweb\n(.*?)```/gs)].map((match) => match[1]).find((one) => one.startsWith('site("Item")'));
      const { doc } = compilePage(code, { numbers: true });
      const title = doc.webcontent.find((element) => element.alias === 'title').globalid;
      for (const [query, text] of [['?id=2', 'Shield'], ['?id=2&from=shop', 'Shield'], ['?id=9', "This item doesn't exist"], ['?id=', 'Choose an item in the shop first'], ['', 'Choose an item in the shop first']]) {
        const { finished, find } = open(structuredClone(doc.webcontent), undefined, { url: `catweb://mysite.rbx/item${query}` });
        await finished;
        expect([query, find(title).textContent]).toEqual([query, text]);
      }
    });

    test('7.2c a script reaches an outline by its name, but an element with that name comes first', () => {
      const build = (more) => compilePage(`Input mail(""):\n    Stroke edge(color=#333, thickness=1)\n${more}script a:\n    when loaded:\n        page.edge.outline_thickness = 2`);
      const { doc, errors } = build('');
      expect(errors).toEqual([]);
      expect(JSON.stringify(doc.at(-1).content)).toContain(`"value":"${doc[0].children[0].globalid}"`);
      const other = build('Frame edge()\n').doc;
      expect(JSON.stringify(other.at(-1).content)).toContain(`"value":"${other[1].globalid}"`);
    });

    test('7.2d a local of an if or a loop is set before it, because the game forgets it at the end', () => {
      const blocks = (body) => {
        const { doc, errors } = compilePage(`script a:\n    when loaded:\n${body.split('\n').map((line) => `        ${line}`).join('\n')}`);
        expect(errors).toEqual([]);
        expect(validateCatWeb(doc).warnings.filter((one) => one.code === 'LOCAL_LOST_AFTER_BLOCK')).toEqual([]);
        return doc[0].content[0].actions.map((action) => [action.id, action.text[1]?.value]);
      };
      const before = (body) => { const all = blocks(body); return all[all.findIndex(([id]) => id === '18' || id === '22' || id === '23') - 1]; };
      expect(before('if a == 1:\n    l!y = 48\nelse:\n    l!y = 144\nlog(l!y)')).toEqual(['11', 'l!y']);
      expect(before('for i in range(3):\n    if a == 1:\n        l!y = 48\n    log(l!y)')).toEqual(['11', 'l!y']);
      expect(before('a = 1\nif a == 1:\n    l!y = 48\n    log(l!y)')).toEqual(['11', 'a']);
      expect(before('l!y = 1\nif a == 1:\n    l!y = 48\nlog(l!y)')).toEqual(['11', 'l!y']);
      expect(blocks('l!y = 1\nif a == 1:\n    l!y = 48\nlog(l!y)').length).toBe(5);
    });

    test('7.2b the design kit is right, and its copy is the same', () => {
      const kit = [...read('skills/catweb-design/KIT.md').matchAll(/```catweb\n(.*?)```/gs)].map((match) => match[1]).join('\n');
      const page = `site("Kit")
include "kit.catweb"
bar top("Name", "Open")
screen all():
    opening first("Headline", "Text", "Start")
    section one("Title"):
        cards row():
            card a(icon_check, "Name", "Text")
            offer b("Name", "Text", "20 Robux", main=true)
        result r("a.rbx", "Name", "Text")
        waiting w()
        post p("Name", "now", "Text")
    feature f("Title", "Text", flip=true)
    status s(icon_done, "Title", "Text", tone=bad)
    form g("Title", "Text"):
        field h("Label", "Hint")
side menu():
    place home(icon_home, "Home", here=true)
work content():
    figure n("Label", "1")
    entries l("Title"):
        entry e("Name", "State", "1 KB", wrong=true)
dialog d("Title", "Text", "Yes")
toast t()
to_part down("all", "top_action", "one")
Frame(size=(10, 10)):
    faint edge()
drawing q(200, 100):
    piece u(20, 20, 8, 40, accent, turn=20)
`;
      const { doc, errors, warnings } = compilePage(page, { files: { 'kit.catweb': kit }, numbers: true });
      expect([...errors, ...warnings].map((one) => problemText(one))).toEqual([]);
      expect(validateCatWeb(doc).errors).toEqual([]);
      for (const component of kit.matchAll(/^component (\w+)/gm)) expect([component[1], new RegExp(`\\b${component[1]} \\w+\\(`).test(page + kit)]).toEqual([component[1], true]);
      for (const name of ['SKILL.md', 'KIT.md']) expect(read(`.agents/skills/catweb-design/${name}`)).toBe(read(`skills/catweb-design/${name}`));
    });

    test('7.3 the command line builds, checks and goes back', () => {
      const folder = mkdtempSync(path.join(os.tmpdir(), 'catweb-page-'));
      const file = (name) => path.join(folder, name);
      const said = [];
      const call = (...args) => run(args, { log: (text) => said.push(text), warn: (text) => said.push(text) });
      try {
        writeFileSync(file('page.catweb'), 'site("x")\r\ninclude "part.catweb"\r\n');
        writeFileSync(file('part.catweb'), 'Text a("Hi")');
        expect([call('build', file('page.catweb')), call('code', file('page.json'), '-o', file('back.catweb')), call('check', file('back.catweb'))]).toEqual([0, 0, 0]);
        expect(readFileSync(file('back.catweb'), 'utf8')).toContain('Text a("Hi")');
        writeFileSync(file('bad.catweb'), 'include "../secret.txt"\nTxt()');
        expect(call('build', file('bad.catweb'))).toBe(1);
        expect(said.slice(-2).join('\n')).toContain('bad.catweb:2:1: There is no element');
        expect(existsSync(file('bad.json'))).toBe(false);
        expect([call('build'), call('build', 'a', '--wat'), call('check', file('nope'))]).toEqual([2, 2, 2]);

        // A folder
        writeFileSync(file('long.catweb'), `Text a()\nscript main:\n  when loaded:\n${'    page.a.hide()\n'.repeat(12)}`);
        expect([call('build', file('long.catweb')), call('code', file('long.json'), '--split'), call('build', file('long'))]).toEqual([0, 0, 0]);
        expect(readFileSync(file('long/index.json'), 'utf8')).toBe(readFileSync(file('long.json'), 'utf8'));
        writeFileSync(file('long/index.catweb'), 'Text a()\ninclude "scripts"');
        expect(call('check', file('long'))).toBe(0);
        expect(said.at(-1)).toContain('1 scripts');
        expect([call('code', file('long.json'), '--split'), call('build', file('long.catweb'), '--split'), call('build', folder)]).toEqual([1, 2, 0]);
        expect(readFileSync(file('long/index.catweb'), 'utf8')).toBe('Text a()\ninclude "scripts"');
      } finally {
        rmSync(folder, { recursive: true });
      }
    });
  });
});
