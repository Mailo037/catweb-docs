/**
 * Turns page code into the JSON of CatWeb.
 *
 * It takes care of everything the import is strict about: IDs, quotes around every value, the
 * order in lists, `image` beside `image_id`, and modifiers as elements of their own. In the end
 * the result goes through the validator, so what comes out without errors can be imported.
 */

import { MAX_ACTIONS } from '../allowed_values.js';
import { baseClass } from '../properties.js';
import { CLASSES, MODIFIERS, SITE_FIELDS, fieldOf } from '../model/element_schema.js';
import { DocumentIndex, hasPlace } from '../model/document.js';
import { nodeAtPath } from '../model/repair.js';
import { compileCode, functionName, missingElement, suggest } from '../scripting/code_compiler.js';
import { findAddress, splitAddresses } from '../scripting/addresses.js';
import { freePlace } from '../scripting/code_sync.js';
import { keepLocals } from '../scripting/local_scope.js';
import { numberVariables } from '../scripting/variables.js';
import { GLOBAL_ID_REGEX, validateCatWeb } from '../validator.js';
import { inFolder, plainName } from './page_files.js';
import { PageError, lineOf, parsePage } from './page_parser.js';
import { EXTRAS, LAYOUT_EXTRAS, SHORT_CLASSES, classFromCode, classToCode, keyFromCode, unknownClass } from './page_names.js';
import { Names, choice, color, evaluate, fillIn, isTrue, pictureId, plain, toJson, toText } from './page_values.js';

