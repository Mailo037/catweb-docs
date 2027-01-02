/**
 * Draws a page with the Web Runner in a browser without a window, with its scripts running.
 * tools/picture.js and the MCP server take their pictures with it.
 *
 * Needs Chrome, Chromium or Edge, see CHROME_PATH in web-runner/BUILD.md.
 */
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from '../web-runner/tests/browser.js';
import { createSite } from './serve.js';

export const SIZES = ['1920x1080', '800x360'];
const SIDE = [200, 4096];
/** Scripts and the pictures of Roblox need a moment (ms) */
const SETTLE = 2500;
/** The same after a reload, when the pictures are there already */
export const RELOAD = 1200;
/** Where the pictures of Roblox are. A page somebody else wrote can't make the browser open anything else. */
const HOSTS = ['*.rbxcdn.com'];

/** @returns {[number, number]|null} "800x360" as numbers, or null when it is no size a page can have */
export function readSize(text) {
  const sides = /^\s*(\d+)\s*x\s*(\d+)\s*$/i.exec(text)?.slice(1).map(Number);
  return sides?.every((side) => side >= SIDE[0] && side <= SIDE[1]) ? sides : null;
}

/**
 * @typedef {{ width: number, height: number, mime: string, data: Buffer, messages: string[], after?: string, stopped?: string }} Picture
 *   messages: what the scripts printed, as "error: …", "warn: …" or "log: …". after: the step before it.
 *   stopped: why the steps did not go on; the picture shows the page at that moment
 *
 * @param {object|Array} doc - The CatWeb JSON
 * @param {object} [options]
 * @param {[number, number][]} [options.sizes]
 * @param {ReturnType<typeof import('./test_steps.js').readSteps>} [options.steps] - What is done on the page first, in every size
 * @param {number} [options.wait] - Time after every press, Enter and key (ms)
 * @param {number} [options.most] - Most bytes of all pictures together. Larger ones become JPEG
 * @param {{ app: string, args: string[] }} [options.browser] - See openBrowser
 * @param {(picture: Picture) => void} [options.onPicture] - Gets each picture as soon as it is there
 * @returns {Promise<Picture[]>}
 */
