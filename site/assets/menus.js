/** What the menu of a page or a template offers, and the copying behind it. */
import { copyText } from '../../web-runner/src/ui/dom.js';
import { toast } from '../../web-runner/src/ui/dialog.js';

const root = document.body.dataset.root;

/**
 * Copies a text or the content of a file. Safari only allows it when the copying itself starts
 * right after the click, not after the download.
 */
export async function copy(text, message) {
  let ok = false;
  if (typeof text === 'string') ok = await copyText(text);
  else {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((value) => new Blob([value], { type: 'text/plain' })) })]);
      ok = true;
    } catch {
      ok = await text.then(copyText, () => false);
    }
  }
  toast(ok ? message : 'Copying did not work', { kind: ok ? 'info' : 'problem' });
}

export async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

export const copyJson = (url) => copy(fetchText(url), 'JSON copied. Paste it into the import of CatWeb');
export const copyCode = (code) => copy(code, 'Upload code copied');

/**
 * @param {{ run?: string, json?: string, code?: string, text?: string, source?: string }} data - Data attributes:
 *   what the Web Runner opens, the CatWeb JSON, the upload code, the Markdown and the page on GitHub
 * @param {string} address - Of the page itself
 */
export function pageItems({ run, json, code, text, source }, address) {
  return [
    run && { label: 'Open in Web Runner', icon: 'play', action: () => { location.href = `${root}?url=${run}`; } },
    json && { label: 'Copy JSON', icon: 'copy', action: () => copyJson(json) },
    code && { label: 'Copy upload code', icon: 'copy', hint: code, action: () => copyCode(code) },
    text && { label: 'Copy as Markdown', icon: 'copy', action: () => copy(fetchText(text), 'Markdown copied') },
    { label: 'Copy link', icon: 'share', action: () => copy(address, 'Link copied') },
    'line',
    source && { label: 'Show on GitHub', icon: 'external', action: () => window.open(source, '_blank', 'noopener') }
  ];
}
