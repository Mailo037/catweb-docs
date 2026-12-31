/**
 * CatWeb Text Engine
 *
 * Everything needed to draw Roblox text in a browser:
 *   - Font names ("BuilderSansExtraBold", "GothamBlack", asset IDs) → local CSS stacks + weight.
 *   - Rich text markup → safe HTML.
 *   - TextScaled: the largest text size (max 100) that fits the box with word wrapping.
 *
 * Roblox's text size is the height of one line, not the em size, so glyphs are drawn at
 * TEXT_EM × size inside a line of exactly `size` pixels.
 *
 * Zero external dependencies, zero network requests.
 */

/** Glyph em size relative to Roblox TextSize (which is the line height). */
export const TEXT_EM = 0.82;

/** TextScaled never exceeds this size unless a UITextSizeConstraint says less. */
export const MAX_SCALED_TEXT_SIZE = 100;

/** TextSize used when an element has no font_size. */
export const DEFAULT_TEXT_SIZE = 14;

/** What CatWeb draws text with when font_color is left out. */
export const DEFAULT_TEXT_COLOR = '#000000';

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const MONO = 'ui-monospace, "Cascadia Mono", Consolas, "Roboto Mono", Menlo, "DejaVu Sans Mono", monospace';
const HAND = '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
const ROUND = '"Varela Round", "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif';

/** Font family (lowercase, weight suffix removed) → CSS stack. Only locally installed fonts. */
const FONT_STACKS = {
  sourcesans: `"Source Sans 3", "Source Sans Pro", ${SANS}`,
  buildersans: `"Builder Sans", Inter, ${SANS}`,
  builderextended: `"Builder Extended", Inter, ${SANS}`,
  buildermono: `"Builder Mono", ${MONO}`,
  gotham: `Montserrat, Gotham, Inter, ${SANS}`,
  montserrat: `Montserrat, Gotham, Inter, ${SANS}`,
  arial: 'Arial, "Liberation Sans", Helvetica, sans-serif',
  arimo: 'Arimo, Arial, "Liberation Sans", Helvetica, sans-serif',
  legacy: 'Arial, "Liberation Sans", Helvetica, sans-serif',
  legacyarial: 'Arial, "Liberation Sans", Helvetica, sans-serif',
  roboto: `Roboto, ${SANS}`,
  robotocondensed: '"Roboto Condensed", "Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif',
  robotomono: `"Roboto Mono", ${MONO}`,
  robotoslab: `"Roboto Slab", Rockwell, ${SERIF}`,
  titilliumweb: `"Titillium Web", ${SANS}`,
  ubuntu: `Ubuntu, ${SANS}`,
  oswald: 'Oswald, "Arial Narrow", Impact, sans-serif',
  nunito: `Nunito, ${ROUND}`,
  josefinsans: `"Josefin Sans", "Century Gothic", ${SANS}`,
  jura: `Jura, "Century Gothic", ${SANS}`,
  michroma: `Michroma, "Eurostile Extended", ${SANS}`,
  highway: `"Highway Gothic", "Arial Narrow", ${SANS}`,
  scifi: `Zekton, Michroma, "Century Gothic", ${SANS}`,
  cartoon: '"Comic Neue", "Comic Sans MS", cursive, sans-serif',
  comicneueangular: '"Comic Neue Angular", "Comic Neue", "Comic Sans MS", cursive, sans-serif',
  comicsans: '"Comic Sans MS", "Comic Neue", cursive, sans-serif',
  fredokaone: `"Fredoka One", Fredoka, ${ROUND}`,
  luckiestguy: '"Luckiest Guy", Impact, "Arial Black", sans-serif',
  bangers: 'Bangers, Impact, "Arial Black", sans-serif',
  creepster: 'Creepster, Chiller, Impact, fantasy',
  denkone: `"Denk One", ${SANS}`,
  arcade: `"Press Start 2P", ${MONO}`,
  code: `Inconsolata, ${MONO}`,
  specialelite: '"Special Elite", "Courier New", monospace',
  permanentmarker: `"Permanent Marker", "Marker Felt", ${HAND}`,
  patrickhand: `"Patrick Hand", ${HAND}`,
  indieflower: `"Indie Flower", ${HAND}`,
  amaticsc: `"Amatic SC", ${HAND}`,
  kalam: `Kalam, ${HAND}`,
  antique: 'Romanesco, "Book Antiqua", Palatino, serif',
  bodoni: `"Libre Baskerville", "Bodoni MT", ${SERIF}`,
  garamond: `"EB Garamond", Garamond, ${SERIF}`,
  merriweather: `Merriweather, ${SERIF}`,
  fantasy: `"Balthazar", Papyrus, ${SERIF}`,
  grenzegotisch: `"Grenze Gotisch", "Old English Text MT", ${SERIF}`,
  sarpanch: `Sarpanch, "Eurostile Extended", ${SANS}`,
  // Marketplace families, which exports store as an asset ID
  16658221428: `"Builder Sans", Inter, ${SANS}`,
  16658237174: `"Builder Extended", Inter, ${SANS}`,
  16658246179: `"Builder Mono", ${MONO}`,
  12187365364: `Inter, ${SANS}`,
  12187370747: `"Noto Sans", ${SANS}`,
  11598121416: `"Open Sans", ${SANS}`,
  11598289817: `Lato, ${SANS}`,
  11702779409: `Poppins, ${SANS}`,
  11702779517: `Montserrat, ${SANS}`,
  11702779240: `Raleway, ${SANS}`,
  16658254058: 'Arimo, Arial, "Liberation Sans", Helvetica, sans-serif',
  12187365977: `Rubik, ${SANS}`,
  12187373327: `"Work Sans", ${SANS}`,
  12187372629: `Mulish, ${SANS}`,
  12187363368: `"Nunito Sans", ${SANS}`,
  12187371324: `Quicksand, ${ROUND}`,
  12187368625: `"Roboto Slab", Rockwell, ${SERIF}`,
  12187374765: `"Playfair Display", ${SERIF}`,
  12187365769: `"Libre Baskerville", ${SERIF}`,
  12187362578: `"Sono Monospace", ${MONO}`,
  12187374537: `Sono, ${MONO}`,
  12187371840: `Silkscreen, ${MONO}`,
  12187375716: `"Finger Paint", ${HAND}`,
  12187367362: `Pacifico, ${HAND}`,
  8764312106: `"Dancing Script", ${HAND}`,
  8836875837: `Lobster, ${HAND}`
};

