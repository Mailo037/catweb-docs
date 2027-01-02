/**
 * Iterate through: the game reads the table again from its variable before every round. What each
 * script logs was measured in the game (January 2027), one run each.
 */
import { compilePage } from '../src/language/page_compiler.js';
import { rootsOf } from '../src/model/document.js';
import { TableWalk } from '../src/script_values.js';
import { validateCatWeb } from '../src/validator.js';
import { validateCatWeb as validateOnCommandLine } from '../../tools/validate.js';
import { act, open, P } from './blocks.js';
import { describe, expect, test } from './harness.js';

const KEYS = `t = {}
for k in ["ka", "kb", "kc", "kd"]:
    t[k] = k
n = 0
`;
const LOOP = `for l!value in t:
    log("{l!index} {l!value}")
`;
/** Name, script, what the game logs. An error ends the event, so "end" is missing then. */
const LISTS = [
  ['another list goes on with its next entry', `t = ["a", "b", "c", "d"]\n${LOOP}    if l!index == 1:\n        t = ["x", "y"]\n`, ['1 a', '2 y', 'end']],
  ['a longer list as well', `t = ["a", "b"]\n${LOOP}    if l!index == 1:\n        t = ["x", "y", "z", "w"]\n`, ['1 a', '2 y', '3 z', '4 w', 'end']],
  ['an added entry has its turn', `t = ["a", "b"]\n${LOOP}    if l!index == 1:\n        t.append("new")\n`, ['1 a', '2 b', '3 new', 'end']],
  ['after a removed entry the next one is skipped', `t = ["a", "b", "c"]\n${LOOP}    if l!index == 1:\n        t.pop(1)\n`, ['1 a', '2 c', 'end']],
  ['the table is also read after the last round', `t = ["a", "b"]\n${LOOP}    if l!index == 2:\n        t = 5\n`, ['1 a', '2 b']],
  ['another table with keys begins anew', `t = {}\nt["p"] = 1\nt["q"] = 2\n${LOOP}    if l!index == "q":\n        t = {}\n        t["p"] = 9\n        t["r"] = 8\n`, ['p 1', 'q 2', 'p 9', 'r 8', 'end']]
];
/** The game has keys in an order of its own, so only which ones come is compared. */
const WITH_KEYS = [
  ['all', '', 'end ka kb kc kd'],
  ['the current one deleted', '    n += 1\n    if n == 1:\n        i = l!index\n        del t[i]\n', 'end ka kb kc kd'],
  ['all others deleted', '    n += 1\n    if n == 1:\n        i = l!index\n        for k in ["ka", "kb", "kc", "kd"]:\n            if k != i:\n                del t[k]\n', 'end ka'],
  ['two added', '    n += 1\n    if n == 1:\n        t["ke"] = 1\n        t["kf"] = 1\n', 'end ka kb kc kd ke kf']
];

const indent = (text, by) => text.replace(/^(?=.)/gm, ' '.repeat(by));
const build = (code) => {
  const { doc, errors } = compilePage(`script main:\n    when loaded:\n${indent(code, 8)}        log("end")\n`, { numbers: false });
  expect(errors).toEqual([]);
  return rootsOf(doc);
};
const logsOf = async (elements) => {
  const { logs, finished, rt } = open(elements);
  await finished;
  rt.stop();
  return logs.filter((entry) => !/error|warn/.test(entry.level ?? entry.type ?? '')).map((entry) => entry.message);
};

describe('Iterate through', () => {
  for (const [name, code, wanted] of LISTS) test(name, async () => expect(await logsOf(build(code))).toEqual(wanted));

  for (const [name, code, wanted] of WITH_KEYS) {
    test(`keys: ${name}`, async () => expect((await logsOf(build(`${KEYS}for l!value in t:\n    log("{l!index}")\n${code}`))).sort().join(' ')).toBe(wanted));
  }

  test('many keys don’t take long', () => {
    const table = Object.fromEntries(Array.from({ length: 50_000 }, (_, i) => [`k${i}`, i]));
    const walk = new TableWalk();
    const start = performance.now();
    let count = 0;
    while (walk.next(table)) count++;
    expect(count).toBe(50_000);
    expect(performance.now() - start < 3000).toBe(true);
  });

  const NESTED = 'rays = []\nfor r in range(1, 3):\n    rays.append(["a{r}", "b{r}", "c{r}"])\nfor l!value in rays:\n    for l!value in l!value:\n        log("{l!index} {l!value}")\n';

  test('a loop over l!value gets a copy from the compiler', async () => {
    expect(await logsOf(build(NESTED))).toEqual(['1 a1', '2 b1', '3 c1', '1 a2', '2 b2', '3 c2', 'end']);
  });

  test('so does a loop whose variable is called like its table', async () => {
    const rows = 'rows = [["a", "b"], ["c", "d"]]\nfor row in rows:\n';
    expect(await logsOf(build(`${rows}    for row in row:\n        log(row)\n`))).toEqual(['a', 'b', 'c', 'd', 'end']);
    expect(await logsOf(build(`${rows}    for row, cell in row:\n        log("{row} {cell}")\n`))).toEqual(['1 a', '2 b', '1 c', '2 d', 'end']);
  });

  test('warns about a parameter that the loop overwrites', () => {
    const warningsOf = (param, loop) => compilePage(`script main:\n    def add(list, ${param}):\n        for ${loop} in list:\n            log("{${param}}")\n    when loaded:\n        add(["a"], 5)\n`).warnings.map(({ message }) => message);
    expect(warningsOf('value', 'x')[0]).toContain('The parameter value has another value inside of this loop');
    expect(warningsOf('index', 'x')[0]).toContain('The parameter index');
    expect(warningsOf('amount', 'x')).toEqual([]);
  });

  test('without the copy it stops, as in the game', async () => {
    const elements = build(NESTED);
    const { actions } = elements[0].content[0];
    const inner = actions.findLastIndex((action) => action.id === '113');
    actions.splice(inner - 1, 2, act(113, 'Iterate through', P('l!value', 'string', 'table'), '({l!index},{l!value})'));
    for (const validate of [validateCatWeb, validateOnCommandLine]) expect(validate(elements).warnings.filter((one) => one.code === 'LOOP_OVER_ENTRY').length).toBe(1);
    const logs = await logsOf(elements);
    expect(logs[0]).toBe('1 a1');
    expect(logs).not.toContain('end');
  });
});
