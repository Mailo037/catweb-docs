/** Markdown to HTML and to searchable sections. Headings get the same anchors as on GitHub. */
import path from 'node:path';
import { Marked } from 'marked';
import { iconSvg } from './icons.js';

export const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

const CALLOUTS = { NOTE: 'Note', TIP: 'Tip', IMPORTANT: 'Important', WARNING: 'Warning', CAUTION: 'Caution' };

/** The anchor GitHub gives to a heading. `used` counts the ones a page already has. */
export function anchor(text, used) {
  const base = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
  const count = used.get(base) ?? 0;
  used.set(base, count + 1);
  return count ? `${base}-${count}` : base;
}

/** Plain text of inline tokens: `<any>` in code stays, the backticks go. */
function inlineText(tokens = []) {
  return tokens.map((token) => (token.tokens ? inlineText(token.tokens) : token.type === 'escape' || token.type === 'codespan' || token.type === 'text' ? token.text : token.type === 'br' ? ' ' : token.raw))
    .join('').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/** Colours keys, strings and numbers of a JSON example. Works on incomplete JSON too. */
function highlightJson(code) {
  return code.replace(/("(?:[^"\\\n]|\\.)*")(\s*:)?|(-?\b\d+(?:\.\d+)?\b|\b(?:true|false|null)\b)|[&<>"]/g, (match, string, colon, number) => {
    if (string) return `<span class="${colon ? 'c-key' : 'c-string'}">${escapeHtml(string)}</span>${colon ?? ''}`;
    return number ? `<span class="c-number">${number}</span>` : escapeHtml(match);
  });
}

/**
 * @param {string} source - Markdown
 * @param {{ link?: (href: string) => string }} [options] - `link` turns the target of a link into a web address
 * @returns {{ html: string, headings: object[], sections: object[], title: string }}
 */
