/** What the MCP server can do. Every tool only reads files of the website or works with the text it gets, which is kept for a day. */
import { compilePage, problemText } from '../web-runner/src/language/page_compiler.js';
import { MAIN_FILES, isCodeFile, plainName, takeMain } from '../web-runner/src/language/page_files.js';
import { printPage, splitPage } from '../web-runner/src/language/page_printer.js';
import { DECODER, decoded, decodeText, encodeText } from '../web-runner/src/language/text_code.js';
import { rootsOf } from '../web-runner/src/model/document.js';
import { withWords } from '../web-runner/src/scripting/block_words.js';
import { validateCatWeb } from '../web-runner/src/validator.js';
import { Pages } from './pages.js';
import { prepare, prepareAssets, search } from './search.js';
import { prepareUpdates, searchUpdates } from './update_search.js';

export const DEFAULT_SITE = 'https://mailo037.github.io/catweb-docs/';
/** The layout of mcp/index.json and mcp/updates.json this version can read. */
export const INDEX_FORMAT = 1;

const INDEX_AGE = 60 * 60 * 1000;
const TIMEOUT = 20_000;
/** AI apps cut long answers off, so anything longer is offered in parts. */
const MAX_LENGTH = 60_000;
/** Page code longer than this is easier to work on in several files. */
const LONG_CODE = 20_000;
/** A mistake the AI can fix, such as a wrong name. It gets the message as the answer. */
export class ToolError extends Error {}

/** Loads the files of the website and keeps what it searches for an hour. */
export class Site {
  /** @param {Pages} [pages] - Where the pages are kept that AI apps work on */
  constructor(url = DEFAULT_SITE, pages = new Pages()) {
    this.url = url.endsWith('/') ? url : `${url}/`;
    this.kept = new Map();
    this.pages = pages;
  }

  async text(path) {
    const url = new URL(path, this.url).href;
    let response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
    } catch (error) {
      throw new ToolError(`Could not reach ${url}: ${error.cause?.message ?? error.message}`);
    }
    if (!response.ok) throw new ToolError(`${url} answered with ${response.status}`);
    return response.text();
  }

  /** The docs and templates. */
  index() {
    return this.keep('mcp/index.json', prepare);
  }

  /** The posts of the CatWeb Discord. */
  updates() {
    return this.keep('mcp/updates.json', prepareUpdates);
  }

  /** @param {'icons'|'sounds'} kind */
  assets(kind) {
    return this.keep(`asset-library/${kind}.json`, prepareAssets);
  }

  /** Requests that come in while a file loads share one download. */
  async keep(path, toEntries) {
    if (!this.kept.has(path)) this.kept.set(path, { loaded: null, loading: null, nextLoad: 0 });
    const file = this.kept.get(path);
    if (file.loaded && Date.now() < file.nextLoad) return file.loaded;
    file.loading ??= this.load(path, toEntries, file).finally(() => { file.loading = null; });
    return file.loading;
  }

  async load(path, toEntries, file) {
    try {
      const data = JSON.parse(await this.text(path));
      if (!Array.isArray(data) && data.format !== INDEX_FORMAT) {
        throw new ToolError(`This catweb-mcp is too old for the website. Update it as described on ${this.url}docs/mcp.html`);
      }
      file.loaded = { data, entries: toEntries(data), at: Date.now() };
      file.nextLoad = Date.now() + INDEX_AGE;
    } catch (error) {
      if (!file.loaded) throw error;
      file.nextLoad = Date.now() + INDEX_AGE / 2; // offline: go on with what we have, try again later
    }
    return file.loaded;
  }
}

export const text = (description) => ({ type: 'string', description });
const number = (description, fallback) => ({ type: 'integer', minimum: 1, maximum: 100, default: fallback, description });
export const input = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

/** How to go on with a page without sending it again. */
const AGAIN = {
  page: text('Instead of sending the page again: the "page" ID from the answer of any tool or of an uploaded file, e.g. of validate_page_or_script for render_page. It works for a day'),
  edits: {
    type: 'array',
    items: { type: 'object', properties: { old: { type: 'string', description: 'Text that is in the page exactly once' }, new: { type: 'string', description: 'What stands there instead. Empty deletes it' } }, required: ['old', 'new'] },
    description: 'Only with "page": changes to make first, one after the other, as [{"old": "font_size=16", "new": "font_size=18"}]. They find the right file on their own. The answer has the ID of the changed page'
  }
};
/** What every tool takes that reads a page. */
export const PAGE = {
  content: text('Page code or CatWeb JSON. Which one it is gets recognized'),
  ...AGAIN,
  template: text('Instead of content: the slug of a template from search_templates'),
  files: { type: 'object', additionalProperties: { type: 'string' }, description: 'Only for page code in several files, as {"index.catweb": "…", "scripts/shop.catweb": "…"}. index.catweb is the page and has include "scripts" in it, which takes the whole folder. With "page" send only the files that are new or that you wrote again: the others stay, and an empty text deletes one' }
};
const MOST_PROBLEMS = 40;
/** Longer addresses are cut off by some apps. */
const MOST_ADDRESS = 8000;

