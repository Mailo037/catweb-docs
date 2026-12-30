/**
 * CatWeb Styling Modifiers Engine
 *
 * Implements Roblox GUI styling modifiers:
 *   - UICorner: border-radius calculation from UDim (pills 9999px, percentage, pixel offsets)
 *   - UIStroke: border and contextual text outlines (box-shadow, so it follows border-radius)
 *   - UIGradient: linear gradients multiplied with the colour underneath
 *   - UIShadow: drop shadow
 *
 * Compatible with modern browsers and Node.js.
 * Zero external dependencies.
 */

import { parseUDim, parseUDim2 } from './coordinates.js';
import { DEFAULT_TEXT_COLOR } from './text.js';

/**
 * Converts a hex color string to rgba format with the given alpha transparency.
 *
 * @param {string} hex - Hex color string (#fff, #ffffff, or without #)
 * @param {number} [alpha=1] - Alpha value (0.0 to 1.0)
 * @returns {string} CSS rgba() string or original hex if alpha is 1
 */
export function hexToRgba(hex, alpha = 1) {
  if (!hex || typeof hex !== 'string') return `rgba(0, 0, 0, ${alpha})`;
  let cleanHex = hex.trim().replace(/^#/, '');

  if (cleanHex.length === 3) {
    cleanHex = cleanHex.split('').map(c => c + c).join('');
  }

  if (cleanHex.length === 6) {
    const r = parseInt(cleanHex.slice(0, 2), 16);
    const g = parseInt(cleanHex.slice(2, 4), 16);
    const b = parseInt(cleanHex.slice(4, 6), 16);
    const a = Math.max(0, Math.min(1, parseFloat(alpha) || 0));
    if (a >= 1) return `#${cleanHex}`;
    return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`;
  }

  return hex;
}

/**
 * Parses a ColorSequence string or array.
 * e.g. '[[0,"#3b82f6"],[1,"#1d4ed8"]]' or [[0, "#3b82f6"], [1, "#1d4ed8"]]
 *
 * @param {string|Array} input
 * @returns {Array<[number, string]>} Array of [position, hexColor] stops
 */
export function parseColorSequence(input) {
  if (!input) return [[0, '#ffffff'], [1, '#ffffff']];
  if (Array.isArray(input)) return input;

  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Manual regex fallback if not standard JSON
      const stops = [];
      const regex = /\[\s*([\d.]+)\s*,\s*["']?([#a-zA-Z0-9]+)["']?\s*\]/g;
      let m;
      while ((m = regex.exec(input)) !== null) {
        stops.push([parseFloat(m[1]), m[2].startsWith('#') ? m[2] : `#${m[2]}`]);
      }
      if (stops.length > 0) return stops;
    }
  }

  return [[0, '#ffffff'], [1, '#ffffff']];
}

/**
 * Parses a NumberSequence string or array (used for transparency stops).
 * e.g. '[[0, 0], [1, 0.5]]'
 *
 * @param {string|Array} input
 * @returns {Array<[number, number]>} Array of [position, numberValue] stops
 */
export function parseNumberSequence(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;

  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      const stops = [];
      const regex = /\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]/g;
      let m;
      while ((m = regex.exec(input)) !== null) {
        stops.push([parseFloat(m[1]), parseFloat(m[2])]);
      }
      return stops;
    }
  }
  return [];
}

