/** Does the "Text Encoder/Decoder" of the library show in the Web Runner what was encoded for it? */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { compilePage } from '../../web-runner/src/language/page_compiler.js';
import { DECODER, SUPPORTED, decoded, decodeText, encodeText, isCode } from '../../web-runner/src/language/text_code.js';
import { act, ANY, onLoad, open, P, script } from '../../web-runner/tests/blocks.js';

const read = (name) => fs.readFileSync(new URL(`../../library/text-encoder-decoder/${name}`, import.meta.url), 'utf8');
const TEMPLATE = JSON.parse(read('content.json'));

/** Runs the script of the template as it is, calls one of its functions with every value and gives back what it returned. */
async function callAll(name, values) {
  const caller = script('zz', onLoad(...values.flatMap((value) => [
    act(132, 'Run function', P(name, 'string', 'function'), P([ANY(value)], 'tuple'), '→', P('1', 'string', 'variable?')),
    act(0, 'Log', P('<{1}>', 'any'))
  ])));
  const { logs, finished, rt } = open([...structuredClone(TEMPLATE), caller]);
  await finished;
  rt.stop();
  return logs.map((entry) => entry.message).filter((message) => message.startsWith('<')).map((message) => message.slice(1, -1));
}

const LINES = [
  'Hello', 'Slow and heavy. It needs a long time to stop.', 'apple,banana,cherry', ' two  spaces ', '', ' ',
  'a\nb\n\nc\n', 'f(x) = (1 + 2) * 3', '()', ')(', '0', '00', '10', '100', '2027', '007', '1234567890', '{1} {l!data} {o!chars.1}', '\\{x\\}',
  'C:\\new\\table \\n \\x41', '!!', '[a] ^ <b> `c` ~', '→ ’ — … • “x” é ß ÿ €',
  // Numbers that the decoder can take for codes
  '123', '111', '112', '499', '264', '1115', '11151115', '111 222 333', 'x\n123\ny', '•123', '123•', '€111€', '4991499', 'Room 123, floor 4', '211\n212\n213'
];

test('the characters and their numbers are those of the template', () => {
  const values = TEMPLATE[0].content[0].actions.map((action) => action.text.filter((slot) => typeof slot === 'object').map((slot) => slot.value));
  const characters = values.filter(([name]) => name === 'o!67').reduce((all, [, text]) => text.replace('{o!67}', () => all), '').replace(/\\([{}])/g, '$1').split(' ');
  const [numbers] = values.find(([, , table]) => table === '{o!nums}');
  characters.splice(0, 0, ' ');
  characters[5] = '%'; // the template writes it there as %%
  const wanted = characters.map((character, i) => [character, `0${numbers.split(' ')[i]}0`]).filter(([character]) => character !== '!!');
  assert.deepEqual(SUPPORTED, wanted.map(([character]) => character));
  for (const [character, code] of wanted) {
    assert.equal(decodeText(code), character);
    if (character !== '%') assert.equal(encodeText(character), code);
  }
  assert.ok(read('info.md').includes(`upload_code: "${DECODER.upload_code}"`));
  assert.ok(read('info.md').includes(`title: "${DECODER.title}"`));
  assert.ok(read('info.md').includes(`author: "${DECODER.author} `));
  assert.ok(TEMPLATE[0].content.some((event) => event.id === '6' && event.text[1].value === DECODER.name));
});

test('the function d shows every character and every text', async () => {
  const characters = SUPPORTED.filter((character) => character !== '%');
  const texts = [...characters, characters.join(''), [...characters].reverse().join(''), ...LINES];
  assert.deepEqual(await callAll('d', texts.map(encodeText)), texts);
  for (const text of texts) assert.equal(decodeText(encodeText(text)), text);
  assert.equal(encodeText('a\r\nb'), encodeText('a\nb'));
});

test('ordinary text gets the same code as from the function e', async () => {
  const texts = ['Hello', 'f(x) = 1 + 2', 'apple,banana', 'Room 123, floor 4', 'a\nb'];
  assert.deepEqual(await callAll('e', texts), texts.map(encodeText));
  // e can do a percent sign, d shows it twice
  assert.deepEqual(await callAll('e', ['50%']), ['01130118060']);
  assert.equal(decodeText('01130118060'), '50%');
  // Without the script of the template the Web Runner shows the same as with it
  const codes = ['01130118060', '09809901110', '0980980980', '012109809809801210', '0110', '060', '060980990', '0264049900'.replace('00', '0')];
  assert.deepEqual(codes.map(decoded), await callAll('d', codes));
  assert.equal(decoded('01130118060'), '50%%');
});

test('in page code, as the tool describes it', async () => {
  const { doc, errors, warnings } = compilePage(`site("Words")
Text label("")
Text second("")
script words:
    when loaded:
        page.label.text = d("${encodeText('50')}") + "%"
        l!names = encoded(["apple", "banana"])
        page.second.text = l!names[1]
`, { numbers: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings.map((problem) => problem.code), ['MISSING_DECODER']);
  const { doc: shown, finished, rt, find, logs } = open([...structuredClone(TEMPLATE), ...doc.webcontent]);
  await finished;
  rt.stop();
  assert.ok(!logs.some((entry) => /decodes this text by itself/.test(entry.message))); // the script of the template did it
  const [label, second] = shown.webcontent.filter((element) => element.class === 'TextLabel').map((element) => find(element.globalid).textContent);
  assert.deepEqual([label, second], ['50%', 'apple']);
});

test('what can\'t be shown is refused, by name', () => {
  assert.throws(() => encodeText('Hi 😀\tyou 😀'), /no number for: 😀 \(U\+1F600\), tab$/);
  assert.throws(() => encodeText('a\rb'), /U\+000D/);
  assert.throws(() => encodeText('50% off'), /shows % twice/);
  for (const code of ['', 'Cat', '123', '00', '03300690', '01234567890', '0330 0690', '0-10']) assert.throws(() => decodeText(code), /This is no code/, code);
  assert.throws(() => decodeText('03330'), /no character has the number 333/);
  assert.equal(decodeText(' 0330690910\n'), 'Cat');
  assert.equal(decodeText('0'), '');
  for (const code of ['010', '0330690910', encodeText('123')]) assert.ok(isCode(code), code);
  for (const code of ['', '0', '00', 'Cat', '123', '03330', ' 0330690910', undefined, 5]) assert.ok(!isCode(code), String(code));
});
