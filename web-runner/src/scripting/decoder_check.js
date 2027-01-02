/**
 * Encoded text only shows with the function d of a script that people import in CatWeb, see
 * language/text_code.js. This finds out whether a page has text like that, but not the script.
 */
import { DECODER, isCode } from '../language/text_code.js';
import { FUNCTION_ID, isLoop } from './blocks.js';

/** Run function, in all its forms */
const CALL_IDS = new Set(['132', '133', '134', '87', '63', '128']);
const RETURN = '115';
const REPLACE = '43';

const actionsOf = (event) => (Array.isArray(event?.actions) ? event.actions : []);
/** What is in a slot of an event or an action */
const slotValue = (block, role) => (Array.isArray(block?.text) ? block.text.find((slot) => slot?.l === role)?.value : undefined);

/** Nobody can make text out of a code without going through it and giving something back. */
const canDecode = (event) => {
  const actions = actionsOf(event);
  return actions.some((action) => String(action?.id) === RETURN) && actions.some((action) => String(action?.id) === REPLACE || isLoop(action));
};

/**
 * @param {Array<{ event: object, path: string }>} events - All events of the scripts that are switched on
 * @returns {{ path: string, globalid: string, code: string, message: string, suggestion: string } | null}
 */
export function findDecoderProblem(events) {
  let first = null;
  for (const { event, path } of events) {
    const at = actionsOf(event).findIndex((action) => {
      if (!CALL_IDS.has(String(action?.id)) || slotValue(action, 'function') !== DECODER.name) return false;
      const given = action.text.find((slot) => slot?.t === 'tuple')?.value;
      return Array.isArray(given) && isCode(given[0]?.value);
    });
    if (at < 0) continue;
    first = { path: `${path}.actions[${at}]`, globalid: event.actions[at].globalid };
    break;
  }
  if (!first) return null;

  const named = events.map(({ event }) => event).filter((event) => String(event?.id) === FUNCTION_ID && slotValue(event, 'function') === DECODER.name);
  const own = named.find((event) => !(event.variable_overrides?.length > 0) || !canDecode(event));
  if (named.length && !own && named.length < 2) return null;
  const script = `"${DECODER.title}" by ${DECODER.author}`;
  const where = `into this page in CatWeb, upload code ${DECODER.upload_code}`;
  let message = `This page has encoded text. Import the script ${script} ${where}. Without it, the event stops at that text.`;
  if (named.length > 1) message = `This page has encoded text and ${named.length} functions called ${DECODER.name}. Only the one of ${script} can show it, so give the others another name.`;
  else if (own) {
    const reason = own.variable_overrides?.length > 0 ? 'makes no text out of it' : 'takes no value';
    message = `This page has encoded text, but its own function ${DECODER.name} ${reason}, so it can't be the decoder for it. Give that function another name, and import ${script} ${where}.`;
  }
  return {
    ...first,
    code: 'MISSING_DECODER',
    message,
    suggestion: `In the editor of CatWeb, press Import at the top right of the Elements panel and enter ${DECODER.upload_code}.`
  };
}
