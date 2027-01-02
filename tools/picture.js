#!/usr/bin/env node
/**
 * Takes pictures of a page, from page code or JSON, with the scripts running.
 *
 *   node tools/picture.js page.catweb                          page-1920x1080.png and page-800x360.png
 *   node tools/picture.js page.catweb --size 1920x2600         another size, also a tall one to see a whole page
 *   node tools/picture.js page.json -o pictures --press send   presses the element called send first
 *   node tools/picture.js page.catweb --press send --wait 2500 --as sent   waits longer after a press, and page-sent-….png
 *
 * Warnings and errors of the scripts are printed. Builder Sans and other fonts of Roblox are drawn with similar
 * ones unless they are installed, so lines can break at another word in the game.
 * Needs Chrome, Chromium or Edge, see CHROME_PATH in web-runner/BUILD.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { compilePage, problemText } from '../web-runner/src/language/page_compiler.js';
import { filesBeside } from './catweb.js';
import { readSize, SIZES, takePictures } from './take_pictures.js';

const { values, positionals: [file] } = parseArgs({
  allowPositionals: true,
  options: { size: { type: 'string', multiple: true }, out: { type: 'string', short: 'o' }, press: { type: 'string', multiple: true, default: [] }, wait: { type: 'string', default: '900' }, as: { type: 'string' } }
});
const sizes = (values.size ?? SIZES).map(readSize);
if (!file || sizes.includes(null)) {
  console.error('Usage: node tools/picture.js page.catweb [--size 1920x1080] [--press name] [--wait 900] [--as name] [-o folder]\nA side has 200 to 4096 pixels.');
  process.exit(1);
}

const source = fs.readFileSync(file, 'utf8');
const { doc, errors } = file.endsWith('.json') ? { doc: JSON.parse(source), errors: [] } : compilePage(source, { files: filesBeside(file), numbers: true });
if (!doc) {
  for (const problem of errors) console.error(`FAIL ${problemText(problem)}`);
  process.exit(1);
}

const folder = values.out ?? path.dirname(file);
fs.mkdirSync(folder, { recursive: true });
try {
  await takePictures(doc, {
    sizes,
    press: values.press,
    wait: Number(values.wait) || 0,
    onPicture({ width, height, data, messages }) {
      const target = path.join(folder, `${[path.basename(file).replace(/\.\w+$/, ''), values.as, `${width}x${height}`].filter(Boolean).join('-')}.png`);
      fs.writeFileSync(target, data);
      console.log(target.replaceAll('\\', '/'));
      for (const line of messages) console.log(`SCRIPT ${line}`);
    }
  });
} catch (error) {
  console.error(`FAIL ${error.message.split('\n')[0]}`);
  process.exitCode = 1;
}
