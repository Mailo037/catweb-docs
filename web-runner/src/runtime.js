/**
 * CatWeb Interactive Scripting Engine
 *
 * Executes CatWeb JSONScript (see game/JSONScript.md) against the rendered page:
 *   - Every event except purchases, including objects and scripts duplicated at runtime.
 *   - Flat control flow: If variants, else (112), Repeat (22), Repeat forever (23),
 *     Iterate (113), Break (24) and end (25) are matched in a pre-pass, so blocks nest
 *     correctly without nested `actions` arrays.
 *   - Variable scopes: global {1}, object {o!1} (per script), local {l!1} (per run),
 *     plus table access {tbl.key} / {arr.1} and nested templates {arr.{i}}.
 *
 * How a run is scheduled:
 *   - It is synchronous until the first Wait, so callers that don't await still see the
 *     result of everything before it.
 *   - Waits end on a screen frame (see FrameClock in tween.js), like in the game.
 *   - Long calculations give the browser a break every few milliseconds. Other scripts have
 *     to wait during the first few breaks, so they don't see half-finished work. After that
 *     they take turns, like in the game, which slows a script down after 400 blocks a frame.
 *   - A Repeat forever without a Wait goes on once per frame, so it can't freeze the tab.
 *
 * What the browser can't do (purchases, network, asset info, …) is skipped and reported
 * once through `onLog`.
 *
 * Zero external dependencies.
 */

import { cssEscape } from './dom.js';
import { AudioPlayer } from './audio_player.js';
import { getElementNode, measureElement, moveElement, refreshElement, renderElement } from './elements.js';
import { isModifierClass, isVisualClass } from './layout.js';
import { DECODER, decoded, isCode } from './language/text_code.js';
import { baseClass, exactName, findProperty, readProperty, toPropertyValue } from './properties.js';
import {
  ObjectRef,
  SoundRef,
  UNKNOWN_MATH,
  compare,
  copyTable,
  describeValue,
  currentTable,
  deleteEntry,
  editArray,
  formatDate,
  formatValue,
  getEntry,
  hasMathFunction,
  hexToRgb,
  hsvToRgb,
  isTable,
  keyMatches,
  keyNames,
  leadingEntries,
  legacyOperator,
  listLength,
  params,
  parseTriple,
  randomInt,
  readScriptColor,
  rgbToHex,
  rgbToHsv,
  robloxKeyName,
  roundHalfAway,
  runMathFunction,
  setEntry,
  splitTemplate,
  stripBraces,
  TableWalk,
  readNumber,
  toNumber,
  toNumberIfNumeric,
  truthy,
  unescapeText
} from './script_values.js';
import { stripRichText } from './text.js';
import { FrameClock, ease, interpolate, isEasingDirection, isEasingStyle } from './tween.js';

export { formatValue };

/* ============================================================
 * BLOCK TABLES
 * ============================================================ */

/** Condition blocks: each opens a body that runs until its matching `end` (25). */
const IF_IDS = new Set([
  '18', '19', '20', '21', '125', '126', '37', '38', '92', '93',
  '44', '45', '46', '47', '79', '80', '81', '82', '108', '103', '104', '105'
]);
/** Loop blocks: also closed by `end` (25). 61 is the old Iterate with global variables. */
const LOOP_IDS = new Set(['22', '23', '61', '113']);
/** Run function, in background and protected; the first ID of each pair is deprecated. */
const CALL_IDS = { 87: 'run', 132: 'run', 63: 'background', 133: 'background', 128: 'protected', 134: 'protected' };

/** Events whose first parameter is the object they listen on. */
const TARGETED_EVENTS = {
  '1': 'click',
  '3': 'mouseenter',
  '5': 'mouseleave',
  '8': 'submit',
  '11': 'mousedown',
  '12': 'mouseup',
  '13': 'contextmenu'
};

/** Human-readable names, used in console messages. */
export const ACTION_NAMES = {
  '0': 'Log', '1': 'Warn', '2': 'Error', '3': 'Wait', '4': 'Redirect', '5': 'Play audio',
  '8': 'Make invisible', '9': 'Make visible', '10': 'Set text', '11': 'Set variable',
  '12': 'Increase', '13': 'Decrease', '14': 'Multiply', '15': 'Divide', '16': 'Round',
  '17': 'Floor', '18': 'If equal', '19': 'If not equal', '20': 'If greater than',
  '21': 'If lower than', '22': 'Repeat', '23': 'Repeat forever', '24': 'Break', '25': 'end',
  '26': 'Play looped audio', '27': 'Random number', '28': 'Audio', '30': 'Get text from input',
  '31': 'Set property', '32': 'Broadcast across page', '33': 'Broadcast across site',
  '34': 'Set cookie', '36': 'Get cookie', '37': 'If contains', '38': "If doesn't contain",
  '39': 'Get property', '40': 'Raise to power', '41': 'Modulo', '42': 'Substring',
  '43': 'Replace', '44': 'If AND', '45': 'If OR', '46': 'If NOR', '47': 'If XOR',
  '48': 'String length', '49': 'Duplicate', '50': 'Delete object', '54': 'Create table',
  '55': 'Set entry', '56': 'Get entry', '57': 'Split string', '58': 'Parent object',
  '59': 'Array length', '62': 'Delete cookie', '66': 'Set entry (object)', '69': 'Lowercase',
  '70': 'Uppercase', '78': 'Ceil', '79': 'If left mouse down', '80': 'If middle mouse down',
  '81': 'If right mouse down', '82': 'If key down', '84': 'Get viewport size',
  '85': 'Get cursor position', '87': 'Run function', '88': 'Tween', '89': 'Insert',
  '90': 'Delete entry', '91': 'Remove at position', '92': 'If exists', '93': "If doesn't exist",
  '96': 'Delete variable', '103': 'If is ancestor', '104': 'If is child', '105': 'If is descendant',
  '106': 'Set image', '108': 'If dark theme', '109': 'Concatenate', '110': 'Join',
  '112': 'else', '113': 'Iterate', '114': 'Run math function', '115': 'Return',
  '117': 'Get URL', '119': 'Hex to RGB', '121': 'RGB to hex', '125': 'If greater or equal',
  '126': 'If lower or equal',
  '6': 'Set audio volume', '7': 'Stop all audio', '35': 'Increase cookie', '51': 'Get username', '52': 'Get user ID',
  '53': 'Get display name', '61': 'Iterate', '63': 'Run function in background', '67': 'Get query parameter',
  '68': 'Get unix timestamp', '71': 'Format current date', '72': 'Format from unix',
  '73': 'Set volume', '74': 'Stop audio', '75': 'Pause audio', '76': 'Resume audio',
  '77': 'Set speed', '83': 'Get tick', '94': 'Set audio property', '95': 'Get audio property',
  '97': 'Get parent', '98': 'Find ancestor', '99': 'Find child', '100': 'Find descendant',
  '101': 'Get children', '102': 'Get descendants', '107': 'Set avatar image',
  '86': 'Run math function', '116': 'Get server unix timestamp', '118': 'Get timezone', '120': 'Hex to HSV',
  '122': 'HSV to hex', '123': 'Lerp color', '124': 'Comment', '127': 'Get objects at position',
  '128': 'Run function protected', '129': 'Get asset info', '130': 'Broadcast cross-site',
  '131': 'Set entry (function)', '132': 'Run function', '133': 'Run function in background',
  '134': 'Run function protected', '135': 'Set mouse icon', '138': 'Set attribute',
  '139': 'Get attribute', '140': 'Attribute action'
};

export const EVENT_NAMES = {
  '0': 'When website loaded', '1': 'When button pressed', '2': 'When key pressed',
  '3': 'When mouse enters', '4': 'When global message received', '5': 'When mouse leaves', '6': 'Define function',
  '7': 'When avatar item bought', '8': 'When input submitted', '9': 'When message received',
  '10': 'When object changed', '11': 'When mouse down', '12': 'When mouse up',
  '13': 'When right clicked', '14': 'When cross-site message received',
  '15': 'When donation completed', '16': 'When any key pressed'
};

/** `globalid` scripts use for the site itself. */
const PAGE_ID = 'Page';

/** The older function blocks: calling a missing function is only a warning (compatibility mode). */
const LENIENT_CALLS = new Set(['87', '63', '128']);

const BREAK = { signal: 'break' };
const STOP = { signal: 'stop' };
/** What a block generator yields besides promises and calls ({ callee }), see _drive. */
const SLICE = {}; // this frame's time is used up
const TURN = {};  // a run started by this block is halfway through, it has to finish first
const DEFER = {}; // a function was called: everything else that is ready goes first

/** Blocks between two looks at the clock, and how long scripts may work in one frame. */
const STEPS_PER_CHECK = 250;
const SLICE_MS = 12;
/** Without a new frame (nothing waits or moves), a slice this old belongs to the past. */
const STALE_SLICE_MS = 50;
/** Rounds a loop with a Break may spin without a Wait before it is slowed to one per frame. */
const MAX_FREE_ROUNDS = 100000;
/** The mouse events of a touch come within this time after it. */
const TOUCH_ECHO_MS = 700;
/** Seconds a message is on its way, also to the page that sent it. */
const BROADCAST_DELAY = 0.2;
/** Bytes of one broadcast. The brackets, quotes and commas of a packed table count, too. */
const BROADCAST_LIMIT = 979;
/** CatWeb's cap for objects created with Duplicate. */
const MAX_RUNTIME_OBJECTS = 2000;
/** Calls inside each other without a Wait; more than that is a function without an end. */
const MAX_CALL_DEPTH = 10000;
/** Background functions that start themselves inside each other before the next frame has to come. */
const MAX_BACKGROUND_DEPTH = 100;
/** How often they may do so in all before they are slowed to one round per frame. */
const MAX_BACKGROUND_RUNS = 10000;
/** Frames in a row a long calculation may keep all other scripts waiting (a quarter of a second). */
const MAX_EXCLUSIVE_SLICES = 15;
/** "When object changed" events that cause each other without a Wait. */
const MAX_CHANGE_DEPTH = 8;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

class ScriptError extends Error {
  constructor(message, action) {
    super(message);
    this.action = action;
  }
}

/* ============================================================
 * RUNTIME
 * ============================================================ */

/**
 * State of one run, passed to every block:
 *   script, event  nodes the block belongs to
 *   locals         {l!…} variables
 *   provided       values the event brought along. Only the older event 4 has them without "l!", too
 *   run            shared by an event and the functions it calls (see newRun)
 */