export function renderMarkdown(source, { link = (href) => href } = {}) {
  const used = new Map();
  const headings = [];
  const marked = new Marked({
    gfm: true,
    renderer: {
      // The files are written for GitHub, where `<any>` outside of code is dropped. Here it is shown.
      html: ({ text }) => escapeHtml(text.replace(/<!--[\s\S]*?(-->|$)/g, '')),
      heading(token) {
        const { id } = token;
        if (token.depth === 1) return `<h1 id="${id}">${this.parser.parseInline(token.tokens)}</h1>\n`;
        return `<h${token.depth} id="${id}">${this.parser.parseInline(token.tokens)}<a class="anchor" href="#${id}" title="Link to this section" aria-hidden="true" tabindex="-1">${iconSvg('link', 16)}</a></h${token.depth}>\n`;
      },
      link({ href, title, tokens }) {
        const target = link(href);
        const content = this.parser.parseInline(tokens);
        if (!/^(https?:|mailto:|#|\.{0,2}\/|[\w%.-]+(\/|\.html|$))/i.test(target)) return content;
        return `<a href="${escapeHtml(target)}"${title ? ` title="${escapeHtml(title)}"` : ''}>${content}</a>`;
      },
      image: ({ text }) => escapeHtml(text),
      code({ text, lang }) {
        const name = (lang ?? '').split(/\s/)[0];
        return `<div class="code"><button class="icon-btn" type="button" data-copy aria-label="Copy">${iconSvg('copy')}</button><pre><code>${name === 'json' || name === 'jsonc' ? highlightJson(text) : escapeHtml(text)}</code></pre></div>\n`;
      },
      blockquote({ tokens }) {
        const body = this.parser.parse(tokens);
        const callout = /^<p>\[!([A-Z]+)\]\s*(?:<br>)?/.exec(body);
        if (!callout || !CALLOUTS[callout[1]]) return `<blockquote>${body}</blockquote>\n`;
        return `<aside class="callout is-${callout[1].toLowerCase()}"><strong>${CALLOUTS[callout[1]]}</strong>${body.replace(callout[0], '<p>').replace('<p></p>', '')}</aside>\n`;
      },
      table(token) {
        const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}${cell.align ? ` class="is-${cell.align}"` : ''}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join('')}</tr>`;
        return `<div class="table"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map((cells) => row(cells, 'td')).join('')}</tbody></table></div>\n`;
      }
    }
  });

  const tokens = marked.lexer(source);
  const sections = [];
  const trail = [];
  for (const token of tokens) {
    if (token.type === 'heading') {
      const title = inlineText(token.tokens);
      token.id = anchor(title, used);
      headings.push({ level: token.depth, id: token.id, title });
      trail.length = token.depth - 1;
      sections.push({ id: token.id, title, level: token.depth, path: trail.slice(1).filter(Boolean), text: '' });
      trail[token.depth - 1] = title;
    }
    if (!sections.length) {
      if (token.type === 'space') continue;
      sections.push({ id: '', title: '', level: 1, path: [], text: '' });
    }
    sections.at(-1).text += token.raw;
  }
  // Headings inside of a list or quote are rare, but they need an anchor as well
  marked.walkTokens(tokens, (token) => {
    // Text after an inline tag such as <kbd> counts as finished HTML for marked. The tag itself is
    // shown as text here, so what follows has to be escaped like everything else.
    if (token.type === 'text') token.escaped = false;
    if (token.type === 'heading' && token.id === undefined) token.id = anchor(inlineText(token.tokens), used);
  });
  return { html: marked.parser(tokens), headings, sections, title: headings.find((heading) => heading.level === 1)?.title ?? '' };
}

/** Undoes %20 and the like. A stray % stays as it is. */
export function decode(address) {
  try { return decodeURIComponent(address); } catch { return address; }
}

/**
 * Finds out where a link inside of a repository file leads.
 * @returns {{ file: string, hash: string } | null} null for links to other websites
 */
export function repoTarget(href, fromFile) {
  if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(href)) return null;
  const [target, hash = ''] = href.split('#');
  const file = target ? path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), decode(target))) : fromFile;
  return { file: file.replace(/\/$/, ''), hash };
}

/** The exported Discord channel as Markdown, newest version first. */
export function changelogToMarkdown(source) {
  const parts = source.split(/^\[(\d\d)\.(\d\d)\.(\d{4}) \d\d:\d\d\] .*\n/m);
  const posts = [];
  for (let i = 1; i < parts.length; i += 4) {
    const body = parts[i + 3]
      .split(/^\{(?:Reactions|Embed|Attachments|Stickers)\}$|^={20,}$/m)[0]
      // Bare addresses of Discord threads get a short text, links that have one already stay
      .replace(/\]\([^)]*\)|\(?<?(https:\/\/(?:\w+\.)?discord(?:app)?\.com\/channels\/[\d/]+)>?\)?/g, (match, url) => (url ? `([thread](${url}))` : match))
      .replace(/^(\s*[-*] )\(\[thread\]\(([^)]+)\)\)\s*$/gm, '$1[Thread on Discord]($2)')
      // In Discord a new line ends a list, in Markdown an empty one does
      .replace(/^(\s*[-*] .*)\n(?!\s*[-*] |\s*$)/gm, '$1\n\n')
      .replace(/^-# /gm, '')
      .trim();
    if (!body) continue;
    const version = /^(?:\*\*\s*|@Original Tester version )(v[-\d.π]+)(?:\s*\*\*| released)[ \t]*(.*)\n?/.exec(body);
    const date = new Date(Date.UTC(Number(parts[i + 2]), Number(parts[i + 1]) - 1, Number(parts[i])))
      .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const title = version ? version[1] : date;
    const rest = version ? `${version[2] ? `${version[2]}\n\n` : ''}${body.slice(version[0].length)}` : body;
    posts.unshift(`## ${title}\n\n${version ? `${date}\n\n` : ''}${rest.trim()}\n`);
  }
  return `# Changelog\n\n${posts.join('\n')}`;
}
