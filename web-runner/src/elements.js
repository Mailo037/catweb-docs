/**
 * CatWeb Visual Elements Engine & DOM Factory
 *
 * Draws CatWeb elements as DOM nodes with Roblox GUI semantics:
 *   - Frame, ScrollingFrame (auto or UDim2 canvas), TextLabel, TextButton, TextBox,
 *     ImageLabel, ImageButton, the ?link / ?transfer / ?avataritem subtypes, and Folder
 *     (invisible, but its children are drawn).
 *   - Layout modifiers (list, grid, padding, flex item) and constraints.
 *   - Styling modifiers (corner, stroke, gradient, shadow).
 *
 * Every element is styled by small `update*` passes that read its JSON node and can run
 * again at any time. Scripts and the editor change the node and call
 * `refreshElement(el, key)`, so a live change always looks like a fresh render.
 *
 * What CSS can't express (TextScaled, corner radius relative to the shorter side, …) is
 * finished by one shared ResizeObserver, see "SIZE-DEPENDENT STYLES".
 *
 * Compatible with modern browsers and Node.js (via Mock DOM).
 * Zero external dependencies.
 */

import { getActiveDocument } from './dom.js';
import { parseUDim, parseUDim2, parseNumber, parseVector2, formatUDimCss, anchorToCss, isUDim2, isUDim } from './coordinates.js';
import {
  extractModifiers,
  isVisualClass,
  resolveListLayoutStyles,
  resolveGridLayoutStyles,
  resolveFlexItemStyles,
  resolveSizeConstraintStyles,
  largestSize
} from './layout.js';
import {
  applyUICorner,
  applyUIStroke,
  applyUIPadding,
  applyBackgroundStyling,
  applyTextStyling,
  cornerNeedsSize,
  cornerRadii,
  gradientNeedsSize,
  gradientToCss,
  hexToRgba,
  plainColor,
  shadowNeedsLayer,
  shadowToCss,
  shadowToLayer,
  strokeNeedsRing,
  strokeToRing,
  strokeToShadows
} from './styling.js';
import { resolveRobloxAsset } from './assets.js';
import { robloxImage } from './roblox_images.js';
import {
  DEFAULT_TEXT_COLOR,
  DEFAULT_TEXT_SIZE,
  MAX_SCALED_TEXT_SIZE,
  TEXT_EM,
  cssFont,
  cutAtWord,
  fitTextSize,
  fontWeightToCss,
  renderRichText,
  resolveFont,
  richTextPieces
} from './text.js';

export { getActiveDocument, renderRichText };

/**
 * What the renderer knows about each DOM element it created:
 *   node      CatWeb JSON node
 *   parentEl  element (or page container) it was rendered into
 *   host      inner element that holds the children: the canvas of a ScrollingFrame with a UDim2
 *             canvas, or what cuts them off in a frame with rounded corners
 *   textEl    <span> / <input> with the text
 *   mods      modifiers found in node.children
 */
const elementInfo = new WeakMap();

const TEXT_CLASSES = new Set(['TextLabel', 'TextButton', 'TextBox']);
const IMAGE_CLASSES = new Set(['ImageLabel', 'ImageButton']);

const baseClassOf = (node) => String(node?.class ?? '').trim().split('?')[0];
const isTrue = (v) => v === 'true' || v === true;
const isFalse = (v) => v === 'false' || v === false;
/** Everything that isn't a number makes the text fill its element. */
const isScaled = (node) => node.font_size !== undefined && Number.isNaN(parseFloat(node.font_size));

/**
 * JSON node behind a rendered element.
 * @param {HTMLElement} el
 * @returns {object|null}
 */
export function getElementNode(el) {
  return (el && elementInfo.get(el)?.node) || null;
}

/** Element that holds the children of `el`. */
export function getChildHost(el) {
  return elementInfo.get(el)?.host || el;
}