/** In the order of the work: find out, take something ready, make a page. */
export const TOOLS = [
  {
    name: 'search_docs',
    title: 'Search the docs',
    description: 'Find the part of the CatWeb docs that answers a question: elements, properties, script blocks, limits, design. Each result names a doc and a section for get_doc.',
    inputSchema: input({
      query: text('What to look for, e.g. "tween position" or "how do I save data"'),
      limit: number('Most results to return', 10)
    }, ['query']),
    async run(site, { query, limit }) {
      const { data, entries } = await site.index();
      const results = search(entries, query, { kind: 'docs', limit }).map(({ entry, snippet }) => ({ doc: entry.doc.id, section: entry.section.id, title: [...entry.section.path, entry.section.title].join(' > '), snippet, url: `${data.site}${entry.doc.url}#${entry.section.id}` }));
      return { shown: results.length, results };
    }
  },
  {
    name: 'get_doc',
    title: 'Read a doc',
    description: 'Read one CatWeb document as Markdown, or one section of it. Without a name it lists all documents. A document that is too long answers with its table of contents.',
    inputSchema: input({
      name: text('e.g. "PageCode" (how to write pages), "Code" (their scripts), "ScriptCommands" (every command and property of a script), "CatWebApp" (the editor, import, Discover, settings and shortcuts of CatWeb), "Design" (how to make a page look good), "DesignKit" (ready blocks for it), "UIGPT" (UI elements), "JSONScript" (script blocks), "CatDocs" (reference and limits) or "Assets" (icons, sounds)'),
      section: text('Section from search_docs or the table of contents, e.g. "uicorner", or its number, e.g. "7.4"')
    }),
    async run(site, { name, section }) {
      const { data } = await site.index();
      if (!name) {
        if (section) throw new ToolError('get_doc needs "name" when "section" is given');
        return { catweb_version: data.catwebVersion, docs: data.docs.map((doc) => ({ name: doc.id, title: doc.title, sections: doc.sections.length })) };
      }
      const wanted = name.toLowerCase().replace(/\.md$/, '');
      const doc = data.docs.find((item) => item.id.toLowerCase() === wanted);
      if (!doc) throw new ToolError(`There is no document "${name}". Available: ${data.docs.map((item) => item.id).join(', ')}`);
      const parts = section ? sectionOf(doc, section) : doc.sections;
      const whole = parts.map((part) => part.text).join('');
      if (whole.length <= MAX_LENGTH) return whole;
      return `${doc.title} is too long for one answer. Ask for one of its sections:\n\n${parts.map((part) => `${'  '.repeat(Math.max(0, part.level - 1))}- ${part.title} (section: ${part.id})`).join('\n')}`;
    }
  },
  {
    name: 'search_changelog',
    title: 'Search changelogs and news',
    description: 'Find out when something in CatWeb was added, changed, fixed or announced, and what is new. Searches every post of the changelogs, news and sneak peeks from the CatWeb Discord. Without any argument it returns the newest posts.',
    inputSchema: input({
      query: text('What to look for, by the name CatWeb shows, e.g. "attributes" or "image button". Put days, months and years into from and to, not here. Leave it out to list the newest posts'),
      channel: { type: 'string', enum: ['all', 'changelogs', 'news', 'sneak-peeks'], default: 'all', description: 'changelogs: what each version changed. news: announcements. sneak-peeks: what was shown before its release' },
      version: text('Only posts about this version, e.g. "2.19.0.0", or "2.19" for all of its versions. Sneak peeks rarely name one: use from and to with the weeks before it came out'),
      from: text('First day, as 2026-10-11, 2026-10 or 2026'),
      to: text('Last day, written the same way. It is included'),
      sort: { type: 'string', enum: ['best', 'newest', 'oldest'], description: 'Chosen from the question when left out. oldest: for when something was added. The first post can also be a sneak peek or a later fix, so check what it says. newest: for the latest change to something. best: the best match first' },
      limit: number('Most posts to return', 10)
    }),
    async run(site, { query, channel, version, from, to, sort, limit }) {
      const [first, last] = [day('from', from), day('to', to)];
      if (first && last && first.slice(0, last.length) > last) throw new ToolError(`"from" (${first}) is after "to" (${last})`);
      const number = version?.trim().toLowerCase().replace(/^v(?:ersion)?[\s.-]*/, '');
      if (version && !/^\d+(\.[\dπ]+)*$/.test(number)) throw new ToolError(`"version" has to look like "2.19.0.0" or "2.19", not "${version}"`);

      const { data, entries } = await site.updates();
      const { posts: found, searched, note } = searchUpdates(entries, { query, channel: channel === 'all' ? undefined : channel, version: number, from: first, to: last, sort });
      const posts = [];
      let length = 0;
      for (const post of found.slice(0, limit)) {
        length += JSON.stringify(post).length;
        if (posts.length && length > MAX_LENGTH) break;
        posts.push(post);
      }
      const newest = data.posts.findLast((post) => post.version);
      return {
        found: found.length,
        ...(posts.length < found.length && { shown: posts.length }),
        searched,
        ...(note && { note }),
        newest_version: `${newest?.version} (${newest?.date})`,
        posts_until: data.until,
        posts
      };
    }
  },
  {
    name: 'search_icons_and_sounds',
    title: 'Search icons and sounds',
    description: 'Find icons and UI sounds that are already on Roblox, with the IDs a page needs. Use this whenever a page needs an icon or sound: never invent an ID. Give words, a category or both. With neither it lists the categories. See icons with render_icons.',
    inputSchema: input({
      query: text('What it shows or is for, in one or two words, e.g. "shopping cart", "settings" or "click"'),
      kind: { type: 'string', enum: ['icons', 'sounds'], default: 'icons', description: 'What to look for' },
      category: text('Only this category, e.g. "navigation" for icons or "success" for sounds'),
      page: number('Which page of the results, 1 is the first', 1),
      limit: number('Results on a page', 10)
    }),
    async run(site, { query, kind, category, page, limit }) {
      const { assets, found, categories } = await findAssets(site, { query, kind, category, page, limit });
      if (categories) return { kind, categories };
      return {
        found,
        page,
        [kind]: assets.map(kind === 'icons' ? iconFacts : soundFacts),
        note: !assets.length ? 'Nothing is here. Try another word, or the first page'
          : kind === 'icons' ? 'Copy both numbers. Preferred icons match each other. Only recolor icons where recolor is true'
            : 'Nobody can hear these through this server. They were labelled from their titles, so ask the user to listen at listen_url before publishing'
      };
    }
  },
  {
    name: 'search_templates',
    title: 'Search templates',
    description: 'Find finished pages, games, components and scripts from the community. Combine words and filters, or give neither to see which tags and authors there are. Get one with get_template.',
    inputSchema: input({
      query: text('What to look for, e.g. "login page"'),
      tag: text('A tag it must have, e.g. "ui"'),
      author: text('Part of the name of its author'),
      category: { type: 'string', enum: ['site', 'page', 'component', 'snippet'], description: 'Kind of template' },
      type: { type: 'string', enum: ['json', 'upload-code'], description: 'What it comes as: JSON, or a code to enter in CatWeb' },
      limit: number('Most results to return', 10)
    }),
    async run(site, { query, tag, author, category, type, limit }) {
      const { data, entries } = await site.index();
      const all = query ? search(entries, query, { kind: 'templates', limit: Infinity }).map(({ entry }) => entry.template) : data.templates;
      const found = all.filter((template) => (!tag || template.tags.some((item) => item.toLowerCase() === tag.toLowerCase()))
        && (!author || (template.author ?? '').toLowerCase().includes(author.toLowerCase()))
        && (!category || template.category === category)
        && (!type || template.type.split(',').includes(type)));
      const isOverview = !query && !tag && !author && !category && !type;
      return {
        found: found.length,
        ...(isOverview && { tags: count(data.templates.flatMap((template) => template.tags)), authors: count(data.templates.map((template) => template.author)) }),
        templates: found.slice(0, limit).map((template) => summary(data, template))
      };
    }
  },
  {
    name: 'get_template',
    title: 'Get a template',
    description: 'Get one template: its author and credits, how large it is, its upload code, and its content as page code or CatWeb JSON. To only check or look at it, give its slug to validate_page_or_script or render_page instead.',
    inputSchema: input({
      slug: text('From search_templates, e.g. "gif-runner"'),
      format: { type: 'string', enum: ['code', 'json'], default: 'code', description: 'code: page code, which is shorter and easier to change. json: what CatWeb imports' },
      full: { type: 'boolean', default: false, description: 'Return the content even when it is very long' }
    }, ['slug']),
    async run(site, { slug, format, full }) {
      const { data } = await site.index();
      const template = templateOf(data, slug);
      const facts = { ...summary(data, template), source: template.source, credits: template.credits };
      if (!template.content) return { ...facts, note: 'This template has no JSON. Enter the upload code in CatWeb to import it.' };
      const json = await site.text(template.content);
      const content = format === 'code' ? toCode(json) : json;
      Object.assign(facts, { stats: statsOf(JSON.parse(json)), json_url: `${data.site}${template.content}` });
      if (content.length > MAX_LENGTH && !full) return { ...facts, note: `The ${format === 'code' ? 'code' : 'JSON'} has ${content.length} characters. Download the JSON from json_url, or call this again with full: true.` };
      return [JSON.stringify(facts, null, 2), content];
    }
  },
  {
    name: 'validate_page_or_script',
    title: 'Validate a page or a script',
    description: 'Check anything made for CatWeb and get every mistake with its place. It recognizes what it gets: a whole page, a component, or only a script, each as code or as JSON. To check a page again after a correction, send its "page" ID and "edits". A script needs no page around it: the elements it uses are listed instead of counted as mistakes. The page is not sent back.',
    inputSchema: input({ ...PAGE, content: text('A page, a component, a script, or single script blocks, as code or as CatWeb JSON. Send only the part you want to check') }),
    async run(site, args) {
      const { kind, doc, errors, warnings, needs, page, links } = await openContent(site, 'validate_page_or_script', args);
      return {
        valid: !errors.length,
        checked_as: kind,
        ...(page && { page }),
        ...(!errors.length && links),
        ...(doc && { stats: statsOf(doc) }),
        error_count: errors.length,
        errors: errors.slice(0, MOST_PROBLEMS),
        warning_count: warnings.length,
        warnings: warnings.slice(0, MOST_PROBLEMS),
        ...(needs.length && { elements_needed: needs, note: 'The page has to have these elements. Whether it does was not checked, because only the script was sent' })
      };
    }
  },
  {
    name: 'code_to_json',
    title: 'Build a page',
    description: 'Turn page code into the CatWeb JSON that the user imports. Use this instead of writing JSON: it makes the IDs, the order and the quotes, compiles the scripts, and names the line of every mistake. To correct or change a page, send its "page" ID and "edits" instead of all the code. Put a page with long scripts into several "files", one for each script. Before your first page read get_doc "PageCode" (the language) and get_doc "Design" (how it looks good), and take ready blocks from get_doc "DesignKit".',
    inputSchema: input({
      code: text('The page as page code, e.g. site("Shop", background=#0f0f11) and below it Text title("Hello", size=(100%, 32)). Leave it out when "files" has an index.catweb'),
      ...AGAIN,
      files: PAGE.files,
      with_json: { type: 'boolean', default: true, description: 'false leaves the JSON out of the answer, which makes it short. For everything before the last version' },
      keep_names: { type: 'boolean', default: false, description: 'Keep the names of variables. Without it they become numbers, because Roblox censors names like chat messages' },
      small: { type: 'boolean', default: false, description: 'true: blocks without their words, about 14 % less JSON. The game adds the words itself when the page is loaded again' },
      values: { type: 'boolean', description: 'Write beside every field of a block what belongs into it, as "to (Hello)", so that the user can type it in again when Roblox censored it in the import. They have to do that before they load the page again, because then the notes are gone. Default: true, and false with small. With small: true only texts that can be censored have a note' }
    }),
    async run(site, { keep_names: keepNames, with_json: withJson, small = false, values = !small, ...args }) {
      const { given: code, files, page, links } = await readPage(site, 'code_to_json', args, 'code');
      if (isJson(code)) throw new ToolError('This is JSON already. To check it use validate_page_or_script, and to change it json_to_code');
      const { doc, errors, warnings } = compilePage(code, { files, numbers: !keepNames });
      const list = (problems) => problems.slice(0, MOST_PROBLEMS).map((problem) => problemText(problem));
      if (!doc) throw new ToolError(`Nothing was built. Fix this and call code_to_json again${withId(page)}:\n${list(errors).join('\n')}${errors.length > MOST_PROBLEMS ? `\nand ${errors.length - MOST_PROBLEMS} more` : ''}`);
      const json = JSON.stringify(withWords(doc, { small, values }));
      // The link gives the same JSON
      if (links.json_url && keepNames) links.json_url += '&names=keep';
      if (links.json_url && small) links.json_url += '&small=true';
      if (links.json_url && values === small) links.json_url += `&values=${values}`;
      const long = Object.keys(files).length ? null : `${site.url}#code=${encodeURIComponent(code)}`;
      const facts = {
        ...(page && { page }),
        stats: statsOf(doc),
        ...(warnings.length && { warnings: list(warnings) }),
        ...(long?.length <= MOST_ADDRESS && !links.preview_url && { preview_url: long }),
        ...links,
        ...(withJson && json.length > MAX_LENGTH && { note: `The JSON has ${json.length} characters, so your app may cut it off. ${links.json_url ? 'The user can copy all of it from json_url. ' : ''}Where you can run commands, write the code to a file instead and build it: npx -y --allow-remote=root -p ${site.url}mcp/catweb-mcp.tgz catweb build page.catweb` })
      };
      return withJson ? [JSON.stringify(facts, null, 2), json] : facts;
    }
  },
  {
    name: 'json_to_code',
    title: 'Turn JSON into page code',
    description: 'The way back from code_to_json: turns CatWeb JSON into page code, which is about a third as long and shows scripts as text. Use it to understand or change a page the user already has: change the code with the "page" ID of the answer and "edits" in code_to_json. Of a long page you get the elements, and every long script as a file of its own that read_page shows.',
    inputSchema: input({
      json: text('The CatWeb JSON: a whole page or a list of elements'),
      page: text('Instead of json: the "page" ID of JSON that was sent before, e.g. as a file'),
      split: { type: 'boolean', description: 'true: every script with more than 10 lines gets a file of its own. false: all in one. Without it, long pages are split' }
    }),
    async run(site, { json, page: old, split }) {
      if ((json === undefined) === (old === undefined)) throw new ToolError('json_to_code needs either "json" or "page"');
      const given = json ?? (await keptPage(site, old)).text;
      if (old && !isJson(given)) throw new ToolError(`"${old}" is page code already. Read it with read_page`);
      const doc = parseJson(given);
      let [code, files] = [printPage(doc), {}];
      if (split ?? code.length > LONG_CODE) ({ text: code, files } = splitPage(doc));
      const kept = await site.pages.keep(code, files);
      const isSplit = Object.keys(files).length > 0;
      // Without an ID nobody could ask for the rest
      if (!kept.id) return isSplit ? printPage(doc) : code;
      if (!isSplit) return [code, JSON.stringify({ page: kept.id })];
      const { text: first, ...facts } = partOf(code, MAIN_FILES[0]);
      return [first, JSON.stringify({ page: kept.id, ...facts, files: lineCounts(files), ...site.pages.links(kept), note: 'The scripts are in files of their own. Read the ones you need with read_page, change them with "edits" or "files" in code_to_json' }, null, 2)];
    }
  },
  {
    name: 'read_page',
    title: 'Read a page that is kept',
    description: 'Read the code behind a "page" ID, one file at a time: the main file and a list of the others, or the one you name. Use it before you change a page whose code you don\'t have in front of you.',
    inputSchema: input({
      page: text('The "page" ID from the answer of any tool'),
      file: text('One of its files, e.g. "scripts/shop.catweb". Without it you get the main file'),
      from_line: { type: 'integer', minimum: 1, maximum: 1_000_000, default: 1, description: 'For a long file: the line to go on with, from "next_from_line"' }
    }, ['page']),
    async run(site, { page, file, from_line: fromLine }) {
      const kept = await keptPage(site, page);
      if (isJson(kept.text)) throw new ToolError(`"${page}" is JSON. Call json_to_code with page: "${page}" to get it as code`);
      const main = kept.main ?? MAIN_FILES[0];
      const name = file === undefined ? main : plainName(file);
      const code = name === main ? kept.text : Object.hasOwn(kept.files, name) ? kept.files[name] : null;
      if (code === null) throw new ToolError(`This page has no file "${file}". It has: ${[main, ...Object.keys(kept.files)].join(', ')}`);
      const { text: part, ...facts } = partOf(code, name, fromLine);
      return [JSON.stringify({ page, ...facts, ...(name === main && { files: lineCounts(kept.files) }) }, null, 2), part];
    }
  },
  {
    name: 'encode_text',
    title: 'Write text as numbers',
    description: `Turn text into the number code of the "${DECODER.title}" by ${DECODER.author}, whose function ${DECODER.name} shows it as text again in the game. Only for words the owner of the site wrote, when Roblox wrongly censors harmless ones to ####, or for long lists of words. Never for what users type, for broadcasts, or for words the filter is right to block. Write all other text normally. Never work such a code out yourself.`,
    inputSchema: input({
      text: text('The text, with real line breaks. A list goes into one text with a sign between its entries, e.g. "apple,banana,cherry". Letters, digits, accents and common signs work, but no emoji, no tab and no %')
    }, ['text']),
    run(site, { text: given }) {
      return [
        `Make sure first that the user has imported the decoder into this page, or the text never appears: in the editor of CatWeb open the page, press Import (the arrow down into a tray at the top right of the Elements panel) and enter the upload code ${DECODER.upload_code}. Every page that uses codes needs it once. Tell the user that it is a script of ${DECODER.author} that does more than decoding (get_doc "Assets", section "4.4").`,
        tryCode(() => encodeText(given)),
        DECODER_USE
      ];
    }
  },
  {
    name: 'decode_text',
    title: 'Read text written as numbers',
    description: `Turn a number code of encode_text, or of the function e of the "${DECODER.title}", back into text, to read or check what a page shows. The codes of the decoder script in get_doc "Assets", section "4.2", are others from "(" on and come out wrong.`,
    inputSchema: input({ code: text('The code, e.g. "0330690910"') }, ['code']),
    run: (site, { code }) => tryCode(() => {
      const meant = decodeText(code);
      const shown = decoded(code.trim());
      return shown === meant ? meant : [
        `The page does not show the text that was meant, because the function ${DECODER.name} replaces one number after the other, and shows % twice. Take a new code from encode_text, and write a % beside it as plain text. Below is first the text that was meant, then what the page shows:`,
        meant,
        shown
      ];
    })
  }
];

