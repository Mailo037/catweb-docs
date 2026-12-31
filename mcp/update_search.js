/**
 * Finds the posts of the CatWeb Discord that a question is about. The docs have their own search in
 * search.js: a document that fits a little helps there, but the wrong post here is a wrong date.
 */
import { FILLERS, plainText, withoutEndings, words } from './search.js';

const list = (text) => text.split(' ');

/** Words of a question that say what is asked, not what it is about. */
const ASKING = new Set([...FILLERS, ...list('about add added adding after also any announced appear appeared available been before between came come coming compare else ever exist existed exists feature features first had happen happened has implemented introduce introduced launch launched need other out post posts release released releases show since support supported tell them these they those till until us we whats')]);
/** Words that ask for the newest posts when nothing else is left. */
const NEWEST = new Set(list('change changed changelog changelogs changes current currently last latest new newest news next now peek peeks recent recently sneak announcement announcements upcoming update updated updates version versions'));
/** Too common to search for when there is something better. */
const COMMON = new Set(list('action actions block blocks date day element elements get got properties property'));
/** What a phrase may begin and end with: "get url" and "version history" are names, "new gradient" is not. */
const PART_OF_NAMES = new Set(list('change current date day get last version'));

/** Names of the JSON and everyday words, and how the posts call it. "UI" in front is left out. */
const MEANS = {
  stroke: ['outline', 'stroke'], listlayout: ['list'], gridlayout: ['grid'],
  sizeconstraint: ['constraint'], textsizeconstraint: ['text size constraint'], aspectratioconstraint: ['aspect ratio'],
  scrollingframe: ['scroller', 'scrollable frame'], textlabel: ['text'], imagelabel: ['image'], textbutton: ['button'], textbox: ['input', 'text box'],
  animate: ['animate', 'tween'], animation: ['animation', 'tween']
};
const LONGEST_NAME = 3;
const LONGEST_PHRASE = 8;
/** More text than this doesn't make a question clearer, only slower. */
const LONGEST_QUERY = 500;

const CHANNEL_WORDS = [[/\bnews\b/i, 'news'], [/\bsneak[- ]?peeks?\b/i, 'sneak-peeks'], [/\bchange ?logs?\b/i, 'changelogs']];
const VERSION = /\b(?:v|version )\d+(?:\.[\dπ]+)*(?![\dπ])|\b\d+(?:\.[\dπ]+)+(?![\dπ])(?!\s*(?:%|px|x|ms|s|sec|seconds?|minutes?|hours?)(?![a-z]))/gi;
/** Asks when something came, so the first post about it is the answer. */
const ASKS_FIRST = /\b(?:when|first|(?:which|what) (?:version|update|release))\b/i;
const ASKS_LATER = /\b(?:fix|remov|delet|chang|renam|last|latest|newest|next|recent|upcoming)/i;

/** "Get" belongs to a name in "Get URL", but not in "when did we get tables". */
const GETTING = /\b(catweb|i|it|they|to|we|you)\s+(?:get|got)\b/gi;

/** Posts that fit this much worse than the best one are left out. */
const WEAK = 0.2;

/** Folder and folders, property and properties, box and boxes are the same word. It is only compared, never shown. */
function stem(word) {
  if (word.length < 3) return word;
  return word.replace(/(?<!s)s$/, '').replace(/(?<=x|z|ch|sh|ss)e$/, '').replace(/(?:ie|y)$/, 'i');
}

const wordsOf = (text) => words(text.replaceAll('_', ' '));
/** "Image button" as it is compared: imagebutton. */
const joined = (text) => stem(text.replaceAll(' ', ''));

/** @param {{ posts: object[] }} updates - mcp/updates.json */
export function prepareUpdates({ posts }) {
  const entries = posts.map((post) => {
    // Addresses and versions are full of numbers that nobody means. Versions are compared on their own
    const clean = (part) => wordsOf(plainText(part.replace(/https?:\/\/[^\s)>]+/g, ' ')).replace(/\bv\d+(?:\.[\dπ]+)+/gi, ' '));
    const lines = [post.text, ...(post.links ?? []).map((link) => `${link.title}\n${link.about}`)].join('\n').split('\n').map(clean).filter((line) => line.length);
    const stems = lines.map((line) => line.map(stem));
    return { post, lines: lines.map((line, i) => ({ words: line, stems: stems[i] })), whole: ` ${stems.flat().join(' ')} `, length: stems.flat().length, versions: versionsIn(post) };
  });
  // The news about a big update call it by its name, not by its number
  for (const { post, versions } of entries.filter(({ post }) => /^v\d+\.\d+(?:\.0)+$/.test(post.version))) {
    for (const entry of entries) if (entry.post.channel === 'news' && entry.post.date === post.date) entry.versions.push(versions[0]);
  }
  return entries;
}

