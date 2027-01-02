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
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compilePage, problemText } from '../web-runner/src/language/page_compiler.js';
import { printPage } from '../web-runner/src/language/page_printer.js';
import { rootsOf } from '../web-runner/src/model/document.js';

const HELP = `Usage:
  catweb build page.catweb [-o page.json] [--names]
  catweb check page.catweb [more.catweb]
  catweb code page.json [-o page.catweb]

In the repository, catweb is: node tools/catweb.js`;

/** Finds the files of `include`, next to the page or below it. */
export function filesBeside(file) {
  const folder = path.resolve(path.dirname(file));
  return (name) => {
    const target = path.resolve(folder, name);
    if (!target.startsWith(folder + path.sep)) return null;
    try {
      return fs.readFileSync(target, 'utf8');
    } catch {
      return null;
    }
  };
}

/** @returns {number} The exit code */
export function run(args, { log = console.log, warn = console.error } = {}) {
  const [command, ...rest] = args;
  const names = rest.includes('--names');
  const at = rest.findIndex((arg) => arg === '-o' || arg === '--out');
  const out = at < 0 ? null : rest[at + 1];
  const files = rest.filter((arg, i) => !arg.startsWith('-') && (at < 0 || i !== at + 1));
  const unknown = rest.find((arg) => arg.startsWith('-') && !['--names', '-o', '--out'].includes(arg));
  if (!['build', 'check', 'code'].includes(command) || !files.length || unknown || (at >= 0 && !out) || (command !== 'check' && files.length > 1)) {
    warn(unknown ? `Unknown option ${unknown}\n${HELP}` : HELP);
    return 2;
  }
  let failed = false;
  for (const file of files) {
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
      fs.writeFileSync(target, `${JSON.stringify(doc)}\n`);
      log(`${target}: ${facts}`);
    }
  }
  return failed ? 1 : 0;
}

// npx starts it through a link
if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = run(process.argv.slice(2));