export async function takePictures(doc, { sizes = SIZES.map(readSize), steps = [], wait = 900, most = Infinity, browser: chosen, onPicture } = {}) {
  const server = createSite(fileURLToPath(new URL('../web-runner', import.meta.url)));
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  let browser;
  const pictures = [];
  const share = Number.isFinite(most) ? Math.floor(most / countPictures(sizes, steps)) : null;
  try {
    browser = await openBrowser({ width: 1600, height: 900, hosts: HOSTS, browser: chosen });
    const { page } = browser;
    page.patience = 20_000; // a small server needs longer to start
    for (const [width, height] of sizes) {
      const take = async (more) => {
        const { mime, dataUrl } = await page.run(draw, share);
        if (mime === 'image/svg+xml') throw new Error('The browser could not draw this page as a picture');
        const messages = await page.run(() => window.__CATWEB_APP__.dock.entries.filter(({ level }) => level !== 'info').map(({ level, message, eventName, repeat }) => `${level}: ${message}${repeat > 1 ? ` (${repeat} times)` : ''}${eventName && level !== 'log' ? ` (${eventName})` : ''}`));
        const picture = { width, height, mime, data: Buffer.from(dataUrl.split(',')[1], 'base64'), messages: [...new Set(messages)], ...more };
        pictures.push(picture);
        onPicture?.(picture);
      };
      await page.open(`http://127.0.0.1:${server.address().port}/index.html`);
      await page.until(() => window.__CATWEB_APP__?.store.doc);
      await page.run((site, screen) => {
        window.__CATWEB_APP__.setScreen(screen);
        window.__CATWEB_APP__.loadDocument(site);
      }, doc, { id: 'own', width, height });
      await sleep(SETTLE);
      let before;
      let stopped;
      for (const step of steps) {
        if (step.what === 'picture') await take({ after: before ?? 'the start' });
        else stopped = await act(page, step, wait);
        if (stopped) {
          stopped = `${step.source}: ${stopped}`;
          break;
        }
        before = step.source;
      }
      if (stopped || steps.at(-1)?.what !== 'picture') await take({ ...(before && { after: before }), ...(stopped && { stopped }) });
    }
    return pictures;
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
}

/** How many pictures there will be. */
export const countPictures = (sizes, steps) => sizes.length * (steps.filter(({ what }) => what === 'picture').length + (steps.at(-1)?.what === 'picture' ? 0 : 1));

/** Does one step. @returns {Promise<string|undefined>} Why it is not possible */
async function act(page, { what, name, value }, wait) {
  switch (what) {
    case 'wait': await sleep(Number(name)); return undefined;
    case 'reload':
      await page.run(() => window.__CATWEB_APP__.restart());
      await sleep(RELOAD);
      return undefined;
    case 'cookie':
      await page.run((key, text) => {
        let content = text;
        if (/^[[{]/.test(text)) try { content = JSON.parse(text); } catch { /* a text that only begins like a table */ }
        window.__CATWEB_APP__.view.cookies.set(key, content);
      }, name, value);
      return undefined;
    case 'date': await page.run(setClock, Date.parse(name)); return undefined;
    case 'key':
      await page.run(() => document.activeElement?.blur());
      await page.keys(name);
      break;
    default: {
      const problem = await page.run(touch, what, name);
      if (problem) return problem;
      if (what === 'type') {
        if (value) await page.send('Input.insertText', { text: value });
        else await page.keys('Delete');
        await page.frames();
        return undefined;
      }
      if (what === 'submit') await page.keys('Enter');
    }
  }
  await sleep(wait);
  return undefined;
}

/** Runs in the page: finds the element somebody would see, and presses it or puts the cursor into it. */
function touch(what, path) {
  let places = [document];
  let found = [];
  for (const part of path.split('.')) {
    const [, alias, number] = /^(.*?)(?:#(\d+))?$/s.exec(part);
    found = [...new Set(places.flatMap((place) => [...place.querySelectorAll(`[data-alias="${CSS.escape(alias)}"]`)]))];
    if (!found.length) return `No element is called ${alias}${places[0] === document ? '' : ' in there'}`;
    if (number) {
      if (!found[number - 1]) return `There ${found.length === 1 ? 'is only 1' : `are only ${found.length}`} called ${alias}`;
      found = [found[number - 1]];
    }
    places = found;
  }
  const isShown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
  const element = found.find(isShown);
  if (!element) return `${path} is hidden at this moment, so nobody can use it`;
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const box = element.getBoundingClientRect();
  const catches = '.cw-textbutton, .cw-imagebutton, .cw-textbox';
  const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest(catches);
  if (top && !element.contains(top) && !top.contains(element)) return `${path} lies under ${top.dataset.alias || 'another button'}, which catches the press`;
  if (what === 'press') {
    // Scripts can ask where the cursor is
    const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) element.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, ...at }));
    return null;
  }
  const field = element.querySelector('.cw-text-input');
  if (!field || !element.matches('.cw-textbox')) return `${path} is no input`;
  field.focus();
  if (what === 'type') field.select();
  return null;
}

/** Runs in the page: the clock goes on from another time. */
function setClock(time) {
  const Real = window.__realDate ??= Date;
  const shift = time - Real.now();
  window.Date = class extends Real {
    constructor(...args) {
      if (args.length) super(...args);
      else super(Real.now() + shift);
    }

    static now() {
      return Real.now() + shift;
    }
  };
}

/** Runs in the page. Photos make a PNG very large, so that is drawn again as JPEG until it fits. */
async function draw(most) {
  const picture = await window.CatWebAPI.captureImage({ format: 'png' });
  const fits = (url) => most === null || (url.length - url.indexOf(',')) * 0.75 <= most;
  if (picture.mime !== 'image/png' || fits(picture.dataUrl)) return picture;
  const image = new Image();
  image.src = picture.dataUrl;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  canvas.getContext('2d').drawImage(image, 0, 0);
  let dataUrl;
  for (const quality of [0.85, 0.6, 0.35]) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (fits(dataUrl)) break;
  }
  return { mime: 'image/jpeg', dataUrl };
}
