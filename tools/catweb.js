#!/usr/bin/env node
/**
 * Builds CatWeb pages from page code (docs/PAGE_CODE.md).
 *
 *   node tools/catweb.js build page.catweb [-o page.json]   JSON for the import of CatWeb
 *   node tools/catweb.js check page.catweb [more.catweb]    only says what is wrong
 *   node tools/catweb.js code page.json [-o page.catweb]    the way back: JSON as page code
 *
 * --names keeps the names of variables. Without it they become numbers, because Roblox censors
 * names like chat messages.
 *
 * What belongs into a field also stands beside it, "to (Hello)", so that you can type it in again when
 * Roblox censored it in the import. --no-values leaves that out. --small leaves out all words of the
 * blocks, which the game adds itself, and --small --values keeps only what Roblox could censor.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compilePage, problemText } from '../web-runner/src/language/page_compiler.js';
import { MAIN_FILES, inFolder } from '../web-runner/src/language/page_files.js';
import { printPage, splitPage } from '../web-runner/src/language/page_printer.js';
import { rootsOf } from '../web-runner/src/model/document.js';
import { withWords } from '../web-runner/src/scripting/block_words.js';

const HELP = `Usage:
  catweb build page.catweb [-o page.json] [--names] [--no-values]
  catweb build page.catweb --small [--values]
  catweb check page.catweb [more.catweb]
  catweb code page.json [-o page.catweb]
  catweb code page.json --split [-o folder]

A page can also be a folder with index.catweb in it: catweb build folder

In the repository, catweb is: node tools/catweb.js`;

/** The file a page begins with. For a folder that is its index.catweb. */
export function mainFile(file) {
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) return file;
  const name = MAIN_FILES.find((one) => fs.existsSync(path.join(file, one)));
  return path.join(file, name ?? MAIN_FILES[0]);
}

/** Finds the files of `include`, next to the page or below it. For a folder it gives their names. */
export function filesBeside(file) {
  const folder = path.resolve(path.dirname(file));
  return (name) => {
    const target = path.resolve(folder, name);
    if (!target.startsWith(folder + path.sep)) return null;
    try {
      if (fs.statSync(target).isDirectory()) return inFolder(fs.readdirSync(target, { recursive: true }).map((one) => `${name}/${one.replaceAll(path.sep, '/')}`), name);
      return fs.readFileSync(target, 'utf8');
    } catch {
      return null;
    }
  };
}

/** Writes what splitPage made. A folder that has a page already stays as it is. */
function saveFolder({ text, files }, folder, { log, warn }) {
  const old = [...MAIN_FILES, ...Object.keys(files)].find((name) => fs.existsSync(path.join(folder, name)));
  if (old) {
    warn(`${path.join(folder, old)} exists already. Choose another folder with -o`);
    return false;
  }
  for (const [name, code] of Object.entries({ [MAIN_FILES[0]]: text, ...files })) {
    const target = path.join(folder, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, code);
    log(`${target}: ${code.split('\n').length - 1} lines`);
  }
  return true;
}

/** @returns {number} The exit code */
export function run(args, { log = console.log, warn = console.error } = {}) {
  const [command, ...rest] = args;
  const names = rest.includes('--names');
  const split = rest.includes('--split');
  const small = rest.includes('--small');
  const values = rest.includes('--values') || (!small && !rest.includes('--no-values'));
  const words = ['--small', '--values', '--no-values'].filter((arg) => rest.includes(arg));
  const at = rest.findIndex((arg) => arg === '-o' || arg === '--out');
  const out = at < 0 ? null : rest[at + 1];
  const files = rest.filter((arg, i) => !arg.startsWith('-') && (at < 0 || i !== at + 1));
  const unknown = rest.find((arg) => arg.startsWith('-') && !['--names', '--split', '--small', '--values', '--no-values', '-o', '--out'].includes(arg));
  if (!['build', 'check', 'code'].includes(command) || !files.length || unknown || (at >= 0 && !out) || (command !== 'check' && files.length > 1) || (split && command !== 'code') || (words.length && command !== 'build') || (words.includes('--values') && words.includes('--no-values'))) {
    warn(unknown ? `Unknown option ${unknown}\n${HELP}` : HELP);
    return 2;
  }
  let failed = false;
  for (const given of files) {
    const file = command === 'code' ? given : mainFile(given);
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      warn(`${file} can't be read: ${error.code}`);
      return 2;
    }
    if (command === 'code') {
      let doc;
      try {
        doc = JSON.parse(text);
      } catch (error) {
        warn(`${file} is no JSON: ${error.message}`);
        return 1;
      }
      if (!rootsOf(doc).length) {
        warn(`${file} has no CatWeb elements`);
        return 1;
      }
      if (split) {
        if (!saveFolder(splitPage(doc), out ?? (/\.json$/i.test(file) ? file.slice(0, -5) : `${file}-page`), { log, warn })) return 1;
        continue;
      }
      const code = printPage(doc);
      if (!out) log(code.trimEnd());
      else {
        fs.writeFileSync(out, code);
        log(`${out}: ${text.length} characters of JSON became ${code.length}`);
      }
      continue;
    }
    const { doc, errors, warnings, stats } = compilePage(text, { files: filesBeside(file), numbers: !names });
    for (const problem of errors) warn(`FAIL ${problemText(problem, file)}`);
    for (const problem of warnings) warn(`WARN ${problemText(problem, file)}`);
    failed ||= !doc;
    if (!doc) continue;
    const facts = `${stats.elements} elements, ${stats.scripts} scripts, ${stats.blocks} blocks`;
    if (command === 'check') log(`PASSED ${file}: ${facts}`);
    else {
      const target = out ?? `${file.replace(/\.(catweb|txt)$/i, '')}.json`;
      fs.writeFileSync(target, `${JSON.stringify(withWords(doc, { small, values }))}\n`);
      log(`${target}: ${facts}`);
    }
  }
  return failed ? 1 : 0;
}

// npx starts it through a link
if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = run(process.argv.slice(2));
