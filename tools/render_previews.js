/**
 * Draws preview.webp for the templates in library/ with the Web Runner.
 *
 *   npm install --no-save playwright && npx playwright install chromium
 *   node tools/render_previews.js                 all templates without a preview
 *   node tools/render_previews.js gif-runner      only these, again
 *
 * A template that shows next to nothing (a plain script, for example) gets no preview.
 * Set RUNNER_DIR to use another copy of the Web Runner.
 */
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { LIBRARY_DIR, loadLibrary } from './library.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const RUNNER_DIR = path.resolve(process.env.RUNNER_DIR ?? path.join(LIBRARY_DIR, '..', 'web-runner'));
const SIZE = { width: 640, height: 360 };
/** What a picture has to show at least, measured on 192 x 108 pixels. Below that it is an empty page. */
const MIN = { colors: 20, share: 0.01 };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function serve() {
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const [root, rest] = pathname.startsWith('/library/') ? [LIBRARY_DIR, pathname.slice(9)] : [RUNNER_DIR, pathname.slice(1) || 'index.html'];
    const file = path.join(root, rest);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    return fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, () => resolve(server)));
}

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

const only = process.argv.slice(2);
const todo = loadLibrary().map((entry) => entry.template)
  .filter((template) => template.hasJson && (only.length ? only.includes(template.slug) : !template.hasPreview));
const server = await serve();
const browser = await chromium.launch();
const base = `http://localhost:${server.address().port}/`;

await Promise.all(Array.from({ length: 4 }, async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  while (todo.length) {
    const { slug } = todo.shift();
    try {
      await page.goto(`${base}?url=library/${slug}/content.json`);
      await page.waitForFunction(() => window.__CATWEB_RESULT__ !== undefined, null, { timeout: 15000 });
      await page.waitForTimeout(1000); // scripts that build the page need a moment
      const image = (await page.evaluate(() => window.CatWebAPI.captureImage({ format: 'png' }))).dataUrl;
      const small = image && await page.evaluate(shrink, { image, size: SIZE, min: MIN });
      if (small) fs.writeFileSync(path.join(LIBRARY_DIR, slug, 'preview.webp'), Buffer.from(small.split(',')[1], 'base64'));
      console.log(`${small ? 'drawn  ' : 'empty  '} ${slug}`);
    } catch (error) {
      console.log(`failed  ${slug}: ${error.message.split('\n')[0]}`);
      process.exitCode = 1;
    }
  }
}));
await browser.close();
server.close();
