/**
 * The dialogs of the app: starting a site, opening one, sharing, shortcuts.
 */

import { captureCanvasImage, encodeShareData } from '../api_protocol.js';
import { keepSite, listSites, readDraft, readSite, removeSite } from '../model/library.js';
import { PRELOADED_SAMPLES, SAMPLE_NAMES } from '../model/samples.js';
import { makeSite, SITES } from '../model/templates.js';
import { renderCatWebTree } from '../elements.js';
import { copyText, enter, h, icon, keyLabel, saveFile } from '../ui/dom.js';
import { openDialog, toast } from '../ui/dialog.js';
import { contextMenu } from '../ui/menu.js';

/** Share links longer than this may get cut off by chat apps. */
const LONG_LINK = 32000;

const PAGE = { width: 1920, height: 1080 };

/** A small picture of a site, drawn by the engine itself. It is as wide as the card it is in. */
function thumbnail(doc) {
  const page = h('div.wr-thumb-page', { inert: true, style: { width: `${PAGE.width}px`, height: `${PAGE.height}px` } });
  const box = h('div.wr-thumb', { style: { aspectRatio: `${PAGE.width} / ${PAGE.height}`, background: doc.background ?? '#ffffff' } }, page);
  new ResizeObserver(() => { page.style.transform = `scale(${box.clientWidth / PAGE.width})`; }).observe(box);
  requestAnimationFrame(() => {
    try {
      renderCatWebTree(JSON.parse(JSON.stringify(doc)), page);
    } catch {
      page.remove();
    }
  });
  return box;
}

/** New sites, the sites of this browser and the examples in one place. */
export function openStart(studio, tab = 'new') {
  const dialog = openDialog({ title: 'Open', body: null, width: 760 });
  const body = dialog.box.querySelector('.wr-dialog-body');
  const tabs = [['new', 'New'], ['mine', 'Your sites'], ['examples', 'Examples']];
  const bar = h('div.wr-tabs', { role: 'tablist' });
  const content = h('div.wr-start');
  const open = async (doc, meta) => {
    dialog.close();
    return studio.documents.openSafely(doc, meta);
  };
  const views = {
    new: () => h('div.wr-cards', null, SITES.map((site) => {
      const doc = makeSite(site.id);
      return h('button.wr-card', { onclick: async () => { if (await open(doc, { edit: true, edited: true }) && site.id === 'blank') studio.openPanel('insert'); } },
        thumbnail(doc), h('b', null, site.name), h('small', null, site.hint));
    })),
    mine: () => {
      const sites = listSites();
      if (!sites.length) return h('div.wr-empty', null, icon('page', 24), h('span', null, 'Sites you worked on appear here when you open another one. They stay in this browser.'));
      const remove = (site) => {
        const json = readSite(site.id);
        const draft = readDraft(site.id);
        removeSite(site.id);
        show('mine');
        // The keyboard goes on with the next one
        (content.querySelectorAll('.wr-row')[sites.indexOf(site)] ?? bar.querySelector('[aria-selected="true"]')).focus();
        const undo = () => {
          // The open site can have been kept again in the meantime, with what was changed since
          if (readSite(site.id) === null && !keepSite({ ...site, json, draft })) toast(`The browser has no room left for ${site.name || 'Untitled'}`, { kind: 'problem', action: { label: 'Save', run: () => saveFile(`${site.name || 'site'}.json`, json, 'application/json') } });
          if (dialog.box.isConnected) show('mine');
        };
        toast(`Removed ${site.name || 'Untitled'}`, { action: { label: 'Undo', run: undo } });
      };
      const openSite = (site) => {
        const json = readSite(site.id);
        if (studio.documents.holds(site.id)) dialog.close();
        else if (json) open(JSON.parse(json), { id: site.id, edit: true });
      };
      return h('div.wr-list', null, sites.map((site) => {
        const isOpen = studio.documents.holds(site.id);
        const row = h('div.wr-row', {
          tabindex: '0', 'aria-current': isOpen ? 'true' : null, onclick: () => openSite(site), onkeydown: (e) => { if (e.key === 'Enter' && e.target === row) openSite(site); }
        }, icon('page'), h('span.wr-row-label', null, site.name || 'Untitled'), h('span.wr-row-note', null, isOpen ? 'Open' : ago(site.time)),
        h('button.wr-icon-btn', { 'data-tip': 'Remove from this browser', 'aria-label': 'Remove', onclick: (e) => { e.stopPropagation(); remove(site); } }, icon('trash', 16)));
        contextMenu(row, () => [
          { label: 'Open', icon: 'open', action: () => openSite(site) },
          'line',
          { label: 'Remove from this browser', icon: 'trash', danger: true, action: () => remove(site) }
        ], site.name || 'Untitled');
        return row;
      }));
    },
    examples: () => h('div.wr-list', null, Object.entries(SAMPLE_NAMES).map(([key, { name, hint }]) => h('button.wr-row.is-tall', { onclick: () => open(PRELOADED_SAMPLES[key], { sampleKey: key }) },
      icon(Array.isArray(PRELOADED_SAMPLES[key]) ? 'layers' : 'page'), h('span.wr-row-label', null, name, h('small', null, hint)))))
  };
  const show = (id) => {
    for (const button of bar.children) button.setAttribute('aria-selected', String(button.dataset.tab === id));
    content.replaceChildren(enter(views[id]()));
  };
  bar.append(...tabs.map(([id, name]) => h('button', { role: 'tab', data: { tab: id }, onclick: () => show(id) }, name)));
  body.append(h('div.wr-start-head', null, bar, h('button.wr-btn', { onclick: () => { dialog.close(); studio.documents.pickFile(); } }, icon('open'), 'Open a file')), content);
  show(tab);
  return dialog;
}

