/**
 * Finds the posts of the CatWeb Discord that a question is about. The docs have their own search in
 * search.js: a document that fits a little helps there, but the wrong post here is a wrong date.
 */
import { FILLERS, plainText, withoutEndings, words } from './search.js';

const list = (text) => text.split(' ');

/** Words of a question that say what is asked, not what it is about. */
const ASKING = new Set([...FILLERS, ...list('able about add added adding after all also any announced appear appeared available been before between bring brought but came come coming compare contain contained difference ever everything exist existed exists feature features first give had happen happened has implemented include included includes introduce introduced launch launched most need oldest other out possible post posts release released releases show since support supported tell than them these they those till until us we whats')]);
/** Words that ask for the newest posts when nothing else is left. */
const NEWEST = new Set(list('announcement announcements change changed changelog changelogs changes current currently last latest new newest news next now peek peeks recent recently sneak upcoming update updated updates version versions'));
/** Too common to search for when there is something better. */
const COMMON = new Set(list('action actions block blocks complete date day details element elements full get got highlights note notes patch people player players properties property summary user users'));
/** What a phrase may begin and end with: "get url" and "version history" are names, "new gradient" is not. */
const PART_OF_NAMES = new Set(list('any change current date day get last version'));

/** Names of the JSON and everyday words, and how the posts call it. "UI" in front is left out. */
const NAMES = new Map(Object.entries({
  stroke: ['outline', 'stroke'], listLayout: ['list'], gridLayout: ['grid'],
  sizeConstraint: ['constraint'], textSizeConstraint: ['text size constraint'], aspectRatioConstraint: ['aspect ratio'],
  scrollingFrame: ['scroller', 'scrollable frame'], textLabel: ['text'], imageLabel: ['image'], textButton: ['button'], textBox: ['input', 'text box'],
  animate: ['animate', 'tween'], sound: ['sound', 'audio'], music: ['music', 'audio'], controller: ['controller', 'gamepad'],
  broadcast: ['broadcast', 'network block'], discover: ['discover', 'discovery'], exponent: ['power'], pcall: ['protected function', 'function protected'],
  // These have only words that are left out otherwise
  addElement: ['add element'], currentDate: ['current date'], ifBlock: ['if statement'], ifAction: ['if statement'], ifStatement: ['if statement'], whatNewPage: ['whats new'], whatsNewPage: ['whats new']
}).map(([name, means]) => [stem(name.toLowerCase()), means]));
const LONGEST_NAME = 3;
const LONGEST_PHRASE = 8;
/** More text than this doesn't make a question clearer, only slower. */
const LONGEST_QUERY = 500;

const VERSION = /\b(?:v|version )\d+(?:\.[\dπ]+)*(?![\dπ])|\b\d+(?:\.[\dπ]+)+(?![\dπ])(?!\s*(?:%|px|x|ms|s|sec|seconds?|minutes?|hours?)(?![a-z]))/gi;
/** The word that makes a version the begin or end of a time. */
const TIME_WORD = /\b(since|after|from|before|until|till|between)\s+(?:(?:the|version|update|release|of|catweb)\s+)*$/i;
const MONTHS = /\b(?:january|february|march|april|may|june|july|august|september|october|november|december|20[2-9]\d)\b/gi;
/** "Get" belongs to a name in "Get URL", but not in "when did we get tables". */
const GETTING = /\b(catweb|i|it|they|to|we|you)\s+(?:get|got)\b/gi;

/** What decides the order when the question does not say it with `sort`. */
const ASKS_LATEST = /\b(?:last|latest|newest|recent(?:ly)?|next|upcoming)\b/i;
const ASKS_FIRST = /\b(?:when|first|oldest|(?:which|what) (?:version|update|release))\b/i;
const ASKS_LATER = /\b(?:fix|remov|delet|chang|renam)/i;
const ASKS_RELEASE = /\b(?:catweb|game)\b.*\b(?:release|released|launch|launched|c[ao]me out)\b/i;
/** The posts about the first release of CatWeb: "Game released as a Public Test Beta" and "CatWeb release". */
const RELEASE = { stem: 'release', names: ['catweb release', 'game released'].map(joined), shown: 'catweb release (game released)' };

/** Posts that fit this much worse than the best one are left out. */
const WEAK = 0.2;

