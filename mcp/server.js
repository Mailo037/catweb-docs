#!/usr/bin/env node
/**
 * MCP server for CatWeb. It talks JSON-RPC over stdin and stdout, one message per line, and reads
 * everything from the website, so it needs no account, no key and no dependencies.
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio
 */
import fs from 'node:fs';
import { createServer } from './protocol.js';
import { pictureTools } from './render_page.js';
import { DEFAULT_SITE, Site } from './tools.js';

const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const handle = createServer({ site: new Site(process.env.CATWEB_SITE_URL || DEFAULT_SITE), version, more: pictureTools() });

async function receive(line) {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  if (!Array.isArray(message)) {
    const response = await handle(message);
    if (response) send(response);
    return;
  }
  const responses = (await Promise.all(message.map(handle))).filter(Boolean);
  if (responses.length) send(responses);
}

const send = (response) => process.stdout.write(`${JSON.stringify(response)}\n`);

if (process.argv.includes('--version')) {
  console.log(version);
} else {
  process.stdout.on('error', () => process.exit(0)); // the app has gone away
  // Not readline: since Node.js 24 it also splits at U+2028 and U+2029, which may be inside of a message
  let rest = '';
  process.stdin.setEncoding('utf8').on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    lines.forEach(receive);
  }).on('end', () => receive(rest));
}