/** What encode_text says behind the code. */
const DECODER_USE = `In page code you don't need this tool, code_to_json makes the codes itself:
  page.label.text = encoded("Slow and heavy")
  names = encoded(["apple", "banana", "cherry"])
The code from above goes into the function ${DECODER.name}:
  page.label.text = ${DECODER.name}("…")
  names = split(${DECODER.name}("…"), ",")
Building the page warns once that it needs the decoder. That is right as long as the decoder is a script of its own in CatWeb: don't define ${DECODER.name} yourself, and name nothing else ${DECODER.name}. The Web Runner and render_page decode the text by themselves.
The text has to be looked at in the game. If it is empty or garbled there, or the event stops, move the event that calls ${DECODER.name} into the script of the decoder.`;

/** What is wrong with a text or code is for the AI to correct. */
function tryCode(run) {
  try {
    return run();
  } catch (error) {
    throw new ToolError(error.message);
  }
}

const linesOf = (code) => code.replace(/\n$/, '').split('\n');
const lineCounts = (files) => Object.fromEntries(Object.entries(files).map(([name, code]) => [name, `${linesOf(code).length} lines`]));

/** As many lines as fit into an answer. */
function partOf(code, file, from = 1) {
  const lines = linesOf(code);
  if (from > lines.length) throw new ToolError(`${file} has only ${lines.length} lines`);
  let end = from - 1;
  for (let length = 0; end < lines.length && (length += lines[end].length + 1) <= MAX_LENGTH;) end++;
  end = Math.max(end, from);
  return { text: lines.slice(from - 1, end).join('\n'), file, lines: lines.length, ...(end < lines.length && { shown: `${from} to ${end}`, next_from_line: end + 1 }) };
}

