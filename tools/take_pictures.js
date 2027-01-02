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
/** Where the pictures of Roblox are. A page somebody else wrote can't make the browser open anything else. */
const HOSTS = ['*.rbxcdn.com'];

/** @returns {[number, number]|null} "800x360" as numbers, or null when it is no size a page can have */
export function readSize(text) {
  const sides = /^\s*(\d+)\s*x\s*(\d+)\s*$/i.exec(text)?.slice(1).map(Number);
  return sides?.every((side) => side >= SIDE[0] && side <= SIDE[1]) ? sides : null;
}

/**
 * @param {object|Array} doc - The CatWeb JSON
 * @param {object} [options]
 * @param {[number, number][]} [options.sizes]
 * @param {string[]} [options.press] - Names of elements that are pressed first, one after the other
 * @param {number} [options.wait] - Time after every press (ms)
 * @param {number} [options.most] - Most bytes of all pictures together. Larger ones become JPEG
 * @param {{ app: string, args: string[] }} [options.browser] - See openBrowser
 * @param {(picture: { width: number, height: number, mime: string, data: Buffer, messages: string[] }) => void} [options.onPicture] - Gets each picture as soon as it is there
 * @returns {Promise<{ width: number, height: number, mime: string, data: Buffer, messages: string[] }[]>} messages: warnings and errors of the scripts
 */
export async function takePictures(doc, { sizes = SIZES.map(readSize), press = [], wait = 900, most = Infinity, browser: chosen, onPicture } = {}) {
  const server = createSite(fileURLToPath(new URL('../web-runner', import.meta.url)));
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  let browser;
  const pictures = [];
  try {
    browser = await openBrowser({ width: 1600, height: 900, hosts: HOSTS, browser: chosen });
    const { page } = browser;
    page.patience = 20_000; // a small server needs longer to start
    for (const [width, height] of sizes) {
      await page.open(`http://127.0.0.1:${server.address().port}/index.html`);
      await page.until(() => window.__CATWEB_APP__?.store.doc);
      await page.run((site, screen) => {
        window.__CATWEB_APP__.setScreen(screen);
        window.__CATWEB_APP__.loadDocument(site);
      }, doc, { id: 'own', width, height });
      await sleep(SETTLE);
      for (const name of press) {
        const found = await page.run((alias) => {
          const element = document.querySelector(`[data-alias="${CSS.escape(alias)}"]`);
          for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) element?.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 }));
          return Boolean(element);
        }, name);
        if (!found) throw new Error(`No element is called ${name}`);
        await sleep(wait);
      }
      const { mime, dataUrl } = await page.run(draw, Number.isFinite(most) ? Math.floor(most / sizes.length) : null);
      if (mime === 'image/svg+xml') throw new Error('The browser could not draw this page as a picture');
      const messages = await page.run(() => window.__CATWEB_APP__.dock.entries.filter(({ level }) => level === 'warn' || level === 'error').map(({ level, message, eventName }) => `${level}: ${message}${eventName ? ` (${eventName})` : ''}`));
      const picture = { width, height, mime, data: Buffer.from(dataUrl.split(',')[1], 'base64'), messages: [...new Set(messages)] };
      pictures.push(picture);
      onPicture?.(picture);
    }
    return pictures;
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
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
