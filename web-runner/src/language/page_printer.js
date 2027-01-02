/**
 * Writes a document of CatWeb as page code.
 *
 * It says the same in far fewer words: what the game does anyway is left out, and modifiers
 * become values such as corner=12. IDs are only written where a script needs them.
 */

import { baseClass } from '../properties.js';
import { CLASSES, FONTS, MODIFIERS, fieldOf, keysOf, takesKey, valueOf } from '../model/element_schema.js';
import { DocumentIndex, eventsOf, findsByName, hasPlace, isModifier, isScript, isSite, rootsOf } from '../model/document.js';
import { readSequence, toHexColor } from '../script_values.js';
import { joinAddresses } from '../scripting/addresses.js';
import { ElementNames } from '../scripting/code_names.js';
import { INDENT, printEvent } from '../scripting/code_printer.js';
import { GLOBAL_ID_REGEX } from '../validator.js';
import { TEXT_SIDES, thumbnail } from './page_compiler.js';
import { openText } from './page_parser.js';
import { classToCode, keyToCode } from './page_names.js';

const WIDTH = 120;
/** Scripts up to this many lines stay where they are when a page is split. */
const SHORT_SCRIPT = 10;
/** An empty line between two parts. Several in a row are one. */
const GAP = '\0';
const NUMBER = '-?(?:\\d+\\.?\\d*|\\.\\d+)(?:e-?\\d+)?';
const PAIR = new RegExp(`^\\s*\\{?\\s*(${NUMBER})\\s*,\\s*(${NUMBER})\\s*\\}?\\s*$`);
const TWO_PAIRS = new RegExp(`^\\s*\\{\\s*(${NUMBER})\\s*,\\s*(${NUMBER})\\s*\\}\\s*,\\s*\\{\\s*(${NUMBER})\\s*,\\s*(${NUMBER})\\s*\\}\\s*$`);
const SEE_THROUGH = new Set(['TextLabel', 'ImageLabel', 'ImageButton']);
/** What the first value of a class means. */
const FIRST = { TextLabel: 'text', TextButton: 'text', TextBox: 'placeholder', ImageLabel: 'image', ImageButton: 'image' };
/** The order in which the compiler makes them again */
const SHORT_ORDER = ['UIListLayout', 'UIGridLayout', 'UIPadding', 'UICorner', 'UIStroke', 'UIGradient', 'UIAspectRatioConstraint'];
/** These come first, because they say the most. */
const EARLY = ['size', 'position', 'anchor', 'order', 'background_color', 'background_transparency'];

const plain = (number) => String(Number(Number(number).toFixed(6)) || 0);
const isNumber = (text) => new RegExp(`^\\s*${NUMBER}\\s*$`).test(text);

/**
 * @param {object|object[]} doc
 * @returns {string}
 */
export function printPage(doc) {
  return new PagePrinter(doc).page();
}

/**
 * The same as a folder: the elements in one file, and every script that isn't short in one of its own.
 * @returns {{ text: string, files: Record<string, string> }} text: the main file
 */
export function splitPage(doc) {
  const printer = new PagePrinter(doc);
  printer.files = new Map();
  return { text: printer.page(), files: Object.fromEntries(printer.files) };
}

/** A text in quotes. */
export const quoteText = (text) => `"${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r\n?|\n/g, '\\n').replace(/\t/g, '\\t')}"`;

/* ============================================================
 * VALUES
 * ============================================================ */

const length = ([scale, offset]) => {
  const [share, pixels] = [Number(plain(scale * 100)), Number(plain(offset))];
  if (!share) return plain(pixels);
  return `${share}%${pixels ? ` ${pixels < 0 ? '-' : '+'} ${Math.abs(pixels)}` : ''}`;
};

const pairOf = (text) => PAIR.exec(text)?.slice(1).map(Number) ?? null;
const pairsOf = (text) => {
  const numbers = TWO_PAIRS.exec(text)?.slice(1).map(Number);
  return numbers ? [numbers.slice(0, 2), numbers.slice(2)] : null;
};
const isFull = (pairs) => pairs.every(([scale, offset]) => scale === 1 && offset === 0);

