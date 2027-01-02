#!/usr/bin/env node

/**
 * Serves the Web Runner or the built website on this computer, and asks Roblox where its
 * pictures are, because a browser may not do that itself.
 *
 *   node tools/serve.js [folder] [port]     web-runner and 3000 unless something else is said
 *
 *   GET /roblox/images?ids=128490289676597,avatar:1   →  { "128490289676597": "https://tr.rbxcdn.com/…" }
 *
 * Only IDs are sent to Roblox, without a login. Sounds need one, so they are not served.
 */

import { readFile, stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { askRoblox } from '../web-runner/src/roblox_thumbnails.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2'
};
const MOST = 50;
/** How long an answer is good for (ms) */
const FRESH = 60 * 60 * 1000;

/** The app itself has no icons and sounds; on the website they lie next to it. */
const BESIDE = fileURLToPath(new URL('../asset-library', import.meta.url));

/** @param {string} folder @param {{ ask?: typeof askRoblox }} [options] */
export function createSite(folder, { ask = askRoblox } = {}) {
  const root = path.resolve(folder);
  const kept = new Map();

  const images = async (ids) => {
    const now = Date.now();
    const missing = ids.filter((id) => !(kept.get(id)?.until > now));
    if (missing.length) {
      const found = await ask(missing);
      // '' is still being drawn and is asked for again next time
      for (const id of missing) kept.set(id, { url: found[id] ?? null, until: found[id] === '' ? 0 : now + FRESH });
    }
    return Object.fromEntries(ids.map((id) => [id, kept.get(id).url]).filter(([, url]) => url !== null));
  };

  return http.createServer(async (request, response) => {
    const send = (status, type, content) => {
      response.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : content);
    };
    try {
      const url = new URL(request.url, 'http://localhost');
      if (!['GET', 'HEAD'].includes(request.method)) return send(405, 'text/plain', 'Only GET');
      if (url.pathname === '/roblox/images') {
        const ids = [...new Set((url.searchParams.get('ids') ?? '').split(','))];
        if (ids.length > MOST || !ids.every((id) => /^(avatar:)?\d{1,20}$/.test(id))) return send(400, 'application/json', '{"error":"ids has to be up to 50 numbers"}');
        try {
          return send(200, 'application/json', JSON.stringify(await images(ids)));
        } catch (error) {
          return send(502, 'application/json', JSON.stringify({ error: error.message }));
        }
      }
      const name = path.posix.normalize(decodeURIComponent(url.pathname));
      let file = path.resolve(root, `.${name}`);
      if (file !== root && !file.startsWith(root + path.sep)) return send(403, 'text/plain', 'Not here');
      if (/^\/asset-library\/((icons|sounds)\.json|previews\/icons-\d+\.webp)$/.test(name) && !(await stat(file).catch(() => null))) file = path.join(BESIDE, name.slice('/asset-library/'.length));
      if ((await stat(file).catch(() => null))?.isDirectory()) {
        if (!url.pathname.endsWith('/')) {
          // One slash at the start: two would be another host
          response.writeHead(301, { location: `/${url.pathname.replace(/^\/+/, '')}/${url.search}` });
          return response.end();
        }
        file = path.join(file, 'index.html');
      }
      const content = await readFile(file).catch(() => null);
      return content ? send(200, TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', content) : send(404, 'text/plain', 'Not found');
    } catch {
      return send(400, 'text/plain', 'Bad request');
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2] ?? fileURLToPath(new URL('../web-runner', import.meta.url));
  const port = Number(process.argv[3] ?? 3000);
  createSite(folder).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
}