export class CatWebRuntime {
  /**
   * @param {object|Array} documentTree - CatWeb document (Full Site or Snippet array).
   *   Scripts change this object, so pass a copy if the original is still needed.
   * @param {HTMLElement} [domRoot] - Root DOM container where the tree is rendered
   * @param {object} [options]
   * @param {boolean} [options.audioEnabled=true]
   * @param {(entry: {level: string, message: string, time: number, eventGid?: string, actionGid?: string, scriptGid?: string}, block: object|null) => void} [options.onLog] -
   *   `block` is the action or event the entry is about. Many have no ID of their own, or share one
   * @param {(name: string, value: any, scope: string) => void} [options.onVariableChange]
   * @param {(action: object, event: object) => void} [options.onAction]
   * @param {(assetId: string) => void} [options.onAudio]
   * @param {(gid: string, prop: string, value: any) => void} [options.onPropertyChange]
   * @param {(key: string, value: string) => void} [options.onPageChange] - Title, icon or background of the page
   * @param {(url: string) => void} [options.onRedirect]
   * @param {Map} [options.cookies] - Cookie jar; pass the same Map to keep cookies across reloads
   * @param {string} [options.url] - Value returned by "Get URL"
   * @param {{id: number, name: string, displayName: string}} [options.user] - Local player
   * @param {boolean} [options.darkTheme=true]
   */
  constructor(documentTree, domRoot = null, options = {}) {
    this.tree = documentTree;
    this.domRoot = domRoot;
    this.options = {
      audioEnabled: true,
      logActions: false,
      url: 'catweb://site.rbx',
      user: { id: 1, name: 'Player', displayName: 'Player' },
      darkTheme: true,
      ...options
    };

    this.variables = new Map();          // global scope
    this.objectVariables = new Map();    // script globalid -> Map
    this.cookies = this.options.cookies instanceof Map ? this.options.cookies : new Map();
    this.elementsByGlobalId = new Map(); // elements, modifiers and scripts, "Page" for the site itself
    this.scripts = [];
    this.functions = new Map();          // name -> { script, node }, first definition wins
    this.logs = [];
    /** Deleted elements by globalid: scripts can still use them, it just does nothing. */
    this._deletedNodes = new Map();
    this.domListeners = new Map();       // element -> [{ type, handler, options }]
    this.lastAudioPlayed = null;
    this.isRunning = false;
    this.audio = new AudioPlayer({ isAudible: () => this.options.audioEnabled });
    this.clock = new FrameClock();

    this._parents = new WeakMap();       // node -> parent node
    this._scriptOfEvent = new WeakMap(); // event node -> script node
    this._handlers = new Map();          // event id -> [{ script, event }], canvas order
    this._ownFunctions = new WeakMap();  // script node -> Map(name -> function)
    this._deadScripts = new WeakSet();
    this._polledKeys = new Set();        // keys used by "If <key> down"
    this._dom = new Map();               // globalid -> element
    this._boundEvents = new WeakMap();   // element -> IDs of the events it reports
    this._deadVariables = new WeakMap(); // script node -> its {o!…} variables
    this._clones = new Map();            // globalid -> { source, scripts, uses, deleted }
    this._liveClones = new Set();
    this._dupCounter = 0;
    this._tweens = new WeakMap();        // node -> Map(key -> frame callback)
    this._templates = new Map();
    this._jumpTables = new WeakMap();
    this._reported = new Set();
    this._warned = new WeakMap();        // action -> what was already said about it
    this._originals = new WeakMap();     // event or action of a duplicated script -> the one it was copied from
    this._heldKeys = new Map();          // key code -> names of the key
    this._touchedAt = -Infinity;
    this._touchPath = null;              // what the last touch started on, from the inside out
    this._mouseButtons = new Set();
    this._cursor = { x: 0, y: 0 };
    this._generation = 0;
    this._paused = false;                // a run is stopped halfway, the others queue up
    this._queue = [];
    this._queueFront = 0;                // where runs belong that the paused one interrupted
    this._flushing = false;
    this._syncDepth = 0;
    this._steps = 0;
    this._sliceStart = 0;
    this._sliceFrame = -1;
    this._restarts = new Map();          // function node -> argument lists waiting for the next frame

    this._indexTree(documentTree);
  }

  /* ---------------- lifecycle ---------------- */

  /** @private */
  _indexTree(doc) {
    const roots = Array.isArray(doc) ? doc : (Array.isArray(doc?.webcontent) ? doc.webcontent : (doc?.class ? [doc] : []));
    this.page = {
      class: 'Page', globalid: PAGE_ID, alias: PAGE_ID, children: roots,
      title: doc?.title, favicon: doc?.favicon, background_color: doc?.background
    };
    this.elementsByGlobalId.set(PAGE_ID, this.page);
    for (const node of roots) this._register(node, this.page);
  }

  /** @private Indexes a node with everything inside it. */
  _register(node, parent) {
    if (!node || typeof node !== 'object') return;
    this._parents.set(node, parent);
    if (node.class === 'script') this._registerScript(node);
    const gid = String(node.globalid || '');
    if (gid && (node.class !== 'script' || !this.elementsByGlobalId.has(gid))) this.elementsByGlobalId.set(gid, node);
    if (Array.isArray(node.children)) for (const child of node.children) this._register(child, node);
  }

  /** @private */
  _registerScript(script) {
    if (script.enabled === 'false' || script.enabled === false) return;
    this.scripts.push(script);
    const own = new Map();
    this._ownFunctions.set(script, own);
    for (const event of (Array.isArray(script.content) ? script.content : [])) {
      if (!event || typeof event !== 'object') continue;
      this._scriptOfEvent.set(event, script);
      const id = String(event.id);
      if (id === '6') {
        const name = params(event)[0]?.value;
        if (name === undefined) continue;
        const fn = { script, node: event };
        if (!own.has(String(name))) own.set(String(name), fn);
        if (!this.functions.has(String(name)) && !String(name).startsWith('o!')) this.functions.set(String(name), fn);
      } else {
        if (!this._handlers.has(id)) this._handlers.set(id, []);
        this._handlers.get(id).push({ script, event });
      }
      for (const act of (Array.isArray(event.actions) ? event.actions : [])) {
        if (String(act?.id) === '82') this._polledKeys.add(params(act)[0]?.value);
      }
    }
  }

  /**
   * Attaches DOM listeners and fires "When website loaded" (event 0).
   * @returns {Promise<void>} Settles when every started event has ended
   */
  start() {
    this.isRunning = true;
    this._bindDomListeners();
    return this.triggerEvent(null, 0);
  }

  /** Stops every running event, pending Wait, tween, sound and DOM listener. */
  stop() {
    this.isRunning = false;
    this._generation++;
    this._paused = false;
    for (const turn of this._queue.splice(0)) turn(); // each one notices that it is over
    this.clock.stop();
    this.audio.stopAll();
    this._unbindDomListeners();
    this._heldKeys.clear();
    this._mouseButtons.clear();
  }

  destroy() {
    this.stop();
    this.variables.clear();
    this.objectVariables.clear();
    this.elementsByGlobalId.clear();
    this.scripts = [];
    this.functions.clear();
    this._handlers.clear();
    this._dom.clear();
  }

  /* ---------------- variables ---------------- */

  /**
   * Reads a global variable (unset variables read as 0).
   * @param {string|number} varId
   */
  getVariable(varId) {
    const key = String(varId);
    return this.variables.has(key) ? currentTable(this.variables.get(key)) : 0;
  }

  /**
   * Writes a global variable.
   * @param {string|number} varId
   * @param {any} val
   */
  setVariable(varId, val) {
    const key = String(varId);
    this.variables.set(key, val);
    this.options.onVariableChange?.(key, val, 'global');
  }

  /**
   * Lists every variable with its scope, for the Variables panel.
   * @returns {Array<{name: string, scope: 'global'|'object', script?: string, value: any}>}
   */
  listVariables() {
    const out = [];
    for (const [name, value] of this.variables) out.push({ name, scope: 'global', value: currentTable(value) });
    for (const [script, store] of this.objectVariables) {
      for (const [name, value] of store) out.push({ name: `o!${name}`, scope: 'object', script, value: currentTable(value) });
    }
    return out;
  }

  /** @private Returns [store, key, scope] for a variable name like "1", "o!x" or "l!x". */
  _scopeOf(name, ctx) {
    if (name.startsWith('o!')) {
      const dead = this._deadVariables.get(ctx?.script);
      if (dead) return [dead, name.slice(2), 'object'];
      const sid = ctx?.script?.globalid ?? '';
      if (!this.objectVariables.has(sid)) this.objectVariables.set(sid, new Map());
      return [this.objectVariables.get(sid), name.slice(2), 'object'];
    }
    if (name.startsWith('l!')) return [ctx?.locals ?? new Map(), name.slice(2), 'local'];
    return [this.variables, name, 'global'];
  }

  /** @private Value of a variable or table entry ("tbl.a.1"); undefined when it doesn't exist. */
  _get(name, ctx) {
    const raw = stripBraces(String(name ?? ''));
    const [store, key, scope] = this._scopeOf(raw, ctx);
    if (store.has(key)) return currentTable(store.get(key));
    if (key.includes('.')) {
      const [head, ...path] = key.split('.');
      let value = currentTable(store.get(head)) ?? (scope === 'global' ? this._provided(head, ctx) : undefined);
      for (const segment of path) value = getEntry(value, segment);
      return value;
    }
    return scope === 'global' ? this._provided(key, ctx) : undefined;
  }

  /** @private {messageContent} is empty in the game, where {l!messageContent} would be right. */
  _provided(name, ctx) {
    const value = ctx?.provided?.get(name);
    if (value === undefined || String(ctx.event?.id) === '4') return value;
    this._reportOnce(`provided-${name}`, `{${name}} is empty in the game. Write {l!${name}}.`, ctx, undefined, 'warn');
    return undefined;
  }

  /** @private */
  _writeVar(name, value, ctx) {
    const raw = stripBraces(String(name ?? ''));
    if (raw.trim() === '') return;
    const [store, key, scope] = this._scopeOf(raw, ctx);
    let target = key;
    let result = value;
    if (key.includes('.') && !store.has(key)) {
      const [head, ...path] = key.split('.');
      const table = currentTable(store.get(head));
      if (!isTable(table)) throw new ScriptError(`Table "${head}" not found. Create it with "Create table" first.`);
      target = head;
      result = setPath(table, path, value);
    }
    store.set(target, result);
    if (scope !== 'local') this.options.onVariableChange?.(scope === 'object' ? `o!${target}` : target, result, scope);
  }

  /** @private */
  _deleteVar(name, ctx) {
    const [store, key, scope] = this._scopeOf(stripBraces(String(name ?? '')), ctx);
    store.delete(key);
    if (scope !== 'local') this.options.onVariableChange?.(scope === 'object' ? `o!${key}` : key, undefined, scope);
  }

  /** @private Parsed form of a text; scripts resolve the same few texts over and over. */
  _parse(text, escapes = false) {
    const key = escapes ? `\\${text}` : ` ${text}`;
    let parts = this._templates.get(key);
    if (!parts) {
      if (this._templates.size > 5000) this._templates.clear();
      parts = splitTemplate(text, escapes);
      this._templates.set(key, parts);
    }
    return parts;
  }

  /** @private */
  _render(parts, ctx) {
    return parts.map((part) => (typeof part === 'string' ? part : formatValue(this._get(part.name, ctx)))).join('');
  }

  /**
   * Replaces {var} placeholders in a string. Names that aren't set leave nothing behind.
   * @param {string} text
   * @param {object} [ctx]
   */
  resolveTemplate(text, ctx = null) {
    if (typeof text !== 'string' || !/[{}]/.test(text)) return text;
    return this._render(this._parse(text), ctx);
  }

  /**
   * Compares two values with a comparison phrase ("is equal to", "is greater than", ">=", …).
   * @param {any} op1
   * @param {any} op2
   * @param {string} compStr
   */
  _evaluateComparison(op1, op2, compStr) {
    return compare(op1, op2, legacyOperator({ id: '18', text: [String(compStr)] }) || 'eq');
  }

  /**
   * Resolves an <any> value. A field that is exactly one {variable} keeps the variable's
   * type (so tables, numbers and elements survive); otherwise numeric text becomes a number.
   * @private
   * @returns {any} undefined for a variable that isn't set
   */
  _any(slot, ctx, escapes = false) {
    const raw = slot?.value;
    if (typeof raw !== 'string') return raw ?? '';
    if (/[{}]/.test(raw) || (escapes && raw.includes('\\'))) {
      const parts = this._parse(raw, escapes);
      if (parts.length === 1 && parts[0].name) return this._get(parts[0].name, ctx);
      return toNumberIfNumeric(this._render(parts, ctx));
    }
    return toNumberIfNumeric(raw);
  }

  /** @private Like _any, for the slots that read \n and other escape sequences. */
  _unescaped(slot, ctx) {
    return unescapeText(this._any(slot, ctx, true));
  }

  /** @private Resolves a parameter to text. */
  _str(slot, ctx) {
    return formatValue(this._any(slot, ctx));
  }

  /** @private Resolves a parameter to a number (non-numeric → 0). */
  _num(slot, ctx) {
    return toNumber(this._any(slot, ctx));
  }