/** One value of the JSON as code. Null when it can only stay as it is, between quotes. */
function valueToCode(type, text) {
  switch (type) {
    case 'size':
    case 'canvas':
      if (/^auto(_[xy])?$/.test(text)) return text;
      // falls through
    case 'udim2': {
      const pairs = pairsOf(text);
      return pairs && (isFull(pairs) ? 'full' : `(${pairs.map(length).join(', ')})`);
    }
    case 'udim': {
      const pair = pairOf(text);
      return pair && length(pair);
    }
    case 'anchor':
    case 'vector2':
    case 'limits': {
      const parts = text.split(',').map((part) => part.trim());
      return parts.length === 2 && parts.every((part) => part === 'inf' || isNumber(part)) ? `(${parts.map((part) => (part === 'inf' ? part : plain(part))).join(', ')})` : null;
    }
    case 'color': return toHexColor(text.length === 9 ? text.slice(0, 7) : text);
    case 'number':
    case 'percent':
    case 'degrees': return isNumber(text) ? plain(text) : null;
    case 'textsize': return text === 'scaled' ? text : isNumber(text) ? plain(text) : null;
    case 'boolean': return text === 'true' || text === 'false' ? text : null;
    case 'choice': return /^[A-Za-z]+$/.test(text) ? text : null;
    case 'font': return FONTS.includes(text) ? text : null;
    case 'image': return /^\d+$/.test(text) ? text : null;
    case 'gradient':
    case 'fade': {
      const stops = readSequence(text);
      if (!stops || stops.length < 2) return null;
      const values = stops.map(([, value]) => (type === 'gradient' ? toHexColor(String(value)) : isNumber(String(value)) ? plain(value) : null));
      if (values.includes(null)) return null;
      const isEven = stops.every(([at], i) => Math.abs(at - i / (stops.length - 1)) < 0.0006);
      return `[${values.map((value, i) => (isEven ? value : `${value} ${plain(stops[i][0] * 100)}%`)).join(', ')}]`;
    }
    default: return null;
  }
}

/** `center`, `right - 16` or `24` for one side of a place, and the anchor it stands for. */
function sideToCode([scale, offset], anchor, names) {
  const at = [0, 0.5, 1].indexOf(scale);
  if (anchor === scale && at > 0) return `${names[at]}${offset ? ` ${offset < 0 ? '-' : '+'} ${plain(Math.abs(offset))}` : ''}`;
  return anchor === 0 ? length([scale, offset]) : null;
}

/** Position and anchor together, or null when they need a value each. */
function placeToCode(position, anchor) {
  const [pairs, point] = [pairsOf(position), pairOf(anchor)];
  if (!pairs || !point || !(point[0] || point[1])) return null;
  const x = sideToCode(pairs[0], point[0], ['left', 'center', 'right']);
  const y = sideToCode(pairs[1], point[1], ['top', 'center', 'bottom']);
  if (x === null || y === null) return null;
  return x === 'center' && y === 'center' ? 'center' : `(${x}, ${y})`;
}

/* ============================================================
 * ELEMENTS
 * ============================================================ */

