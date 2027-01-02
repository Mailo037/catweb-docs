/** A page that is a folder: one main file, and the files it includes. Names are relative to the main file, with "/". */

/** What the main file can be called, the first one first. */
export const MAIN_FILES = ['index.catweb', 'page.catweb'];

export const isCodeFile = (name) => /\.catweb$/i.test(name) && !/(^|\/)\./.test(name);

/** The page files among some names that are in a folder, in the order in which `include "folder"` takes them. */
export const inFolder = (names, folder) => names.filter((name) => name.startsWith(`${folder}/`) && isCodeFile(name)).sort();

/** `./scripts\shop.catweb` and `scripts/shop.catweb` are the same. A folder may end with "/". */
export const plainName = (name) => name.replace(/\\/g, '/').replace(/^(?:\.?\/)+|\/+$/g, '');

/**
 * Finds the main file, also when everything lies in one folder more.
 * @param {Record<string, string>} files
 * @returns {{ main: string, text: string, files: Record<string, string> }|null} The names go from the main file on
 */
export function takeMain(files) {
  const names = Object.keys(files);
  const depth = (name) => name.split('/').length;
  const [found] = names.filter((name) => MAIN_FILES.includes(name.split('/').at(-1)))
    .sort((a, b) => depth(a) - depth(b) || MAIN_FILES.indexOf(a.split('/').at(-1)) - MAIN_FILES.indexOf(b.split('/').at(-1)) || a.localeCompare(b));
  if (!found) return null;
  const main = found.split('/').at(-1);
  const folder = found.slice(0, -main.length);
  // What lies beside the folder can't be included
  const rest = names.filter((name) => name !== found && name.startsWith(folder)).map((name) => [name.slice(folder.length), files[name]]);
  return { main, text: files[found], files: Object.fromEntries(rest) };
}
