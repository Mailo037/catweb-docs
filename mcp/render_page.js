/** The tools that answer with pictures. They need Node.js and a browser. */
import { countPictures, readSize, RELOAD, SIZES, takePictures } from '../tools/take_pictures.js';
import { MOST_STEPS, readSteps, STEPS_HELP, timeOf } from '../tools/test_steps.js';
import { compilePage } from '../web-runner/src/language/page_compiler.js';
import { findAssets, iconFacts, input, openContent, PAGE, statsOf, text, ToolError, withId } from './tools.js';

const MOST_SIZES = 4;
const MOST_PICTURES = 8;
const MOST_LOGS = 30;
const MOST_PROBLEMS = 40;
/** All steps in all sizes together (ms), so an answer comes before apps and servers give up. */
const MOST_WAITING = 40_000;
/** Vercel sends up to 4.5 MB, and a picture grows by a third as text. */
const MOST_BYTES = 3_000_000;

/** One browser at a time, however many pages are asked for at once. */
let queue = Promise.resolve();

/** @returns {Promise<{ pictures: object[], parts: object[] }>} parts: the pictures as MCP sends them */
async function draw(findBrowser, doc, options) {
  const turn = queue.then(async () => takePictures(doc, { ...options, most: MOST_BYTES, browser: await findBrowser?.() }));
  queue = turn.catch(() => {});
  try {
    const pictures = await turn;
    return { pictures, parts: pictures.map(({ data, mime }) => ({ type: 'image', data: data.toString('base64'), mimeType: mime })) };
  } catch (error) {
    throw new ToolError(`There is no picture: ${error.message.split('\n')[0]}`);
  }
}

/** @param {() => Promise<{ app: string, args: string[] }>} [findBrowser] - Left out, they take the Chrome, Chromium or Edge that is installed */
export const pictureTools = (findBrowser) => [renderPage(findBrowser), viewIcons(findBrowser)];

const renderPage = (findBrowser) => ({
  name: 'render_page',
  title: 'Look at a page',
  description: 'See what a page looks like: draws page code or CatWeb JSON with its scripts running and answers with pictures, plus what the scripts printed. Steps try the page out first: press, type, wait, reload. Use it after code_to_json to check your work, and again after changes with the "page" ID and "edits".',
  inputSchema: input({
    ...PAGE,
    sizes: { type: 'string', default: SIZES.join(', '), description: `Sizes of the screen, up to ${MOST_SIZES}. The default is a computer and a phone. A tall one such as 1920x2600 shows more of a long page. A side has 200 to 4096 pixels` },
    steps: text(`What to do on the page before the picture, separated by ";", e.g. press add; type new_name "Read a book"; submit new_name; picture; reload. ${STEPS_HELP}. Every size does all steps. Up to ${MOST_STEPS} steps, ${MOST_PICTURES} pictures and ${MOST_WAITING / 1000} seconds of waiting, in all sizes together: for a long test give only one size`),
    press: text('The short form of steps that only press: names of elements, in this order, e.g. "menu, buy"'),
    wait: { type: 'integer', minimum: 1, maximum: 5000, default: 900, description: 'Milliseconds to wait after each press, submit and key, for animations' }
  }),
  async run(site, { sizes, steps: given, press, wait, ...page }) {
    const screens = listOf(sizes).map(readSize);
    if (!screens.length || screens.length > MOST_SIZES || screens.includes(null)) throw new ToolError(`"sizes" has to be 1 to ${MOST_SIZES} sizes such as "1920x1080, 800x360". A side has 200 to 4096 pixels`);
    if (given && press) throw new ToolError('Give either "steps" or "press"');
    let steps;
    try {
      steps = readSteps(given ?? listOf(press).map((name) => `press ${name}`).join(';'));
    } catch (error) {
      throw new ToolError(`"steps": ${error.message}`);
    }
    const time = timeOf(steps, wait, RELOAD) * screens.length;
    if (time > MOST_WAITING) throw new ToolError(`The steps wait ${time} ms in all sizes together. Up to ${MOST_WAITING} are possible. Use one size, or a shorter "wait"`);
    const count = countPictures(screens, steps);
    if (count > MOST_PICTURES) throw new ToolError(`That would be ${count} pictures. Up to ${MOST_PICTURES} are possible. Use one size, or fewer "picture" steps`);

    // JSON that CatWeb would refuse is drawn as well: the picture often shows what is wrong
    const { kind, doc, errors, warnings, page: id, links } = await openContent(site, 'render_page', page);
    if (kind.startsWith('script')) throw new ToolError('This is only a script, so there is nothing to see. Check it with validate_page_or_script, or send the whole page');
    if (!doc) throw new ToolError(`Nothing was drawn. Fix this and call render_page again${withId(id)}:\n${errors.slice(0, MOST_PROBLEMS).join('\n')}`);
    const { pictures, parts } = await draw(findBrowser, doc, { sizes: screens, steps, wait });
    const messages = [...new Set(pictures.flatMap((picture) => picture.messages))];
    const logs = messages.filter((message) => message.startsWith('log: '));
    const problems = messages.filter((message) => !message.startsWith('log: '));
    const stopped = pictures.find((picture) => picture.stopped)?.stopped;
    const facts = {
      ...(id && { page: id }),
      ...(!errors.length && links),
      pictures: pictures.map(({ width, height, after, stopped: isStopped }) => `${width}x${height}${after ? ` after "${after}"` : ''}${isStopped ? ', where the steps stopped' : ''}`),
      ...(stopped && { stopped_at: stopped }),
      stats: statsOf(doc),
      ...(errors.length && { errors: errors.slice(0, MOST_PROBLEMS) }),
      ...(warnings.length && { warnings: warnings.slice(0, MOST_PROBLEMS) }),
      ...(messages.length && { script_messages: [...problems.slice(0, MOST_PROBLEMS), ...logs.slice(-MOST_LOGS)] }),
      next: 'Compare it with get_doc "Design", section "check-before-you-hand-it-over", and correct what is off',
      note: 'Fonts of Roblox are drawn with similar ones, so lines can break at another word in the game'
    };
    return [JSON.stringify(facts, null, 2), ...parts];
  }
});