class PagePrinter {
  constructor(doc) {
    this.doc = doc;
    this.index = new DocumentIndex(doc);
    this.keepsNames = findsByName(doc);
    this.names = new ElementNames(this.index);
    /** Everything a script says, so that no ID in it gets lost */
    this.mentioned = new Set();
    const collect = (value) => {
      if (typeof value === 'string') {
        this.mentioned.add(value);
        for (const word of value.split(/[\s,"'{}[\]()|;:.]+/)) this.mentioned.add(word);
      } else if (Array.isArray(value)) value.forEach(collect);
      else if (value && typeof value === 'object') collect(value.value);
    };
    for (const script of this.index.scripts) {
      for (const event of eventsOf(script)) for (const block of [event, ...(Array.isArray(event.actions) ? event.actions : [])]) (Array.isArray(block?.text) ? block.text : []).forEach((part) => typeof part === 'object' && collect(part));
    }
  }

  page() {
    const out = [];
    if (isSite(this.doc)) {
      const { title, favicon, background, thumbnail_id: asset, thumbnail: address, description } = this.doc;
      const args = [quoteText(title ?? '')];
      if (/^0*[1-9]\d*$/.test(favicon ?? '')) args.push(`icon=${favicon}`);
      if (toHexColor(String(background ?? ''))) args.push(`background=${toHexColor(background)}`);
      const picture = /^rbxassetid:\/\/(\d+)$/.exec(address ?? '')?.[1];
      if (/^0*[1-9]\d*$/.test(asset ?? '')) args.push(`thumbnail=${Number(picture) ? `(${asset}, ${picture})` : asset}`);
      if (typeof description === 'string' && description) args.push(`description=${quoteText(description)}`);
      out.push(`site(${args.join(', ')})`, GAP);
    }
    for (const node of rootsOf(this.doc)) out.push(...this.element(node, ''));
    return toText(out);
  }

  /** Puts a script into a file of its own. */
  fileFor(node, lines) {
    const taken = new Set([...this.files.keys()].map((name) => name.toLowerCase()));
    const word = String(node.alias ?? '').normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'script';
    // Windows can't have a file called "con"
    const start = `scripts/${/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(word) ? 'script_' : ''}${word}`;
    let name = `${start}.catweb`;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${start}_${n}.catweb`;
    this.files.set(name, toText(lines));
    return name;
  }

  element(node, pad, { numbered = null } = {}) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return [];
    if (isScript(node)) return this.script(node, pad);
    const cls = String(node.class ?? '');
    if (!CLASSES[cls] && !MODIFIERS[cls]) return [`${pad}# ${cls || 'An element without a class'} can't be written as page code`];
    const args = [];
    const children = Array.isArray(node.children) ? node.children.filter((child) => child && typeof child === 'object') : [];
    const { rest, written } = this.modifiers(node, children);
    const values = this.values(node, numbered, written.some((code) => code.startsWith('layout=')));
    // A value without a name has to be the first one
    const named = /^\w+=/.test(values[0] ?? '') ? 0 : 1;
    args.push(...values.slice(0, named), ...this.head(node), ...values.slice(named), ...written);
    const layout = rest.find((child) => MODIFIERS[child.class]?.layout) ?? children.find((child) => MODIFIERS[child.class]?.layout);
    const order = layout && valueOf(layout, 'sort') === 'LayoutOrder' ? numbering(children) : null;
    const lines = rest.flatMap((child) => this.element(child, pad + INDENT, { numbered: order?.get(child) }));
    return [...this.line(`${pad}${classToCode(cls)}${this.label(node)}`, args, pad, lines.length > 0), ...lines];
  }

  /** The name behind the class, if it is one word. */
  label(node) {
    const name = this.nameOf(node);
    return name && /^[\p{L}\p{N}_]+$/u.test(name) ? ` ${name}` : '';
  }

  nameOf(node) {
    if (isModifier(node) && !this.keepsNames && !this.isMentioned(node)) return '';
    return node.alias === undefined || node.alias === null ? '' : String(node.alias);
  }

  isMentioned(node) {
    return this.mentioned.has(String(node.globalid ?? ''));
  }

  /** Name and ID, where they have to be written as values. */
  head(node) {
    const out = [];
    const name = this.nameOf(node);
    if (name && !this.label(node)) out.push(`name=${quoteText(name)}`);
    const id = String(node.globalid ?? '');
    if (GLOBAL_ID_REGEX.test(id) && this.isMentioned(node) && this.index.byId.get(id) === node) {
      // A name that only one element has is enough
      const code = this.names.toCode(id);
      const isNamed = code === `page.${node.alias}` || code === `page["${node.alias}"]`;
      if (!isNamed || this.saysId(id)) out.push(`id="${id.split('\r').map((part) => quoteText(part).slice(1, -1)).join('\\u000d')}"`); // quoteText makes \r a line break
    }
    return out;
  }

  /** Is the ID used as a text, and not only where a block wants an element? */
  saysId(id) {
    this.texts ??= new Set(this.index.scripts.flatMap((script) => eventsOf(script)).flatMap((event) => [event, ...(Array.isArray(event.actions) ? event.actions : [])])
      .flatMap((block) => (Array.isArray(block?.text) ? block.text : [])).filter((slot) => slot && typeof slot === 'object' && slot.t !== 'object')
      .flatMap((slot) => (Array.isArray(slot.value) ? slot.value.map((one) => one?.value ?? one) : [slot.value])).filter((value) => typeof value === 'string')
      .flatMap((value) => [value, ...value.split(/[\s,"'{}[\]()|;:.]+/)]));
    return this.texts.has(id);
  }

  values(node, numbered, hasLayout) {
    const cls = node.class;
    const base = baseClass(node);
    const first = FIRST[base];
    const out = [];
    const skip = new Set(['image', 'image_id', 'width', 'height']);
    const text = (key) => String(node[key]);
    const add = (key, code) => out.push(key === first ? code : `${keyToCode(cls, key)}=${code}`);

    if (first === 'image') {
      const [id, image] = [node.image_id, node.image].map((value) => (value === undefined || value === null ? '' : String(value)));
      const picture = /^rbxassetid:\/\/(\d+)$/.exec(image)?.[1];
      if (!/^[1-9]\d*$/.test(id)) out.push(...(image ? [quoteText(image)] : []));
      else if (!image || image === thumbnail(id)) out.push(id);
      else if (picture) out.push(`(${id}, ${picture})`);
      else out.push(quoteText(image), `image_id=${id}`);
    } else if (first && node[first] !== undefined && text(first) !== fieldOf(node, first).fallback) {
      out.push(quoteText(text(first)));
      skip.add(first);
    }

    const place = node.position !== undefined || node.anchor !== undefined ? placeToCode(valueOf(node, 'position'), valueOf(node, 'anchor')) : null;
    if (place) skip.add('anchor');
    const sides = [valueOf(node, 'align_x'), valueOf(node, 'align_y')];
    const align = base.startsWith('Text') && !hasLayout && 'align_x' in node && 'align_y' in node && sides[0] !== 'Left' && sides[1] !== 'Top' ? sides.map((side) => side.toLowerCase()) : null;
    if (align) skip.add('align_y');
    const keys = [...EARLY, ...keysOf(cls), 'visible', ...Object.keys(node)];
    for (const key of new Set(keys)) {
      if (skip.has(key) || !(key in node) || ['class', 'globalid', 'alias', 'children', 'content', 'attributes'].includes(key) || !takesKey(node, key)) continue;
      if (node[key] === null || typeof node[key] === 'object') continue;
      const field = fieldOf(node, key);
      const value = text(key);
      if (key === 'position' && place) add(key, place);
      else if (key === 'align_x' && align) out.push(`align=${align[0] === align[1] ? align[0] : `(${align.join(', ')})`}`);
      else if (key === 'size' && !isModifier(node)) {
        const code = this.size(node, value);
        if (code) add(key, code);
      } else if (key === 'order') {
        if (value !== numbered) add(key, valueToCode('number', value) ?? '0');
      } else if (key === 'canvassize' ? value === 'auto_y' : this.isUsual(node, key, field, value)) continue;
      else add(key, valueToCode(field.type, value) ?? quoteText(value));
    }
    if (place && !('position' in node)) add('position', place);

    // What would be added when nothing is said
    if (cls === 'ScrollingFrame' && node.canvassize === undefined) out.push('canvassize=none');
    if (SEE_THROUGH.has(base)) {
      const clear = out.indexOf('background_transparency=1');
      const has = (key) => out.some((code) => code.startsWith(`${key}=`));
      if (clear >= 0 && !has('fill')) out.splice(clear, 1);
      else if (clear < 0 && !has('fill') && !has('background_transparency')) out.push('fill=#ffffff');
    }
    const usual = TEXT_SIDES[base];
    if (usual) {
      const isUsual = sides[0] === (usual.align_x ?? 'Left') && sides[1] === usual.align_y;
      const said = out.filter((code) => /^align(_[xy])?=/.test(code));
      if (isUsual) said.forEach((code) => out.splice(out.indexOf(code), 1));
      else if (!said.length) out.push('align_y=Top');
    }
    if (numbered === 'none' && !('order' in node)) out.push('order=none');
    if (Array.isArray(node.attributes) && node.attributes.length) {
      out.push(`attributes={${node.attributes.map((entry) => `${quoteText(entry?.name?.value ?? '')}: ${quoteText(entry?.value?.value ?? '')}`).join(', ')}}`);
    }
    return out;
  }

  /** Does the game do the same without this key? */
  isUsual(node, key, field, value) {
    if (field.optional) return false;
    if (value === field.fallback) return true;
    const code = valueToCode(field.type, value);
    return code !== null && code === valueToCode(field.type, field.fallback);
  }

  size(node, value) {
    if (value === 'auto_y' && pairOf(String(node.width ?? ''))) return `(${length(pairOf(String(node.width)))}, auto)`;
    if (value === 'auto_x' && pairOf(String(node.height ?? ''))) return `(auto, ${length(pairOf(String(node.height)))})`;
    const code = valueToCode('size', value);
    return code === '(100, 100)' ? null : code ?? quoteText(value);
  }

  /** The modifiers that have a short form, and everything else that is inside. */
  modifiers(node, children) {
    const rest = [];
    const used = new Map();
    for (const child of children) {
      const cls = child.class;
      const short = isModifier(child) && hasPlace(node) && !child.children?.length && !used.has(cls) && !this.isMentioned(child) && !(this.keepsNames && child.alias) ? this.short(child) : null;
      if (short) {
        used.set(cls, short);
      } else rest.push(child);
    }
    return { rest, written: SHORT_ORDER.flatMap((cls) => used.get(cls) ?? []) };
  }

  /** corner=12 and so on, or null when the modifier has more to say. */
  short(node) {
    const said = (...keys) => keysOf(node.class).filter((key) => node[key] !== undefined && !keys.includes(key)).every((key) => this.isUsual(node, key, fieldOf(node, key), String(node[key])));
    const code = (key) => valueToCode(fieldOf(node, key).type, valueOf(node, key));
    const known = (...values) => values.every((value) => value !== null && value !== undefined);
    switch (node.class) {
      case 'UICorner': {
        const radius = code('radius');
        return known(radius) && said('radius') ? [`corner=${radius}`] : null;
      }
      case 'UIPadding': {
        const sides = ['top', 'right', 'bottom', 'left'].map(code);
        if (!known(...sides)) return null;
        const [top, right, bottom, left] = sides;
        if (top === bottom && left === right) return [top === left ? `padding=${top}` : `padding=(${top}, ${right})`];
        return [`padding=(${sides.join(', ')})`];
      }
      case 'UIStroke': {
        const [paint, width] = [code('stroke_color'), code('stroke_thickness')];
        return known(paint, width) && said('stroke_color', 'stroke_thickness') ? [`stroke=(${paint}, ${width})`] : null;
      }
      case 'UIGradient': {
        const [stops, angle] = [code('gradient_color'), code('rotation')];
        if (!known(stops, angle) || !said('gradient_color', 'rotation')) return null;
        return [`gradient=${angle === '0' ? stops : `(${stops}, ${angle})`}`];
      }
      case 'UIAspectRatioConstraint': {
        const ratio = code('ratio');
        return known(ratio) && Number(ratio) > 0 ? [`aspect=${ratio}`] : null;
      }
      case 'UIListLayout':
      case 'UIGridLayout': return this.layout(node, code, said, known);
      default: return null;
    }
  }

  layout(node, code, said, known) {
    const gap = code('padding');
    const align = [valueOf(node, 'alignment_horizontal'), valueOf(node, 'alignment_vertical')].map((word) => word.toLowerCase());
    if (!known(gap)) return null;
    const where = align[0] === 'center' && align[1] === 'center' ? ['align=center'] : align[1] === 'top' && align[0] !== 'center' ? (align[0] === 'left' ? [] : [`align=${align[0]}`]) : [`align=(${align.join(', ')})`];
    if (node.class === 'UIGridLayout') {
      const cell = code('size');
      return known(cell) && said('size', 'padding', 'alignment_horizontal', 'alignment_vertical') ? ['layout=grid', `cell=${cell}`, `gap=${gap}`, ...where] : null;
    }
    const isRow = valueOf(node, 'direction') === 'Horizontal';
    const flex = isRow ? 'horizontal_flex' : 'vertical_flex';
    if (!said('direction', 'padding', 'alignment_horizontal', 'alignment_vertical', flex, 'wrap_list')) return null;
    const spread = valueOf(node, flex);
    return [
      `layout=${isRow ? 'row' : 'column'}`, ...(gap === '0' ? [] : [`gap=${gap}`]), ...where,
      ...(spread === 'None' ? [] : [`spread=${spread.replace(/^Space/, '').toLowerCase()}`]), ...(valueOf(node, 'wrap_list') === 'true' ? ['wrap_list=true'] : [])
    ];
  }

  /** One line, or several when it gets too long. */
  line(head, args, pad, isOpen) {
    const end = isOpen ? ':' : '';
    if (!args.length) return [`${head}${isOpen ? '' : '()'}${end}`];
    const whole = `${head}(${args.join(', ')})${end}`;
    if (whole.length <= WIDTH || args.length === 1) return [whole];
    const inner = pad + INDENT + INDENT;
    const lines = [`${head}(`];
    let line = '';
    args.forEach((arg, i) => {
      const part = arg + (i < args.length - 1 ? ',' : '');
      if (line && inner.length + line.length + part.length + 1 > WIDTH) {
        lines.push(inner + line);
        line = part;
      } else line = line ? `${line} ${part}` : part;
    });
    return [...lines, inner + line, `${pad})${end}`];
  }

  script(node, pad) {
    const alone = this.files && this.scriptLines(node, '');
    // Two of the lines are only gaps
    if (alone && alone.length - 2 > SHORT_SCRIPT) return [`${pad}include ${quoteText(this.fileFor(node, [...alone, ...this.inside(node, '')]))}`];
    return [...this.scriptLines(node, pad), ...this.inside(node, pad)];
  }

  /** The game lets elements lie inside of a script. */
  inside(node, pad) {
    const lines = (Array.isArray(node.children) ? node.children : []).flatMap((child) => this.element(child, pad + INDENT));
    return lines.length ? [`${pad}inside:`, ...lines, GAP] : [];
  }

  scriptLines(node, pad) {
    const args = this.head(node);
    if (node.enabled !== undefined && String(node.enabled) !== 'true') args.push(`enabled=${String(node.enabled) === 'false' ? 'false' : 'true'}`);
    const label = this.label(node);
    const out = [GAP, `${pad}script${label}${args.length ? `(${args.join(', ')})` : ''}:`];
    const events = eventsOf(node);
    events.forEach((event, i) => {
      if (i) out.push('');
      let open = '';
      for (const line of printEvent({ ...event, actions: joinAddresses(event.actions) }, { index: this.index }).split('\n')) {
        // The lines of a long text belong to the text
        out.push(open || !line ? line : pad + INDENT + line);
        open = openText(line, open);
      }
    });
    out.push(GAP);
    return out;
  }
}

const toText = (lines) => `${lines.filter((line, i) => line !== GAP || (i && lines[i - 1] !== GAP)).map((line) => (line === GAP ? '' : line)).join('\n').trim()}\n`;

/**
 * What the elements of a list get as `order` when none of them says it: node -> "1". When they
 * have other numbers, or none, the code has to say so.
 */
function numbering(children) {
  const items = children.filter((child) => CLASSES[child.class] && hasPlace(child));
  const isCounted = items.every((item) => item.order === undefined) || items.every((item, i) => String(item.order ?? '') === String(i + 1));
  return new Map(items.map((item, i) => [item, isCounted ? String(i + 1) : 'none']));
}