  /** @private Like _num, for the blocks that stop at anything that isn't a number. */
  _strictNum(value, act) {
    if (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(readNumber(value)))) return readNumber(value);
    const kind = value === undefined ? 'nothing' : (isTable(value) ? 'a table' : `"${formatValue(value)}"`);
    throw new ScriptError(`${ACTION_NAMES[String(act.id)]}: needs a number, got ${kind}.`, act);
  }

  /** @private Name in a <variable>, <table> or <array> slot; "{score}" means the variable itself. */
  _name(slot) {
    return stripBraces(String(slot?.value ?? ''));
  }

  /** @private Table in a slot; the event ends when the variable holds something else. */
  _table(slot, ctx, act) {
    const name = this._name(slot);
    const table = this._get(name, ctx);
    if (isTable(table)) return table;
    throw new ScriptError(`${ACTION_NAMES[String(act.id)]}: "${name}" is not a table. Create it with "Create table" first.`, act);
  }

  /* ---------------- events ---------------- */

  /** @private Does a handler written for `target` react to the element `gid`? */
  _targets(handler, gid) {
    const wanted = params(handler.event)[0]?.value;
    if (wanted === undefined || wanted === '') return true;
    const node = this._findObject(wanted, { script: handler.script });
    const target = node === this.page ? PAGE_ID : String(node?.globalid ?? wanted);
    if (target === gid) return true;
    // Duplicates keep the events of their original, unless they brought their own script.
    for (let clone = this._clones.get(gid); clone; clone = this._clones.get(clone.source)) {
      if (clone.source === target && !clone.scripts.has(handler.script)) return true;
    }
    return false;
  }

  /**
   * Fires every event block with this ID (and, for targeted events, this object).
   * Matching events start in canvas order (closest to 5000,5000 first) and run concurrently.
   *
   * @param {string|null} targetGlobalId
   * @param {number|string} eventId
   * @param {object} [eventData]
   * @param {object} [eventData.locals] - Extra local variables for the run
   * @param {number} [eventData.changes] - "When object changed" events around this one
   * @returns {Promise<void>}
   */
  triggerEvent(targetGlobalId, eventId, eventData = null) {
    const id = String(eventId);
    const targeted = targetGlobalId && (TARGETED_EVENTS[id] || id === '10');
    const matches = (this._handlers.get(id) || []).filter((handler) => {
      if (targeted && !this._targets(handler, targetGlobalId)) return false;
      if (id === '2' && eventData?.key !== undefined) return keyMatches(params(handler.event)[0]?.value, eventData);
      return true;
    });
    return Promise.all(matches.map(({ script, event }) => this._runEvent(event, script, eventData))).then(() => undefined);
  }

  /**
   * Runs one event block on demand (used by the "Run" buttons in the block viewer).
   * @param {object} eventNode - An event of the document this runtime works on
   * @returns {Promise<void>}
   */
  executeEventNode(eventNode) {
    if (!eventNode || !Array.isArray(eventNode.actions)) return Promise.resolve();
    return this._runEvent(eventNode, this._scriptOfEvent.get(eventNode) || null);
  }

  /** @private */
  _runEvent(event, script, eventData = null) {
    const entries = Object.entries(eventData?.locals || {});
    return this._run(event.actions, {
      script, event, locals: new Map(entries), provided: new Map(entries), run: newRun({ changes: eventData?.changes })
    });
  }

  /** @private Runs a list of blocks on its own and logs what goes wrong. */
  _run(actions, ctx) {
    const list = Array.isArray(actions) ? actions : [];
    return this._drive(this._runRange(list, 0, list.length, ctx), ctx).catch((err) => {
      const message = /call stack/i.test(err?.message) ? 'a function calls itself too often without a Wait' : (err?.message || err);
      this._log('error', err instanceof ScriptError ? err.message : `Runtime error: ${message}`, ctx, err?.action);
    });
  }

  /**
   * Steps a run synchronously up to its next Wait. `gen` yields
   *   - a promise: goes on when it resolves
   *   - { callee }: runs that generator first and passes on what it returns. Calls are kept
   *     on a stack of their own, so functions may call each other as deep as they like.
   *   - SLICE: goes on in the next frame. Everything else waits until then, unless this run
   *     has kept it waiting for MAX_EXCLUSIVE_SLICES frames already
   *   - TURN: goes on after the run that is paused
   *   - DEFER: goes on in the same frame, after all other runs that are ready. In the game the
   *     caller of a function queues up again, so events that start together take turns
   * @private
   */
  _drive(gen, ctx) {
    const generation = this._generation;
    const wasAlive = !this._deadScripts.has(ctx.script);
    const stack = [gen];
    return new Promise((resolve, reject) => {
      /** Calls `fn` once no run is stopped halfway. */
      const takeTurn = (fn) => {
        if (this._generation !== generation) resolve(STOP);
        else if (this._paused) this._enqueue(() => takeTurn(fn));
        else fn();
      };
      const step = () => {
        if (this._syncDepth++ === 0) this._startSlice();
        let input;
        let failed = false;
        try {
          for (;;) {
            const top = stack[stack.length - 1];
            let next;
            try {
              next = failed ? top.throw(input) : top.next(input);
            } catch (err) {
              stack.pop();
              if (stack.length === 0) {
                reject(err);
                return;
              }
              [input, failed] = [err, true];
              continue;
            }
            [input, failed] = [undefined, false];
            if (next.done) {
              stack.pop();
              if (stack.length === 0) {
                resolve(next.value);
                return;
              }
              input = next.value;
            } else if (next.value.callee) {
              stack.push(next.value.callee);
            } else {
              if (this._generation !== generation) resolve(STOP);
              else if (next.value === SLICE) pause();
              else if (next.value === TURN) this._enqueue(() => takeTurn(step));
              else if (next.value === DEFER) Promise.resolve().then(() => takeTurn(step));
              else next.value.then(resume);
              return;
            }
          }
        } finally {
          if (--this._syncDepth === 0) this._flushQueue();
        }
      };
      const resume = () => takeTurn(() => {
        if (this._deadScripts.has(ctx.script)) resolve(STOP);
        else step();
      });
      const pause = () => {
        const isExclusive = ++ctx.run.burst.slices <= MAX_EXCLUSIVE_SLICES;
        const wasDead = this._deadScripts.has(ctx.script);
        if (isExclusive) {
          this._paused = true;
          this._queueFront = 0;
        }
        this.clock.wait(0).then(() => {
          if (isExclusive && this._generation === generation) this._paused = false;
          takeTurn(() => {
            if (!wasDead && this._deadScripts.has(ctx.script)) resolve(STOP);
            else step();
          });
          this._flushQueue();
        });
      };
      takeTurn(() => {
        if (wasAlive && this._deadScripts.has(ctx.script)) resolve(STOP);
        else step();
      });
    });
  }

  /** @private Runs that were interrupted by the paused one go on right after it, new ones at the end. */
  _enqueue(turn) {
    if (this._syncDepth > 0) this._queue.splice(this._queueFront++, 0, turn);
    else this._queue.push(turn);
  }

  /** @private Calls `fn` on a fresh JS stack. Every run that is going on now continues after it. */
  _startFirst(fn) {
    const generation = this._generation;
    this._paused = true;
    this._queueFront = 0;
    Promise.resolve().then(() => {
      if (this._generation !== generation) return;
      this._paused = false;
      fn();
      this._flushQueue();
    });
  }

  /** @private */
  _flushQueue() {
    if (this._flushing) return;
    this._flushing = true;
    try {
      while (!this._paused && this._queue.length > 0) this._queue.shift()();
    } finally {
      this._flushing = false;
    }
  }

  /** @private All runs of one frame share the time scripts may take. */
  _startSlice() {
    const time = now();
    if (this._sliceFrame === this.clock.frame && time - this._sliceStart < STALE_SLICE_MS) return;
    this._sliceFrame = this.clock.frame;
    this._sliceStart = time;
  }

  /** @private Waits at least one frame, like Wait in the game. */
  _sleep(seconds, ctx) {
    Object.assign(ctx.run, { waits: ctx.run.waits + 1, depth: 0, changes: 0, burst: { slices: 0 } });
    return this.clock.wait(seconds);
  }

  /** @private Calls `fn` on the next frame, unless the runtime was stopped until then. */
  _nextFrame(fn) {
    this._later(0, fn);
  }

  /** @private Calls `fn` after some seconds, unless the runtime was stopped until then. */
  _later(seconds, fn) {
    const generation = this._generation;
    this.clock.wait(seconds).then(() => { if (this._generation === generation) fn(); });
  }

  /* ---------------- control flow ---------------- */

  /**
   * Matches every opener with its `end` and `else`, and notes which loops can be left and
   * which function calls depend on a condition.
   * @private
   * @returns {{ ids: string[], end: Map, else: Map, exits: Set, conditional: Set }}
   */
  _jumpTable(actions) {
    let table = this._jumpTables.get(actions);
    if (table) return table;
    table = { ids: actions.map((a) => (a && typeof a === 'object' ? String(a.id) : '')), end: new Map(), else: new Map(), exits: new Set(), conditional: new Set() };
    const stack = [];
    let mayHaveLeft = false;
    const calls = [];
    table.ids.forEach((id, i) => {
      if (IF_IDS.has(id) || LOOP_IDS.has(id)) {
        stack.push({ i, id });
      } else if (id === '112') {
        const open = stack[stack.length - 1];
        if (open && IF_IDS.has(open.id) && !table.else.has(open.i)) table.else.set(open.i, i);
      } else if (id === '25') {
        const open = stack.pop();
        if (open) table.end.set(open.i, i);
      } else if (id === '24') {
        const loop = stack.findLast((s) => LOOP_IDS.has(s.id));
        if (loop) table.exits.add(loop.i);
      } else if (id === '115' || id === '2') {
        for (const s of stack) table.exits.add(s.i);
        if (stack.some((s) => IF_IDS.has(s.id))) mayHaveLeft = true;
      } else if (CALL_IDS[id] === 'background') {
        const isInLoop = stack.some((s) => LOOP_IDS.has(s.id));
        const branches = new Map(stack.map((s) => [s.i, table.else.has(s.i)]));
        calls.push({ i, name: params(actions[i])[0]?.value, isInLoop, branches, isConditional: isInLoop || mayHaveLeft || stack.length > 0 });
      }
    });
    // One call of its own per round is a game loop, even if a condition ends it some day. Of
    // several, each has to run at once, or they would read each other's global variables.
    const excludes = (a, b) => [...a.branches].some(([i, isElse]) => b.branches.has(i) && b.branches.get(i) !== isElse);
    for (const a of calls) {
      if (a.isConditional && (a.isInLoop || calls.some((b) => b !== a && b.name === a.name && !excludes(a, b)))) table.conditional.add(a.i);
    }
    for (const open of stack) table.end.set(open.i, actions.length);
    this._jumpTables.set(actions, table);
    return table;
  }

  /** @private Runs actions[start, end). Returns BREAK, STOP, {signal:'return'} or undefined. */
  *_runRange(actions, start, end, ctx) {
    const table = this._jumpTable(actions);
    const { onAction, logActions } = this.options;
    let i = start;
    while (i < end) {
      const act = actions[i];
      const id = table.ids[i];
      if (id === '' || id === '25' || id === '112' || id === '124') { i++; continue; }

      if (logActions) console.log(`[CatWebRuntime] Action ${id} (globalid: ${act.globalid})`);
      if (onAction) onAction(act, ctx.event);
      if (++this._steps >= STEPS_PER_CHECK) {
        this._steps = 0;
        if (now() - this._sliceStart > SLICE_MS) yield SLICE;
      }

      let result;
      if (IF_IDS.has(id)) {
        const blockEnd = Math.min(table.end.get(i) ?? end, end);
        const elseAt = Math.min(table.else.get(i) ?? blockEnd, blockEnd);
        result = this._evalCondition(act, id, ctx)
          ? yield* this._runRange(actions, i + 1, elseAt, ctx)
          : yield* this._runRange(actions, elseAt + 1, blockEnd, ctx);
        i = blockEnd;
      } else if (LOOP_IDS.has(id)) {
        const blockEnd = Math.min(table.end.get(i) ?? end, end);
        result = yield* this._runLoop(act, id, actions, i + 1, blockEnd, table.exits.has(i), ctx);
        i = blockEnd;
      } else if (id === '24') {
        return BREAK;
      } else if (CALL_IDS[id]) {
        result = yield* this._callFunction(act, CALL_IDS[id], table.conditional.has(i), ctx);
      } else {
        result = this._execAction(act, id, ctx);
        if (this._paused) yield TURN;
        if (result && typeof result.then === 'function') {
          yield result;
          result = undefined;
        }
      }
      if (result) return result;
      i++;
    }
    return undefined;
  }

  /** @private */
  *_runLoop(act, id, actions, bodyStart, bodyEnd, hasExit, ctx) {
    const p = params(act);

    if (id === '61' || id === '113') {
      const walk = new TableWalk();
      for (let entry; (entry = walk.next(this._table(p[0], ctx, act)));) {
        const [key, value] = entry;
        if (id === '113') {
          ctx.locals.set('index', key);
          ctx.locals.set('value', value);
        } else {
          this._writeVar('index', key, ctx);
          this._writeVar('value', value, ctx);
        }
        const result = yield* this._runRange(actions, bodyStart, bodyEnd, ctx);
        if (result === BREAK) break;
        if (result) return result;
      }
      if (id === '113') for (const name of ['index', 'value']) ctx.locals.delete(name); // they end with the loop
      return undefined;
    }

    const rounds = id === '22' ? Math.floor(this._num(p[0], ctx)) : Infinity;
    let withoutWait = 0;
    for (let n = 0; n < rounds; n++) {
      const waits = ctx.run.waits;
      const result = yield* this._runRange(actions, bodyStart, bodyEnd, ctx);
      if (result === BREAK) break;
      if (result) return result;
      if (rounds !== Infinity || ctx.run.waits !== waits) continue;
      // Many published sites poll in a Repeat forever without a Wait. Those run once per
      // frame here; a loop that searches for its Break first gets time to find it.
      if (!hasExit || ++withoutWait > MAX_FREE_ROUNDS) {
        this._warnOnce('loop', 'Repeat forever runs without a Wait. The Web Runner goes on once per frame, but in CatWeb such a loop can freeze the page. Add a Wait inside it.', ctx, act);
        yield this._sleep(0, ctx);
      }
    }
    return undefined;
  }

  /** @private */
  _findFunction(name, ctx) {
    return this._ownFunctions.get(ctx?.script)?.get(name) ?? this.functions.get(name);
  }

  /** @private Run function (87/132), in background (63/133) and protected (128/134). */
  *_callFunction(act, mode, isConditional, ctx) {
    const p = params(act);
    const name = this._str(p.find((s) => s.l === 'function') ?? p[0], ctx);
    const fn = this._findFunction(name, ctx);
    const tuple = p.find((s) => s.t === 'tuple');
    const output = p.find((s) => s.l === 'variable?' || s.l === 'variable');
    const success = p.find((s) => s.l === 'success_variable?' || s.l === 'success_variable');
    if (!fn) {
      const code = name === DECODER.name && Array.isArray(tuple?.value) ? this._str(tuple.value[0], ctx) : '';
      if (isCode(code)) {
        // The decoder is a script that people import in the game, so it is hardly ever in the page here
        this._reportOnce('decoder', `The Web Runner decodes this text by itself. In CatWeb, import "${DECODER.title}" by ${DECODER.author} into this page, upload code ${DECODER.upload_code}.`, ctx, act);
        yield DEFER;
        if (success?.value) this._writeVar(this._name(success, ctx), 'true', ctx);
        if (output?.value && mode !== 'background') this._writeVar(this._name(output, ctx), decoded(code), ctx);
        return undefined;
      }
      const message = `Function "${name}" is not defined`;
      if (!LENIENT_CALLS.has(String(act.id))) throw new ScriptError(`${message} (Run function stops the event in strict mode).`, act);
      this._log('warn', `${message}.`, ctx, act);
      return undefined;
    }

    const names = Array.isArray(fn.node.variable_overrides) ? fn.node.variable_overrides : [];
    const locals = new Map();
    (Array.isArray(tuple?.value) ? tuple.value : []).forEach((arg, i) => {
      const local = names[i]?.value;
      if (local !== undefined) locals.set(stripBraces(String(local)).replace(/^l!/, ''), this._any(arg, ctx));
    });
    const actions = Array.isArray(fn.node.actions) ? fn.node.actions : [];
    const inner = { script: fn.script, event: fn.node, locals, provided: ctx.provided, run: ctx.run };

    if (mode === 'background') {
      const calls = new Set(ctx.run.calls).add(fn.node);
      const { changes, nested, burst, chain } = ctx.run;
      const start = (state) => { this._run(actions, { ...inner, run: newRun({ calls, ...state }) }); };
      const canSpin = ctx.run.calls.has(fn.node) && ctx.run.waits === 0;
      if (!canSpin) start({ changes, burst });
      else if (!isConditional) this._restartNextFrame(fn, formatValue([...locals]), start);
      else if (++chain.runs > MAX_BACKGROUND_RUNS) {
        this._warnOnce('background', `Function "${name}" keeps starting itself in the background without a Wait. The Web Runner goes on once per frame. Add a Wait inside it.`, ctx, act);
        this._restartNextFrame(fn, formatValue([...locals]), () => start({ chain }));
      } else if (nested < MAX_BACKGROUND_DEPTH) start({ changes, burst, chain, nested: nested + 1 });
      else this._startFirst(() => start({ changes, burst, chain }));
      if (this._paused) yield TURN;
      yield DEFER;
      return undefined;
    }

    if (ctx.run.depth >= MAX_CALL_DEPTH) throw new ScriptError(`Function "${name}" calls itself too often without a Wait.`, act);
    const isOutermost = !ctx.run.calls.has(fn.node);
    ctx.run.calls.add(fn.node);
    ctx.run.depth++;
    try {
      if (mode === 'run') {
        const result = yield { callee: this._runRange(actions, 0, actions.length, inner) };
        yield DEFER;
        if (result?.signal === 'stop') return result;
        if (output?.value && result?.signal === 'return') this._writeVar(this._name(output, ctx), result.value, ctx);
        return undefined;
      }

      let failure;
      let value;
      ctx.run.guards++;
      try {
        const result = yield { callee: this._runRange(actions, 0, actions.length, inner) };
        yield DEFER;
        if (result?.signal === 'stop') failure = result.message ?? '';
        if (result?.signal === 'return') value = result.value;
      } catch (err) {
        failure = err?.message || String(err);
      } finally {
        ctx.run.guards--;
      }
      if (success?.value) this._writeVar(this._name(success, ctx), failure === undefined ? 'true' : 'false', ctx);
      if (output?.value && (failure ?? value) !== undefined) this._writeVar(this._name(output, ctx), failure ?? value, ctx);
      return undefined;
    } finally {
      ctx.run.depth = Math.max(0, ctx.run.depth - 1); // a Wait in between starts over at 0
      if (isOutermost) ctx.run.calls.delete(fn.node);
    }
  }

  /**
   * A function that always starts itself in the background without a Wait is a game loop: it
   * goes on in the next frame. Equal calls count once, or two of them would double the work
   * every frame.
   * @private
   * @param {{ script: object, node: object }} fn
   * @param {string} key - Equal for equal calls
   * @param {() => void} start
   */
  _restartNextFrame({ script, node }, key, start) {
    if (!this._restarts.has(node)) this._restarts.set(node, new Set());
    const waiting = this._restarts.get(node);
    if (waiting.has(key)) return;
    waiting.add(key);
    this._nextFrame(() => {
      waiting.delete(key);
      if (!this._deadScripts.has(script)) start();
    });
  }

  /** @private */
  _evalCondition(act, id, ctx) {
    const p = params(act);
    switch (id) {
      case '18': case '19': case '20': case '21': case '125': case '126': {
        const op = { '18': 'eq', '19': 'ne', '20': 'gt', '21': 'lt', '125': 'ge', '126': 'le' }[id];
        return compare(this._unescaped(p[0], ctx), this._unescaped(p[1], ctx), legacyOperator(act) || op);
      }
      case '37': case '38': {
        const [text, part] = [p[0], p[1]].map((slot) => formatValue(this._unescaped(slot, ctx)));
        return text.includes(part) === (id === '37');
      }
      case '92': return this._get(this._name(p[0]), ctx) !== undefined;
      case '93': return this._get(this._name(p[0]), ctx) === undefined;
      case '44': case '45': case '46': case '47': {
        const a = truthy(this._get(this._name(p[0]), ctx));
        const b = truthy(this._get(this._name(p[1]), ctx));
        if (id === '44') return a && b;
        if (id === '45') return a || b;
        if (id === '46') return !(a || b);
        return a !== b;
      }
      case '79': return this._mouseButtons.has(0);
      case '80': return this._mouseButtons.has(1);
      case '81': return this._mouseButtons.has(2);
      case '82': return this._isKeyDown(this._str(p[0], ctx).trim().toLowerCase());
      case '108': return this.options.darkTheme;
      case '103': case '104': case '105': {
        const [a, b] = [this._object(p[0], ctx, act), this._object(p[1], ctx, act)];
        if (id === '104') return this._parents.get(a) === b;
        return id === '103' ? this._isInside(b, a) : this._isInside(a, b);
      }
      default:
        return false;
    }
  }

  /* ---------------- actions ---------------- */

  /**
   * Executes one block that isn't control flow.
   * @private
   * @returns {undefined|{signal: string}|Promise} A signal ends the event, a promise pauses it
   */
  _execAction(act, id, ctx) {
    const p = params(act);
    const out = p.find((s) => s.l === 'variable' || s.l === 'var');
    /** Writes to the block's "→ <variable>" slot. */
    const write = (value, slot = out ?? p[p.length - 1]) => {
      const name = this._name(slot);
      if (value === undefined) this._deleteVar(name, ctx);
      else this._writeVar(name, value, ctx);
    };
    /** Changes a variable in place: math and string blocks. */
    const change = (slot, fn) => write(fn(this._get(this._name(slot), ctx)), slot);

    switch (id) {
      // Console
      case '0': this._log('log', this._str(p[0], ctx), ctx, act); return undefined;
      case '1': this._log('warn', this._str(p[0], ctx), ctx, act); return undefined;
      case '2': {
        const message = this._str(p[0], ctx);
        if (ctx.run.guards === 0) this._log('error', message, ctx, act);
        return { ...STOP, message };
      }

      case '3': return this._sleep(Math.max(0, this._num(p[0], ctx)), ctx);
      case '115': return { signal: 'return', value: this._any(p[0], ctx) };

      // Navigation
      case '4': {
        const url = this._str(p[0], ctx);
        this._log('info', `Redirect to "${url}" (not followed in the Web Runner)`, ctx, act);
        this.options.onRedirect?.(url);
        return undefined;
      }
      case '117': write(this.options.url.replace(/^catweb:\/\//, '')); return undefined;
      case '67': write(queryParameter(this.options.url, this._str(p[0], ctx))); return undefined;

      // Variables and math
      case '11': write(this._any(p.find((s) => s !== out), ctx)); return undefined;
      case '96': this._deleteVar(this._name(out ?? p[0]), ctx); return undefined;
      case '12': case '13': case '14': case '15': case '40': case '41': {
        const target = out ?? p[0];
        const operand = this._any(p.find((s) => s !== target), ctx);
        change(target, (v) => {
          if (id === '40') return this._strictNum(v, act) ** this._strictNum(operand, act);
          const [a, b] = [toNumber(v), toNumber(operand)];
          if (id === '12') return a + b;
          if (id === '13') return a - b;
          if (id === '14') return a * b;
          if (id === '15') return a / b;
          return b === 0 ? NaN : a - Math.floor(a / b) * b;
        });
        return undefined;
      }
      case '16': change(out ?? p[0], (v) => roundHalfAway(this._strictNum(v, act))); return undefined;
      case '17': change(out ?? p[0], (v) => Math.floor(this._strictNum(v, act))); return undefined;
      case '78': change(out ?? p[0], (v) => Math.ceil(this._strictNum(v, act))); return undefined;
      case '27': {
        const [a, b] = [p[1], p[2]].map((slot) => Math.floor(this._strictNum(this._any(slot, ctx), act)));
        write(randomInt(Math.min(a, b), Math.max(a, b)), p[0]);
        return undefined;
      }
      case '86': case '114': {
        const name = this._str(p[0], ctx).trim().replace(/^math\./, '');
        if (!hasMathFunction(name) && !UNKNOWN_MATH.has(name)) throw new ScriptError(`The "${name}" function does not exist in the math library.`, act);
        if (UNKNOWN_MATH.has(name)) this._reportOnce(`math-${name}`, `Math function "${name}" isn't simulated in the Web Runner.`, ctx, act, 'warn');
        const target = out ?? p[p.length - 1];
        // 86 is the old block without arguments: it works on the variable itself.
        if (id === '86') {
          change(target, (v) => runMathFunction(name, [toNumber(v)]));
          return undefined;
        }
        const tuple = p.find((s) => s.t === 'tuple');
        const args = (Array.isArray(tuple?.value) ? tuple.value : []).map((slot) => {
          const v = this._any(slot, ctx);
          return typeof v === 'string' && v.length === 1 && Number.isNaN(Number(v)) ? v.charCodeAt(0) : this._strictNum(v, act);
        });
        write(runMathFunction(name, args), target);
        return undefined;
      }

      // Strings
      case '42': {
        const target = out ?? p[0];
        const [from, to] = [p[1], p[2]].map((slot) => this._str(slot, ctx).trim());
        for (const position of [from, to]) if (position) this._strictNum(position, act);
        change(target, (v) => substring(formatValue(v), from, to));
        return undefined;
      }
      case '43': {
        const [find, replacement] = [p[0], p[2]].map((slot) => formatValue(this._unescaped(slot, ctx)));
        change(out ?? p[1], (v) => (find ? formatValue(v).split(find).join(replacement) : ['', ...formatValue(v), ''].join(replacement)));
        return undefined;
      }
      case '48': {
        const text = this._any(p[0], ctx);
        if (isTable(text)) throw new ScriptError('String length: needs text, got a table. Use "Get length of" for tables.', act);
        write(byteLength(formatValue(text)));
        return undefined;
      }
      case '57': {
        const [text, separator] = [this._str(p[0], ctx), formatValue(this._unescaped(p[1], ctx))];
        write((separator ? text.split(separator) : [...text]).map(toNumberIfNumeric), p.find((s) => s.l === 'table') ?? p[2]);
        return undefined;
      }
      case '69': write(this._str(p[0], ctx).replace(/[A-Z]+/g, (s) => s.toLowerCase())); return undefined;
      case '70': write(this._str(p[0], ctx).replace(/[a-z]+/g, (s) => s.toUpperCase())); return undefined;
      case '109': write(formatValue(this._unescaped(p[0], ctx)) + this._str(p[1], ctx)); return undefined;

      // Colours
      case '119': write(this._color(hexToRgb, p[0], 'hex code like ff8800', ctx, act).join(', ')); return undefined;
      case '120': write(rgbToHsv(this._color(hexToRgb, p[0], 'hex code like ff8800', ctx, act)).join(', ')); return undefined;
      case '121': write(rgbToHex(this._color(parseTriple, p[0], 'RGB colour like 255,136,0', ctx, act))); return undefined;
      case '122': write(rgbToHex(hsvToRgb(this._color(parseTriple, p[0], 'HSV colour like 0.5,1,1', ctx, act)))); return undefined;
      case '123': {
        const [a, b] = [p[0], p[1]].map((slot) => this._color(hexToRgb, slot, 'hex code like ff8800', ctx, act));
        const alpha = this._num(p[2], ctx);
        write(rgbToHex(a.map((c, i) => c + (b[i] - c) * alpha)).slice(1)); // without a "#", like the game
        return undefined;
      }

      // Tables
      case '54': write({}, p[0]); return undefined;
      case '55': case '66': case '131': {
        const table = this._table(p[1], ctx, act);
        const value = id === '66' ? this._refTo(this._object(p[2], ctx, act)) : (id === '131' ? this._str(p[2], ctx) : this._any(p[2], ctx));
        write(setEntry(table, this._str(p[0], ctx), value), p[1]);
        return undefined;
      }
      case '56': write(getEntry(this._table(p[1], ctx, act), this._str(p[0], ctx)), out ?? p[2]); return undefined;
      case '90': {
        const table = this._table(p[1], ctx, act);
        deleteEntry(table, this._str(p[0], ctx));
        write(table, p[1]);
        return undefined;
      }
      case '89': {
        const slot = p.find((s) => s.l === 'array') ?? p[2];
        const array = this._table(slot, ctx, act);
        const position = this._str(p[1], ctx);
        const value = this._any(p[0], ctx);
        // Behind the end it stays where it was put, with a gap in between.
        if (toNumber(position) > listLength(array) + 1) {
          write(setEntry(array, String(Math.floor(toNumber(position))), value), slot);
          return undefined;
        }
        editArray(array, (list) => {
          const index = position === '' ? list.length : Math.floor(toNumber(position)) - 1;
          list.splice(Math.max(0, Math.min(list.length, index)), 0, value);
        });
        write(array, slot);
        return undefined;
      }
      case '91': {
        const slot = p.find((s) => s.l === 'array') ?? p[1];
        const array = this._table(slot, ctx, act);
        const position = this._str(p[0], ctx);
        editArray(array, (list) => {
          const index = position === '' ? list.length - 1 : Math.floor(toNumber(position)) - 1;
          if (index >= 0) list.splice(index, 1);
        });
        write(array, slot);
        return undefined;
      }
      case '59': {
        write(listLength(this._table(p[0], ctx, act)), out ?? p[1]);
        return undefined;
      }
      case '110': {
        const list = leadingEntries(this._table(p[0], ctx, act));
        const hole = list.indexOf(undefined);
        if (hole >= 0) throw new ScriptError(`Join: entry ${hole + 1} is empty.`, act);
        write(list.map(formatValue).join(formatValue(this._unescaped(p[1], ctx))), out ?? p[2]);
        return undefined;
      }

      // Cookies
      // Cookies are stored text in the game, so changing a table later doesn't change the cookie.
      case '34': this.cookies.set(this._str(p[0], ctx), copyTable(this._any(p[1], ctx))); return undefined;
      case '35': {
        const name = this._str(p[0], ctx);
        this.cookies.set(name, toNumber(this.cookies.get(name)) + this._num(p[1], ctx));
        return undefined;
      }
      case '36': write(copyTable(this.cookies.get(this._str(p[0], ctx))), out ?? p[1]); return undefined;
      case '62': this.cookies.delete(this._str(p[0], ctx)); return undefined;

      // Time
      case '68': case '116': write(Math.floor(Date.now() / 1000)); return undefined;
      case '83': write(Date.now() / 1000); return undefined;
      case '118': write(-new Date().getTimezoneOffset() / 60); return undefined;
      case '71': write(formatDate(new Date(), this._str(p[0], ctx))); return undefined;
      case '72': write(formatDate(new Date(this._strictNum(this._any(p[0], ctx), act) * 1000), this._str(p[1], ctx))); return undefined;

      // Player, input and messages
      case '51': write(this.options.user.name); return undefined;
      case '52': write(this.options.user.id); return undefined;
      case '53': write(this.options.user.displayName); return undefined;
      case '84':
        write(this.domRoot?.offsetWidth || this.domRoot?.clientWidth || 1920, p[0]);
        write(this.domRoot?.offsetHeight || this.domRoot?.clientHeight || 1080, p[1]);
        return undefined;
      case '85':
        write(Math.round(this._cursor.x), p[0]);
        write(Math.round(this._cursor.y), p[1]);
        return undefined;
      case '32': case '33': this._broadcast(['9', '4'], this._message(p[0], ctx), 'delivered to this page only', ctx, act); return undefined;
      case '130': this._broadcastCrossSite(this._message(p[0], ctx), this._str(p[1], ctx), ctx, act); return undefined;

      // Audio
      case '5': case '26': {
        const assetId = this._str(p.find((s) => s.l === 'id' || s.assetbrowser === 'audio') ?? p[0], ctx).trim();
        if (!assetId) return undefined;
        this.lastAudioPlayed = assetId;
        const handle = this.audio.play(assetId, id === '26');
        this.options.onAudio?.(assetId);
        const slot = p.find((s) => s.l === 'variable?' || s.l === 'variable');
        if (slot?.value) write(new SoundRef(handle), slot);
        if (id === '26') this._reportOnce('loop-audio', 'Roblox audio can\'t be loaded in a browser: looped audio plays a short tone once and then only counts as playing.', ctx, act);
        return undefined;
      }
      case '6': this.audio.masterVolume = this._num(p[0], ctx); return undefined;
      case '7': this.audio.stopAll(); return undefined;
      case '73': this.audio.set(this._sound(p[0], ctx), 'volume', this._num(p[1], ctx)); return undefined;
      case '77': this.audio.set(this._sound(p[0], ctx), 'speed', this._num(p[1], ctx)); return undefined;
      case '74': this.audio.stop(this._sound(p[0], ctx)); return undefined;
      case '75': this.audio.pause(this._sound(p[0], ctx)); return undefined;
      case '76': this.audio.resume(this._sound(p[0], ctx)); return undefined;
      case '94': {
        const property = this._str(p[0], ctx);
        if (!this.audio.set(this._sound(p[1], ctx), property, this._any(p[2], ctx))) {
          this._reportOnce(`audio-${property}`, `Audio property "${property}" isn't simulated in the Web Runner.`, ctx, act);
        }
        return undefined;
      }
      case '95': {
        const property = this._str(p[0], ctx);
        const value = this.audio.get(this._sound(p[1], ctx), property);
        if (value === undefined) this._reportOnce(`audio-${property}`, `Audio property "${property}" isn't simulated in the Web Runner.`, ctx, act);
        write(value ?? '', p[2]);
        return undefined;
      }

      default: return this._execObjectAction(act, id, p, write, ctx);
    }
  }

  /** @private Blocks that work with elements. */
  _execObjectAction(act, id, p, write, ctx) {
    const objectSlot = p.find((s) => s.t === 'object');
    /** Runs `fn` with the element in a slot, or reports that there is none. */
    const withObject = (fn, slot = objectSlot ?? p[0]) => {
      const node = this._object(slot, ctx, act);
      if (node) fn(node);
    };
    const propertySlot = p.find((s) => s.l === 'property') ?? p[0];

    switch (id) {
      case '8': case '9': withObject((node) => this._setProperty(node, 'Visible', id === '9' ? 'true' : 'false', ctx, act)); return undefined;
      case '10': withObject((node) => this._setProperty(node, 'Text', this._str(p[1], ctx), ctx, act)); return undefined;
      case '30': withObject((node) => write(this._getProperty(node, 'Text', ctx, act))); return undefined;
      case '31': case '88': {
        const target = objectSlot ?? p.find((s) => s !== propertySlot);
        const valueSlot = p.find((s) => s !== propertySlot && s !== target);
        withObject((node) => {
          const name = this._str(propertySlot, ctx);
          const value = this._any(valueSlot, ctx);
          if (id === '31') {
            this._setProperty(node, name, value, ctx, act);
            return;
          }
          const slot = (l, i) => this._str(p.find((s) => s.l === l) ?? p[i], ctx);
          this._tween(node, name, value, toNumber(slot('time', 3)), slot('style', 4), slot('direction', 5), ctx, act);
        }, target);
        return undefined;
      }
      case '39': withObject((node) => {
        const value = this._getProperty(node, this._str(propertySlot, ctx), ctx, act);
        if (value !== undefined) write(value);
      }); return undefined;
      case '106': withObject((node) => this._setProperty(node, 'Image ID', this._str(p[1], ctx), ctx, act)); return undefined;
      case '107': withObject((node) => this._setProperty(node, 'Image ID', `avatar:${this._str(p[1], ctx)}`, ctx, act)); return undefined;

      case '49': withObject((node) => write(this._refTo(this._duplicate(node, act)), p.find((s) => s.l === 'variable') ?? p[1])); return undefined;
      case '50': withObject((node) => this._delete(node)); return undefined;
      case '58':
        withObject((child) => withObject((parent) => {
          if (child === parent || this._isInside(parent, child)) throw new ScriptError('Parent: an object can\'t be moved into itself.', act);
          this._move(child, parent);
        }, p[1]), p[0]);
        return undefined;

      // Hierarchy
      case '97': withObject((node) => write(this._refTo(this._parents.get(node)))); return undefined;
      case '98': case '99': case '100': {
        const name = this._str(p[0], ctx);
        withObject((node) => {
          let found;
          if (id === '98') {
            found = this._parents.get(node);
            while (found && nameOf(found) !== name) found = this._parents.get(found);
          } else {
            found = (id === '99' ? allChildrenOf(node) : this._descendants(node)).find((n) => nameOf(n) === name);
          }
          write(this._refTo(found), p[2]);
        }, p[1]);
        return undefined;
      }
      case '101': withObject((node) => write(allChildrenOf(node).map((n) => this._refTo(n)), p[1])); return undefined;
      case '102': withObject((node) => write(this._descendants(node).map((n) => this._refTo(n)), p[1])); return undefined;
      case '127': write(this._objectsAt(this._num(p[0], ctx), this._num(p[1], ctx)), p[2]); return undefined;

      // Attributes
      case '138': withObject((node) => {
        const name = this._str(p[0], ctx);
        const value = this._str(p[2], ctx);
        node.attributes = (Array.isArray(node.attributes) ? node.attributes : []).filter((a) => String(a?.name?.value) !== name);
        node.attributes.push({ name: { value: name }, value: { value } });
        this._changed(node, name, ctx);
      }); return undefined;
      case '139': withObject((node) => {
        const name = this._str(p[0], ctx);
        const entry = (Array.isArray(node.attributes) ? node.attributes : []).find((a) => String(a?.name?.value) === name);
        write(entry ? toNumberIfNumeric(String(entry.value?.value ?? '')) : undefined, p[2]);
      }); return undefined;

      case '129': {
        const [info, asset] = [this._str(p[0], ctx), this._str(p[1], ctx)];
        this._reportOnce('asset-info', `Asset info needs Roblox: "${info}" of ${asset} is empty in the Web Runner.`, ctx, act);
        write('', p[2]);
        return undefined;
      }

      default:
        this._reportOnce(`action-${id}`, `${ACTION_NAMES[id] || `Action ${id}`} (id ${id}) isn't simulated in the Web Runner and was skipped.`, ctx, act);
        return undefined;
    }
  }

  /** @private Audio handle in a <variable> slot. */
  _sound(slot, ctx) {
    const held = this._get(this._name(slot), ctx);
    return held instanceof SoundRef ? held.handle : formatValue(held);
  }

  /** @private Messages arrive later, so a script that answers itself can't loop on the spot. */
  _broadcast(eventIds, message, note, ctx, act, extra = {}) {
    this._log('info', `Broadcast ${packed(message)} (${note})`, ctx, act);
    this._checkMessageSize(message, ctx, act);
    const { id, name } = this.options.user;
    const locals = { messageContent: message, messageSenderId: id, messageSenderName: name, ...extra };
    this._later(BROADCAST_DELAY, () => { for (const eventId of eventIds) this.triggerEvent(null, eventId, { locals }); });
  }

  /** @private */
  _broadcastCrossSite(message, page, ctx, act) {
    const own = siteOf(this.options.url);
    if (siteOf(page) === own) this._broadcast(['14'], message, 'cross-site to this page', ctx, act, { sourceDomain: own });
    else {
      this._checkMessageSize(message, ctx, act);
      this._log('info', `Broadcast ${packed(message)} cross-site to "${page}" (not sent in the Web Runner)`, ctx, act);
    }
  }

  /** @private Text, or a table of its own. */
  _message(slot, ctx) {
    const value = this._any(slot, ctx);
    return isTable(value) ? copyTable(value) : formatValue(value);
  }

  /** @private How the game packs a table isn't known exactly, so its size is an estimate. */
  _checkMessageSize(message, ctx, act) {
    const table = isTable(message);
    const size = byteLength(table ? describeValue(message) : message);
    if (size <= BROADCAST_LIMIT) return;
    this._log('warn', table
      ? `This table has about ${size} bytes when it is packed, with its brackets, quotes and commas. A broadcast can have ${BROADCAST_LIMIT}.`
      : `This message has ${size} bytes. A broadcast can have ${BROADCAST_LIMIT}.`, ctx, act);
  }

  /* ---------------- objects ---------------- */

  /** @private The colour in a slot, read by `read`; the event ends when it isn't one. */
  _color(read, slot, wanted, ctx, act) {
    const text = this._str(slot, ctx).trim();
    const color = read(text);
    if (!color) throw new ScriptError(`${ACTION_NAMES[String(act.id)]}: "${text}" is not a ${wanted}.`, act);
    return color;
  }

  /** @private An element as the value of a variable. */
  _refTo(node) {
    return node ? new ObjectRef(node) : undefined;
  }

  /**
   * Node behind an <object> value, or undefined: a globalid, a variable that holds an element
   * ({v}, not just v), "(parent)" for the element the script is in, or "Page" for the site.
   * @private
   */
  _findObject(value, ctx) {
    const id = String(value ?? '');
    const node = this.elementsByGlobalId.get(id) ?? this._deletedNodes.get(id);
    if (node) return node;
    if (id === '(parent)') return this._parents.get(ctx?.script);
    if (/^\(?page\)?$/i.test(id)) return this.page;
    const held = id.startsWith('{') ? this._get(id, ctx) : undefined;
    return held instanceof ObjectRef ? held.node ?? undefined : undefined;
  }

  /** @private Like _findObject, but ends the event when there is none. */
  _object(slot, ctx, act) {
    const node = this._findObject(slot?.value, ctx);
    if (node) return node;
    const id = String(slot?.value ?? '');
    const held = id.startsWith('{') ? this._get(id, ctx) : undefined;
    let problem = `no element with globalid "${id}"`;
    if (id === '') problem = 'no element chosen';
    else if (id.startsWith('{{')) problem = `write ${id.slice(1, -1)}, two pairs of braces find nothing`;
    else if (held instanceof SoundRef) problem = `${id} holds a sound, not an element`;
    else if (held !== undefined) problem = `${id} holds ${isTable(held) ? 'a table' : `the text "${formatValue(held)}"`}, not an element`;
    else if (id.startsWith('{')) problem = `${id} is empty`;
    else if (this._get(id, ctx) instanceof ObjectRef) problem = `write {${id}} for the element in the variable ${id}`;
    throw new ScriptError(`${ACTION_NAMES[String(act.id)] ?? 'Action'}: ${problem}.`, act);
  }

  /** @private Is `node` somewhere inside `ancestor`? */
  _isInside(node, ancestor) {
    for (let cur = this._parents.get(node); cur; cur = this._parents.get(cur)) if (cur === ancestor) return true;
    return false;
  }

  /** @private */
  _descendants(node, out = []) {
    for (const child of allChildrenOf(node)) {
      out.push(child);
      this._descendants(child, out);
    }
    return out;
  }

  /** @private DOM element of a node; the page itself for "Page". */
  _elementOf(node) {
    if (!node || !this.domRoot || node.class === 'script') return null;
    if (node === this.page) return this.domRoot;
    const gid = String(node.globalid);
    let el = this._dom.get(gid);
    if (!el && this.domRoot.querySelector) {
      try { el = this.domRoot.querySelector(`[data-globalid="${cssEscape(gid)}"]`); } catch { el = null; }
      if (el) this._dom.set(gid, el);
    }
    return el || null;
  }

  /** @private Remembers which element belongs to which globalid. */
  _collectElements(el) {
    const gid = el?.getAttribute?.('data-globalid');
    if (gid) this._dom.set(gid, el);
    for (const child of el?.querySelectorAll?.('[data-globalid]') || []) this._dom.set(child.getAttribute('data-globalid'), child);
  }

  /** @private Redraws whatever shows `key` of a node. */
  _redraw(node, key) {
    if (node === this.page) {
      if (key === 'background_color' && this.domRoot?.style) this.domRoot.style.backgroundColor = node.background_color;
      this.options.onPageChange?.(key, node[key]);
      return;
    }
    if (!isModifierClass(baseClass(node))) {
      const el = this._elementOf(node);
      if (el) refreshElement(el, key, node);
      return;
    }
    // A modifier is drawn by the element it is on (a gradient can sit on a stroke).
    let owner = this._parents.get(node);
    while (owner && isModifierClass(baseClass(owner))) owner = this._parents.get(owner);
    const el = this._elementOf(owner);
    if (el) refreshElement(el, 'modifiers', owner);
  }

  /** @private Fires "When <object> changed" (event 10). */
  _changed(node, property, ctx = null) {
    // The limit ends change → set → change loops that have no Wait.
    const changes = (ctx?.run.changes ?? 0) + 1;
    if (!this.isRunning || !this._handlers.has('10') || changes > MAX_CHANGE_DEPTH) return;
    this.triggerEvent(node.globalid, 10, { locals: { changedProperty: property }, changes });
  }

  /* ---------------- properties ---------------- */

  /** @private Finds a property; scripts fail on properties an element doesn't have, like in the game. */
  _property(node, name, ctx, act) {
    const { known, property } = findProperty(name, node);
    const isMissing = (property?.key === 'alias' && node === this.page) || (property?.key === 'href' && !/\?.*link/i.test(String(node.class)));
    if (property && !isMissing) {
      // Only a name from a variable gets here like this, the validator sees the others
      if (/^[a-z]|_/.test(name)) this._reportOnce(`name-${name}`, `CatWeb calls this property "${exactName(name)}", not "${name}".`, ctx, act, 'warn');
      return property;
    }
    if (known) throw new ScriptError(`${baseClass(node)} has no property "${name}".`, act);
    this._reportOnce(`prop-${name}`, `Property "${name}" isn't simulated in the Web Runner.`, ctx, act);
    return null;
  }

  /** @private Brings a script value into the form the JSON uses, and tells when little of it is left. */
  _coerce(property, name, value, ctx, act) {
    const { result, isLost } = toPropertyValue(property, value);
    if (isLost) this._warnOnce(`value-${name}`, `${name}: CatWeb can't read "${formatValue(value)}" and uses ${result}. ${VALUE_HINTS[property.type] ?? ''}`.trim(), ctx, act);
    return result;
  }

  /** @private Set property. */
  _setProperty(node, name, value, ctx, act) {
    const property = this._property(node, name, ctx, act);
    if (!property) return;
    if (property.key === 'href') this._checkLink(String(value ?? ''), ctx, act);
    this._write(node, property, name, this._coerce(property, name, value, ctx, act), ctx, act);
  }

  /** @private The game ends the event on addresses it doesn't take, also on some that exist. */
  _checkLink(link, ctx, act) {
    if (!LINK.test(link)) throw new ScriptError(`Set property: "${link}" is not a link CatWeb takes. Write it like site.rbx/page.`, act);
    if (link) this._reportOnce('link', 'CatWeb refuses some addresses in "Reference", even of sites that exist, and ends the event with "Invalid link reference". Test this one in the game.', ctx, act, 'warn');
  }

  /** @private */
  _write(node, property, name, value, ctx, act) {
    const { key } = property;
    if (key.startsWith('@')) {
      this._writeLive(node, key, value, name, ctx, act);
      return;
    }
    const changed = node[key] !== value;
    node[key] = value;
    if (key === 'image_id') node.image = value ? (/^\d+$/.test(value) ? `rbxassetid://${value}` : String(value)) : '';
    if (key === 'font_transparency' && 'text_transparency' in node) node.text_transparency = value;
    if (changed) this._redraw(node, key);
    this.options.onPropertyChange?.(node.globalid, name, value);
    if (changed) this._changed(node, name, ctx);
  }

  /** @private Properties that live in the drawn element instead of the JSON. */
  _writeLive(node, key, value, name, ctx, act) {
    const el = this._elementOf(node);
    if (key === '@canvasPosition') {
      const [x, y] = value.split(',').map(toNumber);
      if (el) { el.scrollLeft = x; el.scrollTop = y; }
    } else if (key === '@selectionStart') {
      const input = el?.querySelector?.('input, textarea');
      input?.setSelectionRange?.(Math.max(0, toNumber(value) - 1), input.selectionEnd);
    } else {
      this._reportOnce(`readonly-${key}`, `Property "${name}" can only be read.`, ctx, act, 'warn');
    }
  }

  /** @private Get property. */
  _getProperty(node, name, ctx, act) {
    const property = this._property(node, name, ctx, act);
    if (!property) return undefined;
    return toNumberIfNumeric(readProperty(property, this._read(node, property)));
  }

  /** @private Current value of a property. */
  _read(node, { key, fallback }) {
    if (key.startsWith('@')) return this._readLive(node, key);
    if (key === 'alias') return nameOf(node);
    const value = node[key] ?? (key === 'font_transparency' ? node.text_transparency : undefined);
    return value === undefined || (value === '' && key !== 'text') ? fallback : value;
  }

  /** @private */
  _readLive(node, key) {
    const el = this._elementOf(node);
    switch (key) {
      case '@absoluteRotation': {
        let sum = 0;
        for (let cur = node; cur; cur = this._parents.get(cur)) sum += toNumber(cur.rotation);
        return sum;
      }
      case '@absolutePosition': {
        const box = this._boxOf(el);
        return `${round3(box.x)}, ${round3(box.y)}`;
      }
      case '@absoluteSize': {
        const box = this._boxOf(el);
        return `${round3(box.width)}, ${round3(box.height)}`;
      }
      case '@textBounds': {
        const box = this._textBox(el?.querySelector?.('.cw-text'));
        return `${round2(box.width)}, ${round2(box.height)}`;
      }
      case '@contentText': return String(node.rich) === 'true' ? stripRichText(String(node.text ?? '')) : String(node.text ?? '');
      case '@canvasPosition': return `${Math.round(el?.scrollLeft ?? 0)}, ${Math.round(el?.scrollTop ?? 0)}`;
      case '@cursorPosition': case '@selectionStart': {
        const input = el?.querySelector?.('input, textarea');
        const position = key === '@cursorPosition' ? input?.selectionEnd : input?.selectionStart;
        return input && input === input.ownerDocument?.activeElement ? (position ?? 0) + 1 : -1;
      }
      case '@isLoaded': return 'true';
      default: return '';
    }
  }

  /** @private */
  _boxOf(el) {
    return el && this.domRoot ? measureElement(el, this.domRoot) : { x: 0, y: 0, width: 0, height: 0 };
  }

  /** @private Size of the text itself, which can be smaller than the element that holds it. */
  _textBox(textEl) {
    const box = this._boxOf(textEl);
    const outer = textEl?.getBoundingClientRect?.();
    if (!outer?.width || !outer.height) return box;
    const range = textEl.ownerDocument.createRange();
    range.selectNodeContents(textEl);
    const inner = range.getBoundingClientRect();
    const part = (side) => Math.floor(box[side] * Math.min(1, inner[side] / outer[side]) + 0.01); // whole pixels, like the game
    return { ...box, width: part('width'), height: part('height') };
  }

  /** @private The elements at a point, topmost first. */
  _objectsAt(x, y) {
    const found = [];
    const visit = (node) => {
      const children = childrenOf(node)
        .filter((c) => isVisualClass(baseClass(c)) || baseClass(c) === 'Folder')
        .map((c, i) => ({ c, z: baseClass(c) === 'Folder' ? 0 : toNumber(c.z_index ?? 1), i }))
        .sort((a, b) => a.z - b.z || a.i - b.i);
      for (const { c } of children) {
        if (baseClass(c) !== 'Folder') {
          if (String(c.visible) === 'false') continue; // hidden, with everything inside
          const box = this._boxOf(this._elementOf(c));
          if (x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height) found.push(this._refTo(c));
        }
        visit(c);
      }
    };
    visit(this.page);
    return found.reverse();
  }

  /** @private Tween property: moves the value there over time. */
  _tween(node, name, value, seconds, style, direction, ctx, act) {
    const property = this._property(node, name, ctx, act);
    if (!property) return;
    if (style && !isEasingStyle(style)) throw new ScriptError(`Tween: there is no easing style "${style}".`, act);
    if (direction && !isEasingDirection(direction)) throw new ScriptError(`Tween: there is no easing direction "${direction}". It is In, Out or InOut.`, act);
    const target = this._coerce(property, name, value, ctx, act);
    const mix = seconds <= 0 ? null : interpolate(property.type, this._read(node, property), target);

    if (!this._tweens.has(node)) this._tweens.set(node, new Map());
    const active = this._tweens.get(node);
    if (active.has(property.key)) this.clock.cancel(active.get(property.key));
    active.delete(property.key);

    if (!mix) {
      this._setProperty(node, name, value, ctx, act);
      return;
    }
    const start = now();
    const later = { ...ctx, run: newRun() };
    active.set(property.key, this.clock.onFrame((time) => {
      // The clock ends a Wait with the same tolerance, so after a Wait as long as the tween it is over.
      const done = start + seconds * 1000 <= time + 0.5;
      if (done) active.delete(property.key);
      this._write(node, property, name, done ? target : mix(ease((time - start) / 1000 / seconds, style, direction)), later, act);
      return !done;
    }));
  }

  /**
   * Sets a script property (Title Case name) of an element, in its JSON node and on screen.
   * @private
   */
  _applyPropertyToElement(targetGid, name, value) {
    const node = this._findObject(targetGid, null);
    if (node) this._setProperty(node, name, value, null, null);
    else this._log('warn', `Set ${name}: no element with globalid "${targetGid}"`);
  }

  /* ---------------- duplicate, delete, parent ---------------- */

  /**
   * Copies an element with everything inside. Every copy gets its own globalid, keeps the
   * events of its original, and brings its own instance of the scripts inside.
   * @private
   * @returns {object} the copy
   */
  _duplicate(source, act) {
    if (source === this.page) throw new ScriptError('Duplicate: the page can\'t be duplicated.', act);
    if (this._liveClones.size >= MAX_RUNTIME_OBJECTS) {
      throw new ScriptError(`Duplicate: a page can only have ${MAX_RUNTIME_OBJECTS.toLocaleString('en-US')} objects created by scripts.`, act);
    }

    const copy = JSON.parse(JSON.stringify(source));
    const newIds = new Map();
    const scripts = [];
    const originalScripts = new Set();
    const rename = (node, original) => {
      if (!node || typeof node !== 'object') return;
      const oldId = String(node.globalid ?? '');
      node.globalid = this._newGlobalId();
      if (node.class === 'script') {
        scripts.push(node);
        originalScripts.add(original);
        this._linkOriginals(node, original);
      } else {
        this._clones.set(node.globalid, { source: oldId, scripts: originalScripts, uses: 0, deleted: false });
        if (this._clones.has(oldId)) this._clones.get(oldId).uses++;
      }
      newIds.set(oldId, node.globalid);
      (Array.isArray(node.children) ? node.children : []).forEach((child, i) => rename(child, original.children[i]));
    };
    rename(copy, source);
    for (const script of scripts) retargetObjects(script.content, newIds);

    const parent = this._parents.get(source);
    if (Array.isArray(parent?.children)) parent.children.push(copy);
    this._register(copy, parent);
    this._liveClones.add(copy.globalid);
    this._show(copy);

    if (scripts.length > 0 && this.isRunning) {
      // After this frame, so the copy can be moved to its place first.
      this._nextFrame(() => {
        const started = (this._handlers.get('0') || []).filter((h) => scripts.includes(h.script) && !this._deadScripts.has(h.script));
        for (const { script, event } of started) this._runEvent(event, script);
      });
    }
    return copy;
  }

  /** The event or action as it was written. A duplicated script has its own ones. */
  originalOf(block) {
    return this._originals.get(block) ?? block;
  }

  /** @private */
  _linkOriginals(script, original) {
    const link = (copies, blocks, inside) => {
      if (Array.isArray(copies)) copies.forEach((copy, i) => {
        if (!copy || typeof copy !== 'object') return;
        this._originals.set(copy, this.originalOf(blocks[i]));
        inside?.(copy, blocks[i]);
      });
    };
    link(script.content, original.content, (event, old) => link(event.actions, old.actions));
  }

  /** @private */
  _newGlobalId() {
    let id;
    do id = `~${(this._dupCounter++).toString(36)}`; while (this.elementsByGlobalId.has(id));
    return id;
  }

  /** @private Draws a node that isn't on the page yet, in the element of its parent. */
  _show(node) {
    if (!this.domRoot || node.class === 'script') return;
    if (isModifierClass(baseClass(node))) {
      this._redraw(node);
      return;
    }
    const el = renderElement(node, this._elementOf(this._parents.get(node)), { document: this.domRoot.ownerDocument });
    if (!el) return;
    this._collectElements(el);
    this._bindElement(node);
    for (const child of this._descendants(node)) this._bindElement(child);
  }

  /** @private */
  _detach(node) {
    const parent = this._parents.get(node);
    if (Array.isArray(parent?.children)) {
      const index = parent.children.indexOf(node);
      if (index >= 0) parent.children.splice(index, 1);
    }
    return parent;
  }

  /** @private Redraws an element after a modifier on it was added or removed. */
  _refreshModifiers(owner) {
    const el = owner && this._elementOf(owner);
    if (el) refreshElement(el, 'modifiers', owner);
  }

  /** @private */
  _move(node, parent) {
    const isModifier = isModifierClass(baseClass(node));
    const oldParent = this._detach(node);
    if (!Array.isArray(parent.children)) parent.children = [];
    parent.children.push(node);
    this._parents.set(node, parent);
    if (node.class === 'script') this._bindTargets(node); // its "(parent)" is another element now

    if (isModifier) {
      this._refreshModifiers(oldParent);
      this._refreshModifiers(parent);
      return;
    }
    const el = this._elementOf(node);
    const parentEl = this._elementOf(parent);
    if (!el) this._show(node);
    else if (parentEl) moveElement(el, parentEl);
    else el.remove?.();
  }

  /** @private */
  _delete(node) {
    if (node === this.page) return;
    const el = this._elementOf(node);
    const parent = this._detach(node);
    const forget = (n) => {
      const gid = String(n.globalid);
      if (this.elementsByGlobalId.get(gid) === n) {
        this.elementsByGlobalId.delete(gid);
        if (!this._clones.has(gid)) this._deletedNodes.set(gid, n);
      }
      this._liveClones.delete(gid);
      if (n.class === 'script') {
        this._deadScripts.add(n);
        this.scripts = this.scripts.filter((s) => s !== n);
        for (const [id, list] of this._handlers) this._handlers.set(id, list.filter((h) => h.script !== n));
        // Blocks up to the next Wait still run and may use them.
        this._deadVariables.set(n, this.objectVariables.get(n.globalid) ?? new Map());
        if (!this.scripts.some((other) => other.globalid === n.globalid)) this.objectVariables.delete(n.globalid);
      } else {
        const shown = this._dom.get(gid);
        if ((getElementNode(shown) ?? n) === n) { // not another element with the same globalid
          this._unlisten(shown);
          this._dom.delete(gid);
        }
        this._forgetClone(gid);
        for (const tween of this._tweens.get(n)?.values() || []) this.clock.cancel(tween);
      }
      if (Array.isArray(n.children)) n.children.forEach((child) => child && forget(child));
      // Scripts may still hold them, but they have no parent and no children any more.
      this._parents.delete(n);
      if (n.children) n.children = [];
    };
    forget(node);
    if (isModifierClass(baseClass(node))) this._refreshModifiers(parent);
    else el?.remove?.();
  }

  /** @private Copies of a deleted copy still look up what they were made of. */
  _forgetClone(gid) {
    const clone = this._clones.get(gid);
    if (clone) clone.deleted = true;
    for (let id = gid, c = clone; c?.deleted && c.uses === 0; c = this._clones.get(id)) {
      this._clones.delete(id);
      id = c.source;
      if (this._clones.has(id)) this._clones.get(id).uses--;
    }
  }

  /* ---------------- console ---------------- */

  /** @private */
  _log(level, message, ctx = null, act = null) {
    const entry = {
      level,
      message: String(message),
      time: Date.now(),
      scriptGid: ctx?.script?.globalid,
      eventGid: ctx?.event?.globalid,
      eventName: ctx?.event ? (EVENT_NAMES[String(ctx.event.id)] || `Event ${ctx.event.id}`) : undefined,
      actionGid: act?.globalid
    };
    this.logs.push(entry);
    if (this.logs.length > 500) this.logs.shift();
    this.options.onLog?.(entry, act ?? ctx?.event ?? null);
  }

  /** @private */
  _reportOnce(key, message, ctx, act, level = 'info') {
    if (this._reported.has(key)) return;
    this._reported.add(key);
    this._log(level, message, ctx, act);
  }

  /** @private A warning about one block, once for each of them. */
  _warnOnce(kind, message, ctx, act) {
    const block = this.originalOf(act) ?? this;
    const said = this._warned.get(block) ?? new Set();
    if (said.has(kind)) return;
    this._warned.set(block, said.add(kind));
    this._log('warn', message, ctx, act);
  }

  /* ---------------- DOM wiring ---------------- */

  /** @private */
  _listen(el, type, handler, options) {
    if (!el?.addEventListener) return;
    el.addEventListener(type, handler, options);
    if (!this.domListeners.has(el)) this.domListeners.set(el, []);
    this.domListeners.get(el).push({ type, handler, options });
  }

  /** @private */
  _unlisten(el) {
    for (const { type, handler, options } of this.domListeners.get(el) || []) el.removeEventListener?.(type, handler, options);
    this.domListeners.delete(el);
  }

  /** @private Connects an element with the mouse and input events written for it. */
  _bindElement(node) {
    const el = this._elementOf(node);
    if (!el) return;
    if (!this._boundEvents.has(el)) this._boundEvents.set(el, new Set());
    const bound = this._boundEvents.get(el);
    for (const [id, type] of Object.entries(TARGETED_EVENTS)) {
      if (bound.has(id)) continue;
      const listens = (this._handlers.get(id) || []).some((h) => params(h.event)[0]?.value && this._targets(h, node.globalid));
      if (!listens) continue;
      bound.add(id);
      const isClone = this._clones.has(node.globalid);
      const fire = () => {
        if (this.isRunning) this.triggerEvent(node.globalid, id, isClone ? { locals: { clone: this._refTo(node) } } : null);
      };
      if (type === 'submit') {
        this._listen(el, 'keydown', (e) => {
          // Enter starts a new line in a multi-line box.
          if (e.key === 'Enter' && !e.isComposing && String(node.multiline) !== 'true') fire();
        });
        continue;
      }
      el.classList?.add('cw-listens');
      if (type === 'mousedown' || type === 'mouseup') {
        this._listenForPress(el, type, fire);
        continue;
      }
      this._listen(el, type, (e) => {
        if (type === 'contextmenu') e?.preventDefault?.();
        if (type.startsWith('mouse') || (this._wasPressed(el) && !hitsInnerButton(e, el))) fire();
      });
    }
  }

  /**
   * "When mouse down" and "When mouse up", which are about the left button. A finger or pen
   * counts too, but the browser only sends its mouse events once the finger is lifted.
   * @private
   */
  _listenForPress(el, type, fire) {
    this._listen(el, type, (e) => {
      if (!this._isTouchEcho() && (e?.button ?? 0) === 0 && !hitsInnerButton(e, el)) fire();
    });
    el.classList?.add('cw-press-target');
    const onTouch = (e) => {
      if (!isTouch(e)) return;
      this._touchedAt = now();
      if (!hitsInnerButton(e, el)) fire();
    };
    for (const name of type === 'mousedown' ? ['pointerdown'] : ['pointerup', 'pointercancel']) this._listen(el, name, onTouch);
  }

  /** @private Is this mouse event only the browser's echo of a touch? */
  _isTouchEcho() {
    return now() - this._touchedAt < TOUCH_ECHO_MS;
  }

  /**
   * After a touch the browser clicks whatever is at that place by then. That is another
   * element if the press opened a menu or closed one.
   * @private
   */
  _wasPressed(el) {
    return !this._touchPath || !this._isTouchEcho() || this._touchPath.includes(el);
  }

  /** @private Connects the elements that events are written for, of all scripts or of one. */
  _bindTargets(only = null) {
    for (const id of Object.keys(TARGETED_EVENTS)) {
      for (const { script, event } of this._handlers.get(id) || []) {
        if (only && script !== only) continue;
        const node = this._findObject(params(event)[0]?.value, { script });
        if (node && node !== this.page) this._bindElement(node);
      }
    }
  }

  /** @private */
  _bindDomListeners() {
    const root = this.domRoot;
    if (!root) return;
    if (root.querySelectorAll) this._collectElements(root);

    this._bindTargets();

    // Typing changes a text box
    this._listen(root, 'input', (e) => {
      const node = getElementNode(e.target?.closest?.('[data-globalid]'));
      if (node) this._changed(node, 'Text');
    });

    // Links and products lead out of the page
    this._listen(root, 'click', (e) => {
      const el = e.target?.closest?.('[data-subtype]');
      const node = getElementNode(el);
      if (!node || !this.isRunning || !this._wasPressed(el)) return;
      const kind = String(node.class).split('?')[1];
      if (kind === 'link') {
        if (!node.href) return;
        this._log('info', `Link to "${node.href}" (not followed in the Web Runner)`);
        this.options.onRedirect?.(String(node.href));
      } else {
        this._log('info', `Purchase prompt of "${node.alias || baseClass(node)}" (nothing is bought in the Web Runner)`);
      }
    });

    // Pointer and key state for "If … down" and "Get cursor position"
    const doc = root.ownerDocument;
    const win = doc?.defaultView;
    const press = (e) => this._mouseButtons.add(e.button ?? 0);
    const release = (e) => this._mouseButtons.delete(e.button ?? 0);
    const track = (e) => {
      const box = root.getBoundingClientRect?.();
      if (!box) return;
      const scale = (root.offsetWidth ? box.width / root.offsetWidth : 1) || 1;
      this._cursor = { x: (e.clientX - box.left) / scale, y: (e.clientY - box.top) / scale };
    };
    const touched = (e) => { if (isTouch(e)) this._touchedAt = now(); };
    // In the capture phase, so that the events of an element already see the new state.
    this._listen(root, 'pointerdown', (e) => {
      track(e);
      press(e);
      touched(e);
      this._touchPath = isTouch(e) ? e.composedPath?.() ?? null : null;
    }, true);
    this._listen(root, 'mousedown', (e) => {
      track(e);
      press(e);
      if (!this._wasPressed(e.target)) e.preventDefault(); // would focus a text box that just appeared
    }, true);
    for (const type of ['pointermove', 'mousemove']) this._listen(root, type, track, true);
    if (win) {
      for (const type of ['pointerup', 'pointercancel', 'mouseup']) this._listen(win, type, (e) => { release(e); touched(e); }, true);
      this._listen(win, 'blur', () => { this._mouseButtons.clear(); this._heldKeys.clear(); });
    }

    if (doc) {
      this._listen(doc, 'keydown', (e) => {
        if (!this.isRunning || isTypingTarget(e.target)) return;
        this._heldKeys.set(e.code || e.key, keyNames(e));
        if (e.repeat) return;
        this.triggerEvent(null, 2, { key: e.key, code: e.code });
        this.triggerEvent(null, 16, { locals: { key: robloxKeyName(e) } });
      });
      this._listen(doc, 'keyup', (e) => {
        // With Shift in between, the same key comes up under another name ("1" and "!").
        this._heldKeys.delete(e.code || e.key);
        if (e.key === 'Meta') this._heldKeys.clear(); // macOS doesn't report keys released during Cmd
      });
    }
  }

  /** @private */
  _isKeyDown(name) {
    for (const names of this._heldKeys.values()) if (names.has(name)) return true;
    return false;
  }

  /**
   * True when the page uses this key ("When <key> pressed", "When any key pressed" or
   * "If <key> down"), so the app can leave it to the site instead of using it as a shortcut.
   * @param {KeyboardEvent} e
   */
  listensForKey(e) {
    return Boolean(this._handlers.get('16')?.length) ||
      (this._handlers.get('2') || []).some((h) => keyMatches(params(h.event)[0]?.value, e)) ||
      [...this._polledKeys].some((key) => key && keyMatches(key, e));
  }

  /** @private */
  _unbindDomListeners() {
    for (const el of [...this.domListeners.keys()]) this._unlisten(el);
    this._boundEvents = new WeakMap();
  }
}

/* ============================================================
 * PURE HELPERS
 * ============================================================ */

/** Sets a nested entry ("a.b.1") and returns the table. */
function setPath(table, path, value) {
  const [key, ...rest] = path;
  if (rest.length === 0) return setEntry(table, key, value);
  const child = getEntry(table, key);
  return isTable(child) ? setEntry(table, key, setPath(child, rest, value)) : table;
}

/**
 * Shared state of an event and the functions it calls.
 *   waits    number of Waits so far
 *   depth    function calls inside each other since the last Wait
 *   guards   protected calls around the current block
 *   calls    functions being called, including those that started this run in the background
 *   nested   times a background function started itself on the way here
 *   changes  "When object changed" events that led here without a Wait
 *   burst    frames it took since the last Wait, together with its background functions
 *   chain    how often a background function and its copies started themselves
 */
function newRun({ calls = new Set(), nested = 0, changes = 0, burst = { slices: 0 }, chain = { runs: 0 } } = {}) {
  return { waits: 0, depth: 0, guards: 0, calls, nested, changes, burst, chain };
}

/** A finger or pen, which have no hover and send their mouse events late. */
const isTouch = (e) => Boolean(e?.pointerType) && e.pointerType !== 'mouse';

/** In the game the topmost button takes a click, the one around it gets nothing. */
function hitsInnerButton(e, el) {
  const button = e?.target?.closest?.('.cw-textbutton, .cw-imagebutton');
  return Boolean(button && button !== el && el.contains?.(button));
}

function isTypingTarget(t) {
  const tag = t?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(t?.isContentEditable);
}

const round2 = (n) => Number(n.toFixed(2));
const round3 = (n) => Number(n.toFixed(3));

/** What an element without a name is called in the game. */
const NO_NAME = 'WebRendererObject';
const nameOf = (node) => String(node.alias || NO_NAME);
/** Addresses that `Reference` takes: a site, not a subdomain, in small letters. */
const LINK = /^([a-z0-9-]+\.rbx([/?](\S*[^\s/])?)?)?$/;

/** Children scripts can see: everything but the scripts themselves. */
const allChildrenOf = (node) => (Array.isArray(node.children) ? node.children.filter((c) => c && c.globalid) : []);
const childrenOf = (node) => allChildrenOf(node).filter((c) => c.class !== 'script');

/** Luau string.sub with positions as text; an empty end means the end of the text. */
function substring(text, from, to) {
  const chars = [...text];
  const position = (raw, empty) => {
    if (raw === '') return empty;
    const n = Math.floor(toNumber(raw));
    return n < 0 ? chars.length + n + 1 : n;
  };
  return chars.slice(Math.max(1, position(from, 1)) - 1, Math.max(0, position(to, chars.length))).join('');
}

function byteLength(text) {
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length;
}

/** Value of ?name=… in a CatWeb address. */
function queryParameter(url, name) {
  const query = String(url).split('?').slice(1).join('?').split('#')[0];
  return new URLSearchParams(query).get(name) ?? undefined;
}

/** "catweb://shop.rbx/cart?x=1" → "shop.rbx" */
function siteOf(url) {
  return String(url).trim().replace(/^\w+:\/\//, '').split(/[/?#]/)[0].toLowerCase();
}

/** Points the object slots of a duplicated script at the copies made along with it. */
function retargetObjects(blocks, newIds) {
  const visit = (value) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') {
      if (value.t === 'object' && newIds.has(String(value.value))) value.value = newIds.get(String(value.value));
      Object.values(value).forEach(visit);
    }
  };
  visit(blocks);
}

/** What a value for each property type should look like. */
const VALUE_HINTS = {
  udim2: 'It takes a UDim2 like {0,0},{0,100}.',
  udim: 'It takes a UDim like 0,8.',
  vector2: 'It takes two numbers like 0.5,0.5.',
  number: 'It takes a number.',
  color: 'It takes a hex colour like #3b82f6.',
  boolean: 'It takes true or false.'
};

/** A message as the Console shows it. */
const packed = (message) => (isTable(message) ? describeValue(message) : `"${message}"`);
