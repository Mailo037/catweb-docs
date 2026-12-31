/**
 * Checks every template in library/ (and the blank one in library/_template).
 * Run: node tools/check_library.js
 *
 * It checks the format of the folder, not the CatWeb rules: templates are kept the way
 * the game exported them. For the CatWeb rules run: node tools/validate.js library/
 */
import path from 'node:path';
import { LIBRARY_DIR, loadLibrary, readTemplate } from './library.js';

const entries = [...loadLibrary(), readTemplate(path.join(LIBRARY_DIR, '_template'))]
  .map(({ template, problems }) => ({
    slug: template.slug,
    problems: template.slug === '_template' ? problems.filter((text) => !text.includes('kebab-case')) : problems,
  }));
const broken = entries.filter((entry) => entry.problems.length);

for (const { slug, problems } of broken) {
  console.error(`FAIL library/${slug}`);
  for (const problem of problems) console.error(`  - ${problem}`);
}
if (broken.length) {
  console.error(`\n${broken.length} of ${entries.length} folders have problems. The format is described in library/README.md.`);
  process.exit(1);
}
console.log(`PASS: ${entries.length - 1} templates and the blank one follow the format.`);
