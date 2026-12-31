/**
 * Search over the docs and the template library. The website and the MCP server share this file,
 * so both find the same things. It has no imports and runs in browsers and in Node.js.
 */

const MAX_SNIPPET = 220;

/** Words of a question that say nothing about its subject. Only left out when others remain. */
const FILLERS = new Set('a an and are as at be by can catweb could did do does for from have how i if in is it its make me my need of on or should so that the then there this to use want was way what when where which who why will with would you your'.split(' '));
/** Everyday words, and what the docs call it. */
const SAME = {
  animate: 'tween', animation: 'tween', move: 'tween',
  save: 'cookies', store: 'cookies', remember: 'cookies',
  go: 'redirect', navigate: 'redirect', switch: 'redirect',
  change: 'set', update: 'set',
  many: 'limit', maximum: 'limit',
  click: 'pressed', clicked: 'pressed',
  hide: 'visible', show: 'visible',
  delay: 'wait', timer: 'wait'
};

/** Lowercase words of a text, without punctuation. "UIStroke.stroke_type" gives uistroke, stroke_type. */
export function words(text) {
  return text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
}

/** The words of a query without the ones that say nothing. `more` are further ones of these. */
export function tellingWords(query, more = []) {
  return [...new Set(words(query))].filter((word) => !FILLERS.has(word) && !more.includes(word));
}

/** The words of a query that are searched for. */
export function searchTerms(query, more) {
  const telling = tellingWords(query, more);
  return telling.length ? telling : [...new Set(words(query))];
}

/** Markdown to one line of plain text. */
export function plainText(markdown) {
  return markdown
    .replace(/^\s*(```|~~~).*$/gm, ' ')
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/g, '')
    .replace(/\*\*|`/g, '')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Turns the index file into entries that can be searched.
 * @param {{ docs: object[], templates: object[] }} index - mcp/index.json
 */
export function prepare(index) {
  const entries = [];
  for (const doc of index.docs) {
    for (const section of doc.sections) {
      entries.push(entry('doc', { doc, section }, [
        [section.title, 12],
        [section.path.join(' '), 3],
        [doc.title, 3]
      ], section.text, doc.weight ?? 1));
    }
  }
  for (const template of index.templates) {
    entries.push(entry('template', { template }, [
      [template.title, 12],
      [template.tags.join(' '), 8],
      [template.slug, 6],
      [template.author, 6],
      [template.category, 4]
    ], template.description, 1));
  }
  return entries;
}

/**
 * The same for the posts of the CatWeb Discord.
 * @param {{ posts: object[] }} updates - mcp/updates.json
 */
export function prepareUpdates(updates) {
  return updates.posts.map((post) => entry('update', { post }, [
    [post.version ?? '', 12],
    [plainText(post.text.split('\n', 1)[0]), 4]
  ], [post.text, ...(post.links ?? []).map((link) => `${link.title}\n${link.about}`)].join('\n'), 1));
}

function entry(kind, item, fields, body, weight) {
  return {
    kind,
    ...item,
    body,
    weight,
    fields: fields.map(([text, value]) => ({ text: text.toLowerCase(), words: new Set(words(text)), value })),
    bodyText: body.toLowerCase(),
    bodyWords: countWords(body)
  };
}

function countWords(text) {
  const counts = new Map();
  for (const word of words(text)) counts.set(word, (counts.get(word) ?? 0) + 1);
  return counts;
}

/** How well one word fits an entry. 0 when it does not occur. */
function matchTerm(item, term) {
  let score = 0;
  for (const field of item.fields) {
    if (field.words.has(term)) score += field.value;
    else if (term.length > 1 && field.text.includes(term)) score += field.value * 0.5;
  }
  const count = item.bodyWords.get(term) ?? 0;
  if (count) score += 2 + Math.min(count, 6) * 0.5;
  else if (term.length > 2 && item.bodyText.includes(term)) score += 1;
  return score;
}

/**
 * @param {ReturnType<typeof prepare>} entries
 * @param {string} query
 * @param {{ kind?: 'all' | 'docs' | 'templates', limit?: number, fillers?: string[] }} [options]
 * @returns {{ score: number, found: number, entry: object, snippet: string }[]} best match first, `found` is how many of the words are in it
 */
export function search(entries, query, { kind = 'all', limit = 10, fillers } = {}) {
  const terms = searchTerms(query, fillers);
  if (!terms.length) return [];
  const phrase = query.trim().toLowerCase();
  const pool = kind === 'all' ? entries : entries.filter((item) => item.kind === (kind === 'docs' ? 'doc' : 'template'));

  // A word that is everywhere ("the", "script") says less than one that is rare ("cookies")
  const scores = terms.map((term) => pool.map((item) => Math.max(matchTerm(item, term), SAME[term] ? matchTerm(item, SAME[term]) * 0.7 : 0)));
  const rarity = scores.map((column) => Math.log(1 + pool.length / (1 + column.filter(Boolean).length)));

  const results = [];
  pool.forEach((item, i) => {
    let score = 0;
    let found = 0;
    terms.forEach((_, t) => {
      if (!scores[t][i]) return;
      found += 1;
      score += scores[t][i] * rarity[t];
    });
    if (!found) return;
    if (terms.length > 1) {
      if (item.fields[0].text.includes(phrase)) score *= 1.6;
      else if (item.bodyText.includes(phrase)) score *= 1.25;
    }
    results.push({ score: score * (found / terms.length) ** 2 * item.weight, found, entry: item });
  });
  return results
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((result) => ({ ...result, snippet: snippet(result.entry.body, terms) }));
}

/** The part of the text around the first word that was found. */
function snippet(body, terms) {
  const text = plainText(body.replace(/^#{1,6} .*\n?/, ''));
  if (text.length <= MAX_SNIPPET) return text;
  const lower = text.toLowerCase();
  const hits = terms.map((term) => lower.indexOf(term)).filter((at) => at >= 0);
  let start = Math.max(0, (hits.length ? Math.min(...hits) : 0) - 60);
  if (start) start = text.indexOf(' ', start) + 1;
  const end = start + MAX_SNIPPET >= text.length ? text.length : text.lastIndexOf(' ', start + MAX_SNIPPET);
  return `${start ? '… ' : ''}${text.slice(start, end)}${end < text.length ? ' …' : ''}`;
}