function versionsIn({ version, text }) {
  const named = [...text.matchAll(/\b(?:v|version )(\d+(?:\.(?:\d+|π))+)/gi)].map((match) => match[1]);
  return version ? [version.replace(/^v-?/, ''), ...named] : named;
}

const isPartOf = (version, wanted) => version === wanted || version.startsWith(`${wanted}.`);

/**
 * @param {ReturnType<typeof prepareUpdates>} entries
 * @param {{ query?: string, channel?: string, version?: string, from?: string, to?: string, sort?: 'best' | 'newest' | 'oldest' }} question
 *   version without the v, days as 2026-10-11, 2026-10 or 2026
 * @returns {{ posts: object[], searched: object, note?: string }} what was found, and how the question was understood
 */
export function searchUpdates(entries, { query = '', channel, version, from, to, sort }) {
  query = query.slice(0, LONGEST_QUERY);
  const named = CHANNEL_WORDS.filter(([pattern]) => pattern.test(query));
  if (!channel && named.length === 1) channel = named[0][1];
  const releases = entries.filter(({ post }) => post.version);
  const cameOut = (wanted) => releases.find(({ versions }) => isPartOf(versions[0], wanted))?.post.date;

  // Versions in the query are taken out of it. Other numbers with dots stay
  let wanted = version ? [version] : [];
  let question = withoutEndings(query).replace(GETTING, '$1');
  const inQuery = [];
  question = question.replace(VERSION, (match, at) => {
    const number = match.replace(/^(?:version |v)/i, '');
    if (number === match && !cameOut(number)) return match;
    inQuery.push({ number, before: question.slice(0, at) });
    return ' ';
  });
  if (!version && inQuery.length) {
    const word = /\b(since|after|from|before|until|till|between)\s+(?:(?:the|version|update)\s+)*$/i.exec(inQuery[0].before)?.[1].toLowerCase();
    const [start, end] = inQuery.map(({ number }) => cameOut(number));
    if (['between', 'from'].includes(word) && end) [from, to] = [from ?? start, to ?? end];
    else if (['since', 'after'].includes(word) && start) from ??= start;
    else if (['before', 'until', 'till'].includes(word) && start) to ??= start;
    else wanted = inQuery.map(({ number }) => number);
  }
  // Older versions have three parts, so 2.10.0.0 is 2.10.0
  wanted = wanted.map((number) => {
    let known = number;
    while (known.endsWith('.0') && !entries.some(({ versions }) => versions.some((item) => isPartOf(item, known)))) known = known.slice(0, -2);
    return known.includes('.') || !number.includes('.') ? known : number;
  });

  const pool = entries.filter(({ post, versions }) => (!channel || post.channel === channel)
    && (!from || post.date >= from) && (!to || post.date.slice(0, to.length) <= to)
    && (!wanted.length || wanted.some((number) => versions.some((item) => isPartOf(item, number)))));

  const { terms, phrases, asksNewest } = understand(question);
  sort ??= !terms.length ? 'newest' : ASKS_FIRST.test(query) && !ASKS_LATER.test(query) ? 'oldest' : 'best';
  let found = pool;
  if (terms.length) found = matching(pool, terms, phrases, sort);
  if (sort === 'newest' || (sort === 'best' && !terms.length)) found = [...found].reverse();

  let note;
  if (!pool.length && wanted.length && cameOut(wanted[0])) note = `No such post names this version. It came out on ${cameOut(wanted[0])}, so look with "from" and "to" instead, for sneak peeks in the weeks before.`;
  else if (!found.length && pool.length && pool.length < entries.length) note = `${pool.length} posts fit the version, channel and days, but none of them has these words.`;
  else if (/\b20[2-9]\d\b/.test(question)) note = 'Days, months and years only work in "from" and "to".';
  else if (query.trim() && !terms.length && !asksNewest && !inQuery.length) note = 'The query names nothing to search for, so these are all posts.';
  return {
    posts: found.map(({ post }) => post),
    searched: {
      ...(terms.length && { words: terms.map(({ shown }) => shown) }),
      ...(channel && { channel }),
      ...(wanted.length && { version: wanted.join(', ') }),
      ...(from && { from }),
      ...(to && { to }),
      sort
    },
    ...(note && { note })
  };
}

