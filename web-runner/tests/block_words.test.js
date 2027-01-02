/** Do notes in the words of blocks, and blocks without words, leave a page as it is? */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compilePage } from '../src/language/page_compiler.js';
import { printPage } from '../src/language/page_printer.js';
import { rootsOf } from '../src/model/document.js';
import { validateCatWeb } from '../src/validator.js';
import { validateCatWeb as validateOnCommandLine } from '../../tools/validate.js';
import { run } from '../../tools/catweb.js';
import { ACTION_BY_ID, takesResult } from '../src/scripting/blocks.js';
import { fillWords, freshNotes, withWords } from '../src/scripting/block_words.js';
import { describe, test } from './harness.js';

const CODE = `Text title("Hi")

script main:
  when loaded:
    score = "Hello you"
    parts = split("a b c", " ")
    page.title.text = "{score} now"
    if score == "Hello you":
      show_it("first", 12)
    else:
      wait(2)
  def show_it(a, b):
    log(a)
`;
const MODES = [{}, { values: false }, { small: true }, { small: true, values: true }];

const actionsOf = (doc) => {
  const found = [];
  const walk = (item) => {
    for (const child of item.children ?? []) walk(child);
    for (const event of item.class === 'script' ? item.content : []) found.push(event, ...event.actions);
  };
  rootsOf(doc).forEach(walk);
  return found;
};
const slots = (block) => block.text.filter((part) => typeof part === 'object');
const words = (block) => block.text.filter((part) => typeof part === 'string');
const build = (text) => {
  const { doc, errors } = compilePage(text, { numbers: false });
  assert.deepEqual(errors, []);
  return doc;
};

