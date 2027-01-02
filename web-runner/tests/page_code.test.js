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
import { compileCode } from '../src/scripting/code_compiler.js';
import { open } from './blocks.js';
import { validateCatWeb } from '../src/validator.js';
import { validateCatWeb as validateOnCommandLine } from '../../tools/validate.js';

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

    test('5.2a append without its list is named with its line', () => {
      const { errors, warnings } = compilePage('script s:\n  when loaded:\n    t = ["a"]\n    append(t, "c")');
      expect([errors, warnings.map((one) => one.line)]).toEqual([[], [4]]);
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
        expect([name, errors.map((error) => error.message)]).toEqual([name, []]);
        const size = (nodes) => nodes.filter((node) => node && typeof node === 'object').reduce((sum, node) => sum + 1 + size(Array.isArray(node.children) ? node.children : []), 0);
        expect([name, size(rootsOf(again))]).toEqual([name, size(rootsOf(doc))]);
        // An ID that happens to be a word of a script is written out, so a few may differ
        if (printPage(again) === code) same++;
      }
      expect(same > names.length * 0.85).toBe(true);
    });
  });

  describe('6b. What pages from the game have', () => {
    const script = (line, more = '') => `Text a("x")\n${more}script s:\n    when loaded:\n        ${line}`;
    const slots = (doc) => doc.at(-1).content[0].actions.map((action) => action.text.filter((part) => part && typeof part === 'object').map((slot) => slot.value));

    test('6b.1 a script that is switched off stays off', () => {
      const body = ':\n    when loaded:\n        log("x")\n';
      for (const code of [`script a(enabled=false)${body}`, `on = false\nscript a(enabled=on)${body}`, `style off(enabled=false)\nscript a(style=off)${body}`]) {
        const { doc } = compilePage(code);
        expect(doc[0].enabled).toBe('false');
        expect(printPage(doc)).toContain('script a(enabled=false):');
      }
      expect(compilePage(`script a${body}`).doc[0].enabled).toBe('true');
      for (const word of ['disabled=true', 'off=true', 'active=false']) expect(compilePage(`script a(${word})${body}`).errors[0].message).toContain('Write enabled=false');
    });

    test('6b.2 the name of a property can be in a variable', async () => {
      const { doc, errors } = compilePage(script('name = "Text"\n        page.a.property[name] = "new"\n        b = page.a.property[name]\n        page.a.tween(name, "y", 0.1)'), { numbers: true });
      expect(errors).toEqual([]);
      expect(validateCatWeb(doc).errors).toEqual([]);
      const [[number], ...rest] = slots(doc);
      expect(rest.map(([property]) => property)).toEqual([`{${number}}`, `{${number}}`, `{${number}}`]);
      expect(printPage(doc)).toContain('.property[');
      const { finished, find } = open(compilePage(script('name = "Text"\n        page.a.property[name] = "new"'), { numbers: true }).doc);
      await finished;
      expect(find(doc[0].globalid).textContent).toBe('new');
      const wrongName = open(compilePage(script('name = "text_color"\n        page.a.property[name] = "#ff0000"'), { numbers: true }).doc);
      await wrongName.finished;
      expect(wrongName.logs.some((log) => JSON.stringify(log).includes('CatWeb calls this property'))).toBe(true);
      expect(slots(compilePage(script('page.a.property["text_color"] = "#fff"')).doc)[0][0]).toBe('Text Color');
      expect(compilePage(script('page.a.property["colour"] = "#fff"')).errors.length).toBe(1);
      for (const line of ['page.a[name] = "y"', 'x = page.a[name]']) expect(compilePage(script(line)).errors[0].message).toContain('page.box.property[name]');
    });

    test('6b.3 an element that was deleted is a warning, a made up name a mistake', () => {
      const { doc, errors, warnings } = compilePage(script('page["k3"].hide()\n        page["k3"].show()'));
      expect(errors).toEqual([]);
      expect(warnings.map((one) => [one.line, one.message])).toEqual([[4, 'No element has the name or ID "k3"'], [5, 'No element has the name or ID "k3"']]);
      expect(slots(doc)).toEqual([['k3'], ['k3']]);
      // Every event says it, and only once
      const lines = ['object("k4").hide()', 'object("k4").show()', 'page["k4"].hide()\n        object("k4").show()'];
      const many = compilePage(lines.map((line, i) => `script s${i}:\n    when loaded:\n        ${line}`).join('\n'));
      expect(many.warnings.map((one) => one.line)).toEqual([2, 5, 9]);
      expect(compilePage(script('page["counter"].hide()')).errors.length).toBe(1);
      expect(compilePage(script('page.k3.hide()')).errors.length).toBe(1);
    });

    test('6b.4 no other element gets the ID of a deleted one', () => {
      const ids = compilePage('Text()\nText()\nText()').doc.map((node) => node.globalid);
      const { doc } = compilePage(`Text()\nText()\nText()\nscript s:\n    when loaded:\n        page["${ids[1]}"].hide()\n        object("${ids[2]}").hide()`);
      for (const id of ids.slice(1)) expect(JSON.stringify(doc).includes(`"globalid":"${id}"`)).toBe(false);
      expect(slots(doc)).toEqual([[ids[1]], [ids[2]]]);
      for (const line of [`x = "${ids[0]}"`, `page ["${ids[0]}"].hide()`, `page[\n "${ids[0]}"].hide()`]) expect(compilePage(script(line)).doc[0].globalid).not.toBe(ids[0]);
    });

    test('6b.5 what lies inside of a script stays there', () => {
      const code = 'Frame:\n\n    script a:\n        when loaded:\n            log("x")\n\n    inside:\n        Frame box:\n            Text t("hi")\n\n        script b(enabled=false):\n            when loaded:\n                log("y")\n\n        inside:\n            Folder deep()\n\n    Text last("y")\n';
      const { doc, errors, warnings } = compilePage(code);
      expect([errors, warnings]).toEqual([[], []]);
      const tree = (node) => [node.alias ?? node.class, ...(node.children ?? []).map(tree)];
      expect(doc.map(tree)).toEqual([['Frame', ['a', ['box', ['t']], ['b', ['deep']]], ['last']]]);
      expect(printPage(doc)).toBe(code);
      // A long script takes what is inside of it along into its file
      const long = compilePage(`script a:\n    when loaded:\n${'        log("x")\n'.repeat(12)}inside:\n    Frame box()\nText last("y")`).doc;
      const { text, files } = splitPage(long);
      expect(text).toBe('include "scripts/a.catweb"\nText last("y")\n');
      expect(compilePage(text, { files }).doc).toEqual(long);
      // It is a name like any other, except where it can't be one
      expect(compilePage('script a:\n    when loaded:\n        log("x")\ninside = 5\nFrame(size=(inside, 5))').doc[1].size).toBe('{0,5},{0,5}');
      expect(compilePage('Frame()\ninside:\n    Frame()').errors.map((one) => [one.line, one.message.startsWith('“inside:” belongs directly behind a script')])).toEqual([[2, true]]);
      expect(compilePage('component inside(t):\n    Text("$t")\nscript a:\n    when loaded:\n        log("x")\ninside:\n    Frame()\nFrame:\n    inside q("z")\n    inside("z")').errors).toEqual([]);
      const wrong = (code, files) => compilePage(code, { files }).errors.map((one) => [one.line, one.message.startsWith('“inside:” belongs behind the script')]);
      expect(wrong('script a:\n    when loaded:\n        log("x")\n    inside:\n        Frame()')).toEqual([[4, true]]);
      expect(wrong('include "x.catweb"', { 'x.catweb': 'when loaded:\n    log("x")\ninside:\n    Frame()' })).toEqual([[3, true]]);
    });

    test('6b.6 an address in a script is put together while the page runs', async () => {
      const link = 'Link l("x", href="a.rbx/b")\n';
      const logged = async (line) => {
        const { doc, errors, warnings } = compilePage(script(line, link));
        expect([line, errors, warnings]).toEqual([line, [], []]);
        const texts = slots(doc).flat(3).filter((one) => typeof one === 'string');
        expect([line, texts.filter((one) => /[\w}-]\.rbx/.test(one))]).toEqual([line, []]);
        // Roblox often censors a field with two variables
        expect([line, texts.filter((one) => one.split('{').length > 2)]).toEqual([line, []]);
        // One address again in page code, which builds the same blocks
        const back = printPage(doc);
        expect([line, /9001|9002/.test(back)]).toEqual([line, false]);
        expect(slots(compilePage(back).doc)).toEqual(slots(doc));
        const page = open(doc);
        await page.finished;
        return page.logs.map((one) => one.message);
      };
      expect(await logged('id = 5\n        x = "catweb.rbx/users/{id}"\n        log(x)')).toEqual(['catweb.rbx/users/5']);
      expect(await logged('log("A.b.rbx, c-d.rbx?x=1 or A.b.rbx.")')).toEqual(['A.b.rbx, c-d.rbx?x=1 or A.b.rbx.']);
      expect(await logged('a = 1\n        b = 2\n        log("my.rbx/item?id={a}&from={b}.")')).toEqual(['my.rbx/item?id=1&from=2.']);
      expect(await logged('a = 1\n        t = ["my.rbx/{a}", "{a}.rbx/{a}"]\n        log("{t.1}")')).toEqual(['my.rbx/1']);
      expect(await logged('a = "x"\n        b = "y"\n        log("my.{a}-{b}.c.rbx/{a}")\n        log("{a}{b}.rbx")')).toEqual(['my.x-y.c.rbx/x', 'xy.rbx']);
      expect(await logged('a = 1\n        x = concat("my.rbx/{a}/", a)\n        log(x)')).toEqual(['my.rbx/1/1']);
      expect(await logged('a = "my"\n        log("{a}.rbx/b")')).toEqual(['my.rbx/b']);
      expect(await logged('t = ["catweb.rbx/users", "b"]\n        log("{t.1}")')).toEqual(['catweb.rbx/users']);
      expect(await logged('if 1 == 2:\n            log("a.rbx")\n        elif "x" != "b.rbx":\n            log("c.rbx")\n        log("d.rbx")')).toEqual(['c.rbx', 'd.rbx']);
      expect(await logged('for i in range(1, 3):\n            log("a.rbx/{i}")')).toEqual(['a.rbx/1', 'a.rbx/2']);
    });

    test('6b.6a only real addresses are taken apart, and a name in use is left alone', async () => {
      const names = (line) => new Set(JSON.stringify(compilePage(script(line, 'Link l("x", href="a.rbx/b")\n')).doc).match(/l!90\d\d/g));
      expect([...names('redirect("a.rbx/b")')]).toEqual(['l!9001']);
      for (const line of ['broadcast_to("a.rbx", "m")', 'x = "rbxassetid://5"', 'x = ".rbx"', '# a.rbx', 'x = "costs {item.rbx}"', 'x = "a.rbxm"']) expect([line, names(line).size]).toEqual([line, 0]);
      expect([...names('l!9001 = 3\n        log("{l!9001} a.rbx")')]).toEqual(['l!9001', 'l!9002']);
      const start = performance.now();
      names(`x = "${'1'.repeat(40000)} a.rbx"\n        y = "${'1.'.repeat(20000)}"`);
      expect(performance.now() - start < 1000).toBe(true);
      // Behind a \n, and behind a brace that is no variable
      for (const [line, text] of [['log(join(["A", "B"], "\\nmy.rbx/"))', 'A\nmy.rbx/B'], ['log("\\{name\\}my.rbx")', '{name}my.rbx'], ['log("\\{name\\}.rbx")', '{name}.rbx']]) {
        const page = open(compilePage(script(line)).doc);
        await page.finished;
        expect(page.logs.map((one) => one.message)).toEqual([text]);
      }
      // A script alone stays as it is written, so the editor says what to do
      const { warnings } = compileCode('when loaded:\n  x = "catweb.rbx/users"\n  redirect("a.rbx")');
      expect(warnings.length).toBe(2);
      expect(warnings[0].message).toContain('l!site = "catweb.", then l!site += "rbx"');
    });

    test('6b.6e an escape in front of an address stays whole', async () => {
      const lines = [
        ['x = "a|b"\n        t = split(x, "|")\n        y = join(t, "\\nfoo.rbx ")\n        log(y)', 'a\nfoo.rbx b'],
        ['x = "see foo.rbx"\n        log("yes" if "\\x66oo.rbx" in x else "no")', 'yes'],
        ['x = "see\\nfoo.rbx"\n        log(x)', 'see\\nfoo.rbx'],
        ['log("\\{x\\}.rbx")', '{x}.rbx'],
        ['a = "x"\n        log("\\\\{a}.rbx")', '\\\\x.rbx']
      ];
      for (const [line, text] of lines) {
        const page = open(compilePage(script(line)).doc);
        await page.finished;
        expect([line, page.logs.map((one) => one.message)]).toEqual([line, [text]]);
      }
    });

    test('6b.6f the blocks for an address never push an event over the limit', () => {
      const build = (lines) => {
        const { doc, warnings } = compilePage(script(`${Array.from({ length: lines }, (_, i) => `log(${i})`).join('\n        ')}\n        log("my.rbx")`));
        return [doc.at(-1).content[0].actions.length, warnings.map((one) => `${one.code}: ${one.message}`)];
      };
      expect(build(357)).toEqual([360, []]);
      for (const lines of [358, 359]) {
        const [count, warnings] = build(lines);
        expect([count, warnings.length]).toEqual([lines + 1, 1]);
        expect(warnings[0]).toContain('CENSORED_ADDRESS');
        expect(warnings[0]).toContain('no room to take “my.rbx” apart');
      }
      expect(build(360)[1].join()).toContain('limit is 360');
    });

    test('6b.6c addresses come back one by one, and only when nobody else reads them', () => {
      const numbers = { numbers: true };
      const own = 'l!site = "catweb."\n        l!site += "rbx"\n        log("{l!site}/users/1")';
      const { doc } = compilePage(script(`${own}\n        log("a.rbx/1")\n        log("b.rbx/2")`), numbers);
      expect(printPage(doc)).toContain('log("a.rbx/1")\n        log("b.rbx/2")');
      expect(printPage(doc)).toContain('log("{l!1}/users/1")');
      // The game writes the keys of a slot in another order
      const turned = JSON.parse(JSON.stringify(doc), (key, one) => (one?.t && one.l ? { l: one.l, value: one.value, t: one.t } : one));
      expect(printPage(turned)).toBe(printPage(doc));
      const read = compilePage(script('log("a.rbx/1")\n        log("{l!9001}")'), numbers).doc;
      expect(printPage(read)).toContain('log("a.rbx/1")');
      const actions = read.at(-1).content[0].actions;
      for (const action of actions) for (const slot of action.text) if (slot.value) slot.value = slot.value.replaceAll('l!9002', 'l!9001');
      expect(printPage(read)).toContain('{l!9001}rbx');
      // The block behind another address reads it
      const both = printPage(compilePage(script('l!9001 = "catweb."\n        l!9001 += "rbx"\n        log("{l!9001}/1")\n        log("{l!9001} is not shop.rbx")'), numbers).doc);
      expect(both).toContain('{l!9001}rbx');
      expect(both).toContain('log("{l!9001} is not shop.rbx")');
    });

    test('6b.6d both validators warn about an address in the JSON', () => {
      const page = (text, id = '0') => [{ class: 'script', globalid: 's1', enabled: 'true', content: [{ id: '0', globalid: 'e1', x: '5000', y: '5000', width: '350', text: ['When website loaded...'], actions: [{ id, globalid: 'a1', text: ['Log', text] }] }] }];
      const codes = (doc) => [validateCatWeb(doc), validateOnCommandLine(doc)].map(({ warnings }) => warnings.filter((one) => one.code === 'CENSORED_ADDRESS').length);
      expect(codes(page({ value: 'see catweb.rbx/users', t: 'any' }))).toEqual([1, 1]);
      expect(codes(page({ value: 'see {l!9001}/users', t: 'any' }))).toEqual([0, 0]);
      expect(codes(page({ value: 'catweb.rbx/users', t: 'string', href: 'true' }, '4'))).toEqual([1, 1]);
    });

    test('6b.6b a page with encoded text is told once that it needs the decoder', () => {
      const needs = (code, files) => {
        const { doc, errors, warnings } = compilePage(code, { files, numbers: true });
        expect(errors).toEqual([]);
        for (const validate of [validateCatWeb, validateOnCommandLine]) expect(validate(doc).warnings.filter((one) => one.code === 'MISSING_DECODER').length).toBe(warnings.length);
        return warnings.map((one) => `${one.file}:${one.line} ${one.code}`);
      };
      const use = 'script a:\n  when loaded:\n    log(encoded("Cat"))\n    x = encoded(["a", "b"])\n  when key("E"):\n    log(d("0330690910"))\n';
      expect(needs(`Text t("")\n${use}${use.replace('script a', 'script b')}`)).toEqual([':3 MISSING_DECODER']);
      expect(needs('Text t("")\ninclude "b.catweb"', { 'b.catweb': use })).toEqual(['b.catweb:2 MISSING_DECODER']);
      expect(compilePage(use).warnings[0].message).toContain('upload code RlBByg');
      // It is there, it is switched off, and there is another function with its name
      const decoder = '  def d(data):\n    data = replace(data, "0", " ")\n    return data\n';
      expect(needs(`${use}script b:\n${decoder}`)).toEqual([]);
      expect(needs(`${use}script b(enabled=false):\n${decoder}`).length).toBe(1);
      const other = compilePage(`${use}script b:\n  def d():\n    log(1)\n`);
      expect(other.warnings.map((one) => one.message).join()).toContain('its own function d takes no value');
      expect(needs('script a:\n  when loaded:\n    log(1)\n  def d(x):\n    log(x)')).toEqual([]);
      expect(compilePage(`${use}script b:\n  def d(amount):\n    log("damage {amount}")\n`).warnings.map((one) => one.message).join()).toContain('its own function d makes no text out of it');
      expect(compilePage(`${use}script b:\n  def d(data):\n    replace(data, "0", "")\n    return data\nscript c:\n  def d(amount):\n    log(amount)\n`).warnings.map((one) => one.message).join()).toContain('2 functions called d');
      // What the page code knows is written out before the script starts
      const { doc } = compilePage('pet = "Cat"\nscript a:\n  when loaded:\n    log(encoded("$pet"))');
      expect(JSON.stringify(doc)).toContain('"0330690910"');
      expect(compilePage('script a:\n  when loaded:\n    log(encoded("a {b}"))').errors[0].line).toBe(3);
    });

    test('6b.7 an ID with a control character finds its element again', () => {
      const block = { id: '9', globalid: 'a1', text: ['Make', { value: 'x\r', t: 'object' }, 'visible'] };
      const event = { id: '0', globalid: 'e1', x: '5000', y: '5000', width: '350', text: ['When website loaded...'], actions: [block] };
      const { doc, errors, warnings } = compilePage(printPage([{ class: 'Frame', globalid: 'x\r' }, { class: 'script', globalid: 's1', enabled: 'true', content: [event] }]));
      expect([errors, warnings]).toEqual([[], []]);
      expect([doc[0].globalid, slots(doc)]).toEqual(['x\r', [['x\r']]]);
    });

    test('6b.8 a thumbnail keeps both of its numbers', () => {
      const line = 'site("x", background=#ffffff, thumbnail=(5, 6))';
      const { doc } = compilePage(`${line}\n\nFrame()\n`);
      expect([doc.thumbnail_id, doc.thumbnail]).toEqual(['5', 'rbxassetid://6']);
      expect(printPage(doc).split('\n')[0]).toBe(line);
      expect('thumbnail' in compilePage('site("x", thumbnail=5)\nFrame()').doc).toBe(false);
      for (const wrong of ['(5, 6, 7)', '(5, "a")', '(0, 6)']) expect(compilePage(`site("x", thumbnail=${wrong})\nFrame()`).errors.length).toBe(1);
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