/** What a question is about, without the words around it. */
function understand(question) {
  const asked = words(question.replaceAll('_', ' '));
  const all = [];
  for (let i = 0; i < asked.length;) {
    let length = Math.min(LONGEST_NAME, asked.length - i);
    let name;
    for (; length; length -= 1) {
      name = stem(asked.slice(i, i + length).join('')).replace(/^ui(?=[a-z]{4})/, '');
      if (length === 1 || Object.hasOwn(MEANS, name)) break;
    }
    const word = asked.slice(i, i + length).join(' ');
    const means = Object.hasOwn(MEANS, name) ? MEANS[name] : undefined;
    all.push({ word, stem: name, means: means ?? [name], shown: means ? `${word} (${means.join(', ')})` : word });
    i += length;
  }
  const asksNewest = all.some(({ word }) => NEWEST.has(word));
  const said = all.filter(({ word }) => !ASKING.has(word) && !NEWEST.has(word));
  const telling = said.filter(({ word }) => !COMMON.has(word));
  const chosen = telling.length || asksNewest ? telling : said;
  const terms = [...new Map(chosen.map((term) => [term.stem, term])).values()];

  // The neighbours of these words can belong to a name, the longest one first
  const phrases = [];
  const isTerm = (item) => terms.some((term) => term.stem === item.stem);
  const edge = (item, neighbour) => isTerm(item) || (PART_OF_NAMES.has(item.word) && (isTerm(neighbour) || PART_OF_NAMES.has(neighbour.word)));
  for (let length = Math.min(LONGEST_PHRASE, all.length); length > 1 && terms.length; length -= 1) {
    for (let i = 0; i + length <= all.length; i += 1) {
      const part = all.slice(i, i + length);
      if (edge(part[0], part[1]) && edge(part.at(-1), part.at(-2)) && terms.every((term) => part.some((item) => item.stem === term.stem))) phrases.push(` ${part.map((item) => item.stem).join(' ')} `);
    }
  }
  return { terms, phrases, asksNewest };
}

function matching(pool, terms, phrases, sort) {
  const phrase = phrases.find((item) => pool.some(({ whole }) => whole.includes(item)));
  // How often each word is in each line of each post
  const hits = terms.map(({ stem: start, means }) => {
    const names = means.map(joined);
    const count = (timesIn) => pool.map(({ lines }) => lines.map((line) => names.reduce((sum, name) => sum + timesIn(line, name), 0)));
    const hit = count(times);
    // Only a beginning, such as "animat" of "animated", counts when the word itself is nowhere
    return hit.flat().some(Boolean) || start.length < 4 ? hit : count(({ stems }, name) => stems.filter((word) => word.startsWith(name)).length);
  });
  // A word that is in many posts says less than a rare one, and one of many words less than one of few
  const rarity = hits.map((posts) => Math.log(1 + pool.length / (1 + posts.filter((lines) => lines.some(Boolean)).length)));
  const usual = pool.reduce((sum, { length }) => sum + length, 0) / pool.length;
  const results = [];
  pool.forEach((entry, i) => {
    let score = 0;
    let found = 0;
    hits.forEach((posts, t) => {
      const count = posts[i].reduce((sum, times) => sum + times, 0);
      if (!count) return;
      found += 1;
      // "Added: Tutorial" says more than a long sentence with the word in it
      const shortest = Math.min(...entry.lines.filter((_, n) => posts[i][n]).map(({ words }) => words.length));
      score += rarity[t] * (2 * count / (count + 0.5 + 0.5 * entry.length / usual) + 6 / (2 + shortest));
    });
    if (found) results.push({ entry, found, exact: Boolean(phrase) && entry.whole.includes(phrase), score: score * (found / terms.length) ** 2 });
  });
  if (sort === 'best') {
    results.sort((a, b) => b.exact - a.exact || b.score - a.score);
    const best = Math.max(...results.map(({ score }) => score));
    return results.filter(({ exact, score }) => exact || score >= best * WEAK).map(({ entry }) => entry);
  }
  // Sorted by time, a post with one of the words would come before those with all of them
  const most = Math.max(...results.map(({ found }) => found));
  return results.filter(({ exact, found }) => (phrase ? exact : found === most)).map(({ entry }) => entry);
}

/** How often a word is in a line. "imagebutton" is also "image button". */
function times({ words, stems }, name) {
  let count = 0;
  words.forEach((word, i) => {
    let text = word;
    for (let next = i + 1; name.length > 5 && text.length < name.length && next < words.length && name.startsWith(text); next += 1) text += words[next];
    if (stems[i] === name || (text !== word && stem(text) === name)) count += 1;
  });
  return count;
}