/** Weight suffixes in Roblox font names, longest first. */
const WEIGHT_SUFFIXES = [
  ['extrabold', 800], ['extralight', 200], ['semibold', 600], ['medium', 500],
  ['regular', 400], ['black', 900], ['heavy', 900], ['light', 300], ['bold', 700], ['thin', 100]
];

const WEIGHTS = Object.fromEntries(WEIGHT_SUFFIXES);

/**
 * Splits a Roblox font name (or asset ID) into a CSS family, weight and style.
 *
 * @param {string} [name]
 * @returns {{ family: string, weight: number|null, italic: boolean }}
 */
export function resolveFont(name) {
  let key = String(name || 'SourceSans').toLowerCase().replace(/^rbxasset(id)?:\/\/(fonts\/families\/)?/, '')
    .replace(/\.json$/, '').replace(/[^a-z0-9]/g, '');
  let italic = false;
  let weight = null;
  if (!FONT_STACKS[key] && key.endsWith('italic')) {
    italic = true;
    key = key.slice(0, -6);
  }
  if (!FONT_STACKS[key]) {
    for (const [suffix, value] of WEIGHT_SUFFIXES) {
      if (key.endsWith(suffix) && key.length > suffix.length) {
        weight = value;
        key = key.slice(0, -suffix.length);
        break;
      }
    }
  }
  return { family: FONT_STACKS[key] || SANS, weight, italic };
}

/**
 * CSS font-weight for a CatWeb font_weight. Names CSS already knows ("Bold") pass through;
 * the others ("ExtraBold", "Heavy", …) become numbers, which is the only form CSS accepts.
 * A weight that is part of the font name applies when font_weight is absent or "Regular".
 *
 * @param {string} [fontWeight]
 * @param {number|null} [nameWeight]
 * @returns {string}
 */
