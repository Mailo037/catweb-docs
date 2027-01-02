#!/usr/bin/env node
/**
 * Writes docs/SCRIPT_COMMANDS.md from the tables of the language, so it can't forget anything.
 *
 *   node tools/script_commands.js           after changing a command, a property or this text
 *   node tools/script_commands.js --check   fails when the file is out of date
 */
import fs from 'node:fs';
import { classToCode, keyToCode } from '../web-runner/src/language/page_names.js';
import { findProperty } from '../web-runner/src/properties.js';
import { guide } from '../web-runner/src/scripting/code_guide.js';
import { PROPERTY_CODES, propertyFromCode } from '../web-runner/src/scripting/code_names.js';

const FILE = new URL('../docs/SCRIPT_COMMANDS.md', import.meta.url);
const CLASSES = ['Frame', 'ScrollingFrame', 'TextLabel', 'TextButton', 'TextBox', 'ImageLabel', 'ImageButton', 'UICorner', 'UIStroke', 'UIShadow', 'UIGradient', 'UIPadding', 'UIListLayout', 'UIGridLayout', 'UIAspectRatioConstraint', 'UISizeConstraint', 'UITextSizeConstraint', 'UIFlexItem'];
const VISUAL = CLASSES.slice(0, 7);
const VALUES = { udim2: '`"{0.5,0},{0,80}"`', udim: '`"0,12"`', vector2: '`"0.5,0.5"`', color: '`"#3b82f6"`', boolean: '`true`, `false`' };
/** What goes on needs its own line: it is found by these words. */
const NOTES = {
  events: 'Every script starts with one of these at the start of a line. A loop can’t stand around an event.',
  loops: 'There is no `continue`: put the rest of the loop into an `if`.',
  tables: 'The first entry is number 1. `"{list.1}"` and `"{prices.apple}"` also work inside of a text.',
  cookies: 'Kept for the next visit. Needs the gamepass for cookies.',
  network: '`broadcast` is only for talking to other players. For the scripts of your own page call a function.'
};

const cell = (text) => text.replaceAll('|', '\\|');
const code = (text) => `\`${cell(text)}\``;
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n');

/** "page.box.get_text()" gives something, so it is shown with the variable in front. */
function example({ code: text, insert }) {
  // These change a variable and have no result of their own
  const changes = /^text = (\w+)\(text/.exec(insert)?.[1];
  if (changes) return `text = ${text.replace(/\((?:text|value)/, '(text')}`;
  const gives = /^([\w, ]+) = /.exec(insert)?.[1];
  const isCall = /\)$/.test(text) && !/^(?:if|when|for|def) /.test(text) && !/ = /.test(text);
  return gives && isCall ? `${gives} = ${text}` : text;
}

function properties() {
  const rows = [];
  for (const name of PROPERTY_CODES) {
    const byKey = new Map();
    for (const cls of CLASSES) {
      const found = findProperty(propertyFromCode(name), { class: cls }).property;
      if (!found) continue;
      const key = found.key.startsWith('@') ? '' : keyToCode(cls, found.key);
      const id = `${key}|${found.type ?? ''}`;
      if (!byKey.has(id)) byKey.set(id, { key, type: found.type, classes: [] });
      byKey.get(id).classes.push(cls);
    }
    for (const { key, type, classes } of byKey.values()) {
      const all = VISUAL.every((cls) => classes.includes(cls));
      const names = [...(all ? ['all you can see'] : []), ...classes.filter((cls) => !all || !VISUAL.includes(cls)).map(classToCode)];
      rows.push([code(name), key ? code(key) : 'only to read', names.join(', '), VALUES[type] ?? (type === 'number' ? 'a number' : key ? 'a text' : '')]);
    }
  }
  return table(['In a script', 'On the element', 'Elements', 'Value'], rows);
}

function commands() {
  return guide().filter(({ id }) => id !== 'properties').map(({ id, name, entries }) => {
    const maths = entries.filter((one) => one.code.startsWith('math.'));
    const rest = entries.filter((one) => !maths.includes(one));
    return [`## ${id === 'special' ? 'Names that are not one word' : name}`, NOTES[id],
      table(['Write', 'What it does'], rest.map((one) => [code(example(one)), cell(one.detail.replaceAll('{l!', '{').replace('The properties are at the end of this list', 'See [Properties](#properties)'))])),
      maths.length && `\`result = math.…\`, angles in radians: ${maths.map((one) => `\`${one.code.slice(5).replace('huge()', 'huge').replace('pi()', 'pi')}\``).join(', ')}.`
    ].filter(Boolean).join('\n\n');
  }).join('\n\n');
}

const text = `<!-- Made by tools/script_commands.js. Change the text there. -->
# Script Commands

Everything a script can call, on one page: events, commands, functions of elements, and what each property is called. This is for looking things up. [CatWeb Code](CODE.md) explains the language, and [Page code](PAGE_CODE.md) the elements around it.

- [Dollar signs, braces and loops](#dollar-signs-braces-and-loops)
- [Sizes and places with a variable](#sizes-and-places-with-a-variable)
- [One script for many elements](#one-script-for-many-elements)
- [Properties](#properties)

## Dollar signs, braces and loops

A page is built once, and its scripts run later. \`$\` belongs to the building, braces belong to the running.

| | In names and texts of elements | In values of elements | In a script |
|---|---|---|---|
| A value of the page code, a parameter or \`i\` of a loop | \`$i\`, \`\${i + 1}\` | \`i\`, \`i + 1\`, \`(i * 10)%\`, without \`$\` | \`$i\`, \`"$accent"\`: it is put in before the script starts |
| A variable of a script | not possible | not possible | \`points\`, in a text \`"{points}"\` |
| \`for i in range(1, 5):\` | makes elements, also whole scripts | | runs blocks, and stands inside of an event |

So it is \`Text cell$i("Number \${i + 1}", position=(i * 40, 0))\`, and for a component \`card(i)\`, not \`card($i)\`. Only names fit between braces: put \`points + 1\` into a variable first.

## Sizes and places with a variable

Sizes and places are texts in a script: scale and pixels across, then scale and pixels down. Without the inner braces a variable fits in:

\`\`\`python
when page.start.pressed:
    l!part = points / 10
    page.bar.size = "{l!part}, 0, 1, 0"
    page.bar.tween(size="1, 0, 1, 0", time=0.5)
    page.dot.position = "0.5, {l!x}, 0, 20"
\`\`\`

## One script for many elements

\`\`\`catweb
Frame board(size=(400, 40), layout=row, gap=8):
    for i in range(1, 5):
        Button answer$i("$i", size=(80, 40)):
            script:
                when script.parent.pressed:
                    choose($i)

script logic:
    def choose(number):
        log("Chosen: {number}")
\`\`\`

${commands()}

## Properties

\`page.name.property = value\` changes it, \`value = page.name.property\` reads it, and \`page.name.tween(property=value, time=0.3)\` animates it. Many have another name on the element in page code. What belongs to a \`Corner\`, \`Stroke\` or \`Gradient\` needs that element with a name of its own: \`Stroke edge(color=#333, thickness=1)\`, then \`page.edge.outline_color = "#f00"\`.

${properties()}
`;

const old = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n') : '';
if (process.argv.includes('--check')) {
  if (old !== text) {
    console.error('docs/SCRIPT_COMMANDS.md is out of date. Run: node tools/script_commands.js');
    process.exitCode = 1;
  }
} else {
  fs.writeFileSync(FILE, text);
  console.log(`${text.length} characters`);
}
