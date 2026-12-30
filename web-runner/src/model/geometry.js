/**
 * Writing positions and sizes the way CatWeb stores them.
 */

import { parseUDim, parseUDim2, parseVector2, isUDim2 } from '../coordinates.js';

/** Number without noise: at most four decimals, never "-0". */
export function num(value, digits = 4) {
  const n = Number(Number(value).toFixed(digits));
  return String(Object.is(n, -0) || !Number.isFinite(n) ? 0 : n);
}

export const udimText = ({ scale, offset }) => `${num(scale)}, ${num(offset, 2)}`;
export const udim2Text = (u) => `{${num(u.scaleX)}, ${num(u.offsetX, 2)}},{${num(u.scaleY)}, ${num(u.offsetY, 2)}}`;
export const vectorText = (x, y) => `${num(x)}, ${num(y)}`;

/**
 * The size of an element. CatWeb spreads it over three keys: "auto_y" takes its width from
 * `width`, "auto_x" its height from `height`.
 * @returns {{ x: { scale: number, offset: number, hug: boolean }, y: { scale: number, offset: number, hug: boolean } }}
 */
export function readSize(node) {
  const size = String(node?.size ?? '');
  const hugX = size === 'auto' || size === 'auto_x' || size === 'auto_xy';
  const hugY = size === 'auto' || size === 'auto_y' || size === 'auto_xy';
  const plain = isUDim2(size) ? parseUDim2(size) : { scaleX: 0, offsetX: 100, scaleY: 0, offsetY: 100 };
  const x = size === 'auto_y' && node.width !== undefined ? parseUDim(node.width) : { scale: plain.scaleX, offset: plain.offsetX };
  const y = size === 'auto_x' && node.height !== undefined ? parseUDim(node.height) : { scale: plain.scaleY, offset: plain.offsetY };
  return { x: { ...x, hug: hugX }, y: { ...y, hug: hugY } };
}

/** The keys that give an element this size. */
export function sizeChanges({ x, y }) {
  if (x.hug && y.hug) return { size: 'auto', width: undefined, height: undefined };
  if (x.hug) return { size: 'auto_x', width: undefined, height: udimText(y) };
  if (y.hug) return { size: 'auto_y', width: udimText(x), height: undefined };
  return { size: udim2Text({ scaleX: x.scale, offsetX: x.offset, scaleY: y.scale, offsetY: y.offset }), width: undefined, height: undefined };
}

/**
 * Adds pixels to one axis. An axis that only has a scale keeps being relative, everything
 * else grows by its offset.
 * @param {{ scale: number, offset: number }} axis
 * @param {number} px
 * @param {number} whole - What a scale of 1 is in pixels
 */
export function growAxis(axis, px, whole) {
  if (axis.scale !== 0 && axis.offset === 0 && whole > 0) return { ...axis, scale: axis.scale + px / whole };
  return { ...axis, offset: axis.offset + px };
}

/** A way across the page, turned by an angle. */
export function turned(x, y, degrees) {
  if (!degrees) return [x, y];
  const angle = degrees * Math.PI / 180;
  return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
}

export { parseUDim, parseUDim2, parseVector2 };