describe('The words of blocks', () => {
  test('words repeat what belongs into the slot behind them', () => {
    const blocks = actionsOf(withWords(build(CODE)));
    const of = (id) => blocks.filter((block) => block.id === id).map(words);
    assert.deepEqual(of('11'), [['Set (score)', 'to (Hello you)']]);
    assert.equal(of('132')[0][0], 'Run function (show_it) (first) (12)');
    assert.deepEqual(of('25'), [['end']]);
  });

  test('small leaves only the slots in their places, and on request the texts that can be censored', () => {
    const doc = build(CODE);
    const full = actionsOf(doc);
    actionsOf(withWords(doc, { small: true })).forEach((block, i) => assert.deepEqual(block.text, full[i].text.map((part) => (typeof part === 'string' ? '' : part))));
    const noted = actionsOf(withWords(doc, { small: true, values: true })).filter((block) => block.id === '11').map(words);
    assert.deepEqual(noted, [['(score)', '(Hello you)']]);
  });

  test('the slots and everything else stay the same, and so does the page code', () => {
    const folder = new URL('../../library/', import.meta.url);
    const pages = fs.readdirSync(folder).map((name) => new URL(`${name}/content.json`, folder)).filter((file) => fs.existsSync(file));
    const docs = [build(CODE), ...pages.map((file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')))];
    for (const doc of docs) {
      const before = JSON.stringify(doc);
      const code = printPage(doc);
      const bare = (value) => JSON.stringify(value, (key, item) => (key === 'text' && Array.isArray(item) ? item.filter((part) => typeof part === 'object') : item));
      for (const mode of MODES) {
        const next = withWords(doc, mode);
        assert.equal(bare(next), bare(doc));
        assert.equal(printPage(next), code);
        assert.deepEqual(withWords(next), withWords(doc), 'the words come back from any other way to write them');
      }
      assert.equal(JSON.stringify(doc), before);
    }
  });

  test('long texts are cut and long lists of numbers have no note', () => {
    const doc = build(`script main:\n  when loaded:\n    a = "${'word '.repeat(100)}"\n    b = "${'12,'.repeat(100)}1"\n`);
    const [a, b] = actionsOf(withWords(doc)).filter((block) => block.id === '11').map(words);
    assert.equal(a[1].length, 'to ()...'.length + 200);
    assert.equal(b[1], 'to');
  });

  test('an address that was taken apart is put together again', () => {
    const doc = build(`${CODE}  when key("E"):\n    goal = "catweb.rbx/users"\n`);
    for (const mode of MODES) assert.match(printPage(withWords(doc, mode)), /goal = "catweb\.rbx\/users"/);
  });

  const PAGES = ['.', ...fs.readdirSync(new URL('../../library/', import.meta.url))]
    .map((name) => new URL(`../../library/${name}/content.json`, import.meta.url)).filter((file) => fs.existsSync(file))
    .map((file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));

  test('both validators say the same about a page, no matter what stands between the slots', () => {
    const problems = ({ errors, warnings }) => [...errors, ...warnings].map(({ code, path: at }) => `${code} ${at}`).sort();
    for (const doc of [build(CODE), ...PAGES]) {
      for (const check of [validateCatWeb, validateOnCommandLine]) {
        const before = problems(check(doc));
        for (const mode of MODES) assert.deepEqual(problems(check(withWords(doc, mode))), before);
      }
    }
  });

  test('a page without words gets them back when it is opened, and notes stay', () => {
    const doc = build(CODE);
    for (const mode of [{ values: false }, { small: true }, { small: true, values: true }]) assert.deepEqual(fillWords(withWords(doc, mode)), doc);
    assert.deepEqual(fillWords(withWords(doc)), withWords(doc));
    const old = [{ class: 'script', globalid: 's', content: [{ id: '0', text: ['When website loaded...'], actions: [{ id: '11', text: ['Set variable(x)', { value: 'x', l: 'variable', t: 'string' }, 'to(0)', { value: '0', l: 'any', t: 'string' }] }] }] }];
    assert.deepEqual(fillWords(old), old, 'another way to write them stays');
    const odd = [null, 5, [], { class: 'script', content: [null, 5, 'x', [], {}, { id: 'x', text: [], actions: [null, 7, []] }, { id: '0', actions: 'x' }] }];
    for (const change of [fillWords, withWords]) assert.deepEqual(change(odd), odd, 'what is no block stays');
  });

  test('modulo begins with a slot and gets its word back as well', () => {
    const doc = build('script main:\n  when loaded:\n    n = 7\n    n %= 5\n');
    for (const mode of MODES.filter(({ values, small }) => small || values === false)) assert.deepEqual(fillWords(withWords(doc, mode)), doc);
  });

  test('a text is not cut in the middle of an emoji', () => {
    const doc = [{ class: 'script', content: [{ id: '0', text: ['When website loaded...'], actions: [{ id: '0', text: ['Log', { value: `${'a'.repeat(199)}\u{1F600} tail`, t: 'any' }] }] }] }];
    assert.equal(withWords(doc)[0].content[0].actions[0].text[0], `Log (${'a'.repeat(199)}...)`);
  });

  test('a page that was changed is saved with notes about what is in it now', () => {
    const noted = withWords(build('script main:\n  def greet(a, b):\n    log("{a}{b}")\n  when loaded:\n    greet("first", 12)\n'));
    const call = actionsOf(noted).find((block) => block.id === '132');
    call.text.find((slot) => slot.t === 'tuple').value[0].value = 'hello';
    assert.match(words(actionsOf(freshNotes(noted)).find((block) => block.id === '132'))[0], /\(greet\) \(hello\) \(12\)$/);
    for (const plain of PAGES) assert.deepEqual(freshNotes(withWords(plain, { values: false })), withWords(plain, { values: false }));
    const fromGame = [{ class: 'script', content: [{ id: '1', text: ['When (Object "button")', { value: 'b', t: 'object', l: 'button' }, 'pressed...'], actions: [] }] }];
    assert.deepEqual(freshNotes(fromGame), fromGame);
  });

  test('both validators warn before a page gets too large to publish', () => {
    const page = (count) => [{ class: 'script', globalid: 'sc', content: [{ id: '0', globalid: 'e1', text: ['When website loaded...'], actions: Array.from({ length: count }, (_, i) => ({ id: '0', globalid: `${i}`, text: ['Log', { value: 'x', t: 'any' }] })) }] }];
    for (const check of [validateCatWeb, validateOnCommandLine]) {
      const warns = (count) => check(page(count)).warnings.some(({ code }) => code === 'MANY_BLOCKS');
      assert.deepEqual([warns(4499), warns(4500)], [false, true]);
    }
  });

  test('a variable called waits is not mistaken for a Wait', () => {
    const doc = withWords(build('script main:\n  when loaded:\n    waits = 3\n    repeat waits:\n      log("x")\n'));
    for (const check of [validateCatWeb, validateOnCommandLine]) assert.deepEqual(check(doc).errors, []);
  });

  test('every result is known as one, also when the arrow is part of the words', () => {
    const slots = (spec) => spec.text.flatMap((part, at) => (typeof part === 'object' ? [[part, at]] : []));
    for (const spec of ACTION_BY_ID.values()) {
      const arrow = spec.text.findIndex((part) => typeof part === 'string' && part.endsWith('→'));
      for (const mode of [null, ...MODES]) {
        const block = mode ? withWords([{ class: 'script', content: [{ id: '0', text: [], actions: [{ id: spec.id, text: spec.text }] }] }], mode)[0].content[0].actions[0] : { id: spec.id, text: spec.text };
        for (const [, at] of slots(spec)) assert.equal(takesResult(block, at), arrow >= 0 && at > arrow, `${spec.id} ${at}`);
      }
    }
  });

  test('a local variable that gets a result inside of an If is kept', () => {
    const doc = build('script main:\n  when loaded:\n    if 1 == 1:\n      l!who = username()\n      l!x, l!y = cursor_position()\n    log("{l!who} {l!x} {l!y}")\n');
    assert.deepEqual(actionsOf(doc).slice(1, 4).map(({ id }) => id), ['11', '11', '11']);
  });

  test('catweb build has a flag for each of them', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'catweb-words-'));
    const file = path.join(folder, 'page.catweb');
    const out = path.join(folder, 'page.json');
    fs.writeFileSync(file, CODE);
    const first = (...flags) => {
      assert.equal(run(['build', file, '--names', ...flags], { log() {}, warn() {} }), 0);
      return words(actionsOf(JSON.parse(fs.readFileSync(out, 'utf8'))).find((block) => block.id === '11'));
    };
    try {
      assert.deepEqual(first(), ['Set (score)', 'to (Hello you)']);
      assert.deepEqual(first('--no-values'), ['Set', 'to']);
      assert.deepEqual(first('--small'), ['', '']);
      assert.deepEqual(first('--small', '--values'), ['(score)', '(Hello you)']);
      for (const wrong of [['check', file, '--small'], ['code', out, '--values'], ['build', file, '--values', '--no-values']]) assert.equal(run(wrong, { log() {}, warn() {} }), 2);
    } finally {
      fs.rmSync(folder, { recursive: true });
    }
  });
});