async function keptPage(site, page) {
  const kept = await site.pages.open(page);
  if (!kept) throw new ToolError(`There is no page "${page}" any more. Pages are kept for up to a day, so it has to be sent again`);
  return kept;
}

/** Files by their plain names, the way `include` looks for them. */
function plainFiles(files) {
  return Object.fromEntries(Object.entries(files).map(([name, code]) => {
    const plain = plainName(name);
    if (!plain || /(^|\/)\.\.?(\/|$)|[:\0-\x1f]/.test(plain)) throw new ToolError(`"${name}" can't be the name of a file. Use names such as "scripts/shop.catweb"`);
    return [plain, code];
  }));
}

function parseJson(json) {
  let doc;
  try {
    doc = JSON.parse(json);
  } catch (error) {
    throw new ToolError(`This is no JSON: ${error.message}`);
  }
  if (!rootsOf(doc).length) throw new ToolError('There are no CatWeb elements in this JSON');
  return doc;
}

const toCode = (json) => printPage(parseJson(json));

const isJson = (given) => /^\uFEFF?\s*[[{]/.test(given);
/** For the message about a mistake: nobody has to send everything again. */
export const withId = (page) => (page ? ` with page: "${page}" and edits` : '');

/**
 * Reads the page a tool was given: new, or kept from before and with edits.
 * @param {string} [key] - What the tool calls a new one
 * @returns {Promise<{ given: string, files: Record<string, string>, page: string|null, links: object }>} page: the ID to go on with. links: what the user can open
 */
async function readPage(site, tool, args, key = 'content') {
  const { page, edits } = args;
  const files = args.files && plainFiles(args.files);
  const whole = files && args[key] === undefined && page === undefined ? takeMain(files) : null;
  if (files && !whole && args[key] === undefined && page === undefined) throw new ToolError(`"files" has no index.catweb, the file the page begins with. It has: ${Object.keys(files).filter(isCodeFile).join(', ') || 'no .catweb files'}`);
  if (whole) {
    if (edits) throw new ToolError('"edits" only works with "page"');
    const kept = await site.pages.keep(whole.text, whole.files, whole.main);
    return { given: whole.text, files: whole.files, page: kept.id, links: site.pages.links(kept) };
  }
  if ((args[key] === undefined) === (page === undefined)) throw new ToolError(`${tool} needs either "${key}"${key === 'content' ? ', "template"' : ''} or "page"`);
  if (page === undefined) {
    if (edits) throw new ToolError('"edits" only works with "page"');
    if (files && isJson(args[key])) throw new ToolError('"files" only works with page code');
    const kept = await site.pages.keep(args[key], files);
    return { given: args[key], files: files ?? {}, page: kept.id, links: site.pages.links(kept) };
  }
  const kept = await site.pages.open(page);
  if (!kept) throw new ToolError(`There is no page "${page}" any more. Pages are kept for up to a day. Send all of it again as "${key}"`);
  if (files && isJson(kept.text)) throw new ToolError(`"files" only works with page code. Call json_to_code with page: "${page}" first`);
  const main = kept.main ?? MAIN_FILES[0];
  const texts = new Map([['', kept.text], ...Object.entries(kept.files)]);
  for (const [name, code] of Object.entries(files ?? {})) {
    if (code) texts.set(name === main ? '' : name, code);
    else if (name === main) throw new ToolError(`${main} is the page itself and can't be deleted`);
    else texts.delete(name);
  }
  (edits ?? []).forEach(({ old, new: text }, i) => {
    const number = edits.length > 1 ? `Edit ${i + 1}` : 'The edit';
    const places = [...texts].map(([name, whole]) => [name, old ? whole.split(old).length - 1 : 0]).filter(([, times]) => times);
    const times = places.reduce((sum, [, one]) => sum + one, 0);
    if (times !== 1) throw new ToolError(`${number} was not made, and none of the others: ${times ? `its "old" is in the page ${times} times${texts.size > 1 ? ` (${places.map(([name]) => name || main).join(', ')})` : ''}. Add more of the text around it` : 'its "old" is not in the page. It has to be exactly the same, with spaces and line ends'}:\n${old.slice(0, 200)}`);
    const [[name]] = places;
    texts.set(name, texts.get(name).replace(old, () => text));
  });
  const given = texts.get('');
  texts.delete('');
  const all = Object.fromEntries(texts);
  const now = edits?.length || files ? await site.pages.keep(given, all, main) : { id: page, until: kept.until, files: all };
  return { given, files: all, page: now.id, links: site.pages.links(now) };
}

/**
 * Opens what a tool was given in the form of PAGE.
 * @returns {Promise<{ kind: string, doc: object|object[]|null, errors: string[], warnings: string[], needs: string[], page: string|null, links: object }>}
 *   doc is null when nothing could be built. needs: elements that a script without its page uses
 */
export async function openContent(site, tool, args) {
  const { template } = args;
  if (template !== undefined) {
    const more = ['content', 'page', 'edits', 'files'].find((name) => args[name] !== undefined);
    if (more) throw new ToolError(`${tool} needs either "template" or "${more}"`);
    const found = templateOf((await site.index()).data, template);
    if (!found.content) throw new ToolError(`"${template}" has no JSON, only the upload code ${found.uploadCode}`);
    return { ...openJson(await site.text(found.content)), page: null, links: {} };
  }
  const { given, files, page, links } = await readPage(site, tool, args);
  const opened = isJson(given) ? openJson(given) : openCode(given, files);
  return { ...opened, page, links: opened.kind.startsWith('script') ? {} : links };
}

/** Lines that can only stand inside of a script. */
const IN_SCRIPT = /^(when|def)\b/;

function openCode(code, files) {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const outer = lines.filter((line) => /^[^\s#]/.test(line));
  const isBare = outer.length > 0 && IN_SCRIPT.test(outer[0]);
  const isScript = isBare || (outer.length > 0 && /^script\b/.test(outer[0]) && outer.every((line) => /^(script\b|inside\s*:)/.test(line)));
  // A script without the line "script:" gets it, and the places are moved back afterwards
  const { doc, errors, warnings } = compilePage(isBare ? ['script:', ...lines.map((line) => line && `  ${line}`)].join('\n') : code, { files, numbers: true });
  const texts = (problems) => problems.map((problem) => problemText(isBare && problem.line > 1 ? { ...problem, line: problem.line - 1, column: Math.max(1, problem.column - 2) } : problem));
  const isMissing = (problem) => isScript && /^No element is called /.test(problem.message);
  const missingId = ({ message }) => (isScript && /^No element has the name or ID "([!-~]{2,3})"$/.exec(message)?.[1]) || null;
  return {
    kind: isScript ? 'script code' : 'page code',
    doc,
    errors: texts(errors.filter((problem) => !isMissing(problem))),
    warnings: texts(warnings.filter((problem) => !missingId(problem))),
    needs: [...new Set([...errors.filter(isMissing).map(({ message }) => /^No element is called (.+?)\.(?:\s|$)/.exec(message)?.[1] ?? message), ...warnings.map(missingId).filter(Boolean)])]
  };
}

function openJson(json) {
  const failed = (message) => ({ kind: 'JSON', doc: null, errors: [message], warnings: [], needs: [] });
  let given;
  try {
    given = JSON.parse(json);
  } catch (error) {
    return failed(`This is no JSON: ${error.message}`);
  }
  const list = Array.isArray(given) ? given : [given];
  const isBlock = (item) => item && typeof item === 'object' && !item.class && 'id' in item && Array.isArray(item.text);
  const isBlocks = list.length > 0 && list.every(isBlock);
  const isActions = isBlocks && !list.some((item) => Array.isArray(item.actions));
  // Blocks without their script get one around them, which is taken off the places again
  const events = isActions ? [{ id: '0', globalid: '~e', x: '5000', y: '5000', width: '350', text: ['When website loaded...'], actions: list }] : list;
  const doc = isBlocks ? [{ class: 'script', globalid: '~s', enabled: 'true', content: events }] : given?.class ? [given] : given; // the validator takes an object for a whole site
  const roots = rootsOf(doc);
  if (!roots.length) return failed('There are no CatWeb elements or script blocks in this JSON');
  const isScript = isBlocks || (roots !== given?.webcontent && roots.every((node) => node?.class === 'script'));
  const around = `$[0].content${isActions ? '[0].actions' : ''}${Array.isArray(given) ? '' : '[0]'}`;
  const place = (path = '$') => (isBlocks && path.startsWith(around) ? `$${path.slice(around.length)}` : path);
  const { errors, warnings = [] } = validateCatWeb(doc);
  const texts = (problems) => problems.map(({ code, message, path }) => `${code} ${place(path)}: ${message}`);
  const isMissing = ({ code }) => isScript && code === 'UNRESOLVED_OBJECT_REFERENCE';
  return {
    kind: isActions ? 'script actions as JSON' : isScript ? 'script as JSON' : given?.webcontent ? 'page as JSON' : 'component as JSON',
    doc,
    errors: texts(errors.filter((problem) => !isMissing(problem))),
    warnings: texts(warnings),
    needs: [...new Set(errors.filter(isMissing).map(({ message }) => /globalid "([^"]+)"/.exec(message)?.[1] ?? message))]
  };
}

/** How large a page is. */
export function statsOf(doc) {
  const { elementsCount, scriptsCount, eventsCount, actionsCount } = validateCatWeb(doc).stats;
  return { elements: elementsCount - scriptsCount, scripts: scriptsCount, events: eventsCount, actions: actionsCount };
}

function templateOf(data, slug) {
  const template = data.templates.find((item) => item.slug === slug.toLowerCase());
  if (!template) throw new ToolError(`There is no template "${slug}". Use search_templates to get its slug`);
  return template;
}

/**
 * Icons or sounds by words, category or both, the best first.
 * @returns {Promise<{ assets?: object[], found?: number, categories?: object }>} Only categories when nothing was asked for
 */
export async function findAssets(site, { query, kind, category, page, limit }) {
  const { data, entries } = await site.assets(kind);
  const categories = count(data.map((asset) => asset.category));
  if (!query && !category) return { categories };
  const wanted = category?.toLowerCase();
  if (wanted && !categories[wanted]) throw new ToolError(`There is no category "${category}" of ${kind}. Available: ${Object.keys(categories).join(', ')}`);
  const pool = entries.filter(({ asset }) => !wanted || asset.category === wanted);
  const all = query ? search(pool, query, { limit: Infinity }).map(({ entry }) => entry.asset)
    : pool.map(({ asset }) => asset).sort((a, b) => Boolean(b.preferred) - Boolean(a.preferred));
  return { found: all.length, assets: all.slice((page - 1) * limit, page * limit) };
}

function soundFacts({ id, name, category, seconds, tags }) {
  return { name, id, page_code: `play_sound(${id})`, seconds: seconds || 'under 1', category, tags, listen_url: `https://create.roblox.com/store/asset/${id}` };
}

export function iconFacts({ id, image, name, category, style, tint, preferred, tags }) {
  const texture = image.replace('rbxassetid://', '');
  return { name, image_id: id, image, page_code: `Image((${id}, ${texture}))`, preferred, recolor: tint, style, category, tags };
}

/** Checks a day, a month or a year. */
function day(name, value) {
  if (value === undefined) return undefined;
  const text = value.trim();
  const full = `${text}-01-01`.slice(0, 10);
  if (!/^\d{4}(-\d\d){0,2}$/.test(text) || new Date(`${full}T00:00Z`).toJSON()?.slice(0, 10) !== full) {
    throw new ToolError(`"${name}" has to be a day such as "2026-10-11", a month such as "2026-10" or a year, not "${value}"`);
  }
  return text;
}


function summary(data, template) {
  return {
    slug: template.slug,
    title: template.title,
    author: template.author,
    category: template.category,
    tags: template.tags,
    type: template.type,
    upload_code: template.uploadCode ?? undefined,
    catweb_version: template.catwebVersion,
    description: template.description,
    url: `${data.site}library/${template.slug}/`
  };
}

/** A section with everything below it. */
function sectionOf(doc, wanted) {
  // Also fine: "§3.3" as the docs write it, and "Styling > UIStroke" as search returns it
  const id = wanted.split(' > ').at(-1).toLowerCase().replace(/^[#§]\s*|`/g, '').trim();
  const title = (section) => section.title.toLowerCase().replace(/`/g, '');
  const tests = [(section) => section.id === id, (section) => title(section) === id, (section) => /^\d[\d.]*[a-z]?\.?$/.test(id) && title(section).split(' ')[0].replace(/[.:]$/, '') === id.replace(/\.$/, '')];
  let start = -1;
  for (const test of tests) if (start < 0) start = doc.sections.findIndex(test);
  if (start < 0) {
    const close = doc.sections.filter((section) => title(section).includes(id)).slice(0, 8);
    throw new ToolError(`${doc.id} has no section "${wanted}". ${close.length ? `Did you mean: ${close.map((section) => section.id).join(', ')}?` : 'Leave section out to read the document'}`);
  }
  const { level } = doc.sections[start];
  let end = start + 1;
  while (end < doc.sections.length && doc.sections[end].level > level) end += 1;
  return doc.sections.slice(start, end);
}

function count(names) {
  const counts = new Map();
  for (const name of names) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

const isEdits = (value) => Array.isArray(value) && value.every((one) => one && typeof one === 'object' && Object.keys(one).length === 2 && typeof one.old === 'string' && typeof one.new === 'string');
const isTexts = (value) => typeof value === 'object' && !Array.isArray(value) && Object.values(value).every((one) => typeof one === 'string');

/** Checks the arguments against the schema of the tool and fills in defaults. */
export function readArguments(tool, given = {}) {
  const { properties, required } = tool.inputSchema;
  const args = {};
  for (const [key, value] of Object.entries(given ?? {})) {
    const rule = properties[key];
    if (!rule) throw new ToolError(`${tool.name} has no argument "${key}". It takes: ${Object.keys(properties).join(', ') || 'nothing'}`);
    if (value === null || value === '') continue; // some apps send every field
    const right = rule.type === 'integer' ? Number.isInteger(value) && value >= rule.minimum && value <= rule.maximum : rule.type === 'object' ? isTexts(value) : rule.type === 'array' ? isEdits(value) : typeof value === rule.type;
    if (!right) throw new ToolError(`"${key}" has to be ${rule.type === 'integer' ? `a whole number from ${rule.minimum} to ${rule.maximum}` : rule.type === 'object' ? 'an object of texts' : rule.type === 'array' ? 'a list such as [{"old": "…", "new": "…"}]' : `a ${rule.type}`}`);
    if (rule.enum && !rule.enum.includes(value)) throw new ToolError(`"${key}" has to be one of: ${rule.enum.join(', ')}`);
    args[key] = value;
  }
  for (const [key, rule] of Object.entries(properties)) {
    if (key in args) continue;
    if (required.includes(key)) throw new ToolError(`${tool.name} needs "${key}"`);
    if ('default' in rule) args[key] = rule.default;
  }
  return args;
}
