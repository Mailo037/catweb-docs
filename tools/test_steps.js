/**
 * What somebody does on a page before a picture, as text:
 *
 *   press add; type new_name "Read a book"; submit new_name; picture; reload
 *
 * Steps stand behind each other with ";" or on lines of their own.
 */
export const MOST_STEPS = 60;
const LONGEST_WAIT = 30_000;

/** What every step takes: [needs a name, needs something behind it] */
const STEPS = { press: [true, false], type: [true, true], submit: [true, false], key: [true, false], wait: [true, false], picture: [false, false], reload: [false, false], cookie: [true, true], date: [true, false] };

/** For the description of a tool. */
export const STEPS_HELP = `press NAME. type NAME "text" fills in an input. submit NAME presses Enter in it. key E presses a key. wait 1500 waits milliseconds. picture takes a picture here, the last one comes by itself. reload starts the page again and keeps its cookies. cookie NAME value sets a cookie. date 2027-01-31 changes the clock (both count for scripts from then on, so a reload usually follows). NAME is the name of an element: row2.buy is "buy" inside of "row2", and card#3 the third one called "card", which reaches copies that scripts made`;

/** Splits at ; and ends of lines, but not inside of quotes. */
const split = (text) => text.match(/(?:"(?:\\.|[^"\\])*"|[^;\n"]|")+/g)?.map((part) => part.trim()).filter(Boolean) ?? [];

function unquoted(text) {
  if (!/^".*"$/s.test(text)) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text.slice(1, -1);
  }
}

/**
 * @param {string} text
 * @returns {{ what: string, name?: string, value?: string, source: string }[]}
 * @throws {Error} When a step can't be read
 */
export function readSteps(text) {
  const steps = split(text).map((source) => {
    const [, word, rest] = /^(\S+)\s*(.*)$/s.exec(source);
    const what = word.toLowerCase();
    const rule = Object.hasOwn(STEPS, what) && STEPS[what];
    if (!rule) throw new Error(`There is no step “${word}”. There are: ${Object.keys(STEPS).join(', ')}`);
    const [, name = '', value = ''] = /^("(?:\\.|[^"\\])*"|\S+)?\s*(.*)$/s.exec(rest);
    if (rule[0] !== Boolean(name) || (!rule[1] && value)) throw new Error(`“${source}” can't be read. Write it as ${what}${rule[0] ? ' …' : ''}${rule[1] ? ' "…"' : ''}, with ; before the next step`);
    const step = { what, source, ...(name && { name: unquoted(name) }), ...(rule[1] && { value: unquoted(value) }) };
    if (what === 'wait' && !(/^\d+$/.test(step.name) && Number(step.name) <= LONGEST_WAIT)) throw new Error(`“${source}”: wait takes milliseconds, up to ${LONGEST_WAIT}`);
    if (what === 'date' && Number.isNaN(Date.parse(step.name))) throw new Error(`“${source}”: a date looks like 2027-01-31 or 2027-01-31T18:30`);
    return step;
  });
  if (steps.length > MOST_STEPS) throw new Error(`There are ${steps.length} steps. Up to ${MOST_STEPS} are possible`);
  return steps;
}

/** How long the steps take (ms). */
export const timeOf = (steps, wait, settle) => steps.reduce((sum, { what, name }) => sum + (what === 'wait' ? Number(name) : what === 'reload' ? settle : ['press', 'submit', 'key'].includes(what) ? wait : 0), 0);
