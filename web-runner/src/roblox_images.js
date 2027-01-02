/**
 * The real pictures of Roblox: images, icons and avatars.
 *
 * Roblox tells every program where the picture of an ID is, but browsers may only ask from
 * its own pages. So the server the app comes from asks (`tools/serve.js`). Where there is
 * none, as on a static host or when index.html is opened as a file, RoProxy is asked. When that fails too, the icons of the asset
 * library are cut out of its previews. Without all of them, and in Node, the caller draws a
 * placeholder.
 */

import { PROXY, askRoblox } from './roblox_thumbnails.js';

/** Together in one question, and how long to wait for more of them (ms) */
const AT_ONCE = 50;
const WAIT = 30;
/** How long after a question without an answer it is asked once more, and how long a picture counts as missing (ms) */
const AGAIN = 1500;
const MISSING = 30000;
/** How often a picture is asked for that Roblox is still drawing */
const ROUNDS = 4;
/** How the pictures lie in a file of asset-library/previews */
export const ICON_SHEET = { columns: 20, count: 400, cell: 64 };

/** ID or "avatar:" and the ID of a user → data URL, or null when there is none */
const known = new Map();
/** Who wants to know when a picture is there */
const waiting = new Map();
/** ID → how often Roblox was still drawing it */
const drawing = new Map();
let asked = [];
let timer = 0;
let running = 0;
let hasServer = true;
let library = null;
let places = null;

const comesFrom = (protocol) => typeof location !== 'undefined' && protocol.test(location.protocol ?? '') && typeof fetch === 'function';
const online = () => comesFrom(/^(https?|file):$/);
/** Whether there are other files next to the app that it may read */
const hasFiles = () => comesFrom(/^https?:$/);

/**
 * @param {string} id - Digits, or "avatar:" with digits
 * @param {() => void} [done] - Called once when the answer is there
 * @returns {string|null|undefined} The picture as a data URL, null when there is none, undefined while it loads
 */
export function robloxImage(id, done) {
  if (!online() || !/^(avatar:)?\d{1,20}$/.test(id)) return null;
  if (known.has(id)) return known.get(id);
  if (!waiting.has(id)) {
    waiting.set(id, new Set());
    asked.push(id);
    timer ||= setTimeout(ask, WAIT);
  }
  if (done) waiting.get(id).add(done);
  return undefined;
}

/** Waits until every picture is there, but not longer than `most` milliseconds. */
export async function imagesLoaded(most = 5000) {
  const end = Date.now() + most;
  while ((asked.length || running) && Date.now() < end) await new Promise((done) => setTimeout(done, 25));
}

async function ask() {
  timer = 0;
  const ids = asked.splice(0, AT_ONCE);
  if (asked.length) timer = setTimeout(ask, WAIT);
  running++;
  try {
    let places = await fromServer(ids);
    if (!places) {
      await new Promise((done) => setTimeout(done, AGAIN));
      places = await fromServer(ids);
    }
    await Promise.all(ids.map(async (id) => {
      const address = places?.[id];
      const round = (drawing.get(id) ?? 0) + 1;
      if (address === '' && round < ROUNDS) {
        drawing.set(id, round);
        asked.push(id);
        timer ||= setTimeout(ask, AGAIN);
        return;
      }
      drawing.delete(id);
      const picture = (address && (await read(address) ?? await read(address))) || await fromLibrary(id);
      settle(id, picture);
      // Roblox was only out of reach: whoever draws it later asks again
      if (!picture && (address !== undefined || !places)) setTimeout(() => known.delete(id), MISSING);
    }));
  } finally {
    running--;
  }
}

function settle(id, picture) {
  known.set(id, picture);
  const all = waiting.get(id) ?? [];
  waiting.delete(id);
  for (const done of all) done();
}

/** Where the pictures are: { id: address }, or null without an answer */
async function fromServer(ids) {
  if (!hasServer || !hasFiles()) return fromProxy(ids);
  try {
    const answer = await fetch(`roblox/images?ids=${ids.map(encodeURIComponent).join(',')}`);
    if (answer.status === 404) {
      hasServer = false;
      return fromProxy(ids);
    }
    return answer.ok ? await answer.json() : null;
  } catch {
    return null;
  }
}

const fromProxy = (ids) => askRoblox(ids, PROXY).catch(() => null);

/** As text, so that the picture is also part of a picture of the page. */
async function read(address) {
  try {
    const answer = await fetch(address, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!answer.ok) return null;
    const blob = await answer.blob();
    if (!/^image\//i.test(blob.type)) return null;
    return await new Promise((done, fail) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.onerror = fail;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** All icons of the asset library, or none where it isn't published next to the app. */
export function iconLibrary() {
  if (!hasFiles()) return Promise.resolve([]);
  library ??= fetch('asset-library/icons.json').then((answer) => (answer.ok ? answer.json() : [])).catch(() => { library = null; return []; });
  return library;
}

let sounds = null;

/** All sounds of the asset library, or none when the app has no server. @returns {Promise<Array<{ id: string, name: string, category: string, seconds: number, tags?: string[], title: string, creator: string }>>} */
export function soundLibrary() {
  if (!hasFiles()) return Promise.resolve([]);
  sounds ??= fetch('asset-library/sounds.json').then((answer) => (answer.ok ? answer.json() : [])).catch(() => { sounds = null; return []; });
  return sounds;
}

/** The file with the picture of an icon */
export const iconFile = (place) => `asset-library/previews/icons-${String(Math.floor(place / ICON_SHEET.count)).padStart(2, '0')}.webp`;

async function fromLibrary(id) {
  places ??= iconLibrary().then((icons) => new Map(icons.map((item) => [item.id, item.p])));
  const SHEET = ICON_SHEET;
  const place = (await places).get(id);
  if (place === undefined) return null;
  try {
    const sheet = new Image();
    sheet.src = iconFile(place);
    await sheet.decode();
    const canvas = document.createElement('canvas');
    canvas.width = SHEET.cell;
    canvas.height = SHEET.cell;
    const at = place % SHEET.count;
    canvas.getContext('2d').drawImage(sheet, (at % SHEET.columns) * SHEET.cell, Math.floor(at / SHEET.columns) * SHEET.cell, SHEET.cell, SHEET.cell, 0, 0, SHEET.cell, SHEET.cell);
    return canvas.toDataURL();
  } catch {
    return null;
  }
}
