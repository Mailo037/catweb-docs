#!/usr/bin/env node

/**
 * Keeps icons out of the asset library that CatWeb refuses.
 *
 *   node tools/check_icons.js          asks Roblox about every icon and sorts them again
 *   node tools/check_icons.js --lists  only writes the lists again, without asking
 *
 * CatWeb imports a picture only when "Distribute on Creator Store" is ticked for it or the
 * player owns it. Icons without that are kept in asset-library/not-on-store.json, which
 * nothing reads but this file, and come back as soon as they are on the store.
 * Only IDs are sent to Roblox, without a login.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const HOME = fileURLToPath(new URL('../asset-library/', import.meta.url));
const STORE = 'https://apis.roblox.com/toolbox-service/v1/items/details?assetIds=';
const AT_ONCE = 100;

const read = (name) => JSON.parse(fs.readFileSync(HOME + name, 'utf8'));
/** Git on Windows can have turned the ends of the lines */
const readText = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const write = (name, items) => fs.writeFileSync(HOME + name, `[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]\n`);

/** ID → ID of the texture, for every one of them that is free on the Creator Store */
async function onStore(ids) {
  for (let i = 1; ; i++) {
    const answer = await fetch(STORE + ids.join(','), { signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (answer?.ok) {
      const { data } = await answer.json();
      return data.filter(({ asset, fiatProduct }) => asset.textureId && fiatProduct?.published && fiatProduct.purchasable).map(({ asset }) => [String(asset.id), asset.textureId]);
    }
    // None of them is on the store. When that is wrong, the check for half of the icons below stops it.
    if (answer?.status === 404) return [];
    // Without an answer nothing may be thrown out
    if (i === 6) throw new Error(`Roblox doesn't answer (${answer?.status ?? 'no connection'}). Nothing was changed.`);
    await new Promise((done) => setTimeout(done, 1500 * i));
  }
}

const icons = read('icons.json');
const away = read('not-on-store.json');
const categories = [...new Set(icons.map((item) => item.category))];
let kept = icons;
let out = away;

if (!process.argv.includes('--lists')) {
  const all = [...icons, ...away];
  const textures = new Map();
  for (let i = 0; i < all.length; i += AT_ONCE) for (const [id, texture] of await onStore(all.slice(i, i + AT_ONCE).map((item) => item.id))) textures.set(id, texture);
  if (textures.size < all.length / 2) throw new Error('Roblox knows less than half of the icons, which can’t be right. Nothing was changed.');
  kept = all.filter((item) => textures.has(item.id)).map((item) => ({ ...item, image: `rbxassetid://${textures.get(item.id)}` }));
  out = all.filter((item) => !textures.has(item.id));
}

const order = (a, b) => categories.indexOf(a.category) - categories.indexOf(b.category) || Number(!!b.preferred) - Number(!!a.preferred) || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.p - b.p);
kept.sort(order);
out.sort(order);
write('icons.json', kept);
write('not-on-store.json', out);

/* ---------------- the lists for reading ---------------- */

const look = (item) => [item.style, item.tint && 'white', item.tone, item.favicon && 'favicon'].filter(Boolean).join(', ');
const table = (items) => ['| Name | Look | image_id | image | Also find it as |', '|---|---|---|---|---|',
  ...items.map((item) => `| ${item.name} | ${look(item)} | \`${item.id}\` | \`${item.image}\` | ${item.tags.join(', ')} |`)].join('\n');

let readme = readText(`${HOME}README.md`);
for (const category of categories) {
  const file = `${HOME}icons/${category}.md`;
  const old = readText(file);
  const items = kept.filter((item) => item.category === category);
  const parts = { Preferred: items.filter((item) => item.preferred), More: items.filter((item) => !item.preferred) };
  let text = old.replace(/^(# .+: )[\d,]+ icons/, `$1${items.length} icons`);
  for (const [name, some] of Object.entries(parts)) {
    text = text.replace(new RegExp(`(## ${name}: )[\\d,]+ icons?(\\n\\n.+\\n\\n)(?:\\|.*(?:\\n|$))+`), (_, head, hint) => `${head}${some.length} icons${hint}${table(some)}\n`);
  }
  fs.writeFileSync(file, text);
  readme = readme.replace(new RegExp(`(\\(icons/${category}\\.md\\) \\| )\\d+ \\| \\d+`), `$1${items.length} | ${parts.Preferred.length}`);
}
fs.writeFileSync(`${HOME}README.md`, readme);
console.log(`${kept.length} icons, ${kept.filter((item) => item.preferred).length} of them preferred. ${out.length} are not on the Creator Store.`);
