/** What the MCP server can do. Every tool only reads files of the website. */
import { prepare, prepareUpdates, search, tellingWords, words } from './search.js';

export const DEFAULT_SITE = 'https://mailo037.github.io/catweb-docs/';
/** The layout of mcp/index.json and mcp/updates.json this version can read. */
export const INDEX_FORMAT = 1;

const INDEX_AGE = 60 * 60 * 1000;
const TIMEOUT = 20_000;
/** AI apps cut long answers off, so anything longer is offered in parts. */
const MAX_LENGTH = 60_000;
/** Words of questions about updates that don't say which one is meant. */
const UPDATE_FILLERS = 'add added adding come came coming out new first last latest release released since introduced introduce date day version update updates updated change changes changed changelog changelogs post posts happen happened exist exists available feature features get got'.split(' ');

/** Posts that fit this much worse than the best one are left out. */
const WEAK = 0.2;

/** A mistake the AI can fix, such as a wrong name. It gets the message as the answer. */
export class ToolError extends Error {}

/** Loads the files of the website and keeps what it searches for an hour. */
export class Site {
  constructor(url = DEFAULT_SITE) {
    this.url = url.endsWith('/') ? url : `${url}/`;
    this.kept = new Map();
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
      if (data.format !== INDEX_FORMAT) {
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

const text = (description) => ({ type: 'string', description });
const number = (description, fallback) => ({ type: 'integer', minimum: 1, maximum: 100, default: fallback, description });
const input = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const TOOLS = [
  {
    name: 'search',
    title: 'Search CatWeb',
    description: 'Search the CatWeb docs and the template library. Start here. Doc results name a section you can read with get_doc, template results a slug for get_template.',
    inputSchema: input({
      query: text('What to look for, e.g. "tween position" or "login page"'),
      kind: { type: 'string', enum: ['all', 'docs', 'templates'], default: 'all', description: 'Where to look' },
      limit: number('Most results to return', 10)
    }, ['query']),
    async run(site, { query, kind, limit }) {
      const { data, entries } = await site.index();
      return search(entries, query, { kind, limit }).map(({ entry, snippet }) => (entry.kind === 'doc'
        ? { kind: 'doc', doc: entry.doc.id, section: entry.section.id, title: [...entry.section.path, entry.section.title].join(' > '), snippet, url: `${data.site}${entry.doc.url}#${entry.section.id}` }
        : { kind: 'template', ...summary(data, entry.template) }));
    }
  },
  {
    name: 'get_doc',
    title: 'Read a doc',
    description: 'Read a CatWeb document as Markdown, or one section of it. Long documents return their table of contents first.',
    inputSchema: input({
      name: text('Document, e.g. "CatDocs" (reference), "JSONScript" (scripts), "UIGPT" (UI elements), "Assets" (icons, sounds, patterns) or "Agents" (short start)'),
      section: text('Section from search or the table of contents, e.g. "uicorner", or its number, e.g. "7.4". Leave it out for the whole document')
    }, ['name']),
    async run(site, { name, section }) {
      const { data } = await site.index();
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
    name: 'search_updates',
    title: 'Search changelogs and news',
    description: 'Find out when something in CatWeb was added, changed, fixed or announced, and what is new. Searches every post of the changelogs, news and sneak peeks from the CatWeb Discord. Without any argument it returns the newest posts.',
    inputSchema: input({
      query: text('What to look for, e.g. "attributes" or "scrolling frame". Leave it out to list posts by date'),
      channel: { type: 'string', enum: ['all', 'changelogs', 'news', 'sneak-peeks'], default: 'all', description: 'changelogs: what each version changed. news: announcements. sneak-peeks: what was shown before its release' },
      version: text('Only posts about this version, e.g. "2.19.0.0", or "2.19" for all of its versions'),
      from: text('First day, as 2026-10-11, 2026-10 or 2026'),
      to: text('Last day, written the same way. It is included'),
      sort: { type: 'string', enum: ['best', 'newest', 'oldest'], description: 'best: the best match first, the default with a query. oldest: when something came up for the first time' },
      limit: number('Most posts to return', 10)
    }),
    async run(site, { query = '', channel, version, from, to, sort, limit }) {
      const [first, last] = [day('from', from), day('to', to)];
      // A version in the query means the same. A day such as 24.12.2025 is none
      const named = version ? null : /\bv\d+(?:\.[\dπ]+)+|\b(?!\d+\.\d+\.20\d\d\b)\d+(?:\.\d+){2,}/i.exec(query)?.[0];
      const wanted = (version ?? named)?.trim().toLowerCase().replace(/^v(ersion)?[\s.-]*/, '').replace(/\.+$/, '');
      if (version && !/^\d+(\.[\dπ]+)*$/.test(wanted)) throw new ToolError(`"version" has to look like "2.19.0.0" or "2.19", not "${version}"`);
      // The changelogs say "Gradient" and "List Layout" for UIGradient and UIListLayout
      const asked = query.replace(named ?? '', ' ').replace(/\bui(?=[a-z]{4})/gi, '').replace(/([a-z])(?=(?:Layout|Constraint)\b)/g, '$1 ');
      // "What is new?" asks for no word in particular
      const all = words(query).length ? !tellingWords(asked, UPDATE_FILLERS).length : !query.trim();
      const order = sort ?? (all ? 'newest' : 'best');

      const { data, entries } = await site.updates();
      let found = entries.filter(({ post }) => (channel === 'all' || post.channel === channel)
        && (!first || post.date >= first) && (!last || post.date.slice(0, last.length) <= last)
        && (!wanted || versionsIn(post).some((item) => item === wanted || item.startsWith(`${wanted}.`))));
      if (!all) {
        const results = search(found, asked, { limit: Infinity, fillers: UPDATE_FILLERS });
        const most = Math.max(...results.map((result) => result.found));
        const best = results.filter((result) => (order === 'best' ? result.score >= results[0].score * WEAK : result.found === most)).map(({ entry }) => entry);
        // Sorted by time, a post with one of the words would come before those with all of them
        found = order === 'best' ? best : found.filter((entry) => best.includes(entry));
      }
      if (order === 'newest' || (all && order === 'best')) found.reverse();

      const posts = [];
      let length = 0;
      for (const { post } of found.slice(0, limit)) {
        length += JSON.stringify(post).length;
        if (posts.length && length > MAX_LENGTH) break;
        posts.push(post);
      }
      const newest = data.posts.findLast((post) => post.version);
      return {
        found: found.length,
        ...(posts.length < found.length && { shown: posts.length }),
        newest_version: `${newest?.version} (${newest?.date})`,
        posts_until: data.until,
        posts
      };
    }
  },
  {
    name: 'find_templates',
    title: 'Filter templates',
    description: 'List templates by their facts. Filters that are left out are ignored.',
    inputSchema: input({
      tag: text('A tag the template must have, e.g. "ui"'),
      author: text('Part of the name of its author'),
      category: { type: 'string', enum: ['site', 'page', 'component', 'snippet'], description: 'Kind of template' },
      type: { type: 'string', enum: ['json', 'upload-code'], description: 'What it comes as: JSON, or a code to enter in CatWeb' },
      source: text('Part of where it was posted first'),
      limit: number('Most results to return', 20)
    }),
    async run(site, { tag, author, category, type, source, limit }) {
      const { data } = await site.index();
      const holds = (value, part) => !part || (value ?? '').toLowerCase().includes(part.toLowerCase());
      const found = data.templates.filter((template) => (!tag || template.tags.some((item) => item.toLowerCase() === tag.toLowerCase()))
        && holds(template.author, author) && holds(template.source, source)
        && (!category || template.category === category)
        && (!type || template.type.split(',').includes(type)));
      return { found: found.length, templates: found.slice(0, limit).map((template) => summary(data, template)) };
    }
  },
  {
    name: 'get_template',
    title: 'Get a template',
    description: 'Get one template: who made it, its credits, its upload code and its CatWeb JSON.',
    inputSchema: input({
      slug: text('Folder name of the template, e.g. "gif-runner"'),
      full: { type: 'boolean', default: false, description: 'Return the JSON even when it is very long' }
    }, ['slug']),
    async run(site, { slug, full }) {
      const { data } = await site.index();
      const template = data.templates.find((item) => item.slug === slug.toLowerCase());
      if (!template) throw new ToolError(`There is no template "${slug}". Use search or find_templates to get its slug`);
      const facts = { ...summary(data, template), source: template.source, credits: template.credits };
      if (!template.content) return { ...facts, note: 'This template has no JSON. Enter the upload code in CatWeb to import it.' };
      const json = await site.text(template.content);
      const url = `${data.site}${template.content}`;
      if (json.length > MAX_LENGTH && !full) {
        return { ...facts, json_url: url, note: `The JSON has ${json.length} characters. Download it from json_url, or call this again with full: true.` };
      }
      return [JSON.stringify({ ...facts, json_url: url }, null, 2), json];
    }
  },
  {
    name: 'list_tags',
    title: 'List tags',
    description: 'All tags of the templates and how often each is used.',
    inputSchema: input({}),
    async run(site) {
      const { data } = await site.index();
      return count(data.templates.flatMap((template) => template.tags));
    }
  },
  {
    name: 'list_authors',
    title: 'List authors',
    description: 'All authors of the templates and how many each one made.',
    inputSchema: input({}),
    async run(site) {
      const { data } = await site.index();
      return count(data.templates.map((template) => template.author));
    }
  },
  {
    name: 'stats',
    title: 'About this library',
    description: 'Which documents there are, how many templates, and the CatWeb version the docs describe.',
    inputSchema: input({}),
    async run(site) {
      const { data, at } = await site.index();
      return {
        catweb_version: data.catwebVersion,
        docs: data.docs.map((doc) => ({ name: doc.id, title: doc.title, sections: doc.sections.length })),
        templates: data.templates.length,
        site: data.site,
        loaded: new Date(at).toISOString()
      };
    }
  }
];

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

/** The versions a post is about, without the "v". News often name them in the middle of a sentence. */
function versionsIn({ version, text }) {
  const named = [...text.matchAll(/\b(?:v|version )(\d+(?:\.(?:\d+|π))+)/gi)].map((match) => match[1]);
  return version ? [version.replace(/^v-?/, ''), ...named] : named;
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
  const tests = [(section) => section.id === id, (section) => title(section) === id, (section) => /^[\d.]+$/.test(id) && title(section).split(' ')[0].replace(/\.$/, '') === id.replace(/\.$/, '')];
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

/** Checks the arguments against the schema of the tool and fills in defaults. */
export function readArguments(tool, given = {}) {
  const { properties, required } = tool.inputSchema;
  const args = {};
  for (const [key, value] of Object.entries(given ?? {})) {
    const rule = properties[key];
    if (!rule) throw new ToolError(`${tool.name} has no argument "${key}". It takes: ${Object.keys(properties).join(', ') || 'nothing'}`);
    if (value === null || value === '') continue; // some apps send every field
    const right = rule.type === 'integer' ? Number.isInteger(value) && value >= rule.minimum && value <= rule.maximum : typeof value === rule.type;
    if (!right) throw new ToolError(`"${key}" has to be ${rule.type === 'integer' ? `a whole number from ${rule.minimum} to ${rule.maximum}` : `a ${rule.type}`}`);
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
