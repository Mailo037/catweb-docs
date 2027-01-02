/**
 * How names and values look in code.
 *
 *   {count}         count             global variable
 *   {1}             v1                names made of digits get a "v"
 *   {o!hp}, {l!i}   o!hp, l!i         same as in the game
 *   {cart.total}    cart["total"]     entry of a table
 *   Bt              page.start        element, by its name …
 *   ~O              page["~O"]        … or by its ID when the name isn't unique
 *   Page            site              the page itself
 *   "Hi {1}"        "Hi {v1}"         names inside of texts follow the same rules
 *
 * Everything here works in both directions without losing anything. What has no short form
 * is written with var("…"), object("…") or json("…").
 */

import { VALID_SCRIPT_PROPERTIES } from '../validator.js';

export const RESERVED = new Set([
  'when', 'def', 'if', 'elif', 'else', 'for', 'in', 'while', 'forever', 'repeat', 'break', 'continue', 'return', 'pass', 'del',
  'and', 'or', 'not', 'nor', 'xor', 'true', 'false', 'none', 'True', 'False', 'None',
  'page', 'site', 'script', 'cookies', 'math', 'spawn', 'try', 'var', 'object', 'block', 'json', 'comment', 'legacy'
]);

const IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const SCOPED = /^([lo]!)([\p{L}\p{N}_]+)$/u;

export const isIdentifier = (text) => IDENTIFIER.test(text);

/** Functions whose parameters are used without `l!` in the body. No parameters outside of functions. */
export class Scope {
  /** @param {string[]} [params] - Names as they are in the block */
  constructor(params = []) {
    this.toRaw = new Map();
    this.toCode = new Map();
    for (const raw of params) {
      const code = plainName(raw);
      if (!code || this.toRaw.has(code)) continue;
      this.toRaw.set(code, `l!${raw}`);
      this.toCode.set(`l!${raw}`, code);
    }
  }
}

export const NO_PARAMS = new Scope();

/** What an event hands to its blocks. The game only knows these with `l!`, so code means that, too. */
const SENDER = ['messageContent', 'messageSenderId', 'messageSenderName'];
export const BROUGHT = { 9: SENDER, 10: ['changedProperty'], 14: [...SENDER, 'sourceDomain'], 15: ['identifier', 'robuxAmount', 'purchasedNow'], 16: ['key'] };

/** The names that are written without `l!` inside of an event or a function. */
export const scopeOf = (event) => new Scope([...paramsOf(event), ...(BROUGHT[event?.id] ?? [])]);

/** Names of the parameters of a function. */
export function paramsOf(event) {
  if (!Array.isArray(event?.variable_overrides)) return [];
  return event.variable_overrides.map((param) => String((typeof param === 'object' ? param?.value : param) ?? ''));
}

/** `1` -> `v1`, `count` -> `count`, null when there is no short form. */
function plainName(raw) {
  if (/^\d+$/.test(raw)) return `v${raw}`;
  if (raw === '_' || /^v\d+$/.test(raw) || RESERVED.has(raw) || !IDENTIFIER.test(raw)) return null;
  return raw;
}

/** Variable name as an identifier, or null if it has to be written as var("…"). */
export function nameToCode(raw, scope = NO_PARAMS) {
  if (scope.toCode.has(raw)) return scope.toCode.get(raw);
  if (SCOPED.test(raw)) return raw;
  const code = plainName(raw);
  return code && !scope.toRaw.has(code) ? code : null;
}

/** Variable name behind an identifier in code. */
export function nameFromCode(code, scope = NO_PARAMS) {
  if (scope.toRaw.has(code)) return scope.toRaw.get(code);
  return /^v\d+$/.test(code) ? code.slice(1) : code;
}

/* ============================================================
 * TEXTS
 * ============================================================ */

