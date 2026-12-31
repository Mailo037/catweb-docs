/**
 * Draws preview.webp for the templates in library/ with the Web Runner and the real pictures of Roblox.
 *
 *   node tools/render_previews.js                 all templates without a preview
 *   node tools/render_previews.js --all           all templates, again
 *   node tools/render_previews.js gif-runner      only these, again
 *
 * A template that shows next to nothing (a plain script, for example) gets no preview.
 * Needs Chrome, Chromium or Edge, see CHROME_PATH in web-runner/BUILD.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser, sleep } from '../web-runner/tests/browser.js';
import { LIBRARY_DIR, loadLibrary } from './library.js';
import { createSite } from './serve.js';

const SIZE = { width: 640, height: 360 };
/** What a picture has to show at least, measured on 192 x 108 pixels. Below that it is an empty page. */
const MIN = { colors: 20, share: 0.01 };
/** Runs in the page: draws the image small and returns it, or null when it is nearly empty. */
async function shrink({ image, size, min }) {
  const picture = new Image();
  picture.src = image;
  await picture.decode();
  const draw = (width, height) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#141417';
    context.fillRect(0, 0, width, height);
    context.drawImage(picture, 0, 0, width, height);
    return { canvas, context };
  };
  const { data } = draw(192, 108).context.getImageData(0, 0, 192, 108);
  const pixels = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const color = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    pixels.set(color, (pixels.get(color) ?? 0) + 1);
  }
  const drawn = 1 - Math.max(...pixels.values()) / (data.length / 4);
  if (pixels.size < min.colors || drawn < min.share) return null;
  return draw(size.width, size.height).canvas.toDataURL('image/webp', 0.82);
}

const names = process.argv.slice(2).filter((word) => word !== '--all');
const all = process.argv.includes('--all');
const todo = loadLibrary().map((entry) => entry.template)
  .filter((template) => template.hasJson && (names.length ? names.includes(template.slug) : all || !template.hasPreview));
const server = createSite(path.join(LIBRARY_DIR, '..', 'web-runner'));
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/index.html`;

// A browser of its own for each: only the window in front runs scripts at full speed
await Promise.all(Array.from({ length: Math.min(3, todo.length) }, async () => {
  const { page, close } = await openBrowser({ width: 1600, height: 900 });
  while (todo.length) {
    const { slug } = todo.shift();
    try {
      await page.open(address);
      await page.until(() => window.__CATWEB_APP__?.store.doc);
      const doc = JSON.parse(fs.readFileSync(path.join(LIBRARY_DIR, slug, 'content.json'), 'utf8'));
      await page.run((site) => {
        window.__CATWEB_APP__.setScreen({ id: 'desktop' });
        window.__CATWEB_APP__.loadDocument(site);
      }, doc);
      await sleep(2500); // scripts that build the page and the pictures of Roblox need a moment
      const image = await page.run(async () => (await window.CatWebAPI.captureImage({ format: 'png' })).dataUrl);
      const small = image && await page.run(shrink, { image, size: SIZE, min: MIN });
      if (small) fs.writeFileSync(path.join(LIBRARY_DIR, slug, 'preview.webp'), Buffer.from(small.split(',')[1], 'base64'));
      console.log(`${small ? 'drawn  ' : 'empty  '} ${slug}`);
    } catch (error) {
      console.log(`failed  ${slug}: ${error.message.split('\n')[0]}`);
      process.exitCode = 1;
    }
  }
  await close();
}));
server.closeAllConnections();
server.close();