const listOf = (names = '') => names.split(',').map((name) => name.trim()).filter(Boolean);

const COLUMNS = 8;
const ON_SHEET = 40;

const viewIcons = (findBrowser) => ({
  name: 'render_icons',
  title: 'Look at icons',
  description: 'See icons before you choose: answers with one picture of numbered icons and the IDs for each number. Give words or a category to leaf through the library like a catalog, or ids to see certain icons large. To only get IDs, search_icons_and_sounds is faster.',
  inputSchema: input({
    query: text('What the icons show, e.g. "shopping cart"'),
    category: text('A category to leaf through, e.g. "navigation". search_icons_and_sounds without arguments lists them'),
    ids: text('Instead of words: up to 8 values of image_id from search_icons_and_sounds, e.g. "77505819126275, 110813859893297"'),
    page: { type: 'integer', minimum: 1, maximum: 200, default: 1, description: `Which page of the catalog, with ${ON_SHEET} icons each` }
  }),
  async run(site, { query, category, ids, page }) {
    if (ids ? query || category : !query && !category) throw new ToolError('render_icons needs "query", "category" or both, or only "ids"');
    const { assets, found } = ids ? await iconsById(site, listOf(ids)) : await findAssets(site, { query, category, kind: 'icons', page, limit: ON_SHEET });
    if (!assets.length) return { found, page, note: 'Nothing is here. Try another word, or the first page' };
    const { code, size } = sheet(assets, Boolean(ids));
    const { doc, errors } = compilePage(code);
    if (!doc) throw new Error(errors[0].message);
    const { parts } = await draw(findBrowser, doc, { sizes: [size] });
    const facts = {
      found,
      ...(!ids && { page, pages: Math.ceil(found / ON_SHEET) }),
      icons: assets.map((asset, i) => {
        const { name, page_code: pageCode, preferred, recolor } = iconFacts(asset);
        return `${i + 1}. ${name}: ${pageCode}${preferred ? ', preferred' : ''}${recolor ? '' : ', keep its colors'}`;
      })
    };
    return [JSON.stringify(facts, null, 2), ...parts];
  }
});

async function iconsById(site, ids) {
  if (ids.length > COLUMNS) throw new ToolError(`"ids" can have up to ${COLUMNS} icons`);
  const { data } = await site.assets('icons');
  const assets = ids.map((id) => data.find((icon) => icon.id === id));
  const missing = ids.filter((_, i) => !assets[i]);
  if (missing.length) throw new ToolError(`Not in the icon library: ${missing.join(', ')}. Use values of image_id from search_icons_and_sounds`);
  return { assets, found: assets.length };
}

/** The icons as a page of CatWeb, so they look as they will on a page. */
function sheet(assets, large) {
  const [tile, icon, columns] = large ? [240, 150, 4] : [140, 64, COLUMNS];
  const line = large ? 24 : 18;
  const code = ['site("Icons", background=#18181b)'];
  assets.forEach((asset, i) => {
    const [x, y] = [(i % columns) * tile + 4, Math.floor(i / columns) * tile + 4];
    const texture = asset.image.replace('rbxassetid://', '');
    // Icons with colors of their own can be white or black, so they lie on gray
    code.push(`Frame(size=(${tile - 8}, ${tile - 8}), position=(${x}, ${y}), fill=${asset.tint ? '#27272a' : '#71717a'}):`,
      `  Image(${texture}, size=(${icon}, ${icon}), position=(50%, ${line + 8}), anchor=(0.5, 0))`,
      `  Text("${i + 1}", size=(40, ${line}), position=(6, 4), color=#ffffff, font_size=${line - 4})`,
      `  Text(${JSON.stringify(asset.name)}, size=(100%, ${line * 2}), position=(0, 100%), anchor=(0, 1), color=#ffffff, font_size=${large ? 16 : 11}, align=center)`);
  });
  return { code: code.join('\n'), size: [Math.max(200, Math.min(assets.length, columns) * tile), Math.max(200, Math.ceil(assets.length / columns) * tile)] };
}