export function fontWeightToCss(fontWeight, nameWeight = null) {
  const raw = String(fontWeight ?? '').trim();
  const known = raw.toLowerCase();
  if (raw === '' || (known === 'regular' && nameWeight)) return nameWeight ? String(nameWeight) : '';
  if (known === 'bold') return raw;
  if (WEIGHTS[known]) return String(WEIGHTS[known]);
  return /^[1-9]\d{2}$/.test(raw) ? raw : '';
}

/* ============================================================
 * RICH TEXT
 * ============================================================ */

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

function decodeEntities(s) {
  return s.replace(/&(lt|gt|quot|apos|amp);/gi, (_, name) => ENTITIES[name.toLowerCase()]);
}

/** Only plain colours reach a style attribute: #hex, rgb(…) or a colour name. */
function safeColor(value) {
  const v = decodeEntities(String(value || '')).trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return v;
  if (/^[0-9a-f]{6}$/i.test(v)) return `#${v}`;
  if (/^rgba?\(\s*[\d.]+%?(\s*,\s*[\d.]+%?){2,3}\s*\)$/i.test(v)) return v;
  if (/^[a-z]{3,20}$/i.test(v)) return v;
  return null;
}

function parseAttributes(src) {
  const attrs = {};
  const re = /([a-z]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
  let m;
  while ((m = re.exec(src)) !== null) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
  return attrs;
}

function fontStyle(attrs) {
  const css = [];
  const color = safeColor(attrs.color);
  if (color) css.push(`color:${color}`);
  const size = parseFloat(attrs.size);
  if (size > 0) css.push(`font-size:${round(size * TEXT_EM)}px`, `line-height:${round(1 / TEXT_EM)}`);
  const face = attrs.face || (attrs.family ? attrs.family.replace(/^.*\//, '') : '');
  if (face) {
    const font = resolveFont(face);
    css.push(`font-family:${font.family.replace(/"/g, "'")}`);
    if (font.weight) css.push(`font-weight:${font.weight}`);
  }
  const weight = fontWeightToCss(attrs.weight);
  if (weight) css.push(`font-weight:${weight.toLowerCase()}`);
  const transparency = parseFloat(attrs.transparency);
  if (transparency > 0) css.push(`opacity:${round(1 - Math.min(1, transparency))}`);
  return css.join(';');
}

function round(n) {
  return Number(n.toFixed(3));
}

const RICH_TAGS = {
  b: () => ['<b>', '</b>'],
  i: () => ['<i>', '</i>'],
  u: () => ['<u>', '</u>'],
  s: () => ['<s>', '</s>'],
  uc: () => ['<span style="text-transform:uppercase">', '</span>'],
  uppercase: () => ['<span style="text-transform:uppercase">', '</span>'],
  sc: () => ['<span style="font-variant:small-caps">', '</span>'],
  smallcaps: () => ['<span style="font-variant:small-caps">', '</span>'],
  font: (attrs) => {
    const css = fontStyle(attrs);
    return [css ? `<span style="${css}">` : '<span>', '</span>'];
  },
  stroke: (attrs) => {
    const color = safeColor(attrs.color) || '#000000';
    const width = Math.max(0, parseFloat(attrs.thickness) || 1) * 2;
    return [`<span style="-webkit-text-stroke:${width}px ${color};paint-order:stroke fill">`, '</span>'];
  },
  mark: (attrs) => {
    const color = safeColor(attrs.color) || '#ffff00';
    return [`<span style="background:${color}">`, '</span>'];
  }
};

/**
 * Splits rich text into its characters and tags. Everything that isn't a known tag is text,
 * unclosed tags are closed, and stray closing tags are dropped.
 * @returns {Array<{ text: string }|{ br: true }|{ open: string, attrs: object }|{ close: string }>}
 */
function parseRichText(source) {
  const src = String(source).replace(/<!--[\s\S]*?-->/g, '');
  const parts = [];
  const open = [];
  const addText = (from, to) => { if (to > from) parts.push({ text: decodeEntities(src.slice(from, to)) }); };
  const re = /<(\/?)([a-z]+)((?:\s+[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))*)\s*(\/?)>/gi;
  let last = 0;
  let m;
  while ((m = re.exec(src)) !== null) {
    const name = m[2].toLowerCase();
    if (name !== 'br' && !Object.prototype.hasOwnProperty.call(RICH_TAGS, name)) continue;
    addText(last, m.index);
    last = re.lastIndex;
    if (name === 'br') {
      parts.push({ br: true });
    } else if (m[1]) {
      const at = open.lastIndexOf(name);
      if (at !== -1) for (const tag of open.splice(at).reverse()) parts.push({ close: tag });
    } else {
      parts.push({ open: name, attrs: parseAttributes(m[3]) });
      if (m[4]) parts.push({ close: name });
      else open.push(name);
    }
  }
  addText(last, src.length);
  for (const tag of open.reverse()) parts.push({ close: tag });
  return parts;
}

/**
 * Turns Roblox rich text into safe HTML.
 *
 * @param {string} text
 * @returns {string}
 */
export function renderRichText(text) {
  if (!text) return '';
  const closing = [];
  return parseRichText(text).map((part) => {
    if (part.text !== undefined) return escapeHtml(part.text);
    if (part.br) return '<br>';
    if (part.close) return closing.pop();
    const [start, end] = RICH_TAGS[part.open](part.attrs);
    closing.push(end);
    return start;
  }).join('');
}

/** How tags change the font text is measured with. Sizes stay out of it: they don't scale. */
const FONT_TAGS = {
  b: (font) => ({ ...font, weight: 700 }),
  i: (font) => ({ ...font, style: 'italic' }),
  font: (font, attrs) => {
    const name = attrs.face || (attrs.family ? attrs.family.replace(/^.*\//, '') : '');
    const face = name ? resolveFont(name) : null;
    return { ...font, family: face?.family ?? font.family, weight: fontWeightToCss(attrs.weight).toLowerCase() || face?.weight || font.weight };
  }
};
for (const tag of ['uc', 'uppercase', 'sc', 'smallcaps']) FONT_TAGS[tag] = (font) => ({ ...font, isUpper: true });

/**
 * The visible text of a rich text string in pieces of one font each, for fitTextSize.
 * @param {string} text
 * @param {{ style: string, weight: string|number, family: string }} baseFont
 * @returns {Array<{ text: string, font: string }>}
 */
export function richTextPieces(text, baseFont) {
  const fonts = [baseFont];
  const pieces = [];
  for (const part of parseRichText(text)) {
    const font = fonts[fonts.length - 1];
    if (part.open) fonts.push(FONT_TAGS[part.open]?.(font, part.attrs) ?? font);
    else if (part.close) fonts.pop();
    else pieces.push({ text: part.br ? '\n' : (font.isUpper ? part.text.toUpperCase() : part.text), font: cssFont(font) });
  }
  return pieces;
}

/** CSS font with a place for the size, see measureEm. */
export function cssFont({ style, weight, family }) {
  return `${style || 'normal'} ${weight || 400} {size} ${family}`;
}

/** The characters a rich text string shows, for measuring. */
export function stripRichText(text) {
  return decodeEntities(String(text ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(b|i|u|s|uc|uppercase|sc|smallcaps|font|stroke|mark)(\s[^>]*)?>/gi, ''));
}

/* ============================================================
 * TEXT SCALED
 * ============================================================ */

let measureContext;
const widthCache = new Map();

function getMeasureContext() {
  if (measureContext !== undefined) return measureContext;
  measureContext = null;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      measureContext = document.createElement('canvas').getContext?.('2d') || null;
      // The page moves letters closer to the space next to them, a canvas only when it is told to
      if (measureContext) measureContext.fontKerning = 'normal';
    } catch { /* no canvas in this environment */ }
  }
  return measureContext;
}

/**
 * Width of `text` in em units for a CSS font ("italic 700 {size} Arial"; {size} is filled in).
 * Falls back to an average glyph width where there is no canvas (Node).
 */
function measureEm(text, font) {
  if (!text) return 0;
  const cacheKey = `${font}\u0000${text}`;
  const cached = widthCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const ctx = getMeasureContext();
  let em;
  if (ctx && typeof ctx.measureText === 'function') {
    ctx.font = font.replace('{size}', '100px');
    em = ctx.measureText(text).width / 100;
  } else {
    em = [...text].length * 0.55;
  }
  if (widthCache.size > 20000) widthCache.clear();
  widthCache.set(cacheKey, em);
  return em;
}

/**
 * The words in each line, in em: how wide each is, and the gap before it when it follows another
 * one. A word can consist of several pieces.
 */
function splitWords(pieces, space) {
  const lines = [[]];
  let isInWord = false;
  let closer = 0; // how much the space moves to the word before it
  for (const { text, font } of pieces) {
    for (const part of text.split(/(\n|[ \t]+)/)) {
      if (part === '') continue;
      const line = lines[lines.length - 1];
      if (part === '\n') lines.push([]);
      else if (!/[ \t]/.test(part)) {
        const width = measureEm(part, font);
        const ownSpace = measureEm(' ', font);
        if (isInWord) line[line.length - 1].width += width;
        else line.push({ width, gap: space + closer + measureEm(` ${part}`, font) - width - ownSpace });
        closer = measureEm(`${part} `, font) - width - ownSpace;
        isInWord = true;
        continue;
      }
      isInWord = false;
    }
  }
  return lines;
}

/**
 * Text of one line, cut the way CatWeb does it without `wrap`: after a whole word, with "…".
 *
 * @param {string} text
 * @param {number} width - Pixels there are
 * @param {string} font - CSS font, see cssFont
 * @param {number} size - Text size (line height in px)
 * @returns {string}
 */
export function cutAtWord(text, width, font, size) {
  const fits = (part) => measureEm(part, font) * size * TEXT_EM <= width + 0.5;
  return text.split('\n').map((line) => {
    if (fits(line)) return line;
    const ends = [...line.matchAll(/\S+/g)].map((word) => word.index + word[0].length);
    const end = ends.reverse().find((at) => fits(`${line.slice(0, at)}…`));
    if (end) return `${line.slice(0, end)}…`;
    // Not even the first word fits
    const letters = [...line.trimStart()];
    while (letters.length > 1 && !fits(`${letters.join('')}…`)) letters.pop();
    return `${letters.join('')}…`;
  }).join('\n');
}

/**
 * Largest whole text size (line height in px) at which `text` fits width × height,
 * wrapping between words like Roblox's TextScaled.
 *
 * @param {string|Array<{ text: string, font: string }>} text - Plain text, or richTextPieces
 * @param {number} width
 * @param {number} height
 * @param {{ font?: string, minSize?: number, maxSize?: number, lineHeight?: number, slack?: number }} [options]
 *   `slack` is how many pixels a line may be too wide
 * @returns {number}
 */
export function fitTextSize(text, width, height, options = {}) {
  const min = Math.max(1, Math.floor(options.minSize ?? 1));
  const max = Math.max(min, Math.floor(options.maxSize ?? MAX_SCALED_TEXT_SIZE));
  if (!(width > 0) || !(height > 0)) return min;

  const font = options.font || `{size} ${SANS}`;
  const lineHeight = options.lineHeight > 0 ? options.lineHeight : 1;
  const space = measureEm(' ', font);
  const paragraphs = splitWords(Array.isArray(text) && text.length > 0 ? text : [{ text: String(text || ' '), font }], space);
  const widest = Math.max(0, ...paragraphs.flat().map((word) => word.width));
  const maxWidth = width + (options.slack ?? 0);

  const fits = (size) => {
    const em = size * TEXT_EM;
    if (widest * em > maxWidth) return false;
    let lines = 0;
    for (const words of paragraphs) {
      lines++;
      let x = 0;
      for (const { width: w, gap } of words) {
        const next = x === 0 ? w : x + gap + w;
        if (x > 0 && next * em > maxWidth) {
          lines++;
          x = w;
        } else {
          x = next;
        }
      }
      // The space of line_height is between the lines, not above the first or below the last
      if (((lines - 1) * lineHeight + 1) * size > height + 0.5) return false;
    }
    return true;
  };

  let low = min;
  let high = Math.max(min, Math.min(max, Math.floor(height)));
  let best = min;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (fits(mid)) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}
