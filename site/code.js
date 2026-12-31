/** Code as HTML, in the colours of the Web Runner's own code editor. */
import { DocumentIndex, nameOf } from '../web-runner/src/model/document.js';
import { highlight } from '../web-runner/src/scripting/code_highlight.js';
import { functionNames, scriptToCode } from '../web-runner/src/scripting/code_sync.js';
import { icon } from './icon.js';

export const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

/** Colours keys, strings and numbers of a JSON example. Works on incomplete JSON too. */
function jsonHtml(text) {
  return text.replace(/("(?:[^"\\\n]|\\.)*")(\s*:)?|(-?\b\d+(?:\.\d+)?\b|\b(?:true|false|null)\b)|[&<>"]/g, (match, string, colon, number) => {
    if (string) return `<span class="${colon ? 'is-property' : 'is-string'}">${escapeHtml(string)}</span>${colon ?? ''}`;
    return number ? `<span class="is-number">${number}</span>` : escapeHtml(match);
  });
}

/** CatWeb Code. Everything between two marks has no colour. */
function catwebHtml(text) {
  let html = '';
  let at = 0;
  for (const { from, to, type } of highlight(text)) {
    html += `${escapeHtml(text.slice(at, from))}<span class="is-${type}">${escapeHtml(text.slice(from, to))}</span>`;
    at = to;
  }
  return html + escapeHtml(text.slice(at));
}

/** @param {string} [lang] - "json" and "catweb" get colours */
export function codeHtml(text, lang = '') {
  const inner = /^jsonc?$/.test(lang) ? jsonHtml(text) : lang === 'catweb' ? catwebHtml(text) : escapeHtml(text);
  return `<div class="wr-snippet code"><pre class="is-mono"><code>${inner}</code></pre><button class="wr-icon-btn" type="button" data-copy data-tip="Copy" aria-label="Copy">${icon('copy', 16)}</button></div>\n`;
}

/** The scripts of a page as code: { name, text, at }, the way the Web Runner shows them. */
export function scriptsOf(json) {
  const index = new DocumentIndex(json);
  const functions = functionNames(index.scripts);
  return index.scripts.map((script, at) => ({ at, name: nameOf(script), text: scriptToCode(script, { index, functions }).text })).filter(({ text }) => text.trim());
}