/** Parses a colour into [r, g, b]; anything unreadable is white (neutral for multiplying). */
function toRgb(color) {
  let hex = String(color ?? '').trim().replace(/^#/, '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  if (!/^[0-9a-f]{6}/i.test(hex)) return [255, 255, 255];
  return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
}

function toHex(rgb) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

/** CSS length for a corner radius UDim. `minSide` (px) resolves the scale part exactly. */
function radiusToCss(value, minSide) {
  const u = parseUDim(value);
  if (minSide > 0) return `${Number(Math.max(0, u.scale * minSide + u.offset).toFixed(2))}px`;
  if (u.scale >= 1) return '9999px';
  if (u.scale > 0 && u.offset === 0) return `${u.scale * 100}%`;
  if (u.scale > 0) return `calc(${u.scale * 100}% + ${u.offset}px)`;
  return `${Math.max(0, u.offset)}px`;
}

/** Does this corner's radius depend on the size of its parent (and so on layout)? */
export function cornerNeedsSize(cornerNode) {
  return CORNER_KEYS.concat('radius').some((key) => {
    const { scale } = parseUDim(cornerNode?.[key]);
    return scale > 0 && scale < 1;
  });
}

const CORNER_KEYS = ['radius_top_left', 'radius_top_right', 'radius_bottom_right', 'radius_bottom_left'];

/**
 * Applies Roblox UICorner modifier to a DOM element.
 *
 * Parses UDim radius:
 *   - Scale >= 1: full pill / circle (border-radius: 9999px)
 *   - Scale > 0: percentage (border-radius: 50%), replaced by exact pixels once `minSide`
 *     is known, because Roblox measures the scale against the shorter side only
 *   - Offset only: pixel value (border-radius: 8px)
 * radius_top_left / _top_right / _bottom_left / _bottom_right override single corners.
 *
 * @param {HTMLElement} domElement
 * @param {object} cornerNode - UICorner element node
 * @param {number} [minSide] - Shorter side of the parent in pixels
 */
export function applyUICorner(domElement, cornerNode, minSide = 0) {
  if (!domElement || !cornerNode) return;
  const base = cornerNode.radius ?? '0,8';
  const corners = CORNER_KEYS.map(key => radiusToCss(cornerNode[key] ?? base, minSide));
  domElement.style.borderRadius = corners.every(c => c === corners[0]) ? corners[0] : corners.join(' ');
}

/**
 * Thickness of a UIStroke in pixels. stroke_sizing_mode "ScaledSize" makes it a fraction of
 * the parent's shorter side (of the text size for text outlines).
 *
 * @param {object} strokeNode
 * @param {number} [reference] - Shorter side or text size in pixels
 */
export function strokeThickness(strokeNode, reference = 0) {
  const raw = parseFloat(strokeNode?.stroke_thickness);
  const thickness = Number.isFinite(raw) ? Math.max(0, raw) : 1;
  if (strokeNode?.stroke_sizing_mode === 'ScaledSize') {
    return Number((thickness * Math.max(0, reference)).toFixed(2));
  }
  return thickness;
}

function strokeColor(strokeNode) {
  const transparency = parseFloat(strokeNode.stroke_transparency) || 0;
  const color = strokeNode.stroke_color || '#000000';
  return transparency > 0 ? hexToRgba(color, 1 - transparency) : color;
}

/**
 * box-shadow layers that draw a border UIStroke. Roblox strokes sit outside the element
 * unless stroke_position says "Inner" or "Center"; box-shadow keeps layout untouched and
 * follows the corner radius.
 *
 * @param {object} strokeNode
 * @param {number} [minSide]
 * @returns {string[]}
 */
export function strokeToShadows(strokeNode, minSide = 0) {
  const t = strokeThickness(strokeNode, minSide);
  const color = strokeColor(strokeNode);
  if (strokeNode.stroke_position === 'Inner') return [`inset 0 0 0 ${t}px ${color}`];
  if (strokeNode.stroke_position === 'Center') return [`0 0 0 ${t / 2}px ${color}`, `inset 0 0 0 ${t / 2}px ${color}`];
  return [`0 0 0 ${t}px ${color}`];
}

/**
 * box-shadow layer for a UIShadow.
 *
 * @param {object} shadowNode
 * @returns {string}
 */
export function shadowToCss(shadowNode) {
  const offset = parseUDim2(shadowNode.shadow_offset);
  const spread = parseUDim2(shadowNode.shadow_spread);
  const blur = Math.max(0, parseUDim(shadowNode.blur_radius ?? '0,0').offset);
  const transparency = parseFloat(shadowNode.shadow_transparency) || 0;
  const color = hexToRgba(shadowNode.shadow_color || '#000000', 1 - transparency);
  return `${offset.offsetX}px ${offset.offsetY}px ${blur}px ${Math.max(spread.offsetX, spread.offsetY)}px ${color}`;
}

/**
 * Applies Roblox UIStroke modifier to a DOM element.
 *
 *   - "Border": outline around the box (box-shadow, so geometry and corners are kept).
 *   - "Contextual" on text: outline around the glyphs. CSS centres the stroke on the glyph
 *     edge, so it is drawn twice as wide and behind the fill, which leaves `thickness`
 *     pixels visible outside like in Roblox.
 *
 * @param {HTMLElement} domElement
 * @param {object} strokeNode - UIStroke element node
 * @param {number} [reference] - Shorter side (Border) or text size (Contextual) in pixels
 */
export function applyUIStroke(domElement, strokeNode, reference = 0) {
  if (!domElement || !strokeNode) return;
  if (strokeNode.stroke_mode === 'Contextual') {
    const value = `${strokeThickness(strokeNode, reference) * 2}px ${strokeColor(strokeNode)}`;
    domElement.style.WebkitTextStroke = value;
    domElement.style.paintOrder = 'stroke fill';
    domElement.style.strokeLinejoin = strokeNode.stroke_type === 'Miter' ? 'miter' : (strokeNode.stroke_type === 'Bevel' ? 'bevel' : 'round');
  } else {
    domElement.style.boxShadow = strokeToShadows(strokeNode, reference).join(', ');
  }
}

/** Value of a [position, value] sequence at `p`, from the left or right side of a hard stop. */
function sampleSequence(stops, p, side, mix) {
  const exact = stops.filter(s => s[0] === p);
  if (exact.length > 0) return side === 'left' ? exact[0][1] : exact[exact.length - 1][1];
  let before = null;
  let after = null;
  for (const s of stops) {
    if (s[0] < p) before = s;
    else if (!after) after = s;
  }
  if (!before) return after[1];
  if (!after) return before[1];
  return mix(before[1], after[1], (p - before[0]) / (after[0] - before[0]));
}

/**
 * CSS linear-gradient for a UIGradient. Roblox multiplies the gradient with the colour it
 * covers and combines both transparencies, so those are inputs here.
 *
 * Roblox gradient rotation 0° runs left to right; CSS calls that 90°.
 *
 * @param {object} gradientNode - UIGradient element node
 * @param {string} [baseColor="#ffffff"] - Colour under the gradient
 * @param {number|string} [baseTransparency=0]
 * @returns {string}
 */
export function gradientToCss(gradientNode, baseColor = '#ffffff', baseTransparency = 0) {
  const clean = (stops) => stops
    .filter(s => Array.isArray(s) && Number.isFinite(Number(s[0])))
    .map(s => [Math.max(0, Math.min(1, Number(s[0]))), s[1]])
    .sort((a, b) => a[0] - b[0]);
  let colors = clean(parseColorSequence(gradientNode?.gradient_color)).map(([p, c]) => [p, toRgb(c)]);
  let alphas = clean(parseNumberSequence(gradientNode?.gradient_transparency)).map(([p, t]) => [p, Number(t) || 0]);
  if (colors.length === 0) colors = [[0, [255, 255, 255]]];
  if (alphas.length === 0) alphas = [[0, 0]];

  const base = toRgb(baseColor || '#ffffff');
  const baseAlpha = 1 - Math.max(0, Math.min(1, parseFloat(baseTransparency) || 0));
  const mixNumber = (a, b, t) => a + (b - a) * t;
  const mixColor = (a, b, t) => a.map((v, i) => mixNumber(v, b[i], t));

  const degrees = parseFloat(gradientNode?.rotation) || 0;
  const cssAngle = Number(((((degrees + 90) % 360) + 360) % 360).toFixed(2));
  const [ox, oy] = String(gradientNode?.gradient_offset ?? '0,0').split(',').map(v => parseFloat(v) || 0);
  const rad = degrees * Math.PI / 180;
  const shift = (ox * Math.cos(rad) + (oy || 0) * Math.sin(rad)) * 100;

  const positions = [...new Set([0, 1, ...colors.map(s => s[0]), ...alphas.map(s => s[0])])].sort((a, b) => a - b);
  const stops = [];
  for (const p of positions) {
    for (const side of ['left', 'right']) {
      const rgb = sampleSequence(colors, p, side, mixColor).map((v, i) => v * base[i] / 255);
      const alpha = (1 - sampleSequence(alphas, p, side, mixNumber)) * baseAlpha;
      const stop = `${hexToRgba(toHex(rgb), alpha)} ${Number((p * 100 + shift).toFixed(2))}%`;
      if (stops[stops.length - 1] !== stop) stops.push(stop);
    }
  }
  return `linear-gradient(${cssAngle}deg, ${stops.join(', ')})`;
}

/**
 * Applies Roblox UIGradient modifier to a DOM element's background.
 *
 * @param {HTMLElement} domElement
 * @param {object} gradientNode - UIGradient element node
 * @param {string} [baseColor]
 * @param {number|string} [baseTransparency]
 */
export function applyUIGradient(domElement, gradientNode, baseColor, baseTransparency) {
  if (!domElement || !gradientNode) return;
  domElement.style.backgroundImage = gradientToCss(gradientNode, baseColor, baseTransparency);
}

/**
 * Applies background color and background transparency according to Roblox GUI semantics.
 * In Roblox GUI, BackgroundTransparency (0 = fully opaque, 1 = fully invisible) controls ONLY
 * the background fill of the specific GuiObject. It NEVER applies CSS opacity or affects
 * any child elements or child text.
 *
 * @param {HTMLElement} domElement
 * @param {string|undefined} bgColor - Hex or CSS color string (white when left out)
 * @param {string|number|undefined} bgTrans - Transparency scalar (0.0 = opaque, 1.0 = invisible)
 */
export function applyBackgroundStyling(domElement, bgColor, bgTrans) {
  if (!domElement || !domElement.style) return;

  if (bgTrans !== undefined && bgTrans !== null && bgTrans !== '') {
    const trans = Math.max(0, Math.min(1, parseFloat(bgTrans) || 0));
    if (trans >= 1) {
      domElement.style.backgroundColor = 'transparent';
    } else if (trans <= 0) {
      domElement.style.backgroundColor = bgColor || '#ffffff';
    } else {
      const baseColor = bgColor || '#ffffff';
      domElement.style.backgroundColor = hexToRgba(baseColor, 1 - trans);
    }
  } else {
    domElement.style.backgroundColor = bgColor || '#ffffff';
  }
}

/**
 * Applies text/font color and text transparency according to Roblox GUI semantics.
 * In Roblox GUI, TextTransparency (0 = fully opaque, 1 = fully invisible) controls ONLY
 * the text color of the specific element. It NEVER affects child elements or backgrounds.
 *
 * @param {HTMLElement} domElement
 * @param {string|undefined} fontColor - Hex or CSS color string
 * @param {string|number|undefined} fontTrans - Transparency scalar (0.0 = opaque, 1.0 = invisible)
 */
export function applyTextStyling(domElement, fontColor, fontTrans) {
  if (!domElement || !domElement.style) return;

  if (fontTrans !== undefined && fontTrans !== null && fontTrans !== '') {
    const trans = Math.max(0, Math.min(1, parseFloat(fontTrans) || 0));
    if (trans >= 1) {
      domElement.style.color = 'transparent';
    } else if (trans <= 0) {
      domElement.style.color = fontColor || DEFAULT_TEXT_COLOR;
    } else {
      const baseColor = fontColor || DEFAULT_TEXT_COLOR;
      domElement.style.color = hexToRgba(baseColor, 1 - trans);
    }
  } else {
    domElement.style.color = fontColor || DEFAULT_TEXT_COLOR;
  }
}

/**
 * Applies Roblox UIPadding modifier to a DOM element.
 *
 * @param {HTMLElement} domElement
 * @param {object} paddingNode - UIPadding element node
 */
export function applyUIPadding(domElement, paddingNode) {
  if (!domElement || !paddingNode || !domElement.style) return;
  const parseSide = (val) => {
    if (!val && val !== 0) return '0px';
    try {
      const u = parseUDim(val);
      return `calc(${u.scale * 100}% + ${u.offset}px)`;
    } catch {
      return '0px';
    }
  };

  domElement.style.paddingTop = parseSide(paddingNode.top);
  domElement.style.paddingBottom = parseSide(paddingNode.bottom);
  domElement.style.paddingLeft = parseSide(paddingNode.left);
  domElement.style.paddingRight = parseSide(paddingNode.right);
  domElement.style.boxSizing = 'border-box';
}


