/**
 * The pages behind scripts.json: every check is a function of its own that ends in {900}, and a
 * "When website loaded" that runs them all and logs `name=[result] worked`.
 *
 *   node web-runner/tests/game/scripts.js tables > page.json
 *
 * writes one to import into the game, see README.md.
 */

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeAction, makeEvent } from '../../src/scripting/blocks.js';

/** Group -> name -> [what the game gave ("!" for an error), ...blocks as [ID, ...values]] */
export const CHECKS = JSON.parse(fs.readFileSync(new URL('./scripts.json', import.meta.url), 'utf8'));

const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
/** Blocks in an event and events in a script, less than the game allows. */
const MOST_BLOCKS = 300;
const MOST_EVENTS = 60;

export function scriptPage(group) {
  let ids = 0;
  const nextId = () => {
    const i = ids++;
    return LETTERS[Math.floor(i / 3844)] + LETTERS[Math.floor(i / 62) % 62] + LETTERS[i % 62];
  };
  const event = (id, values, blocks) => ({
    ...makeEvent(id, nextId(), values, { x: 1500 + (ids % 7) * 900, y: 1000 + (ids % 9) * 800 }),
    actions: blocks.map(([block, ...slots]) => makeAction(block, nextId(), slots))
  });
  const define = (name, blocks) => event('6', [name], blocks);

  const checks = Object.entries(CHECKS[group]);
  const calls = checks.flatMap(([name], i) => [
    ['11', '900', '-'], ['11', '902', ''], ['11', '903', ''],
    ['134', `t${i}`, [], '902', '903'], ['0', `${name}=[{900}] {902} {903}`]
  ]);
  const parts = [];
  for (let i = 0; i < calls.length; i += MOST_BLOCKS) parts.push(define(`run${parts.length}`, calls.slice(i, i + MOST_BLOCKS)));
  const events = [
    event('0', [], [['3', '1'], ...parts.map((_, i) => ['132', `run${i}`, []]), ['0', 'END']]),
    ...parts,
    define('add', [['109', '{l!1}', '+', '1'], ['11', '1', '{l!1}'], ['12', '1', '{l!2}'], ['115', '{1}']]),
    define('nor', [['11', '9', 'x']]),
    define('nor2', [['11', 'l!1', '9']]),
    define('bad', [['2', 'boom']]),
    define('bg', [['11', '4', '{4}b']]),
    event('9', [], [['11', '6', '{6}b']]),
    ...checks.map(([, [, ...blocks]], i) => define(`t${i}`, blocks))
  ];
  const scripts = [];
  for (let i = 0; i < events.length; i += MOST_EVENTS) {
    scripts.push({ class: 'script', globalid: `s${scripts.length}`, alias: `script${scripts.length}`, enabled: 'true', content: events.slice(i, i + MOST_EVENTS) });
  }
  return { title: 'Test', favicon: '16944769468', background: '#dddddd', webcontent: [...elements(), ...scripts] };
}

/** What the checks read and change. */
function elements() {
  const frame = (globalid, alias, size, more) => ({ class: 'Frame', globalid, alias, size, ...more });
  const place = (x) => ({ size: '{0,200},{0,50}', position: `{0,${x}},{0.75,0}` });
  return [
    frame('fr', 'box', '{0,200},{0,100}', {
      position: '{0,10},{0.75,0}',
      background_color: '#ff8000',
      attributes: [{ name: { value: '9' }, value: { value: 'att' } }],
      children: [
        { class: 'UICorner', globalid: 'uc' },
        frame('ch', 'kid', '{0,20},{0,20}'),
        frame('ck', 'kid2', '{0,20},{0,20}', { position: '{0,40},{0,0}' })
      ]
    }),
    { class: 'TextLabel', globalid: 'tl', alias: 'label', text: 'Hello', ...place(300) },
    { class: 'TextBox', globalid: 'tb', alias: 'input', text: '5.0', ...place(600) }
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const group = process.argv[2];
  if (CHECKS[group]) process.stdout.write(JSON.stringify(scriptPage(group)));
  else console.error(`Name a group: ${Object.keys(CHECKS).join(', ')}`);
}