// {name} or {name.entry…}: the part in front of the first dot is the variable.
const REFERENCE = /(?<!\\)\{(=*)([^{}.,=\s"'\\]+)(?=[.}])/gu;

/** Text of a block, with the names inside of braces as they are written in code. */
export function textToCode(text, scope = NO_PARAMS) {
  return text.replace(REFERENCE, (match, marks, head) => {
    if (marks) return `{=${marks}${head}`;
    const code = nameToCode(head, scope);
    if (code) return `{${code}`;
    // A name that would mean something else when it is read back
    return nameFromCode(head, scope) === head ? match : `{=${head}`;
  });
}

/** The way back. */
export function textFromCode(text, scope = NO_PARAMS) {
  return text.replace(REFERENCE, (match, marks, head) => {
    if (marks) return `{${marks.slice(1)}${head}`;
    return `{${nameFromCode(head, scope)}`;
  });
}

/**
 * A text as a literal. A backslash stays a backslash, because CatWeb itself reads \n and
 * \u{2605}; only the quote around the literal is escaped.
 */
export function quote(text) {
  const oneLine = !/[\n\r]/.test(text);
  const endsOpen = /\\$/.test(text);
  if (oneLine && !endsOpen) {
    if (!text.includes('"')) return `"${text}"`;
    if (!text.includes("'")) return `'${text}'`;
    if (!text.includes('\\"')) return `"${text.replace(/"/g, '\\"')}"`;
  }
  if (!endsOpen && !text.includes('\r') && !text.includes('"""') && !text.endsWith('"')) return `"""${text}"""`;
  return `json(${JSON.stringify(text)})`;
}

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;

/** A value without variables that can stand without quotes: numbers, true, false. */
export function isBareValue(text) {
  return (NUMBER.test(text) && text !== '-0') || text === 'true' || text === 'false';
}

/** Splits `{cart.items.1}` into its variable and entries. Null for anything else. */
export function splitReference(text) {
  if (text[0] !== '{' || text.at(-1) !== '}') return null;
  const parts = [];
  let depth = 0;
  let from = 1;
  for (let i = 1; i < text.length - 1; i++) {
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      if (--depth < 0) return null;
    } else if (ch === '.' && depth === 0) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  if (depth !== 0) return null;
  parts.push(text.slice(from, -1));
  if (parts.some((part) => part === '')) return null;
  return parts;
}

/** Any value of a text slot as code. */
export function valueToCode(value, scope = NO_PARAMS) {
  const text = String(value ?? '');
  if (isBareValue(text)) return text;
  return referenceToCode(text, scope) ?? quote(textToCode(text, scope));
}

/** `{name}` and `{table.entry}` as code, null when the text is something else. */
export function referenceToCode(text, scope = NO_PARAMS) {
  const parts = splitReference(text);
  if (!parts || /[{}]/.test(parts[0])) return null;
  const head = nameToCode(parts[0], scope);
  if (!head) return null;
  let out = head;
  for (const part of parts.slice(1)) {
    const key = entryToCode(part);
    if (!key) return null;
    out += `[${key}]`;
  }
  return out;
}

function entryToCode(part) {
  if (/^(0|[1-9]\d*)$/.test(part)) return part;
  if (!/[{}]/.test(part)) return /["\\]/.test(part) ? null : `"${part}"`;
  return null; // {t.{i}} is only a text for the game
}

/** The name in a variable slot. Names of table entries ("p.1") are written out. */
export function variableToCode(raw, scope = NO_PARAMS) {
  const name = String(raw ?? '');
  return nameToCode(name, scope) ?? `var(${quote(name)})`;
}

/* ============================================================
 * PROPERTIES
 * ============================================================ */

const PROPERTY_BY_CODE = new Map();
for (const name of VALID_SCRIPT_PROPERTIES) PROPERTY_BY_CODE.set(propertyKey(name), name);

function propertyKey(name) {
  return name.toLowerCase().replace(/\s+/g, '_');
}

/** `Background Color` -> `background_color`, null for names the game doesn't have. */
export function propertyToCode(name) {
  const code = propertyKey(name);
  return PROPERTY_BY_CODE.get(code) === name ? code : null;
}

export function propertyFromCode(code) {
  return PROPERTY_BY_CODE.get(code) ?? null;
}

export const PROPERTY_CODES = [...PROPERTY_BY_CODE.keys()];

/** What the JSON, page code or Roblox call a property, and what a script has to write. */
const OTHER_NAMES = new Map(Object.entries({
  color: 'text_color (tint on an image)', font_color: 'text_color', image_color: 'tint', font_size: 'text_size', font_transparency: 'text_transparency', opacity: 'background_transparency',
  fill: 'background_color', background: 'background_color', image: 'image_id', weight: 'font_weight', line_wrap: 'wrap_text', wrap: 'wrap_text', text_wrapped: 'wrap_text', truncate: 'truncate_text', text_scaled: 'text_size = "scaled"',
  layout_order: 'order', z_index: 'layer', anchor: 'anchor_point', clip: 'canvas_size', align_x: 'horizontal_alignment', align_y: 'vertical_alignment', align: 'horizontal_alignment', value: 'text', rich_text: 'rich',
  stroke_color: 'outline_color', stroke_thickness: 'outline_thickness', stroke_transparency: 'outline_transparency', corner: 'radius, on a Corner element with a name', corner_radius: 'radius, on a Corner element with a name',
  hidden: 'visible', parent: 'get_parent()', children: 'get_children()', name: 'alias'
}).filter(([name]) => !PROPERTY_BY_CODE.has(name)));

/** What to write instead of a property that scripts don't have, or null. */
export const propertyHint = (code) => (OTHER_NAMES.has(code) ? ` In a script it is called ${OTHER_NAMES.get(code)}` : null);

/* ============================================================
 * ELEMENTS
 * ============================================================ */

/** Finds elements by what the code calls them. */
export class ElementNames {
  /** @param {import('../model/document.js').DocumentIndex} index */
  constructor(index) {
    this.index = index;
  }

  /** Value of an object slot as code. */
  toCode(value, scope = NO_PARAMS) {
    const text = String(value ?? '');
    if (text === '') return 'none';
    if (text === 'Page') return 'site';
    if (text === '(parent)') return 'script.parent';
    const node = this.index.byId.get(text);
    if (node) {
      const alias = node.alias === undefined ? '' : String(node.alias);
      if (alias && this.index.byAlias.get(alias)?.length === 1) {
        if (IDENTIFIER.test(alias)) return `page.${alias}`;
        if (!this.index.byId.has(alias) && !/["'\\\n\r]/.test(alias)) return `page["${alias}"]`;
      }
    }
    const reference = referenceToCode(text, scope);
    if (reference) return reference;
    if (!node && /[{}]/.test(text)) return `object(${quote(text)})`;
    const literal = quote(text);
    return literal.startsWith('"') || literal.startsWith("'") ? `page[${literal}]` : `object(${literal})`;
  }

  /** ID of an element from page["…"]: an ID or a name. Null when there is none. */
  find(name) {
    if (this.index.byId.has(name)) return name;
    const nodes = this.index.byAlias.get(name);
    return nodes ? String(nodes[0].globalid ?? '') : null;
  }

  /** All names that can follow `page.` */
  aliases() {
    return [...this.index.byAlias.keys()].filter((alias) => IDENTIFIER.test(alias));
  }
}