/** Folder and folders, property and properties, rotate and rotation are the same word. It is only compared, never shown. */
function stem(word) {
  if (word.length < 3) return word;
  const one = word.replace(/(?<!s)s$/, '');
  if (['mode', 'note', 'setting', 'string'].includes(one)) return one; // not mod, not, set and str
  return (one.length > 5 ? one.replace(/(?<=[a-z]{3})(?:ing|ed)$/, '').replace(/([bdgmnprt])\1$/, '$1') : one)
    .replace(/(?<=[a-z]{3}t)ion$/, '')
    .replace(/(?:ie|y)$/, 'i')
    .replace(/(?<=[a-z]{3})e$/, '');
}

/** "Image button" as it is compared: imagebutton. */
function joined(text) {
  return stem(text.replaceAll(' ', ''));
}

const wordsOf = (text) => words(text.replaceAll('_', ' '));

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
 * @param {{ query?: string, channel?: string, version?: string, from?: string, to?: string, sort?: 'best' | 'newest' | 'oldest' }} asked
 *   version without the v, days as 2026-10-11, 2026-10 or 2026
 * @returns {{ posts: object[], searched: object, note?: string }} what was found, and how the question was understood
 */
export function searchUpdates(entries, { query = '', channel, version, from, to, sort }) {
  query = query.slice(0, LONGEST_QUERY);
  const releaseOf = (number) => entries.find(({ post, versions }) => post.version && isPartOf(versions[0], number))?.post;
  // Older versions have three parts, so 2.10.0.0 is 2.10.0
  const known = (number) => {
    const isNamed = (item) => entries.some(({ versions }) => versions.some((other) => isPartOf(other, item)));
    for (let shorter = number; shorter.includes('.'); shorter = shorter.slice(0, -2)) {
      if (isNamed(shorter)) return shorter;
      if (!shorter.endsWith('.0')) break;
    }
    return number;
  };

  // Versions in the query are taken out of it. Other numbers with dots stay
  let question = withoutEndings(query).replace(GETTING, '$1').replace(/\b(any|some|what)(?:thing)? else\b/gi, ' ')
    .replace(/\b(?:newer|later) than\b/gi, 'after').replace(/\b(?:older|earlier) than\b/gi, 'before');
  const inQuery = [];
  question = question.replace(VERSION, (match, at, whole) => {
    const number = known(match.replace(/^(?:version |v)/i, ''));
    if (/^\d/.test(match) && !releaseOf(number)) return match;
    inQuery.push({ number, word: TIME_WORD.exec(whole.slice(0, at))?.[1].toLowerCase(), date: releaseOf(number)?.date });
    return ' ';
  });
  let wanted = version ? [known(version)] : [];
  if (!version && inQuery.length) {
    const [start, end] = inQuery;
    const isStart = ['since', 'after'].includes(start.word) && start.date;
    if (end?.date && (isStart || ['between', 'from'].includes(start.word))) [from, to] = [from ?? start.date, to ?? end.date];
    else if (isStart) from ??= start.date;
    else if (['before', 'until', 'till'].includes(start.word) && start.date) to ??= start.date;
    else wanted = inQuery.map(({ number }) => number);
  }
  const namesTime = question.match(MONTHS)?.some((word) => /\d/.test(word));
  if (from) question = question.replace(MONTHS, ' ');

  const { terms, phrases, asksNewest } = understand(question);
  if (!terms.length && !wanted.length && ASKS_RELEASE.test(query) && !/\bfirst\b/i.test(query) && !ASKS_LATEST.test(query)) terms.push(RELEASE);
  if (!channel) channel = channelIn(query, terms);
  const chosen = sort;
  if (ASKS_LATEST.test(query)) sort ??= 'newest';
  else if (terms.length) sort ??= ASKS_FIRST.test(query) && !ASKS_LATER.test(query) ? 'oldest' : 'best';
  else sort ??= /\b(?:first|oldest)\b/i.test(query) ? 'oldest' : 'newest';

  const inTime = sort === 'oldest' ? entries : [...entries].reverse();
  const pool = inTime.filter(({ post, versions }) => (!channel || post.channel === channel)
    && (!from || post.date >= from) && (!to || post.date.slice(0, to.length) <= to)
    && (!wanted.length || wanted.some((number) => versions.some((item) => isPartOf(item, number)))));

  let { found, fitting } = terms.length ? matching(pool, terms, phrases, sort) : { found: pool, fitting: pool.length };
  const matched = found.length;
  const release = wanted.length ? releaseOf(wanted[0]) : undefined;
  let note;
  if (!pool.length) {
    if (release) note = `No such post names this version. It came out on ${release.date}, so look with "from" and "to" instead, for sneak peeks in the weeks before.`;
  } else if (wanted.length && matched < pool.length) {
    // The version already says which posts are meant, the other words can be meant differently
    found = [...found, ...pool.filter((entry) => !found.includes(entry))];
    note = matched ? `Only ${matched === 1 ? 'the first post has' : `the first ${matched} posts have`} the words, the others are about the version too.` : 'None of these posts has the words, but they are about the version.';
  } else if (!matched) {
    note = `No ${pool.length < entries.length ? 'such ' : ''}post has these words. Try the name CatWeb shows, or a single word.`;
  } else if (fitting < matched) {
    note = `${fitting === 1 ? 'The first post fits' : `The first ${fitting} posts fit`} best. The others have the words too, but not all of them or not together, and one of them can be the right one.`;
  } else if (!terms.length && !wanted.length && query.trim() && !asksNewest && sort === 'newest' && !from && !to) {
    note = 'The query names nothing to search for, so these are the newest posts.';
  }
  // A version with many fixes: what it brought is in the first posts, not in the newest
  if (release && wanted.length === 1 && !chosen && !ASKS_LATEST.test(query) && (!terms.length || !matched)) {
    const isFirst = ({ post }) => post.date === release.date;
    const first = found.filter(isFirst);
    if (first.length && first.length < found.length) {
      found = [...first, ...found.filter((entry) => !isFirst(entry))];
      note = `${release.version} came out on ${release.date}, its posts are the first ones here. The newer ones follow.`;
    }
  }
  if (namesTime && !from) note = 'Days, months and years only work in "from" and "to".';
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

/** "Latest sneak peeks" means the channel. "Any news about attributes" does not. */
function channelIn(query, terms) {
  const channels = [
    /\bchange ?logs?\b/i.test(query) && 'changelogs',
    (terms.length ? /\bnews (?:posts?|channel)\b/i : /\bnews\b/i).test(query) && 'news',
    /\bsneak[- ]?peeks?\b/i.test(query) && 'sneak-peeks'
  ].filter(Boolean);
  return channels.length === 1 ? channels[0] : undefined;
}

/** What a question is about, without the words around it. */
function understand(question) {
  const asked = wordsOf(question);
  const all = [];
  for (let i = 0; i < asked.length;) {
    let length = Math.min(LONGEST_NAME, asked.length - i);
    let name;
    for (; length; length -= 1) {
      name = stem(asked.slice(i, i + length).join('').replace(/^ui(?=[a-z]{4})/, ''));
      if (length === 1 || NAMES.has(name)) break;
    }
    const word = asked.slice(i, i + length).join(' ');
    const means = NAMES.get(name);
    all.push({ word, stem: name, names: means?.map(joined) ?? [name], shown: means && means.join() !== word ? `${word} (${means.join(', ')})` : word });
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

/** The posts of the pool with these words. The first `fitting` ones have all of them, together if that is possible. */
function matching(pool, terms, phrases, sort) {
  const phrase = phrases.find((item) => pool.some(({ whole }) => whole.includes(item)));
  // How often each word is in each line of each post
  const hits = terms.map(({ stem: start, names }) => {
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
  const best = Math.max(...results.map(({ score }) => score));
  const most = Math.max(...results.map(({ found }) => found));
  const fits = ({ exact, found }) => (phrase ? exact : found === most);
  const others = results.filter((result) => !fits(result) && result.score >= best * WEAK);
  if (sort === 'best') {
    const found = [...results.filter(fits), ...others].sort((a, b) => b.exact - a.exact || b.score - a.score);
    return { found: found.map(({ entry }) => entry), fitting: found.length };
  }
  // Only sorted by time, a post with one of the words would come before those with all of them
  const fitting = results.filter(fits);
  return { found: [...fitting, ...others].map(({ entry }) => entry), fitting: fitting.length };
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
