/**
 * Reads the template library (library/). One folder per template:
 * info.md (front matter + description), content.json, credits.md, preview.webp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIBRARY_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'library');
export const CATEGORIES = ['site', 'page', 'component', 'snippet'];

/**
 * Parses the front matter of an info.md. Supports what the library uses:
 * `key: "text"`, `key: text` and `key: [a, b]`.
 * @param {string} text
 * @returns {{ data: Record<string, string | string[]>, body: string }}
 */
export function parseInfo(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error('info.md has to start with a "---" block');
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const pair = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!pair) throw new Error(`info.md: cannot read the line "${line}"`);
    data[pair[1]] = parseValue(pair[2]);
  }
  return { data, body: match[2].trim() };
}

function parseValue(raw) {
  if (raw.startsWith('"')) {
    const quoted = /^"(?:[^"\\]|\\.)*"/.exec(raw);
    if (!quoted) throw new Error(`info.md: missing closing quote in ${raw}`);
    return JSON.parse(quoted[0]);
  }
  const value = raw.replace(/\s+#.*$/, '').trim();
  if (value.startsWith('[')) {
    if (!value.endsWith(']')) throw new Error(`info.md: missing "]" in ${raw}`);
    return value.slice(1, -1).split(',').map((item) => item.trim().replace(/^(["'])(.*)\1$/, '$2')).filter(Boolean);
  }
  return value;
}

/** Counts elements, events and actions, so a script can be told from a page at a glance. */
export function countContent(json) {
  const counts = { elements: 0, scripts: 0, events: 0, actions: 0 };
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object' || !node.class) return undefined;
    counts.elements += 1;
    if (node.class === 'script') {
      counts.scripts += 1;
      for (const event of Array.isArray(node.content) ? node.content : []) {
        counts.events += 1;
        counts.actions += Array.isArray(event?.actions) ? event.actions.length : 0;
      }
    }
    return walk(node.children ?? []);
  };
  walk(Array.isArray(json) ? json : json?.webcontent ?? []);
  return counts;
}

/** False for folders and links as well: a link could publish a file from outside of the library. */
export const isFile = (file) => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

/**
 * Reads one template and reports what is wrong with it.
 * @returns {{ template: object, problems: string[] }}
 */
export function readTemplate(dir) {
  const slug = path.basename(dir);
  const problems = [];
  const read = (name) => {
    const file = path.join(dir, name);
    return isFile(file) ? fs.readFileSync(file, 'utf8') : null;
  };

  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) problems.push('the folder name has to be kebab-case (a-z, 0-9, -)');
  for (const name of fs.readdirSync(dir)) {
    if (!['info.md', 'content.json', 'credits.md', 'preview.webp'].includes(name)) problems.push(`unknown file ${name}`);
    else if (!isFile(path.join(dir, name))) problems.push(`${name} has to be a normal file`);
  }

  let data = {};
  let body = '';
  const info = read('info.md');
  if (info === null) problems.push('info.md is missing');
  else {
    try {
      ({ data, body } = parseInfo(info));
    } catch (error) {
      problems.push(error.message);
    }
  }
  for (const [key, value] of Object.entries(data)) {
    if (key === 'tags' || !Array.isArray(value)) continue;
    problems.push(`info.md: "${key}" has to be one text, not a list`);
    data[key] = value.join(', ');
  }
  for (const key of ['title', 'author', 'category', 'catweb_version', 'type']) {
    if (!data[key]) problems.push(`info.md: "${key}" is missing`);
  }
  if (data.category && !CATEGORIES.includes(data.category)) {
    problems.push(`info.md: category "${data.category}" is not one of ${CATEGORIES.join(', ')}`);
  }
  if (!Array.isArray(data.tags)) problems.push('info.md: "tags" has to be a list like [ui, script]');

  const content = read('content.json');
  let counts = null;
  if (content !== null) {
    try {
      const json = JSON.parse(content);
      counts = countContent(json);
      if (!counts.elements) problems.push('content.json holds no CatWeb element');
    } catch (error) {
      problems.push(`content.json is not valid JSON: ${error.message}`);
    }
  }
  if (data.upload_code && !/^[A-Za-z0-9]{6}$/.test(data.upload_code)) problems.push('info.md: "upload_code" has to be 6 letters or digits');
  const type = [content !== null && 'json', data.upload_code && 'upload-code'].filter(Boolean).join(',');
  if (!type) problems.push('needs a content.json or an "upload_code" in info.md');
  else if (data.type && data.type !== type) problems.push(`info.md: type is "${data.type}", but the folder holds "${type}"`);

  return {
    problems,
    template: {
      slug,
      title: data.title ?? slug,
      author: data.author ?? '',
      category: data.category ?? '',
      tags: Array.isArray(data.tags) ? data.tags : [],
      type,
      uploadCode: data.upload_code ?? null,
      catwebVersion: data.catweb_version ?? '',
      site: data.site ?? null,
      source: data.source ?? null,
      description: body,
      credits: read('credits.md'),
      counts,
      hasJson: content !== null,
      hasPreview: isFile(path.join(dir, 'preview.webp')),
    },
  };
}

/** All templates, sorted by title. Folders starting with "_" are not templates. */
export function loadLibrary(dir = LIBRARY_DIR) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
    .map((entry) => readTemplate(path.join(dir, entry.name)))
    .sort((a, b) => a.template.title.localeCompare(b.template.title, 'en'));
}