function setStyles(el, styles) {
  for (const [key, value] of Object.entries(styles)) {
    el.style[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
  }
}

/* ============================================================
 * GEOMETRY
 * ============================================================ */

function autoAxes(size) {
  const s = String(size ?? '');
  return {
    x: s === 'auto' || s === 'auto_x' || s === 'auto_xy',
    y: s === 'auto' || s === 'auto_y' || s === 'auto_xy'
  };
}

/**
 * How the parent arranges this element: 'flex' (UIListLayout), 'grid' (UIGridLayout),
 * 'stack' (auto-sized parent without a layout) or 'absolute'. A Folder in between takes no
 * part in the layout, and its children ignore the layout of the element around it.
 */
function layoutContext(info) {
  let parentEl = info.parentEl;
  let inFolder = false;
  while (parentEl) {
    const parent = elementInfo.get(parentEl);
    if (!parent) return { type: 'absolute', parent: null };
    if (baseClassOf(parent.node) !== 'Folder') {
      return { type: inFolder ? 'absolute' : (parent.layoutType || 'absolute'), parent, parentEl };
    }
    inFolder = true;
    parentEl = parent.parentEl;
  }
  return { type: 'absolute', parent: null };
}

/**
 * Elements with a negative size are drawn from the other side of their position. CSS has no such
 * size, so this gives the same box with a positive one.
 */
function withoutNegative(node, size) {
  const flips = (scale, offset) => scale <= 0 && offset <= 0 && scale + offset < 0;
  const [x, y] = [flips(size.scaleX, size.offsetX), flips(size.scaleY, size.offsetY)];
  if (!x && !y) return { size, anchor: node.anchor };
  const anchor = parseVector2(node.anchor);
  return {
    size: {
      scaleX: x ? -size.scaleX : size.scaleX,
      offsetX: x ? -size.offsetX : size.offsetX,
      scaleY: y ? -size.scaleY : size.scaleY,
      offsetY: y ? -size.offsetY : size.offsetY
    },
    anchor: `${x ? 1 - anchor.x : anchor.x},${y ? 1 - anchor.y : anchor.y}`
  };
}

/** UDim2 of an absolute child inside a UIPadding, expressed against the unpadded parent. */
function insetByPadding(u, padding, isPosition) {
  if (!padding) return u;
  const side = (key) => parseUDim(padding[key]);
  const [l, r, t, b] = [side('left'), side('right'), side('top'), side('bottom')];
  return {
    scaleX: (1 - l.scale - r.scale) * u.scaleX + (isPosition ? l.scale : 0),
    offsetX: u.offsetX - (l.offset + r.offset) * u.scaleX + (isPosition ? l.offset : 0),
    scaleY: (1 - t.scale - b.scale) * u.scaleY + (isPosition ? t.scale : 0),
    offsetY: u.offsetY - (t.offset + b.offset) * u.scaleY + (isPosition ? t.offset : 0)
  };
}

/**
 * Makes the parent a CSS size container, so a child can relate its width to the parent's
 * height. Not possible on axes where the parent sizes itself after its content.
 * @returns {boolean} whether both parent axes can be used
 */
function useSizeContainer(context, needsHeight) {
  if (!context.parent) return false;
  const auto = autoAxes(context.parent.node.size);
  if (auto.x || (auto.y && needsHeight)) return false;
  const host = context.parent.host || context.parentEl;
  if (host.style.containerType !== 'size') host.style.containerType = auto.y ? 'inline-size' : 'size';
  return true;
}

function updateSize(el, info, context) {
  const { node, mods } = info;
  const { style } = el;
  const auto = autoAxes(node.size);
  const cell = context.type === 'grid' ? parseUDim2(context.parent.mods.gridLayout?.size ?? '{0,100},{0,100}') : null;

  style.minHeight = '';
  style.minWidth = '';
  style.maxHeight = '';
  style.maxWidth = '';
  style.aspectRatio = '';

  if (cell) {
    style.width = '100%';
    style.height = '100%';
  } else if (auto.x || auto.y) {
    if (auto.x) {
      // Not fit-content: that also subtracts the position, so a centered text would wrap at half the width
      style.width = 'max-content';
      if (auto.y) style.maxWidth = '100%';
    } else {
      const u = isUDim(node.width) ? parseUDim(node.width) : { scale: 0, offset: 0 };
      const padded = context.type === 'absolute'
        ? insetByPadding({ scaleX: u.scale, offsetX: u.offset, scaleY: 0, offsetY: 0 }, context.parent?.mods.padding, false)
        : { scaleX: u.scale, offsetX: u.offset };
      style.width = formatUDimCss(padded.scaleX, padded.offsetX);
    }
    if (auto.y) {
      style.height = auto.x ? 'fit-content' : 'auto';
    } else {
      const u = parseUDim(node.height);
      style.height = formatUDimCss(u.scale, u.offset);
    }
  } else {
    const raw = parseUDim2(node.size ?? '{0, 100},{0, 100}');
    const u = context.type === 'absolute' ? withoutNegative(node, insetByPadding(raw, context.parent?.mods.padding, false)).size : raw;
    style.width = formatUDimCss(u.scaleX, u.offsetX);
    style.height = formatUDimCss(u.scaleY, u.offsetY);
  }

  // A list that fills across its direction stretches every child on that axis.
  const list = context.type === 'flex' ? context.parent.mods.listLayout : null;
  if (list) {
    const side = list.direction === 'Horizontal' ? 'height' : 'width';
    const stretches = ['Automatic', 'Stretch'].includes(list.alignment_item_line ?? 'Automatic');
    if (fillsAcross(list)) {
      if (stretches) style[side] = '100%';
    } else if (list.alignment_item_line === 'Stretch') {
      style[side === 'height' ? 'minHeight' : 'minWidth'] = style[side];
      style[side] = 'auto';
    }
  }

  if (mods.aspectRatio && !auto.x && !auto.y && (node.size || cell)) {
    // Largest box with this ratio that fits the element's own size.
    const ratio = parseFloat(mods.aspectRatio.ratio) > 0 ? parseFloat(mods.aspectRatio.ratio) : 1;
    const u = cell || parseUDim2(node.size);
    const inContainer = (scale, offset, unit) => (scale === 0 ? `${offset}px` : `(${scale * 100}${unit} + ${offset}px)`);
    if ((u.scaleX === 0 && u.scaleY === 0) || useSizeContainer(context, u.scaleY !== 0)) {
      style.width = `min(${style.width}, calc(${inContainer(u.scaleY, u.offsetY, 'cqh')} * ${ratio}))`;
      style.height = `min(${style.height}, calc(${inContainer(u.scaleX, u.offsetX, 'cqw')} / ${ratio}))`;
    } else {
      style.height = 'auto';
      style.aspectRatio = String(ratio);
    }
  }

  if (mods.sizeConstraint) setStyles(el, resolveSizeConstraintStyles(mods.sizeConstraint));
}

/** Does the list stretch its children across its direction? */
const fillsAcross = (list) => (list.direction === 'Horizontal' ? list.vertical_flex : list.horizontal_flex) === 'Fill';

/** Scripts compute layers like 450.2 or 3.8e+29; CSS only takes 32-bit integers. */
function layerToCss(value) {
  const z = Math.trunc(parseNumber(value)) + 0;
  return String(Number.isNaN(z) ? 0 : Math.max(-2147483648, Math.min(2147483647, z)));
}

function updateGeometry(el, info) {
  const { node, mods } = info;
  const { style } = el;
  const context = layoutContext(info);
  const rotation = parseFloat(node.rotation) || 0;

  style.zIndex = node.z_index === undefined ? '' : layerToCss(node.z_index);
  if (node.order !== undefined) el.setAttribute?.('data-order', String(node.order));

  if (info.mock) {
    // An element this module didn't render (tests, hand-built hosts): only touch what the node says.
    if (node.size) updateSize(el, info, context);
    if (node.position) {
      const u = parseUDim2(node.position);
      style.left = formatUDimCss(u.scaleX, u.offsetX);
      style.top = formatUDimCss(u.scaleY, u.offsetY);
    }
  } else {
    updateSize(el, info, context);

    if (context.type === 'flex' || context.type === 'grid') {
      style.position = 'relative';
      style.left = '';
      style.top = '';
      style.margin = '';
      style.gridArea = '';
      style.order = String(info.nameOrder ?? (parseInt(node.order ?? 0, 10) || 0));
      style.transform = rotation ? `rotate(${rotation}deg)` : '';
      style.flex = '';
      if (context.type === 'flex') {
        const list = context.parent.mods.listLayout;
        const mainFlex = list?.direction === 'Horizontal' ? list.horizontal_flex : list?.vertical_flex;
        setStyles(el, resolveFlexItemStyles(mods.flexItem, mainFlex === 'Fill'));
      }
    } else {
      const raw = parseUDim2(node.position);
      const flipped = context.type === 'absolute' && node.size && !autoAxes(node.size).x && !autoAxes(node.size).y;
      const anchor = anchorToCss(flipped ? withoutNegative(node, parseUDim2(node.size)).anchor : node.anchor, rotation);
      if (context.type === 'stack') {
        // In the flow of one shared grid cell, so the parent grows with it.
        style.position = 'relative';
        style.gridArea = '1 / 1';
        style.left = raw.scaleX ? `${raw.scaleX * 100}%` : '';
        style.top = raw.scaleY && !autoAxes(context.parent.node.size).y ? `${raw.scaleY * 100}%` : '';
        style.margin = `${raw.offsetY}px 0 0 ${raw.offsetX}px`;
      } else {
        const u = insetByPadding(raw, context.parent?.mods.padding, true);
        style.position = 'absolute';
        style.gridArea = '';
        style.margin = '';
        style.left = formatUDimCss(u.scaleX, u.offsetX);
        style.top = formatUDimCss(u.scaleY, u.offsetY);
      }
      style.order = '';
      style.flex = '';
      style.transformOrigin = anchor.transform === 'none' ? '' : anchor.transformOrigin;
      style.transform = anchor.transform === 'none' ? '' : anchor.transform;
    }
  }

  el.classList[rotation ? 'add' : 'remove']('cw-rotated');
  if (baseClassOf(node) !== 'ScrollingFrame') style.overflow = isTrue(node.canvas) && !info.host ? 'hidden' : '';
  updateDisplay(el, info);
}

/**
 * CSS cuts content off at rounded corners, Roblox at the box around them. So the children of
 * such a frame go into an element without corners.
 */
function updateClip(el, info) {
  const { node, mods } = info;
  const cls = baseClassOf(node);
  if (cls === 'ScrollingFrame' || cls === 'Page' || TEXT_CLASSES.has(cls) || info.mock) return;
  const auto = autoAxes(node.size);
  const wanted = isTrue(node.canvas) && !auto.x && !auto.y && Boolean(mods.corner || mods.strokes.length || mods.shadows.length);
  if (wanted === Boolean(info.host)) return;
  const from = info.host || el;
  const children = Array.from(from.children || []).filter((child) => elementInfo.has(child));
  if (wanted) {
    info.host = getActiveDocument({ document: el.ownerDocument }).createElement('div');
    info.host.className = 'cw-clip-host';
    for (const key of [...LAYOUT_STYLE_KEYS, 'padding', 'containerType']) if (el.style[key]) el.style[key] = '';
    info.display = '';
    el.appendChild(info.host);
  } else {
    info.host = null;
  }
  for (const child of children) (info.host || el).appendChild(child);
  if (!wanted) el.removeChild(from);
}

function updateDisplay(el, info) {
  el.style.display = isFalse(info.node.visible) ? 'none' : (info.display || '');
}

/* ============================================================
 * CONTAINER LAYOUT
 * ============================================================ */

const LAYOUT_STYLE_KEYS = [
  'flexDirection', 'justifyContent', 'alignItems', 'alignContent', 'justifyItems', 'gap', 'flexWrap',
  'gridTemplateColumns', 'gridTemplateRows', 'gridAutoRows', 'gridAutoColumns', 'gridAutoFlow'
];

/** Applies UIListLayout / UIGridLayout / UIPadding of `el` to the element holding its children. */
function updateContainer(el, info) {
  const { node, mods } = info;
  const cls = baseClassOf(node);
  if (cls === 'ScrollingFrame') updateScrolling(el, info);
  else updateClip(el, info);

  const host = info.host || el;
  const auto = autoAxes(node.size);
  const axes = `${auto.x} ${auto.y}`;
  // Left over from children with an aspect ratio; those that still need it set it again.
  if (info.axes !== axes && host.style.containerType) host.style.containerType = '';
  info.axes = axes;
  let styles = {};
  info.layoutType = 'absolute';
  if (mods.gridLayout) {
    info.layoutType = 'grid';
    styles = resolveGridLayoutStyles(mods.gridLayout);
  } else if (mods.listLayout) {
    info.layoutType = 'flex';
    styles = resolveListLayoutStyles(mods.listLayout);
    if (cls === 'ScrollingFrame') {
      // Without `safe`, centred content that overflows can't be scrolled to its start.
      for (const key of ['justify-content', 'align-items']) {
        if (styles[key] === 'center') styles[key] = 'safe center';
      }
    }
  } else if ((auto.x || auto.y) && !TEXT_CLASSES.has(cls) && mods.visualChildren.length > 0) {
    info.layoutType = 'stack';
    styles = { display: 'grid', 'justify-items': 'start', 'align-items': 'start' };
    if (!auto.x) styles['grid-template-columns'] = '100%';
    if (!auto.y) styles['grid-template-rows'] = '100%';
  }

  const { display = '', ...rest } = styles;
  for (const key of LAYOUT_STYLE_KEYS) if (host.style[key]) host.style[key] = '';
  setStyles(host, rest);
  if (host === el) {
    info.display = display;
    updateDisplay(el, info);
  } else {
    host.style.display = display;
  }

  updatePadding(el, info);
  if (info.box && needsArranging(info)) arrangeList(info);
}

/** How many parts the free space of a list is split into */
const SPREADS = { SpaceAround: (n) => n, SpaceEvenly: (n) => n + 1 };

const spreadOf = (list) => SPREADS[list.direction === 'Horizontal' ? list.horizontal_flex : list.vertical_flex];
/** Does the list line its elements up with each other instead of with itself? */
const linesUp = (list) => (list.alignment_item_line ?? 'Automatic') !== 'Automatic' && !fillsAcross(list);

/** Does this list need to know how large its elements turned out? */
function needsArranging(info) {
  const list = info?.mods.gridLayout ? null : info?.mods.listLayout;
  return Boolean(list) && !info.mock && !isTrue(list.wrap_list) && Boolean(spreadOf(list) || linesUp(list));
}

/**
 * What CSS has no word for: SpaceAround and SpaceEvenly don't go below the padding of the list,
 * and alignment_item_line refers to a line as high as its highest element.
 */
function arrangeList(info) {
  const list = info.mods.listLayout;
  const host = info.host || info.el;
  const across = list.direction === 'Horizontal';
  const items = Array.from(host.children || []).map((child) => elementInfo.get(child))
    .filter((child) => child && baseClassOf(child.node) !== 'Folder' && !isFalse(child.node.visible));
  if (items.length === 0) return;
  const pad = resolvePadding(info, info.box);
  const space = across ? host.clientWidth - pad.left - pad.right : host.clientHeight - pad.top - pad.bottom;
  const used = items.reduce((sum, { el }) => sum + (across ? el.offsetWidth : el.offsetHeight), 0);
  const padding = parseUDim(list.padding ?? '0, 5');
  const gap = padding.scale * space + padding.offset;

  const parts = spreadOf(list)?.(items.length);
  if (parts) {
    const isTight = (space - used) / parts < gap;
    host.style.gap = isTight ? `${gap}px` : '0px';
    host.style.justifyContent = isTight ? 'center' : resolveListLayoutStyles(list)['justify-content'];
  }
  if (linesUp(list)) {
    // Only with `wrap` a line is as high as its elements. It must not start a second one.
    const fits = used + gap * (items.length - 1) <= space + 0.5 && !items.some((item) => item.mods.flexItem);
    host.style.flexWrap = fits ? 'wrap' : '';
    host.style.alignContent = fits ? resolveListLayoutStyles({ ...list, alignment_item_line: undefined })['align-items'] : '';
  }
}

const PADDING_SIDES = { top: 'height', bottom: 'height', left: 'width', right: 'width' };

/** Does this UIPadding use scale, which is relative to the element's own size? */
function paddingNeedsSize(info) {
  const { padding } = info.mods;
  return Boolean(padding) && Object.keys(PADDING_SIDES).some((side) => parseUDim(padding[side]).scale !== 0);
}

/** Padding in pixels for a known element size. */
function resolvePadding(info, box) {
  const auto = autoAxes(info.node.size);
  const px = {};
  for (const [side, axis] of Object.entries(PADDING_SIDES)) {
    const u = parseUDim(info.mods.padding?.[side]);
    const scalable = axis === 'width' ? !auto.x : !auto.y;
    px[side] = Math.max(0, (scalable ? u.scale * box[axis] : 0) + u.offset);
  }
  return px;
}

function updatePadding(el, info) {
  const host = info.host || el;
  if (!info.mods.padding) {
    if (info.padded) host.style.padding = '';
    info.padded = false;
    return;
  }
  info.padded = true;
  if (!paddingNeedsSize(info)) {
    applyUIPadding(host, info.mods.padding);
    return;
  }
  // CSS percentages would refer to the parent's width, so scale waits for the real size.
  const px = resolvePadding(info, info.box || { width: 0, height: 0 });
  for (const side of Object.keys(PADDING_SIDES)) {
    host.style[`padding${side[0].toUpperCase()}${side.slice(1)}`] = `${Number(px[side].toFixed(2))}px`;
  }
}

/** Lists sorted by name order their children alphabetically by alias. */
function updateNameOrder(info) {
  const layout = info.mods.listLayout || info.mods.gridLayout;
  if (layout?.sort !== 'Name') return;
  const host = info.host || info.el;
  const children = Array.from(host.children || []).map((c) => elementInfo.get(c)).filter(Boolean);
  const nameOf = (c) => String(c.node.alias ?? c.node.class ?? '');
  [...children]
    .sort((a, b) => (nameOf(a) < nameOf(b) ? -1 : (nameOf(a) > nameOf(b) ? 1 : 0)))
    .forEach((child, i) => {
      child.nameOrder = i;
      child.el.style.order = String(i);
    });
}

/** A canvas in UDim2 scales with the parent of the scrolling frame and is never below its window. */
function sizeCanvas(info, parentBox) {
  const { scaleX, offsetX, scaleY, offsetY } = info.canvas;
  // Relative to the frame itself until the parent's size is known.
  // The scrollbar covers the content, it doesn't make it narrower
  const whole = (scale, offset, side) => (scale <= 0 && offset <= 0 && info.box ? `${info.box[side]}px` : '100%');
  const size = (scale, offset, parent, side) => `max(${whole(scale, offset, side)}, ${parent === undefined ? formatUDimCss(scale, offset) : `${scale * parent + offset}px`})`;
  info.host.style.width = size(scaleX, offsetX, parentBox?.width, 'width');
  info.host.style.height = size(scaleY, offsetY, parentBox?.height, 'height');
}

function updateScrolling(el, info) {
  const { node } = info;
  const { style } = el;
  const canvas = node.canvassize;
  if (canvas !== undefined) el.setAttribute('data-canvassize', canvas);

  // Without a canvas there is nothing to scroll
  const fixed = isUDim2(canvas) || canvas === undefined ? parseUDim2(canvas) : null;
  info.canvas = fixed;
  if (fixed) {
    if (!info.host) {
      info.host = getActiveDocument({ document: el.ownerDocument }).createElement('div');
      info.host.className = 'cw-scroll-canvas';
      for (const child of Array.from(el.children || [])) info.host.appendChild(child);
      el.appendChild(info.host);
    }
    sizeCanvas(info, info.box ? parentSize(info) : null);
    style.overflowX = fixed.scaleX > 0 || fixed.offsetX > 0 ? 'auto' : 'hidden';
    style.overflowY = fixed.scaleY > 0 || fixed.offsetY > 0 ? 'auto' : 'hidden';
  } else {
    if (info.host) {
      info.host.style.width = '';
      info.host.style.height = '';
    }
    const wide = canvas === 'auto_x' || canvas === 'auto_xy' || canvas === 'auto';
    style.overflowX = wide ? 'auto' : 'hidden';
    style.overflowY = canvas === 'auto_x' ? 'hidden' : 'auto';
  }

  if (node.scrollbar_thickness !== undefined) {
    const px = Math.max(0, parseFloat(node.scrollbar_thickness) || 0);
    style.scrollbarWidth = px === 0 ? 'none' : '';
    style.setProperty('--cw-scrollbar-size', `${px}px`);
  }
  if (node.scrollbar_color !== undefined || node.scrollbar_transparency !== undefined) {
    const alpha = 1 - (parseNumber(node.scrollbar_transparency ?? 0.5) || 0);
    const color = /^#?[0-9a-f]{3,8}$/i.test(node.scrollbar_color ?? '') ? plainColor(node.scrollbar_color) : '#000000';
    style.setProperty('--cw-scrollbar-color', hexToRgba(color, alpha));
  }
}

/* ============================================================
 * PAINT
 * ============================================================ */

function updatePaint(el, info) {
  const { node, mods } = info;
  const { style } = el;
  const cls = baseClassOf(node);
  const isText = TEXT_CLASSES.has(cls);
  const transparency = node.background_transparency;
  const opaque = 1 - Math.max(0, Math.min(1, parseNumber(transparency) || 0));

  const fill = { style: {} };
  applyBackgroundStyling(fill, node.background_color, transparency);
  if (mods.gradient && opaque > 0) {
    fill.style.backgroundImage = gradientToCss(mods.gradient, node.background_color || '#ffffff', transparency, info.box);
    fill.style.backgroundColor = 'transparent';
  }

  const minSide = info.box ? Math.min(info.box.width, info.box.height) : 0;
  if (mods.corner) applyUICorner(el, mods.corner, cornerNeedsSize(mods.corner) ? minSide : 0);
  else if (style.borderRadius) style.borderRadius = '';
  // Not `border-radius: inherit`: that would restyle every image whenever its element moves.
  if (info.imageEl && info.imageEl.style.borderRadius !== style.borderRadius) info.imageEl.style.borderRadius = style.borderRadius || '';
  if (info.imageEl) paintImageGradient(info);

  // A box-shadow is the cheapest border and shadow. What it can't draw gets elements of its own.
  const radii = cornerRadii(mods.corner, minSide);
  const strokes = mods.strokes.filter((stroke) => !(isText && stroke.stroke_mode === 'Contextual'));
  const gradients = strokes.map((stroke) => extractModifiers(stroke).gradient);
  const apart = mods.shadows.length > 0 && (opaque < 1 || mods.shadows.some(shadowNeedsLayer));
  const ringed = apart || gradients.some(Boolean) || strokes.some((stroke) => strokeNeedsRing(stroke, radii, minSide));
  const shadows = [];
  const layers = [];
  if (apart) layers.push(...mods.shadows.map((shadow) => ['cw-shadow', shadowToLayer(shadow, radii, minSide)]));
  // In front of the shadow, not behind it
  const isApartFill = apart && opaque > 0;
  if (isApartFill) layers.push(['cw-fill', { inset: '0', 'border-radius': 'inherit', 'background-color': fill.style.backgroundColor, 'background-image': fill.style.backgroundImage ?? 'none' }]);
  style.backgroundColor = isApartFill ? 'transparent' : fill.style.backgroundColor;
  if (fill.style.backgroundImage && !isApartFill) style.backgroundImage = fill.style.backgroundImage;
  else if (style.backgroundImage) style.backgroundImage = '';
  strokes.forEach((stroke, i) => {
    // The later one is in front
    if (ringed) layers.push(ringLayer(info, stroke, gradients[i], radii, minSide));
    else shadows.unshift(...strokeToShadows(stroke, minSide));
  });
  if (!apart) shadows.push(...mods.shadows.map((shadow) => shadowToCss(shadow, minSide)));
  style.boxShadow = shadows.join(', ');
  paintBack(el, info, layers);

  if (cls === 'TextButton' || cls === 'ImageButton') {
    const active = !isFalse(node.auto_color);
    el.classList[active ? 'add' : 'remove']('cw-auto-color');
    style.setProperty('--cw-press', String(Number((active ? opaque * 0.3 : 0).toFixed(3))));
  }

  if (isText) paintText(el, info);
}

/** A gradient at the root of the document colours the whole page. */
function paintPage(el, info) {
  const { gradient } = info.mods;
  el.style.backgroundImage = gradient ? gradientToCss(gradient, info.node.background_color || '#ffffff', 0, info.box) : '';
}

/** A border as an element of its own. With a gradient it is a ring cut out of a box. */
function ringLayer(info, stroke, gradient, radii, minSide) {
  const { thickness, out, color, css } = strokeToRing(stroke, radii, minSide);
  if (!gradient) return ['cw-stroke', { ...css, border: `${thickness}px solid ${color}` }];
  const box = info.box && { width: info.box.width + 2 * out, height: info.box.height + 2 * out };
  return ['cw-stroke-ring', { ...css, padding: `${thickness}px`, 'background-image': gradientToCss(gradient, stroke.stroke_color || '#000000', stroke.stroke_transparency, box) }];
}

/** Draws what lies between the background of an element and its content. */
function paintBack(el, info, layers) {
  if (!info.backEl && layers.length === 0) return;
  const doc = getActiveDocument({ document: el.ownerDocument });
  if (!info.backEl) {
    info.backEl = doc.createElement('div');
    info.backEl.className = 'cw-back';
    if (el.firstChild && el.insertBefore) el.insertBefore(info.backEl, el.firstChild);
    else el.appendChild(info.backEl);
  }
  info.backEl.style.borderRadius = el.style.borderRadius || '';
  const old = Array.from(info.backEl.children || []);
  layers.forEach(([name, css], i) => {
    const layer = old[i] ?? info.backEl.appendChild(doc.createElement('div'));
    if (layer.className !== name) layer.className = name;
    const text = Object.entries(css).map(([key, value]) => `${key}: ${value}`).join('; ');
    if (layer.getAttribute('style') !== text) layer.setAttribute('style', text);
  });
  for (const layer of old.slice(layers.length)) info.backEl.removeChild(layer);
}

function paintText(el, info) {
  const { node, mods, textEl } = info;
  const transparency = node.font_transparency ?? node.text_transparency;
  applyTextStyling(el, node.font_color, transparency);
  if (!textEl) return;

  const outline = mods.strokes.find((s) => s.stroke_mode === 'Contextual');
  if (outline) {
    applyUIStroke(textEl, outline, info.textSize || DEFAULT_TEXT_SIZE);
  } else if (textEl.style.WebkitTextStroke) {
    textEl.style.WebkitTextStroke = '';
  }

  if (mods.gradient && baseClassOf(node) !== 'TextBox') {
    textEl.style.backgroundImage = gradientToCss(mods.gradient, node.font_color || DEFAULT_TEXT_COLOR, transparency, info.box);
    textEl.classList.add('cw-text-gradient');
  } else if (textEl.style.backgroundImage) {
    textEl.style.backgroundImage = '';
    textEl.classList.remove('cw-text-gradient');
  }
}

/* ============================================================
 * TEXT
 * ============================================================ */

function createTextElement(el, info) {
  const { node } = info;
  const doc = getActiveDocument({ document: el.ownerDocument });
  if (baseClassOf(node) !== 'TextBox') {
    const span = doc.createElement('span');
    span.className = 'cw-text';
    return span;
  }

  const input = doc.createElement(isTrue(node.multiline) ? 'textarea' : 'input');
  input.className = 'cw-text cw-text-input';
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('autocomplete', 'off');
  if (isTrue(node.multiline)) input.setAttribute('rows', '1');
  else input.setAttribute('type', 'text');
  input.addEventListener('input', () => {
    info.node.text = input.value;
    el.value = input.value;
    fitText(el, info);
  });
  return input;
}

function updateText(el, info) {
  const { node, mods } = info;
  const { style } = el;
  const cls = baseClassOf(node);
  const text = String(node.text ?? (cls === 'TextBox' ? '' : 'Text'));

  if (info.mock) {
    // Hand-built element: its own text is the text.
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') el.value = text;
    else if (isTrue(node.rich)) el.innerHTML = renderRichText(text);
    else el.textContent = text;
    if (node.font_size !== undefined && node.font_size !== 'scaled') style.fontSize = `${parseFloat(node.font_size) || DEFAULT_TEXT_SIZE}px`;
    return;
  }

  const multiline = cls === 'TextBox' && isTrue(node.multiline);
  if (!info.textEl || (cls === 'TextBox' && (info.textEl.tagName === 'TEXTAREA') !== multiline)) {
    const textEl = createTextElement(el, info);
    if (info.textEl?.parentNode) info.textEl.parentNode.replaceChild(textEl, info.textEl);
    else if (el.firstChild && el.insertBefore) el.insertBefore(textEl, el.firstChild);
    else el.appendChild(textEl);
    info.textEl = textEl;
  }
  const { textEl } = info;

  // Content
  if (cls === 'TextBox') {
    if (textEl.value !== text) textEl.value = text;
    el.value = text;
    if (node.placeholder !== undefined) {
      el.setAttribute('placeholder', node.placeholder);
      textEl.setAttribute('placeholder', node.placeholder);
    }
    if (node.placeholder_color) style.setProperty('--cw-placeholder', plainColor(node.placeholder_color));
    for (const target of [el, textEl]) {
      if (isFalse(node.editable)) target.setAttribute('readonly', 'true');
      else target.removeAttribute('readonly');
    }
  } else {
    const shown = parseInt(node.max_visible_graphemes, 10);
    if (isTrue(node.rich)) {
      textEl.innerHTML = renderRichText(text);
    } else if (shown >= 0 && shown < [...text].length) {
      // Typewriter effects: the hidden rest keeps its place, so nothing reflows.
      const doc = getActiveDocument({ document: el.ownerDocument });
      const rest = doc.createElement('span');
      rest.style.visibility = 'hidden';
      rest.textContent = [...text].slice(shown).join('');
      const visible = doc.createElement('span');
      visible.textContent = [...text].slice(0, shown).join('');
      textEl.textContent = '';
      textEl.appendChild(visible);
      textEl.appendChild(rest);
    } else if (textEl.children?.length || textEl.textContent !== text) {
      textEl.textContent = text;
    }
    el.value = text;
  }

  // Font
  const font = resolveFont(node.font);
  style.fontFamily = font.family;
  style.fontWeight = fontWeightToCss(node.font_weight, font.weight);
  style.fontStyle = font.italic || String(node.font_style).toLowerCase() === 'italic' ? 'italic' : 'normal';

  for (const [axis, names] of [['x', ['left', 'center', 'right']], ['y', ['top', 'center', 'bottom']]]) {
    const wanted = String(node[`align_${axis}`]).toLowerCase();
    const value = names.includes(wanted) ? wanted : names[0];
    for (const name of names) if (name !== value) el.classList.remove(`cw-text-align-${axis}-${name}`);
    el.classList.add(`cw-text-align-${axis}-${value}`);
    if (axis === 'x') style.textAlign = value;
  }

  // Wrapping. Scaled text always wraps between words.
  // Wrapped text loses the lines that don't fit, only a single line gets its "…".
  const scaled = isScaled(node);
  const wraps = !isFalse(node.wrap) || scaled;
  const truncated = !wraps && node.truncate !== 'None';
  const floats = Boolean(mods.listLayout || mods.gridLayout);
  style.whiteSpace = truncated ? 'nowrap' : (wraps ? 'normal' : '');
  style.textOverflow = truncated ? 'ellipsis' : '';
  style.wordBreak = wraps ? 'break-word' : '';
  if (cls !== 'TextBox') {
    textEl.className = ['cw-text', wraps ? 'cw-text-wrap' : '', truncated ? 'cw-text-truncate' : '', floats ? 'cw-text-float' : '',
      textEl.classList.contains('cw-text-gradient') ? 'cw-text-gradient' : ''].filter(Boolean).join(' ');
  }
  info.cutsWords = truncated && node.truncate !== 'SplitWord' && cls !== 'TextBox' && !isTrue(node.rich);

  // line_height is the space from line to line. Unlike in CSS, none is added around the text.
  const lineHeight = parseFloat(node.line_height) > 0 ? parseFloat(node.line_height) : 1;
  const extra = Number(((lineHeight - 1) / TEXT_EM).toFixed(3)); // in em of the glyphs
  textEl.style.lineHeight = lineHeight === 1 ? '' : String(Number((lineHeight / TEXT_EM).toFixed(3)));
  if (cls !== 'TextBox') {
    const centered = floats && el.classList.contains('cw-text-align-y-center');
    textEl.style.margin = extra && !centered ? `${-extra / 2}em 0` : '';
    textEl.style.setProperty('--cw-line-gap', `${extra}em`);
  }

  // Size
  if (scaled) {
    el.setAttribute('data-text-scaled', 'true');
    style.fontSize = '';
  } else {
    if (el.getAttribute('data-text-scaled')) el.removeAttribute('data-text-scaled');
    info.textSize = parseFloat(node.font_size) > 0 ? parseFloat(node.font_size) : DEFAULT_TEXT_SIZE;
    style.fontSize = `${info.textSize}px`;
    textEl.style.fontSize = '';
  }
  if (info.box) fitText(el, info);
}

/** Does the width of the text decide how wide this element is? */
function isWidthFromText(info) {
  for (let cur = info; cur; cur = layoutContext(cur).parent) {
    if (autoAxes(cur.node.size).x) return true;
    if (!isUDim2(cur.node.size) || parseUDim2(cur.node.size).scaleX === 0) return false;
  }
  return false;
}

/** Finishes text that depends on the element's size: TextScaled and multi-line truncation. */
function fitText(el, info) {
  const { node, mods, textEl, box } = info;
  if (!textEl || !box) return;
  const pad = resolvePadding(info, box);
  const contentWidth = box.width - pad.left - pad.right;
  const contentHeight = box.height - pad.top - pad.bottom;

  if (!isScaled(node)) {
    if (info.cutsWords && !textEl.children?.length) {
      const text = String(node.text ?? 'Text');
      const font = cssFont({ style: el.style.fontStyle, weight: el.style.fontWeight, family: el.style.fontFamily });
      const shown = autoAxes(node.size).x ? text : cutAtWord(text, contentWidth, font, info.textSize);
      if (textEl.textContent !== shown) textEl.textContent = shown;
    }
    return;
  }

  const isInput = baseClassOf(node) === 'TextBox';
  let text = String(node.text ?? (isInput ? '' : 'Text'));
  if (isInput && !text) text = String(node.placeholder ?? '');
  // A single-line input can't wrap, so its spaces count as part of one long word.
  if (isInput && !isTrue(node.multiline)) text = text.replace(/\s/g, '\u00a0');

  const font = { style: el.style.fontStyle, weight: el.style.fontWeight, family: el.style.fontFamily };
  // Where the element follows its text, the text can't follow the element: its limits count
  const auto = autoAxes(node.size);
  const [mostX, mostY] = largestSize(mods.sizeConstraint);
  const width = auto.x ? Math.min(mostX, parentSize(info)?.width ?? Infinity) - pad.left - pad.right : contentWidth;
  const height = auto.y && Number.isFinite(mostY) ? mostY - pad.top - pad.bottom : contentHeight;
  const size = fitTextSize(isTrue(node.rich) && !isInput ? richTextPieces(text, font) : text, width, height, {
    font: cssFont(font),
    slack: isWidthFromText(info) ? 0.5 : 0, // its own width, rounded, must not make it smaller
    lineHeight: parseFloat(node.line_height) || 1,
    minSize: parseFloat(mods.textSizeConstraint?.min_text_size) || 1,
    maxSize: Math.min(parseFloat(mods.textSizeConstraint?.max_text_size) || MAX_SCALED_TEXT_SIZE, MAX_SCALED_TEXT_SIZE)
  });
  if (size !== info.textSize || !textEl.style.fontSize) {
    info.textSize = size;
    textEl.style.fontSize = `${Number((size * TEXT_EM).toFixed(2))}px`;
    if (mods.strokes.some((s) => s.stroke_sizing_mode === 'ScaledSize')) paintText(el, info);
  }
}

/**
 * Text size in use: the font_size, or the fitted size of scaled text.
 * @param {HTMLElement} el
 * @returns {number}
 */
export function getTextSize(el) {
  return elementInfo.get(el)?.textSize || DEFAULT_TEXT_SIZE;
}

/**
 * Dynamic font scaling calculator for TextScaled elements.
 *
 * @param {string} text
 * @param {number} containerWidth
 * @param {number} containerHeight
 * @param {{ minSize?: number, maxSize?: number }} [options]
 * @returns {number} Largest text size (line height in px) that fits
 */
export function computeTextScaledFontSize(text, containerWidth, containerHeight, options = {}) {
  return fitTextSize(text, containerWidth, containerHeight, {
    minSize: options.minSize || 8,
    maxSize: options.maxSize || 120
  });
}

/* ============================================================
 * IMAGES
 * ============================================================ */

function pictureSize(node) {
  if (node.scale_type === 'Fit') return 'contain';
  if (node.scale_type === 'Crop') return 'cover';
  if (node.scale_type !== 'Tile') return '100% 100%';
  const size = parseUDim2(node.tile_size ?? '{0.1, 0},{0.1, 0}');
  return `${formatUDimCss(size.scaleX, size.offsetX)} ${formatUDimCss(size.scaleY, size.offsetY)}`;
}

/**
 * Cut-outs and slices count in pixels of the original, but Roblox only hands out a copy of
 * 420 x 420. Nearly all pictures made for cutting have the largest size Roblox keeps.
 */
const ORIGINAL_SIZE = 1024;
/** The thinnest strip that can be cut out: one pixel of the copy. */
const THINNEST = 1 / 420;

const numbersOf = (value, count) => {
  const list = String(value ?? '').split(',').map((part) => parseFloat(part) || 0);
  return Array.from({ length: count }, (_, i) => list[i] ?? 0);
};

/** The part from..from+size of one side, inside the picture and never empty; a negative size mirrors it. */
function cutOut(from, size) {
  const inside = (value) => Math.max(0, Math.min(1, value / ORIGINAL_SIZE));
  const [a, b] = [inside(from), inside(from + size)];
  const start = Math.min(a, b, 1 - THINNEST);
  return { start, length: Math.max(Math.abs(b - a), THINNEST), isMirrored: size < 0 };
}

/** The cut-out of a picture (Image Rect Offset and Size), or null for all of it. */
function pictureCutOut(node) {
  const [width, height] = numbersOf(node.image_rect_size, 2);
  if (!width && !height) return null;
  const [x, y] = numbersOf(node.image_rect_offset, 2);
  return { x: cutOut(x, width), y: cutOut(y, height) };
}

/** Lets an element show the part x/y of the picture. */
function showPart(el, x, y) {
  const percent = (value) => `${Number((value * 100).toFixed(4))}%`;
  const at = ({ start, length }) => percent(length < 1 ? start / (1 - length) : 0);
  el.style.setProperty('--cw-picture-size', `${percent(1 / x.length)} ${percent(1 / y.length)}`);
  el.style.setProperty('--cw-picture-at', `${at(x)} ${at(y)}`);
  el.style.setProperty('--cw-picture-repeat', 'no-repeat');
  el.style.transform = x.isMirrored || y.isMirrored ? `scale(${x.isMirrored ? -1 : 1}, ${y.isMirrored ? -1 : 1})` : '';
}

function placeAt(el, left, top, width, height) {
  Object.assign(el.style, { position: 'absolute', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
}

/** Draws a cut-out. Fit and Crop keep its shape; a cut-out is never tiled. */
function placeCutOut(el, { x, y }, scaleType, box) {
  el.removeAttribute('style');
  let part = { x, y };
  if (box?.width && box.height && (scaleType === 'Fit' || scaleType === 'Crop')) {
    const shape = x.length / y.length;
    const isWide = shape > box.width / box.height;
    if (scaleType === 'Fit') {
      const width = isWide ? box.width : box.height * shape;
      const height = isWide ? box.width / shape : box.height;
      placeAt(el, (box.width - width) / 2, (box.height - height) / 2, width, height);
    } else {
      const middle = (side, length) => ({ ...side, start: side.start + (side.length - length) / 2, length });
      if (isWide) part = { x: middle(x, y.length * box.width / box.height), y };
      else part = { x, y: middle(y, x.length * box.height / box.width) };
    }
  }
  showPart(el, part.x, part.y);
}

/** Draws the nine parts of a sliced picture. Corners keep their size, or shrink together until they fit. */
function placeSlices(parts, node, box) {
  const [left, top, right, bottom] = numbersOf(node.slice_center, 4).map((value) => Math.max(0, Math.min(ORIGINAL_SIZE, value)));
  const wanted = parseFloat(node.slice_scale ?? '1');
  const corners = { x: [left, ORIGINAL_SIZE - Math.max(left, right)], y: [top, ORIGINAL_SIZE - Math.max(top, bottom)] };
  const fits = (length, [a, b]) => (a + b > 0 ? length / (a + b) : Infinity);
  const scale = Math.min(Number.isFinite(wanted) ? Math.max(0, wanted) : 1, fits(box.width, corners.x), fits(box.height, corners.y));
  const strips = ([a, b], length) => {
    const edges = [0, Math.round(a * scale), Math.round(length - b * scale), length];
    const cuts = [0, a, ORIGINAL_SIZE - b, ORIGINAL_SIZE];
    return [0, 1, 2].map((i) => ({ at: edges[i], size: Math.max(0, edges[i + 1] - edges[i]), part: cutOut(cuts[i], cuts[i + 1] - cuts[i]) }));
  };
  const [columns, rows] = [strips(corners.x, box.width), strips(corners.y, box.height)];
  parts.forEach((el, i) => {
    const [column, row] = [columns[i % 3], rows[Math.floor(i / 3)]];
    placeAt(el, column.at, row.at, column.size, row.size);
    showPart(el, column.part, row.part);
  });
}

const pictureNeedsSize = (node) => node.scale_type === 'Slice' ||
  ((node.scale_type === 'Fit' || node.scale_type === 'Crop') && pictureCutOut(node) !== null);

/** What of the picture is seen where, as far as CSS can't tell from the way it is scaled. */
function placePicture({ node, imageEl, imageKind, box }) {
  if (imageKind !== 'picture') return;
  const parts = Array.from(imageEl.children);
  const cut = pictureCutOut(node);
  if (parts.length === 9) {
    if (box) placeSlices(parts, node, box);
  } else if (cut) placeCutOut(parts[0], cut, node.scale_type, box);
  else if (parts[0]?.style.cssText) parts[0].removeAttribute('style');
}

/** What an image without an ID shows in the game. */
const NO_IMAGE = '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path fill="#f0f0f0" d="M0 0h100v100H0z"/>' +
  '<g fill="none" stroke="#cfcfcf" stroke-width="2.5"><path d="M26 31h48v38H26z"/><ellipse cx="38" cy="43" rx="5" ry="4.5"/><path d="m32 63 12-12 9 9 10-13 11 14"/></g></svg>';

function updateImage(el, info) {
  const { node } = info;
  const id = node.image_id || node.image;
  const resolved = resolveRobloxAsset(id);
  const wanted = String(id ?? '').startsWith('avatar:') ? String(id) : resolved.id;
  const picture = robloxImage(wanted, () => { if (el.isConnected && elementInfo.get(el) === info) updateImage(el, info); });
  el.setAttribute?.('data-asset-type', resolved.type);
  if (node.scale_type) el.setAttribute?.('data-scale-type', node.scale_type);
  if (node.image_color) el.style.color = plainColor(node.image_color);

  const alpha = 1 - Math.max(0, Math.min(1, parseNumber(node.image_transparency) || 0));
  const isEmpty = !String(id ?? '').trim();
  const kind = isEmpty ? 'empty' : picture ? 'picture' : resolved.type === 'svg' ? 'icon' : 'badge';
  // While the real one is on its way there is nothing either, so no placeholder flashes up.
  const drawn = picture ? '<div class="cw-picture"></div>'.repeat(node.scale_type === 'Slice' && !pictureCutOut(node) ? 9 : 1) : picture === undefined ? '' : resolved.content;
  const content = isEmpty ? NO_IMAGE : drawn || '';
  // The placeholder takes its alpha as a variable, see catweb-engine.css.
  const fade = kind === 'badge' ? `--cw-image-alpha:${alpha}` : `opacity:${alpha}`;

  if (!info.imageEl && !el.children?.length) {
    el.innerHTML = content ? `<div class="cw-image cw-image-${kind}" style="${fade}">${content}</div>` : '';
    info.imageEl = el.children?.[0] || null;
  } else if (!info.imageEl && content) {
    info.imageEl = getActiveDocument({ document: el.ownerDocument }).createElement('div');
    info.imageEl.innerHTML = content;
    if (el.firstChild && el.insertBefore) el.insertBefore(info.imageEl, el.firstChild);
    else el.appendChild(info.imageEl);
  } else if (info.imageEl && info.imageContent !== content) {
    info.imageEl.innerHTML = content;
  }
  info.imageContent = content;

  const { imageEl } = info;
  if (!imageEl) return;
  info.imageKind = kind;
  const tinted = kind === 'picture' && (info.mods.gradient || (node.image_color && !/^#?f{6}$/i.test(node.image_color)));
  imageEl.className = `cw-image cw-image-${kind}${tinted ? ' cw-image-tinted' : ''}`;
  if (kind === 'picture') {
    if (info.picture !== picture) imageEl.style.setProperty('--cw-picture', `url(${picture})`);
    info.picture = picture;
    imageEl.style.setProperty('--cw-picture-size', pictureSize(node));
    imageEl.style.setProperty('--cw-picture-at', node.scale_type === 'Tile' ? '0 0' : 'center');
    imageEl.style.setProperty('--cw-picture-repeat', node.scale_type === 'Tile' ? 'repeat' : 'no-repeat');
    imageEl.style.imageRendering = node.resample_mode === 'Pixelated' ? 'pixelated' : '';
  }
  imageEl.style.borderRadius = el.style.borderRadius || '';
  updateImageSize(info);
  imageEl.style.opacity = kind === 'badge' ? '' : String(alpha);
  imageEl.style.setProperty('--cw-image-alpha', String(alpha));
  imageEl.style.display = alpha === 0 ? 'none' : '';
  paintImageGradient(info);
}

/** A gradient also lies on the image: its colours are multiplied, its transparency is a mask. */
function paintImageGradient({ imageEl, imageKind, mods: { gradient }, box }) {
  const mask = gradient?.gradient_transparency ? gradientToCss({ ...gradient, gradient_color: undefined }, '#000000', 0, box) : '';
  if (imageEl.style.maskImage !== mask) imageEl.style.maskImage = mask;
  if (imageKind !== 'picture') return;
  imageEl.style.setProperty('--cw-picture-gradient', gradient ? gradientToCss({ ...gradient, gradient_transparency: undefined }, '#ffffff', 0, box) : 'none');
}

/** Cut-outs follow the size, and on large images the placeholder's label moves into the corner. */
function updateImageSize(info) {
  placePicture(info);
  const large = info.imageKind === 'badge' && info.box && info.box.width >= 260 && info.box.height >= 200;
  info.imageEl.classList[large ? 'add' : 'remove']('cw-image-large');
}

/* ============================================================
 * SIZE-DEPENDENT STYLES
 * ============================================================ */

let resizeObserver;

function getResizeObserver() {
  if (resizeObserver !== undefined) return resizeObserver;
  resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
    // Read everything first, then write, so the browser lays out only once.
    const updates = [];
    for (const entry of entries) {
      const info = elementInfo.get(entry.target);
      if (!info) continue;
      if (!entry.target.isConnected) {
        resizeObserver.unobserve(entry.target);
        info.observed = false;
        continue;
      }
      const border = entry.borderBoxSize?.[0];
      const box = {
        width: border?.inlineSize ?? entry.target.offsetWidth,
        height: border?.blockSize ?? entry.target.offsetHeight
      };
      const parentBox = info.canvas ? parentSize(info) : null;
      updates.push([entry.target, info, box, parentBox]);
    }
    for (const [el, info, box, parentBox] of updates) applyBox(el, info, box, parentBox);
    const lists = new Set();
    for (const [, info] of updates) for (const list of [info, layoutContext(info).parent]) if (list?.box && needsArranging(list)) lists.add(list);
    for (const list of lists) arrangeList(list);
  });
  return resizeObserver;
}

/** Content size of the element that `info` is laid out in. */
function parentSize(info) {
  const { parentEl, parent } = layoutContext(info);
  const host = parent?.host || parentEl;
  return host ? { width: host.clientWidth, height: host.clientHeight } : null;
}

function applyBox(el, info, box, parentBox) {
  info.box = box;
  if (paddingNeedsSize(info)) updatePadding(el, info);
  if (info.textEl) fitText(el, info);
  if (info.imageEl) updateImageSize(info);
  if (info.needsPaintSize) baseClassOf(info.node) === 'Page' ? paintPage(el, info) : updatePaint(el, info);
  if (info.canvas && info.host && parentBox) sizeCanvas(info, parentBox);
}

/**
 * Position and size of an element in page pixels, like AbsolutePosition / AbsoluteSize:
 * rotation doesn't count. Plain UDim2 elements are calculated, because asking the browser
 * after every change would lay out the page again and again in games that do this per frame.
 *
 * @param {HTMLElement} el
 * @param {HTMLElement} page - Container of the page
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function measureElement(el, page) {
  if (el === page) {
    const info = elementInfo.get(page);
    const box = info?.box || { width: page.offsetWidth, height: page.offsetHeight };
    if (info) info.box = box; // from now on the observer keeps it up to date
    return { x: 0, y: 0, ...box };
  }
  const info = elementInfo.get(el);
  if (info && !info.mock) {
    const { node, mods } = info;
    const context = layoutContext(info);
    const host = context.parentEl ?? page;
    const auto = autoAxes(node.size);
    const outer = context.parent?.node;
    const plain = context.type === 'absolute' && node.size && !auto.x && !auto.y && !mods.sizeConstraint &&
      baseClassOf(outer) !== 'ScrollingFrame' && !(parseFloat(outer?.rotation) || 0);
    if (plain) {
      const around = measureElement(host, page);
      // Inside of an element with a negative size, what is drawn counts
      const parent = {
        x: around.x + Math.min(0, around.width),
        y: around.y + Math.min(0, around.height),
        width: Math.abs(around.width),
        height: Math.abs(around.height)
      };
      const padding = context.parent?.mods.padding;
      const size = insetByPadding(parseUDim2(node.size), padding, false);
      const position = insetByPadding(parseUDim2(node.position), padding, true);
      const anchor = parseVector2(node.anchor);
      let width = size.scaleX * parent.width + size.offsetX; // below 0 as well, like in the game
      let height = size.scaleY * parent.height + size.offsetY;
      if (mods.aspectRatio) {
        const ratio = parseFloat(mods.aspectRatio.ratio) > 0 ? parseFloat(mods.aspectRatio.ratio) : 1;
        width = Math.min(width, height * ratio);
        height = width / ratio;
      }
      return {
        x: parent.x + position.scaleX * parent.width + position.offsetX - anchor.x * width,
        y: parent.y + position.scaleY * parent.height + position.offsetY - anchor.y * height,
        width,
        height
      };
    }
  }
  return withHiddenShown(el, page, () => measureDrawn(el, page));
}

/** Runs `measure` as if nothing around the element was hidden: in the game hidden elements have a size too. */
function withHiddenShown(el, page, measure) {
  const hidden = [];
  const scrolling = [];
  for (let cur = el; cur && cur !== page; cur = cur.parentElement) {
    const info = elementInfo.get(cur);
    if (cur !== el && info?.canvas && info.host) scrolling.unshift(info);
    if (cur.style?.display === 'none') hidden.push(cur);
  }
  for (const one of hidden) one.style.display = elementInfo.get(one)?.display || '';
  try {
    // Nobody told these the size of their parent yet
    if (hidden.length) for (const info of scrolling) sizeCanvas(info, measureElement(layoutContext(info).parentEl ?? page, page));
    return measure();
  } finally {
    for (const one of hidden) one.style.display = 'none';
  }
}

function measureDrawn(el, page) {
  const rect = el?.getBoundingClientRect?.();
  const root = page?.getBoundingClientRect?.();
  if (!rect || !root) return { x: 0, y: 0, width: 0, height: 0 };
  const scale = (page.offsetWidth ? root.width / page.offsetWidth : 1) || 1;
  // offsetWidth is a whole number, the style has the fractions
  const style = el.offsetWidth === undefined ? null : el.ownerDocument?.defaultView?.getComputedStyle?.(el);
  const width = parseFloat(style?.width) || el.offsetWidth || (style ? 0 : rect.width / scale);
  const height = parseFloat(style?.height) || el.offsetHeight || (style ? 0 : rect.height / scale);
  return {
    x: ((rect.left + rect.right) / 2 - root.left) / scale - width / 2,
    y: ((rect.top + rect.bottom) / 2 - root.top) / scale - height / 2,
    width,
    height
  };
}

function observeSize(el, info) {
  const { node, mods } = info;
  info.needsPaintSize = Boolean((mods.corner && cornerNeedsSize(mods.corner)) || gradientNeedsSize(mods.gradient) ||
    mods.shadows.some((s) => parseUDim(s.blur_radius).scale) ||
    mods.strokes.some((s) => s.stroke_sizing_mode === 'ScaledSize' || parseUDim(s.stroke_offset).scale || gradientNeedsSize(extractModifiers(s).gradient)));
  const needed = info.needsPaintSize || info.canvas || paddingNeedsSize(info) || info.imageKind === 'badge' ||
    (IMAGE_CLASSES.has(baseClassOf(node)) && pictureNeedsSize(node)) || needsArranging(info) || needsArranging(layoutContext(info).parent) || (info.textEl && (isScaled(node) || info.cutsWords));
  if (!needed || info.observed) return;
  const observer = getResizeObserver();
  if (!observer) return;
  observer.observe(el, { box: 'border-box' });
  info.observed = true;
}

/* ============================================================
 * RENDERING
 * ============================================================ */

/** Which update passes a changed JSON key needs. */
const KEY_PASSES = {
  position: 'geometry', size: 'geometry container', width: 'geometry container', height: 'geometry container',
  anchor: 'geometry', rotation: 'geometry', order: 'geometry', visible: 'geometry', z_index: 'geometry', canvas: 'container geometry',
  background_color: 'paint', background_transparency: 'paint', auto_color: 'paint',
  font_color: 'paint', font_transparency: 'paint', text_transparency: 'paint',
  text: 'text', rich: 'text', font: 'text', font_size: 'text', font_weight: 'text', font_style: 'text',
  align_x: 'text', align_y: 'text', line_height: 'text', wrap: 'text', truncate: 'text', max_visible_graphemes: 'text',
  placeholder: 'text', placeholder_color: 'text', editable: 'text', multiline: 'text',
  image: 'image', image_id: 'image', image_color: 'image', image_transparency: 'image', scale_type: 'image', resample_mode: 'image',
  tile_size: 'image', image_rect_offset: 'image', image_rect_size: 'image', slice_center: 'image', slice_scale: 'image',
  canvassize: 'container children', scrollbar_thickness: 'container', scrollbar_color: 'container', scrollbar_transparency: 'container',
  alias: 'meta', tooltip: 'meta', href: 'meta', new_tab: 'meta', robux_amount: 'meta', product: 'meta', product_type: 'meta'
};
const ALL_PASSES = 'meta container geometry text image paint children';

function updateMeta(el, info) {
  const { node } = info;
  const attributes = {
    'data-globalid': node.globalid, 'data-alias': node.alias, 'data-href': node.href, 'data-new-tab': node.new_tab,
    'data-robux': node.robux_amount, 'data-product': node.product, 'data-product-type': node.product_type, title: node.tooltip
  };
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== '') el.setAttribute(name, String(value));
  }
  const parent = info.parentEl && elementInfo.get(info.parentEl);
  if (parent && !info.building) updateNameOrder(parent);
}

function runPasses(el, info, passes) {
  const cls = baseClassOf(info.node);
  const wants = (name) => passes.includes(name);
  if (cls === 'Folder') {
    if (wants('meta')) updateMeta(el, info);
    return;
  }
  if (cls === 'Page') {
    if (wants('container')) updateContainer(el, info);
    if (wants('paint')) paintPage(el, info);
    return;
  }
  if (wants('meta')) updateMeta(el, info);
  if (wants('container')) {
    updateContainer(el, info);
    if (info.textEl && !wants('text')) fitText(el, info);
  }
  if (wants('geometry')) updateGeometry(el, info);
  if (wants('text') && (TEXT_CLASSES.has(cls) || info.mock && info.node.text !== undefined)) updateText(el, info);
  if (wants('image') && IMAGE_CLASSES.has(cls)) updateImage(el, info);
  if (wants('paint')) updatePaint(el, info);
  observeSize(el, info);
}

function forEachLaidOutChild(info, visit) {
  const host = info.host || info.el;
  const walk = (parent) => {
    for (const child of Array.from(parent.children || [])) {
      const childInfo = elementInfo.get(child);
      if (!childInfo) continue;
      if (baseClassOf(childInfo.node) === 'Folder') walk(child);
      else visit(child, childInfo);
    }
  };
  walk(host);
}

/**
 * Redraws an element after its JSON node changed.
 *
 * @param {HTMLElement} el - Rendered element
 * @param {string} [key] - Changed key of its node; without one everything is redrawn.
 *   Pass 'modifiers' after changing one of its UI… children.
 * @param {object} [node] - The node, for elements this module didn't render
 */
export function refreshElement(el, key, node = null) {
  if (!el?.style) return;
  let info = elementInfo.get(el);
  if (!info) {
    if (!node) return;
    info = { el, node, parentEl: null, mods: extractModifiers(node), mock: true };
    elementInfo.set(el, info);
  }
  const passes = key && key !== 'modifiers' ? (KEY_PASSES[key] || '') : ALL_PASSES;
  if (passes === ALL_PASSES) info.mods = extractModifiers(info.node);
  if (info.mock && key === 'modifiers') {
    if (info.mods.padding) applyUIPadding(el, info.mods.padding);
    updatePaint(el, info);
    return;
  }
  const layout = `${info.layoutType} ${info.axes}`;
  runPasses(el, info, passes);
  // A size that becomes (or stops being) automatic changes how the children are laid out.
  const relaid = layout !== `${info.layoutType} ${info.axes}`;
  if ((relaid || passes.includes('children')) && !info.mock) {
    forEachLaidOutChild(info, (child, childInfo) => updateGeometry(child, childInfo));
    updateNameOrder(info);
  }
}

/**
 * Moves a rendered element into another one, laid out by its new parent.
 *
 * @param {HTMLElement} el
 * @param {HTMLElement} newParent
 */
export function moveElement(el, newParent) {
  if (!el || !newParent || el === newParent || el.contains?.(newParent)) return;
  const info = elementInfo.get(el);
  getChildHost(newParent).appendChild(el);
  if (!info) return;
  info.parentEl = newParent;
  info.nameOrder = undefined;
  const parentInfo = elementInfo.get(newParent);
  if (parentInfo) {
    parentInfo.mods = extractModifiers(parentInfo.node);
    if (baseClassOf(parentInfo.node) !== 'Folder') updateContainer(newParent, parentInfo);
  }
  const relayout = (target, targetInfo) => {
    if (baseClassOf(targetInfo.node) === 'Folder') forEachLaidOutChild(targetInfo, (c, i) => updateGeometry(c, i));
    else updateGeometry(target, targetInfo);
  };
  relayout(el, info);
  if (parentInfo) updateNameOrder(parentInfo);
}

/**
 * Factory and renderer for a single CatWeb element node into DOM.
 *
 * @param {object} elementNode - CatWeb element definition object
 * @param {HTMLElement} [parentDomElement=null] - Optional parent DOM node to append into
 * @param {object} [context={}] - Context containing document or runtime handles
 * @returns {HTMLElement|null} The created DOM element (null for scripts and modifiers)
 */
export function renderElement(elementNode, parentDomElement = null, context = {}) {
  if (!elementNode?.class) return null;
  const fullClass = String(elementNode.class).trim();
  const [baseClass, subtype] = fullClass.split('?');
  const isFolder = baseClass === 'Folder';
  if (!isFolder && !isVisualClass(baseClass)) return null;

  const el = getActiveDocument(context).createElement('div');
  el.className = `cw-node cw-${baseClass.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
  if (subtype) {
    el.setAttribute('data-subtype', subtype);
    el.classList.add(`cw-subtype-${subtype.replace(/[^\w-]/g, '')}`);
  }

  const info = {
    el,
    node: elementNode,
    parentEl: parentDomElement && elementInfo.has(parentDomElement) ? parentDomElement : null,
    mods: extractModifiers(elementNode),
    building: true
  };
  elementInfo.set(el, info);

  if (isFolder) {
    el.style.display = 'contents';
  } else if (TEXT_CLASSES.has(baseClass)) {
    el.classList.add('cw-text-element', `cw-font-${String(elementNode.font || 'SourceSans').toLowerCase().replace(/[^a-z0-9]/g, '')}`);
  }
  if (baseClass === 'TextButton' || baseClass === 'ImageButton') el.style.cursor = 'pointer';

  runPasses(el, info, ALL_PASSES);

  if (Array.isArray(elementNode.children)) {
    for (const child of elementNode.children) {
      renderElement(child, el, context);
    }
    updateNameOrder(info);
  }
  info.building = false;

  if (parentDomElement && typeof parentDomElement.appendChild === 'function') {
    getChildHost(parentDomElement).appendChild(el);
  }
  return el;
}

/**
 * Renders an entire CatWeb document (Full Site or Component Snippet) into a target container.
 *
 * @param {object|Array} catWebDoc - Parsed CatWeb site object or snippet array
 * @param {HTMLElement} targetContainer - Target DOM element
 * @param {object} [context={}]
 * @returns {Array<HTMLElement>} Created root elements
 */
export function renderCatWebTree(catWebDoc, targetContainer, context = {}) {
  if (!catWebDoc || !targetContainer) return [];

  const isSnippet = Array.isArray(catWebDoc);
  const roots = isSnippet ? catWebDoc : (Array.isArray(catWebDoc.webcontent) ? catWebDoc.webcontent : []);

  // The page behaves like a frame: modifiers at the root lay out and paint the page itself.
  const pageNode = { class: 'Page', size: '{1,0},{1,0}', children: roots };
  const page = { el: targetContainer, node: pageNode, parentEl: null, mods: extractModifiers(pageNode) };
  elementInfo.set(targetContainer, page);
  // Starts over, because an element that is already observed isn't reported again.
  getResizeObserver()?.unobserve(targetContainer);
  getResizeObserver()?.observe(targetContainer, { box: 'border-box' });
  // The element is reused from document to document.
  targetContainer.style.padding = '';
  // A stacking context of its own keeps negative layers in front of the page's background.
  targetContainer.style.isolation = 'isolate';
  page.needsPaintSize = gradientNeedsSize(page.mods.gradient);
  updateContainer(targetContainer, page);
  if (!isSnippet && catWebDoc.background) {
    targetContainer.style.backgroundColor = plainColor(catWebDoc.background);
  }
  pageNode.background_color = isSnippet ? undefined : catWebDoc.background;
  paintPage(targetContainer, page);

  const createdRoots = [];
  for (const item of roots) {
    const el = renderElement(item, targetContainer, context);
    if (el) createdRoots.push(el);
  }
  updateNameOrder(page);
  return createdRoots;
}

/** Perceived brightness (0-255) of a hex colour. */
function brightness(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(String(hex || ''));
  return m ? 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) : 0;
}

/**
 * Canvas colour for a snippet, which has no page background of its own: dark, or white when
 * most of the text that isn't on top of a filled element would be unreadable on dark.
 *
 * @param {Array<object>} roots
 * @returns {string}
 */
export function snippetBackground(roots) {
  let dark = 0;
  let light = 0;
  const visit = (node) => {
    if (!node || typeof node !== 'object' || isFalse(node.visible)) return;
    const cls = baseClassOf(node);
    if (cls !== 'Folder') {
      if (!isVisualClass(cls) || IMAGE_CLASSES.has(cls)) return;
      if ((parseNumber(node.background_transparency) || 0) < 0.5) return;
      if (TEXT_CLASSES.has(cls) && String(node.text || '').trim() && !(parseNumber(node.font_transparency) >= 1)) {
        if (brightness(node.font_color || DEFAULT_TEXT_COLOR) < 90) dark++;
        else light++;
      }
    }
    if (Array.isArray(node.children)) node.children.forEach(visit);
  };
  if (Array.isArray(roots)) roots.forEach(visit);
  return dark > light ? '#ffffff' : '#0f0f11';
}