const ID_CHARS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Far more than CatWeb can show, so that a mistake in a loop ends */
const MOST_ELEMENTS = 20_000;
const MOST_STEPS = 200_000;
const MOST_CODE = 5_000_000;
const DEEPEST = 50;
/** More than this is slow in the game */
const MANY_ELEMENTS = 500;
const SITE_KEYS = { icon: 'favicon', favicon: 'favicon', title: 'title', background: 'background', fill: 'background', thumbnail: 'thumbnail_id', thumbnail_id: 'thumbnail_id', description: 'description' };
/** Without a fill they would have a white box behind them. */
const SEE_THROUGH = new Set(['TextLabel', 'ImageLabel', 'ImageButton']);
/** Where the text is when nothing says it. */
export const TEXT_SIDES = { TextButton: { align_x: 'Center', align_y: 'Center' }, TextBox: { align_y: 'Center' } };
const ALONG = { row: 'Horizontal', horizontal: 'Horizontal', column: 'Vertical', vertical: 'Vertical' };
/** Texts in scripts that can be an ID: page["k3"], object("k3"), x = "k3" */
const NAMED_ID = /(["'])([A-Za-z0-9]{2,3})\1/g;
const SIDES = { left: 'x', right: 'x', top: 'y', bottom: 'y' };

/**
 * @typedef {{ message: string, file: string, line: number, column: number, code?: string }} Problem
 *
 * @param {string} text
 * @param {object} [options]
 * @param {Record<string, string>|((name: string) => string|string[]|null)} [options.files] - What `include` finds. For a folder the function gives the names of its files
 * @param {boolean} [options.numbers] - Numbers instead of the names of variables, as the game needs them
 * @returns {{ doc: object|object[]|null, errors: Problem[], warnings: Problem[], stats: { elements: number, scripts: number, blocks: number } }}
 *   The document is null while there are errors. Without site(…) it is a list of elements
 */
export function compilePage(text, options = {}) {
  return new PageCompiler(text, options).result();
}

/** "shop.catweb:12:5: There is no element “Buton”." */
export const problemText = ({ file, line, column, message }, main = 'line') => `${file || main}${file || main !== 'line' ? ':' : ' '}${line}:${column}: ${message}`;

const STRONG = new RegExp(`^(?:site\\s*\\(|component\\s+\\w+|style\\s+\\w+\\s*\\(|include\\s+["']|script\\b[^\\n=]*:\\s*(?:#.*)?$|(?:${[...Object.keys(SHORT_CLASSES), 'Frame', 'Folder', 'TextLabel', 'TextButton', 'TextBox', 'ScrollingFrame', 'ImageLabel', 'ImageButton'].join('|')})(?:[ \\t]+[\\w$]+)?[ \\t]*(?:\\(|:[ \\t]*$))`, 'm');

/** Does a text from a file or the clipboard look like page code? */
export const isPageCode = (text) => !/^\s*[[{<]/.test(text ?? '') && STRONG.test(text ?? '');

class PageCompiler {
  constructor(text, { files = {}, numbers = false }) {
    this.find = typeof files === 'function' ? files : (name) => (Object.hasOwn(files, name) ? files[name] : inFolder(Object.keys(files), name));
    this.known = typeof files === 'function' ? [] : Object.keys(files);
    this.numbers = numbers;
    this.errors = [];
    this.warnings = [];
    /** File -> text */
    this.texts = new Map();
    this.trees = new Map();
    this.globals = new Names();
    this.components = new Map();
    this.styles = new Map();
    this.site = null;
    /** Node -> { from, file } */
    this.places = new WeakMap();
    /** Event -> the same */
    this.events = new WeakMap();
    /** Script -> { lines, file, names } */
    this.codes = new Map();
    /** Nodes that say themselves where they stand in a list */
    this.ordered = new WeakSet();
    this.ids = new Map();
    /** IDs that scripts name. No other element may get one of them by chance */
    this.named = new Set();
    /** Which event was already told that an element is missing */
    this.said = new Set();
    this.elements = 0;
    this.steps = 0;
    this.codeLength = 0;
    this.main = this.read('', text);
  }

  /* ============================================================
   * PROBLEMS
   * ============================================================ */

  problem(message, { from = 0, file = '' } = {}, more = {}) {
    return { message, file, ...lineOf(this.texts.get(file) ?? '', from), ...more };
  }

  /** Runs something that may throw a PageError, and notes it. */
  attempt(run) {
    try {
      return run();
    } catch (error) {
      if (!(error instanceof PageError)) throw error;
      this.errors.push(this.problem(error.message, error));
      // Going on would only repeat it
      if (error.isLast) throw error;
      return undefined;
    }
  }

  step(from, file) {
    if (++this.steps > MOST_STEPS || this.elements > MOST_ELEMENTS) {
      throw Object.assign(new PageError('This makes more elements than CatWeb can show', from, file), { isLast: true });
    }
  }

  read(file, text) {
    const tree = parsePage(text, file);
    this.texts.set(file, tree.text);
    this.trees.set(file, tree);
    for (const error of tree.errors) this.errors.push(this.problem(error.message, error));
    return tree;
  }

  /* ============================================================
   * THE WHOLE PAGE
   * ============================================================ */

  result() {
    const roots = [];
    try {
      roots.push(...this.run(this.main.body, { names: this.globals, file: '', slot: null, depth: 0, files: [''] }));
    } catch (error) {
      if (!error.isLast) throw error;
    }
    const doc = this.site ? { title: '', ...this.site, webcontent: roots } : roots;
    if (this.site && !this.site.title) delete doc.title;
    for (const { lines } of this.codes.values()) for (const { text } of lines) for (const [, , id] of text.matchAll(NAMED_ID)) this.named.add(id);
    if (!this.site && !roots.length && !this.errors.length) this.errors.push(this.problem('There is no element in this code'));
    this.giveIds(roots);
    const index = new DocumentIndex(doc);
    this.writeScripts(index);
    for (const script of index.scripts) for (const event of script.content ?? []) keepLocals(event, this.nextId);
    const failed = this.errors.length > 0;
    if (!failed) this.check(doc, index);
    const order = (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column;
    const blocks = index.scripts.reduce((sum, script) => sum + (script.content ?? []).reduce((all, event) => all + event.actions.length, 0), 0);
    return {
      doc: this.errors.length ? null : doc,
      errors: onlyOnce(this.errors).sort(order),
      warnings: onlyOnce(this.warnings).sort(order),
      stats: { elements: this.elements, scripts: index.scripts.length, blocks }
    };
  }

  /** IDs in the order of the page, so that the same code always gives the same ones. */
  giveIds(roots) {
    let count = 0;
    const next = () => {
      for (;;) {
        let id = '';
        for (let n = count++ + ID_CHARS.length; n > 0 || id.length < 2; n = Math.floor(n / ID_CHARS.length)) id = ID_CHARS[n % ID_CHARS.length] + id;
        // “by” and “be” would look like words of the blocks
        if (!this.ids.has(id) && !this.named.has(id) && !/^[a-z]+$/.test(id)) return id;
      }
    };
    const visit = (node) => {
      if (!node.globalid) node.globalid = next();
      tidy(node);
      node.children?.forEach(visit);
    };
    roots.forEach(visit);
    this.nextId = next;
  }

  /** The last look: what the validator finds, at the line it comes from. */
  check(doc, index) {
    if (this.numbers) numberVariables(index.scripts).scripts.forEach((script, i) => {
      // An event with other names in it is a new object in the same place
      script.content?.forEach((event, at) => this.events.set(event, this.events.get(index.scripts[i].content[at])));
      index.scripts[i].content = script.content;
    });
    const result = validateCatWeb(doc);
    for (const [found, list] of [[result.errors, this.errors], [result.warnings, this.warnings]]) {
      for (const { path, code, message, suggestion, reference } of found) {
        // Names get numbers when they go to the game, and a page without a title is fine
        if (code === 'POTENTIAL_MODERATION_VARIABLE' || code === 'MISSING_ROOT_KEY' || code === 'EMPTY_WEBCONTENT') continue;
        const { node, event } = nodeAtPath(doc, path);
        // Pages from the game name elements that were deleted. Only a made up name is a mistake
        if (code === 'UNRESOLVED_OBJECT_REFERENCE' && (!reference || GLOBAL_ID_REGEX.test(reference))) {
          const text = missingElement(reference);
          if (!this.said.has(`${event?.globalid} ${text}`)) this.warnings.push(this.problem(text, this.events.get(event) ?? this.places.get(node), { code }));
          continue;
        }
        if (this.said.has(`${event?.globalid} ${code}`)) continue;
        if (code === 'DUPLICATE_ALIAS') {
          // A component used twice has its names twice. Scripts that use one are warned on their own
          const first = this.places.get(index.byAlias.get(node?.alias)?.[0]);
          const place = this.places.get(node);
          if (!place || (first?.from === place.from && first.file === place.file)) continue;
          list.push(this.problem(`Two elements are called “${node.alias}”. page.${node.alias} only finds the first one`, place, { code }));
          continue;
        }
        list.push(this.problem(suggestion && list === this.errors ? `${message} ${suggestion}` : message, this.events.get(event) ?? this.places.get(node), { code }));
      }
    }
    if (this.elements > MANY_ELEMENTS) this.warnings.push(this.problem(`The page has ${this.elements} elements. More than ${MANY_ELEMENTS} are slow in the game`));
  }

  /* ============================================================
   * STATEMENTS
   * ============================================================ */

  /** @returns {object[]} The elements some statements make */
  run(body, env) {
    const out = [];
    for (const node of body) {
      this.step(node.from, env.file);
      const made = this.attempt(() => this.statement(node, env));
      if (made) out.push(...made);
    }
    return out;
  }

  statement(node, env) {
    const { names, file } = env;
    const fail = (message, from = node.from) => { throw new PageError(message, from, file); };
    const isOutside = env.names === this.globals;
    switch (node.type) {
      case 'set':
        names.set(node.name, evaluate(node.value, names, file));
        return null;
      case 'style':
        this.styles.set(classFromCode(node.name) ?? node.name, { args: node.args, file });
        return null;
      case 'component': {
        if (!isOutside) fail('A component can’t be inside of another one');
        if (classFromCode(node.name) || ['site', 'slot'].includes(node.name)) fail(`“${node.name}” is taken. Give the component another name`);
        this.components.set(node.name, { ...node, file });
        return null;
      }
      case 'if': {
        const branch = node.branches.find(({ test }) => isTrue(evaluate(test, names, file)));
        const chosen = branch?.body ?? node.otherwise;
        return chosen ? this.run(chosen, env) : null;
      }
      case 'for': {
        const list = evaluate(node.list, names, file);
        if (!Array.isArray(list)) fail('“for” needs a list: for i in range(8): or for name in ["A", "B"]:', node.list.from);
        return list.flatMap((value) => {
          this.step(node.from, file);
          if (node.names.length === 1) names.set(node.names[0], value);
          else {
            if (!Array.isArray(value) || value.length !== node.names.length) fail(`Every entry needs ${node.names.length} values: [("A", 1), ("B", 2)]`, node.list.from);
            node.names.forEach((name, i) => names.set(name, value[i]));
          }
          return this.run(node.body, env);
        });
      }
      case 'include': return this.include(node, env, fail);
      case 'slot': {
        if (!env.slot) fail('“slot” belongs into a component. What is indented below its use goes there');
        return env.slot();
      }
      case 'script': return [this.script(node, env)];
      default: return node.cls === 'site' ? this.siteLine(node, env, fail) : this.element(node, env, fail);
    }
  }

  include(node, env, fail) {
    const name = plainName(node.file);
    const found = this.trees.has(name) ? this.texts.get(name) : this.find(name);
    if (Array.isArray(found) && found.length) return found.flatMap((one) => this.attempt(() => this.includeFile(one, this.find(one), env, fail)) ?? []);
    return this.includeFile(name, found, env, fail);
  }

  includeFile(name, text, env, fail) {
    if (env.files.includes(name)) fail(`“${name}” includes itself`);
    if (typeof text !== 'string') fail(`There is no file “${name}”, and no folder with .catweb files. Names go from the main file on.${suggest(name, this.known)}`);
    const tree = this.trees.get(name) ?? this.read(name, text);
    return this.run(tree.body, { ...env, file: name, files: [...env.files, name] });
  }

  siteLine(node, env, fail) {
    if (this.site) fail('There can only be one site(…)');
    if (env.names !== this.globals) fail('site(…) belongs at the top of the page');
    if (node.body) fail('site(…) has nothing inside. Write the elements below it, without an indentation');
    this.site = { background: '#ffffff' };
    for (const arg of node.args) {
      this.attempt(() => {
        const key = !arg.key ? 'title' : Object.hasOwn(SITE_KEYS, arg.key) && SITE_KEYS[arg.key];
        if (!key) fail(`site has no “${arg.key}”.${suggest(arg.key, Object.keys(SITE_KEYS))}`, arg.from);
        const value = evaluate(arg.value, env.names, env.file);
        if (value === null) return;
        const field = SITE_FIELDS[key] ?? { type: 'text' };
        if (key === 'thumbnail_id' && Array.isArray(value)) {
          const [asset, picture] = value.map(pictureId);
          if (value.length !== 2 || !asset || !picture) fail('thumbnail needs the number of a picture, or both of its numbers: (image_id, image)', arg.value.from);
          Object.assign(this.site, { thumbnail_id: asset, thumbnail: `rbxassetid://${picture}` });
          return;
        }
        this.site[key] = toJson(key, field, value, (wanted) => fail(`${arg.key ?? key} needs ${wanted}`, arg.value.from))[key];
      });
    }
    return null;
  }

  /** What a component makes, or one element. */
  element(node, env, fail) {
    const component = this.components.get(node.cls);
    if (component) return this.useComponent(component, node, env, fail);
    const cls = classFromCode(node.cls);
    if (!cls) fail(unknownClass(node.cls, [...this.components.keys(), 'script']));
    if (cls === 'script') fail('Write a script in lower case: script main:');
    this.elements++;
    const made = { class: cls };
    this.places.set(made, { from: node.from, file: env.file });
    const values = this.values(cls, node, env);
    const name = this.nameOf(node, values, env);
    if (name) made.alias = name;
    const extras = this.write(made, values);
    const children = node.body ? this.run(node.body, env) : [];
    // An outline can have a gradient, and nothing else goes into a modifier
    if (children.some((child) => !MODIFIERS[child.class]) && !CLASSES[cls]?.holds) {
      this.warnings.push(this.problem(`What is inside of ${classToCode(cls)} probably belongs into the element around it`, { from: node.from, file: env.file }));
    }
    if (extras.length || children.length) made.children = [...extras, ...children];
    this.finish(made);
    return [made];
  }

  nameOf(node, values, env) {
    const given = values.get('name');
    if (given) return toText(given.value);
    return node.name ? fillIn(node.name, env.names, (message) => { throw new PageError(message, node.nameAt ?? node.from, env.file); }) : '';
  }

  useComponent(component, node, env, fail) {
    if (env.depth >= DEEPEST) fail(`“${component.name}” uses itself without an end`);
    const names = new Names(this.globals);
    const { params } = component;
    const open = params.map((param) => param.name);
    const given = new Set();
    for (const arg of node.args) {
      const name = arg.key ?? open.find((param) => !given.has(param));
      if (!name || !open.includes(name)) fail(`${component.name} takes ${open.join(', ') || 'no values'}${arg.key ? `, not “${arg.key}”.${suggest(arg.key, open)}` : ''}`, arg.from);
      if (given.has(name)) fail(`“${name}” is there twice`, arg.from);
      given.add(name);
      names.set(name, evaluate(arg.value, env.names, env.file));
    }
    for (const { name, fallback } of params) {
      if (given.has(name)) continue;
      if (!fallback) fail(`${component.name} needs “${name}”`);
      names.set(name, evaluate(fallback, names, component.file));
    }
    const ownName = this.nameOf(node, new Map(), env);
    if (!open.includes('name')) names.set('name', ownName);
    const made = this.run(component.body, {
      ...env,
      names,
      file: component.file,
      depth: env.depth + 1,
      slot: () => (node.body ? this.run(node.body, env) : [])
    });
    const first = made.find((one) => hasPlace(one));
    if (ownName && first && !first.alias) first.alias = ownName;
    return made;
  }

  script(node, env) {
    const made = { class: 'script' };
    this.places.set(made, { from: node.from, file: env.file });
    const values = this.values('script', node, env);
    const name = this.nameOf(node, values, env);
    if (name) made.alias = name;
    made.enabled = 'true';
    this.write(made, values);
    // The values are filled in now, because a loop changes them
    const changed = new Set();
    const lines = node.code.map((line, i) => {
      const text = fillIn(line.text, env.names, (message) => { throw new PageError(message, line.from, env.file); }, { change: inCode });
      if (text !== line.text) changed.add(i);
      return { ...line, text };
    });
    this.codeLength += lines.reduce((sum, line) => sum + line.text.length + 1, 0);
    if (this.codeLength > MOST_CODE) throw Object.assign(new PageError('The scripts are too long', node.from, env.file), { isLast: true });
    this.codes.set(made, { lines, changed, file: env.file });
    const children = node.inside ? this.run(node.inside, env) : [];
    if (children.length) made.children = children;
    return made;
  }

  /* ============================================================
   * VALUES OF AN ELEMENT
   * ============================================================ */

  /** Key -> { value, from, file, name }. Later ones win: style of the class, styles by name, the element itself. */
  values(cls, node, env) {
    const values = new Map();
    const add = (args, { names, file }, isStyle) => {
      const taken = new Set();
      for (const arg of args) {
        this.attempt(() => {
          const fail = (message) => { throw new PageError(message, arg.from, file); };
          if (arg.key === 'style') {
            if (isStyle) fail('A style can’t use another one');
            return;
          }
          let key = arg.key;
          if (key === null) {
            key = isStyle ? null : { TextBox: 'placeholder', ImageLabel: 'image', ImageButton: 'image', TextLabel: 'text', TextButton: 'text' }[baseClass({ class: cls })];
            if (!key) fail(`What is this value for? Write it as key=value`);
            if (taken.has(key)) fail('Only the first value can be without a name');
          }
          const found = key === 'name' || key === 'id' ? { key } : key === 'image' && cls.startsWith('Image') ? { key } : keyFromCode(cls, key);
          if (found.problem) fail(found.problem);
          if (taken.has(found.key)) fail(`“${key}” is there twice`);
          taken.add(found.key);
          values.set(found.key, { value: evaluate(arg.value, names, file), from: arg.value.from, file, name: key });
        });
      }
    };
    const styles = [cls];
    const wanted = node.args.find((arg) => arg.key === 'style');
    if (wanted) {
      const list = wanted.value.type === 'tuple' || wanted.value.type === 'list' ? wanted.value.items : [wanted.value];
      for (const item of list) {
        this.attempt(() => {
          const name = item.type === 'word' && this.styles.has(item.name) ? item.name : toText(evaluate(item, env.names, env.file));
          if (name && !this.styles.has(name)) throw new PageError(`There is no style “${name}”. Write it above: style ${name}(…).${suggest(name, [...this.styles.keys()])}`, item.from, env.file);
          if (name) styles.push(name);
        });
      }
    }
    for (const name of styles) {
      const style = this.styles.get(name);
      if (style) add(style.args, { names: this.globals, file: style.file }, true);
    }
    add(node.args, env, false);
    return values;
  }

  /** Writes the values as keys of the element. Returns the modifiers that come from them. */
  write(made, values) {
    const cls = made.class;
    const base = baseClass(made);
    const has = (key) => values.has(key);
    const extras = new Map();
    const id = values.get('id');
    if (id) this.attempt(() => this.ownId(made, id));
    values.delete('id');
    values.delete('name');

    if (!has('size') && has('width') && has('height')) {
      const [width, height] = [values.get('width'), values.get('height')];
      values.set('size', { ...width, value: [width.value, height.value] });
      values.delete('width');
      values.delete('height');
    }
    for (const [key, entry] of values) {
      this.attempt(() => {
        const { value, from, file, name } = entry;
        const fail = (message) => { throw new PageError(message, from, file); };
        const needs = (wanted) => fail(`${name} needs ${wanted}`);
        const field = fieldOf(made, key);
        if (key === 'order') this.ordered.add(made);
        if (isVisualExtra(cls, key) || (key === 'align' && MODIFIERS[cls])) {
          if (value !== null) extras.set(key, { value, needs, fail });
          return;
        }
        if (value === null && key === 'background_color') {
          if (!has('background_transparency')) made.background_transparency = '1';
          return;
        }
        if (value === null && !field.options?.includes('None')) return;
        if (key === 'attributes') {
          if (!value?.table) needs('names with values: {"price": 20}');
          made.attributes = value.table.map(([label, one]) => ({ name: { value: label }, value: { value: toText(one) } }));
          return;
        }
        if (key === 'image') {
          // The asset and the picture in it have a number each. With only the first, Roblox draws a thumbnail of it
          const [asset, picture] = (Array.isArray(value) ? value : [value]).map(pictureId);
          if (Array.isArray(value) ? value.length === 2 && asset && picture : asset && typeof value === 'number') Object.assign(made, { image_id: asset, image: picture ? `rbxassetid://${picture}` : thumbnail(asset) });
          else if (typeof value === 'string') Object.assign(made, /^\d+$/.test(value) ? { image_id: value, image: thumbnail(value) } : { image: value });
          else needs('the number of a picture, or both numbers from the list of icons: (image_id, image)');
          return;
        }
        if (key === 'image_id' && !has('image')) {
          const picture = pictureId(value) ?? needs('the number of a picture: 16944769468');
          Object.assign(made, { image_id: picture, image: thumbnail(picture) });
          return;
        }
        const written = toJson(key, key === 'position' ? { ...field, type: 'position' } : field, value, needs);
        for (const [one, json] of Object.entries(written)) if (one === key || !has(one)) made[one] = json;
      });
    }

    if (SEE_THROUGH.has(base) && !has('background_color') && !has('background_transparency')) made.background_transparency = '1';
    if (cls === 'ScrollingFrame' && !has('canvassize')) made.canvassize = 'auto_y';
    if (cls === 'UIGridLayout' && !has('padding')) made.padding = '0,5';
    const more = this.modifiers(made, extras);
    // The game puts the text of a button into the top left corner
    const sides = TEXT_SIDES[baseClass(made)];
    if (sides && !('align_x' in made) && !('align_y' in made)) Object.assign(made, sides);
    return more;
  }

  ownId(made, { value, from, file }) {
    const id = toText(value);
    const fail = (message) => { throw new PageError(message, from, file); };
    if (!GLOBAL_ID_REGEX.test(id)) fail('An ID has 2 or 3 letters, digits or signs: id="b1"');
    if (this.ids.has(id)) fail(`The ID “${id}” is there twice`);
    this.ids.set(id, made);
    made.globalid = id;
  }

  /** corner=12 and the like as elements inside of this one. */
  modifiers(made, extras) {
    const out = [];
    const add = (cls, keys) => {
      const node = { class: cls, ...keys };
      this.places.set(node, this.places.get(made));
      out.push(node);
      return node;
    };
    const length = (value, needs) => toJson('padding', { type: 'udim' }, value, needs).padding;
    const use = (key, run) => {
      const entry = extras.get(key);
      if (entry) this.attempt(() => run(entry.value, entry.needs, entry.fail));
    };

    let list = MODIFIERS[made.class] ? made : null;
    use('layout', (value, needs) => {
      const word = String(value?.word ?? value).toLowerCase();
      if (word === 'grid') {
        if (!extras.has('cell')) needs('a cell beside it: layout=grid, cell=(160, 120)');
        list = add('UIGridLayout', { size: '{0,100},{0,100}', padding: '0,5', sort: 'LayoutOrder' });
      } else if (Object.hasOwn(ALONG, word)) list = add('UIListLayout', { direction: ALONG[word], padding: '0,0', sort: 'LayoutOrder' });
      else needs('row, column or grid');
    });
    if (!extras.has('layout')) {
      for (const key of LAYOUT_EXTRAS) use(key, (value, needs, fail) => fail(`“${key}” needs a layout beside it: layout=column, ${key}=…`));
    }
    const isGrid = list?.class === 'UIGridLayout';
    if (extras.has('layout') && list) {
      use('gap', (value, needs) => { list.padding = length(value, needs); });
      use('cell', (value, needs, fail) => {
        if (!isGrid) fail('“cell” is only for layout=grid');
        list.size = toJson('size', { type: 'udim2' }, value, needs).size;
      });
      use('spread', (value, needs, fail) => {
        if (isGrid) fail('A grid can’t spread its cells');
        const key = list.direction === 'Horizontal' ? 'horizontal_flex' : 'vertical_flex';
        list[key] = choice(value, fieldOf(list, key).options, needs);
      });
      use('wrap_list', (value, needs, fail) => {
        if (isGrid) fail('A grid wraps on its own');
        list.wrap_list = choice(value, ['true', 'false'], needs);
      });
    }
    use('align', (value, needs, fail) => {
      const isText = baseClass(made).startsWith('Text');
      if (!list && !isText) fail('“align” needs a layout beside it: layout=column, align=center');
      const target = list ?? made;
      const [across, down] = list ? ['alignment_horizontal', 'alignment_vertical'] : ['align_x', 'align_y'];
      const sides = Array.isArray(value) ? value : { x: [value, null], y: [null, value] }[SIDES[value?.word ?? value]] ?? [value, value];
      if (sides.length !== 2) needs('one word, or two: (left, center)');
      if (sides[0] !== null) target[across] = choice(sides[0], ['Left', 'Center', 'Right'], needs);
      if (sides[1] !== null) target[down] = choice(sides[1], ['Top', 'Center', 'Bottom'], needs);
    });
    use('padding', (value, needs) => {
      const sides = Array.isArray(value) ? value : [value];
      if (sides.length < 1 || sides.length > 4) needs('one length, two (up and down, sideways) or four (top, right, bottom, left)');
      const [top, right = top, bottom = top, left = right] = sides.map((side) => length(side, needs));
      add('UIPadding', { top, bottom, left, right });
    });
    use('corner', (value, needs) => {
      if (!Array.isArray(value)) {
        add('UICorner', { radius: length(value, needs) });
        return;
      }
      if (value.length !== 4) needs('one length or four: top left, top right, bottom right, bottom left');
      const [first, second, third, fourth] = value.map((side) => length(side, needs));
      add('UICorner', { radius: first, radius_top_left: first, radius_top_right: second, radius_bottom_left: fourth, radius_bottom_right: third });
    });
    use('stroke', (value, needs) => {
      const parts = Array.isArray(value) ? value : [value];
      const width = parts.find((part) => typeof part === 'number');
      const paints = parts.filter((part) => part !== width);
      if (paints.length > 1 || !parts.length) needs('a color and a thickness: (#27272a, 1)');
      add('UIStroke', { stroke_color: paints.length ? color(paints[0], needs) : '#000000', stroke_thickness: plain(width ?? 1), stroke_mode: 'Border' });
    });
    use('gradient', (value, needs) => {
      const [stops, angle] = Array.isArray(value) && Array.isArray(value[0]) ? value : [value, null];
      if (angle !== null && typeof angle !== 'number') needs('colors, and maybe an angle: ([#4e9bff, #7274e0], 90)');
      add('UIGradient', { ...toJson('gradient_color', { type: 'gradient' }, stops, needs), ...(angle && { rotation: plain(angle) }) });
    });
    use('aspect', (value, needs) => {
      if (typeof value !== 'number' || !(value > 0)) needs('width divided by height: 16 / 9');
      add('UIAspectRatioConstraint', { ratio: plain(value) });
    });
    return out;
  }

  /** Numbers the elements of a list, unless one of them says itself where it stands. */
  finish(made) {
    const layout = made.children?.find((child) => MODIFIERS[child.class]?.layout);
    if (!layout || (layout.sort ?? 'LayoutOrder') !== 'LayoutOrder') return;
    const items = made.children.filter((child) => CLASSES[child.class] && hasPlace(child));
    if (items.some((item) => this.ordered.has(item))) return;
    items.forEach((item, i) => {
      item.order = String(i + 1);
    });
  }

  /* ============================================================
   * SCRIPTS
   * ============================================================ */

  writeScripts(index) {
    const defined = new Map([...this.codes].map(([script, { lines }]) => [script, functionsIn(lines)]));
    for (const [script, { lines, changed, file }] of this.codes) {
      const functions = new Set();
      for (const [other, names] of defined) if (other !== script) for (const name of names) if (!name.startsWith('o!')) functions.add(name);
      const code = lines.map((line) => line.text).join('\n');
      const starts = [0];
      for (const line of lines) starts.push(starts.at(-1) + line.text.length + 1);
      /** A place in the script as one in the file */
      const placeOf = (at) => {
        let i = 0;
        while (i + 1 < lines.length && starts[i + 1] <= at) i++;
        const line = lines[i];
        if (!line) return this.places.get(script);
        return { file, from: line.from + (changed.has(i) ? line.text.length - line.text.trimStart().length : Math.min(at - starts[i], line.text.length)) };
      };
      const { events, errors, warnings } = compileCode(code, { index, functions, splitsAddresses: true, keepsLocals: true });
      for (const [found, list] of [[errors, this.errors], [warnings, this.warnings]]) {
        for (const error of found) list.push(this.problem(error.message, placeOf(error.from)));
      }
      script.content = [];
      if (errors.length) continue;
      for (const [i, { event, from }] of events.entries()) {
        const { id, text, actions: compiled, ...rest } = event;
        // The blocks for an address must not push an event over the limit, so there it stays as it is
        const apart = splitAddresses(compiled);
        const isTooLong = apart.length > MAX_ACTIONS && compiled.length <= MAX_ACTIONS;
        const actions = isTooLong ? compiled : apart;
        const made = {
          id, text, ...rest, globalid: this.nextId(), ...freePlace(script.content, actions.length),
          actions: actions.map((action) => ({ ...action, globalid: this.nextId() }))
        };
        this.events.set(made, placeOf(from));
        script.content.push(made);
        if (isTooLong) {
          const address = compiled.map(findAddress).find(Boolean);
          this.said.add(`${made.globalid} CENSORED_ADDRESS`);
          this.warnings.push(this.problem(`This event has ${compiled.length} blocks, and ${MAX_ACTIONS} fit. There is no room to take “${address}” apart, so Roblox turns it into ### when this is imported. Move some lines into a function`, placeOf(from), { code: 'CENSORED_ADDRESS' }));
        }
        const end = events[i + 1]?.from ?? Infinity;
        for (const warning of warnings) if (warning.from >= from && warning.from < end) this.said.add(`${made.globalid} ${warning.message}`);
      }
    }
  }
}

const isVisualExtra = (cls, key) => cls !== 'script' && Boolean(CLASSES[cls]) && EXTRAS.includes(key);

export const thumbnail = (asset) => `rbxthumb://type=Asset&id=${asset}&w=420&h=420`;

const KEY_ORDER = ['class', 'globalid', 'alias', 'text', 'size', 'width', 'height', 'position', 'anchor', 'order'];
const placeOfKey = (key) => (key === 'children' ? 99 : (KEY_ORDER.indexOf(key) + 1 || KEY_ORDER.length + 1));

/** The same element with its keys in an order that is good to read. */
function tidy(node) {
  const entries = Object.entries(node).sort(([a], [b]) => placeOfKey(a) - placeOfKey(b));
  for (const [key] of entries) delete node[key];
  Object.assign(node, Object.fromEntries(entries));
}

/** A value inside of a script. It may stand between quotes there. */
const inCode = (text) => text.replace(/"/g, '\\"').replace(/\n/g, '\\n');

/** The functions a script has, before it is compiled. */
function functionsIn(lines) {
  return lines.flatMap(({ text }) => {
    const [, quoted, name] = /^def\s+(?:["']([^"']*)["']|((?:o!)?[\p{L}\p{N}_]+))/u.exec(text) ?? [];
    return quoted ?? name ? [functionName({ value: quoted ?? name, quoted: quoted !== undefined })] : [];
  });
}

/** A mistake in a component or a loop is only said once. */
function onlyOnce(problems) {
  const seen = new Set();
  return problems.filter(({ file, line, column, message }) => {
    const key = [file, line, column, message].join('\n');
    return !seen.has(key) && seen.add(key);
  });
}
