/**
 * Short forms for writing CatWeb documents in tests: script blocks, events, and a page that
 * runs them.
 */

import { getDocument } from './harness.js';
import { CatWebRuntime } from '../src/runtime.js';
import { renderCatWebTree } from '../src/elements.js';

let n = 0;
export const gid = () => `y${(n++).toString(36)}`;
export const P = (value, t = 'string', l) => (l ? { value, t, l } : { value, t });
export const V = (name) => P(name, 'string', 'variable');
export const ANY = (value) => P(value, 'string', 'any');
export const OBJ = (id) => P(id, 'object');
export const act = (id, ...text) => ({ id: String(id), globalid: gid(), text });
export const setVar = (name, value) => act(11, 'Set', V(name), 'to', ANY(value));
export const setProperty = (name, id, value) => act(31, 'Set', P(name, 'string', 'property'), 'of', OBJ(id), 'to', ANY(value));
export const getProperty = (name, id, into) => act(39, 'Get', P(name, 'string', 'property'), 'of', OBJ(id), '→', V(into));
export const end = () => act(25, 'end');
export const event = (id, text, ...actions) => ({ id: String(id), globalid: gid(), text, actions });
export const onLoad = (...actions) => event(0, ['When website loaded...'], ...actions);
export const defineFunction = (name, args, ...actions) => ({
  ...event(6, ['Define function', P(name, 'string', 'function')], ...actions),
  variable_overrides: args.map((value) => ({ value }))
});
export const script = (id, ...content) => ({ class: 'script', globalid: id, enabled: 'true', content });
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Renders a document and starts its scripts, like the app does. */
export function open(webcontent, page = getDocument().createElement('div'), options = {}) {
  const doc = { favicon: '1', title: 't', background: '#000000', webcontent };
  const logs = [];
  renderCatWebTree(doc, page);
  const rt = new CatWebRuntime(doc, page, { onLog: (e) => logs.push(e), ...options });
  const finished = rt.start();
  const find = (id) => page.querySelector(`[data-globalid="${id}"]`);
  return { page, doc, rt, logs, finished, find };
}