function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  const days = Math.round(minutes / 60 / 24);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
}

/** Copies a `#data=` link that opens this document. */
export async function copyShareLink(studio) {
  studio.flush();
  let url;
  try {
    const { origin, protocol, pathname } = location;
    url = `${origin === 'null' ? `${protocol}//` : origin}${pathname}#data=${encodeShareData(studio.store.doc)}`;
  } catch (err) {
    toast(`Could not create a link: ${err.message}`, { kind: 'problem' });
    return;
  }
  if (!await copyText(url)) {
    const field = h('textarea.wr-input.is-mono', { rows: 5, readonly: true, value: url, 'data-focus': true });
    openDialog({ title: 'Copy this link', body: field });
    field.select();
    return;
  }
  if (studio.documents.tellUnfinished('Link copied')) return;
  if (location.protocol === 'file:') toast('Link copied. It points to a file on this computer, so it only works here.', { kind: 'problem' });
  else if (url.length > LONG_LINK) toast(`Link copied. With ${Math.round(url.length / 1024)} KB some chat apps cut it off.`, { kind: 'problem' });
  else toast('Link copied');
}

/** Saves the page as it looks right now. */
export async function exportPicture(studio, name) {
  toast('Drawing the picture…');
  try {
    const { dataUrl, mime } = await captureCanvasImage(studio.previewCanvas, { page: studio.stage.screen });
    saveFile(`${name}.${mime === 'image/png' ? 'png' : 'svg'}`, dataUrl);
    toast('Picture saved');
  } catch (err) {
    toast(`Could not draw the picture: ${err.message}`, { kind: 'problem' });
  }
}

const SHORTCUTS = [
  ['Everywhere', [
    ['Undo', 'Mod+Z'], ['Redo', 'Mod+Shift+Z'], ['Save as a file', 'Mod+S'], ['Run or stop', 'Mod+Enter'], ['Run from the start', 'R'], ['Hide the panel on the left', 'Mod+B'], ['Hide the panel on the right', 'Mod+Shift+B'],
    ['Page, blocks, code, JSON', '1 – 4'], ['Console', 'C'], ['Problems', 'D'], ['Sound', 'M'], ['Copy a link', 'S']
  ]],
  ['Code', [['Suggestions', 'Mod+Space'], ['Comment', 'Mod+/'], ['Move lines in or out', 'Tab']]],
  ['Page', [
    ['Select or use the page', 'V'], ['Move by 1 or 10 pixels', '← → ↑ ↓'], ['Duplicate', 'Mod+D'], ['Put into a frame', 'Mod+G'], ['Take out of the frame', 'Mod+Shift+G'], ['Forward, backward', '] ['],
    ['Select what is around it', 'Escape'], ['Into another frame while dragging', 'Mod'], ['Without snapping', 'Alt'], ['Zoom', '+ − 0'], ['Move the view', 'Space']
  ]],
  ['Blocks', [['Find a block', 'Mod+F'], ['Drag one block without those below', 'Shift'], ['Duplicate', 'Mod+D'], ['Show everything', '0'], ['Normal size', 'N']]]
];

/** Asks for the size of a screen. */
export function openScreenSize({ width, height }, done) {
  const field = (label, value, focus) => h('input.wr-input', { type: 'number', min: 200, max: 4096, value: String(value), 'aria-label': label, 'data-focus': focus });
  const fields = [field('Width', width, true), field('Height', height)];
  const apply = () => {
    const [w, height2] = fields.map((input) => Math.round(Number(input.value)));
    if (w > 0 && height2 > 0) done({ width: w, height: height2 });
  };
  const dialog = openDialog({
    title: 'Size of the screen', width: 320,
    body: h('div.wr-screen-fields', null, fields.map((input) => h('label', null, h('span', null, input.getAttribute('aria-label')), input))),
    buttons: [{ label: 'Cancel' }, { label: 'Apply', kind: 'main', action: apply }]
  });
  for (const input of fields) input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    dialog.close();
    apply();
  });
}

export function openShortcuts() {
  const label = (keys) => (/^(Mod|Shift|Alt)/.test(keys) || keys === 'Escape' ? keyLabel(keys.replace('Escape', 'Esc')) : keys);
  return openDialog({
    title: 'Shortcuts', width: 640,
    body: h('div.wr-shortcuts', null, SHORTCUTS.map(([name, rows]) => h('section', null, h('h3', null, name), rows.map(([what, keys]) => h('div', null, h('span', null, what), h('kbd', null, label(keys)))))))
  });
}

/** How programs can use the runner. */
export function openAutomation() {
  const base = location.protocol === 'file:' ? 'web-runner/index.html' : `${location.origin}${location.pathname}`;
  const code = (text) => h('div.wr-snippet', null, h('pre.is-mono', null, text), h('button.wr-icon-btn', { 'data-tip': 'Copy', 'aria-label': 'Copy', onclick: async () => { if (await copyText(text)) toast('Copied'); } }, icon('copy', 16)));
  return openDialog({
    title: 'Use it from a script', width: 620,
    body: [
      h('p', null, 'AI agents and other programs can have pages drawn and checked.'),
      h('h3', null, 'On this page'), code('const result = await window.CatWebAPI.render(json);\n// { success, image, errors, warnings }'),
      h('h3', null, 'In a link'), code(`${base}#data=<Base64 of the JSON>`),
      h('h3', null, 'On the command line'), code('node tools/render_image.js site.json page.svg'),
      h('h3', null, 'As a server'), code('node tools/api_server.js\ncurl -X POST http://localhost:3000/render -d @site.json')
    ]
  });
}
