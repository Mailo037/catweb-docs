/**
 * Every block CatWeb has, with the exact slots from game/JSONScript.md §7.
 *
 * The block editor builds its palette from these tables, the code editor translates to and
 * from them, and both make new blocks with `makeEvent` / `makeAction`.
 */

import { patched } from '../model/document.js';

/** In the order of the game. */
export const CATEGORIES = {
  events:     { name: 'Events', icon: 'event' },
  console:    { name: 'Console', icon: 'code' },
  logic:      { name: 'Logic', icon: 'bulb' },
  loops:      { name: 'Loops', icon: 'loop' },
  looks:      { name: 'Looks', icon: 'desktop' },
  hierarchy:  { name: 'Hierarchy', icon: 'tree' },
  navigation: { name: 'Navigation', icon: 'link' },
  variables:  { name: 'Variables', icon: 'calculator' },
  audio:      { name: 'Sound', icon: 'sound' },
  input:      { name: 'Input', icon: 'mouse' },
  network:    { name: 'Network', icon: 'network' },
  cookies:    { name: 'Cookies', icon: 'cookie' },
  time:       { name: 'Time', icon: 'clock' },
  color:      { name: 'Color', icon: 'palette' },
  strings:    { name: 'Text', icon: 'text' },
  tables:     { name: 'Tables', icon: 'list' },
  functions:  { name: 'Functions', icon: 'cube' }
};

const slot = (value, t, l, extra) => ({ value, t, ...(l ? { l } : {}), ...extra });
const ANY = (value = '') => slot(value, 'string', 'any');
const RAW = (value = '') => slot(value, 'any');
const TEXT = (value = '', l) => slot(value, 'string', l);
const NUM = (value = '', l) => slot(value, 'number', l);
const OBJ = (l) => slot('', 'object', l);
const VAR = (value = '') => slot(value, 'string', 'variable');
const OPT = () => slot('', 'string', 'variable?');
const TABLE = () => slot('', 'string', 'table');
const ARRAY = () => slot('', 'string', 'array');
const KEY = (value = 'E') => slot(value, 'key');
const TUPLE = () => slot([], 'tuple');
const FN = (value = '') => slot(value, 'string', 'function');

const event = (id, text, hint, more) => ({ id, category: 'events', text, hint, ...more });
const action = (category) => (id, text, hint, more) => ({ id, category, text, hint, ...more });

/** Blocks that start a stack. `legacy` ones only turn up in older sites and aren't offered. */
export const EVENTS = [
  event('0', ['When website loaded...'], 'Runs once, as soon as the page is ready.'),
  event('1', ['When', OBJ('button'), 'pressed...'], 'Runs when a button is clicked or tapped.'),
  event('13', ['When', OBJ('button'), 'right clicked...'], 'Runs when a button is clicked with the right mouse button.'),
  event('11', ['When mouse down on', OBJ('button'), '...'], 'Runs as soon as the mouse button goes down on a button.'),
  event('12', ['When mouse up on', OBJ('button'), '...'], 'Runs when the mouse button is let go on a button.'),
  event('3', ['When mouse enters', OBJ(), '...'], 'Runs when the cursor moves onto an element.'),
  event('5', ['When mouse leaves', OBJ(), '...'], 'Runs when the cursor moves off an element.'),
  event('2', ['When', KEY(), 'pressed...'], 'Runs when a key is pressed.'),
  event('16', ['When any key pressed...'], 'Runs for every key. The key is in {l!key}.'),
  event('8', ['When', OBJ('input'), 'submitted...'], 'Runs when Enter is pressed in a text box.'),
  event('10', ['When', OBJ(), 'changed...'], 'Runs when a property of an element changes. Its name is in {l!changedProperty}.'),
  event('9', ['When message received...'], 'Runs for a broadcast across the page or the site. The text is in {l!messageContent}.'),
  event('14', ['When cross-site message received...'], 'Runs for a cross-site broadcast from another site. The text is in {l!messageContent}, the site in {l!sourceDomain}.'),
  event('7', ['When', OBJ('avataritem'), 'bought...'], 'Runs when an avatar item was bought with this button.'),
  event('15', ['When donation completed...'], 'Runs when a donation went through, which can take up to 7 days, and only on the page with the button. It brings {l!identifier}, {l!robuxAmount} and {l!purchasedNow}.'),
  event('6', ['Define function', FN('1')], 'Blocks you can run from anywhere with Run function.', { category: 'functions' }),
  event('4', ['When global message received...'], 'The older form of When message received.', { legacy: true })
];

const logic = action('logic');
const loops = action('loops');
const variables = action('variables');
const looks = action('looks');
const functions = action('functions');
const tables = action('tables');
const strings = action('strings');
const input = action('input');
const audio = action('audio');
const navigation = action('navigation');
const hierarchy = action('hierarchy');
const cookies = action('cookies');
const network = action('network');
const time = action('time');
const color = action('color');
const log = action('console');

const OPENS = { opens: true };
const LOOP = { opens: true, loop: true };
const LEGACY = { legacy: true };

/** Everything that goes into a stack, in palette order. */
export const ACTIONS = [
  // Logic
  logic('3', ['Wait', NUM('1'), 'seconds'], 'Pauses this script. Other events keep running.'),
  logic('18', ['If', ANY(), 'is equal to', ANY()], 'Runs the blocks inside when both values are the same.', OPENS),
  logic('19', ['If', ANY(), 'is not equal to', ANY()], 'Runs the blocks inside when the values differ.', OPENS),
  logic('20', ['If', ANY(), 'is greater than', ANY()], 'Compares two numbers.', OPENS),
  logic('125', ['If', ANY(), 'is greater or equal to', ANY()], 'Compares two numbers.', OPENS),
  logic('21', ['If', ANY(), 'is lower than', ANY()], 'Compares two numbers.', OPENS),
  logic('126', ['If', ANY(), 'is lower or equal to', ANY()], 'Compares two numbers.', OPENS),
  logic('112', ['else'], 'Goes inside an If. The blocks below it run when the condition is false.'),
  logic('37', ['If', TEXT(), 'contains', TEXT()], 'Checks if a text contains another one.', OPENS),
  logic('38', ['If', TEXT(), "doesn't contain", TEXT()], 'Checks if a text does not contain another one.', OPENS),
  logic('92', ['If', VAR(), 'exists'], 'Checks if a variable has a value.', OPENS),
  logic('93', ['If', VAR(), "doesn't exist"], 'Checks if a variable has no value yet.', OPENS),
  logic('44', ['If', VAR(), 'AND', VAR()], 'Both variables are set and not 0 or empty. The text false counts as something.', OPENS),
  logic('45', ['If', VAR(), 'OR', VAR()], 'At least one variable is set and not 0 or empty. The text false counts as something.', OPENS),
  logic('46', ['If', VAR(), 'NOR', VAR()], 'Neither variable is true.', OPENS),
  logic('47', ['If', VAR(), 'XOR', VAR()], 'Exactly one variable is true.', OPENS),

  // Loops
  loops('22', ['Repeat', NUM('10'), 'times'], 'Runs the blocks inside a number of times.', LOOP),
  loops('23', ['Repeat forever'], 'Runs the blocks inside until Break. Put a Wait inside.', LOOP),
  loops('113', ['Iterate through', TABLE(), '({l!index},{l!value})'], 'Runs the blocks once per entry of a table, with {l!index} and {l!value}.', LOOP),
  loops('24', ['Break'], 'Leaves the innermost loop.'),
  loops('25', ['end'], 'Closes an If or a loop.', { hidden: true }),
  loops('61', ['Iterate through', TABLE(), '({index},{value})'], 'The older Iterate, with the global variables index and value.', { ...LOOP, legacy: true }),

  // Variables and math
  variables('11', ['Set', VAR(), 'to', ANY('0')], 'Creates a variable or gives it another value.'),
  variables('12', ['Increase', VAR(), 'by', NUM('1')], 'Adds a number to a variable.'),
  variables('13', ['Decrease', VAR(), 'by', NUM('1')], 'Subtracts a number from a variable.'),
  variables('14', ['Multiply', VAR(), 'by', NUM('2')], 'Multiplies a variable.'),
  variables('15', ['Divide', VAR(), 'by', NUM('2')], 'Divides a variable.'),
  variables('40', ['Raise', VAR(), 'to the power of', NUM('2')], 'Raises a variable to a power.'),
  variables('41', [VAR(), 'modulo', NUM('2')], 'Keeps the remainder of a division.'),
  variables('16', ['Round', VAR()], 'Rounds a variable to the nearest whole number.'),
  variables('17', ['Floor', VAR()], 'Rounds a variable down.'),
  variables('78', ['Ceil', VAR()], 'Rounds a variable up.'),
  variables('27', ['Set', slot('', 'string', 'var'), 'to random', NUM('1', 'n'), '-', NUM('10', 'n')], 'Sets a variable to a random whole number.'),
  variables('114', ['Run math function', FN('sqrt'), TUPLE(), '→', VAR()], 'Runs a function of the math library, such as sin, min or abs.'),
  variables('96', ['Delete', VAR()], 'Removes a variable.'),
  variables('86', ['Run math function', FN('sqrt'), VAR()], 'The older form, which changes the variable itself.', LEGACY),

  // Looks
  looks('10', ['Set', OBJ(), 'text to', TEXT()], 'Changes the text of an element.'),
  looks('31', ['Set', TEXT('Background Color', 'property'), 'of', OBJ(), 'to', RAW()], 'Changes any property of an element.'),
  looks('39', ['Get', TEXT('Text', 'property'), 'of', OBJ(), '→', VAR()], 'Reads any property of an element.'),
  looks('88', ['Tween', TEXT('Position', 'property'), 'of', OBJ(), 'to', RAW(), '-', NUM('0.3', 'time'), TEXT('Quad', 'style'), TEXT('Out', 'direction')], 'Animates a property over time.'),
  looks('9', ['Make', OBJ(), 'visible'], 'Shows an element.'),
  looks('8', ['Make', OBJ(), 'invisible'], 'Hides an element.'),
  looks('106', ['Set', OBJ(), 'image to', slot('', 'id', undefined, { assetbrowser: 'image' })], 'Changes the picture of an image.'),
  looks('107', ['Set', OBJ(), 'image to avatar of', NUM('', 'userid'), TEXT('', 'resolution?')], 'Shows the avatar of a Roblox user.'),
  looks('49', ['Duplicate', OBJ(), '→', VAR()], 'Copies an element. The variable holds the copy.'),
  looks('50', ['Delete', OBJ()], 'Removes an element from the page.'),
  looks('138', ['Set', TEXT('1', 'attribute'), 'of', OBJ(), 'to', slot('', 'any', 'any?')], 'Stores a value on an element.'),
  looks('139', ['Get', TEXT('1', 'attribute'), 'of', OBJ(), '→', VAR()], 'Reads a value stored on an element.'),
  looks('127', ['Get objects at position', TEXT('0', 'x'), TEXT('0', 'y'), '→', ARRAY()], 'Lists the elements at a point of the screen, topmost first.'),
  looks('129', ['Get', TEXT('Name', 'info'), 'of asset', TEXT('', 'id'), '→', VAR()], 'Reads information about a Roblox asset.'),
  looks('108', ['If dark theme enabled'], 'Checks if the visitor uses the dark theme.', OPENS),

  // Functions
  functions('132', ['Run function', FN(), TUPLE(), '→', OPT()], 'Runs a function and waits until it is done.'),
  functions('133', ['Run function in background', FN(), TUPLE()], 'Starts a function and goes on right away.'),
  functions('134', ['Run function protected', FN(), TUPLE(), '→', slot('', 'string', 'success_variable?'), OPT()], 'Runs a function. An error in it does not stop this script.'),
  functions('115', ['Return', ANY()], 'Ends a function and gives a value back.'),
  functions('87', ['Run function', FN(), TUPLE(), '→', OPT()], 'The older Run function. It only warns when the function is missing.', LEGACY),
  functions('63', ['Run function in background', FN(), TUPLE()], 'The older form. It only warns when the function is missing.', LEGACY),
  functions('128', ['Run function protected', FN(), TUPLE(), '→', slot('', 'string', 'success_variable?'), OPT()], 'The older form. It only warns when the function is missing.', LEGACY),

  // Tables
  tables('54', ['Create table', TABLE()], 'Creates an empty table.'),
  tables('55', ['Set entry', TEXT('', 'entry'), 'of', TABLE(), 'to', ANY()], 'Writes a value into a table.'),
  tables('66', ['Set entry', TEXT('', 'entry'), 'of', TABLE(), 'to', OBJ()], 'Stores an element in a table.'),
  tables('131', ['Set entry', TEXT('', 'entry'), 'of', TABLE(), 'to', FN()], 'Stores a function in a table.'),
  tables('56', ['Get entry', TEXT('', 'entry'), 'of', TABLE(), '→', VAR()], 'Reads a value from a table.'),
  tables('90', ['Delete entry', TEXT('', 'entry'), 'of', TABLE()], 'Removes an entry.'),
  tables('89', ['Insert', ANY(), 'at position', NUM('', 'number?'), 'of', ARRAY()], 'Adds a value to an array, at the end when no position is given.'),
  tables('91', ['Remove entry at position', NUM('', 'number?'), 'of', ARRAY()], 'Takes a value out of an array, the last one when no position is given.'),
  tables('59', ['Get length of', ARRAY(), '→', VAR()], 'Counts the entries of an array.'),
  tables('110', ['Join', ARRAY(), 'using', TEXT(',', 'string'), '→', VAR()], 'Puts all entries of an array into one text.'),

  // Text
  strings('109', ['Concatenate', TEXT(), 'with', TEXT(), '→', VAR()], 'Puts two texts together.'),
  strings('48', ['Get length of', TEXT(), '→', VAR()], 'Counts the characters of a text.'),
  strings('43', ['Replace', TEXT(), 'in', VAR(), 'by', TEXT()], 'Replaces a part of the text in a variable.'),
  strings('42', ['Sub', VAR(), NUM('1', 'start'), '-', NUM('5', 'end')], 'Keeps only a part of the text in a variable.'),
  strings('57', ['Split', TEXT(), TEXT(',', 'separator'), '→', TABLE()], 'Cuts a text into an array.'),
  strings('69', ['Lower', TEXT(), '→', VAR()], 'Turns a text into lower case.'),
  strings('70', ['Upper', TEXT(), '→', VAR()], 'Turns a text into upper case.'),

  // Input
  input('30', ['Get text from', OBJ('input'), '→', VAR()], 'Reads what was typed into a text box.'),
  input('82', ['If', KEY(), 'down'], 'Checks if a key is held down right now.', OPENS),
  input('79', ['If left mouse button down'], 'Checks if the left mouse button is held down.', OPENS),
  input('81', ['If right mouse button down'], 'Checks if the right mouse button is held down.', OPENS),
  input('80', ['If middle mouse button down'], 'Checks if the middle mouse button is held down.', OPENS),
  input('85', ['Get cursor position →', TEXT('', 'x'), TEXT('', 'y')], 'Reads where the cursor is, in pixels.'),
  input('84', ['Get viewport size →', TEXT('', 'x'), TEXT('', 'y')], 'Reads the size of the page, in pixels.'),

  // Sound
  audio('5', ['Play audio', slot('', 'string', 'id', { assetbrowser: 'audio' }), '→', OPT()], 'Plays a sound once. The variable controls it later.'),
  audio('26', ['Play looped audio', slot('', 'string', 'id', { assetbrowser: 'audio' }), '→', OPT()], 'Plays a sound again and again.'),
  audio('73', ['Set volume of', VAR(), 'to', NUM('0.5')], 'Volume of a playing sound, 0 to 10.'),
  audio('77', ['Set speed of', VAR(), 'to', NUM('1')], 'Speed of a playing sound, 0 to 20.'),
  audio('75', ['Pause audio', VAR()], 'Pauses a sound.'),
  audio('76', ['Resume audio', VAR()], 'Goes on with a paused sound.'),
  audio('74', ['Stop audio', VAR()], 'Stops a sound for good.'),
  audio('7', ['Stop all audio'], 'Stops every sound of the page.'),
  audio('94', ['Set', TEXT('Volume', 'property'), 'of', VAR(), 'to', RAW()], 'Changes any property of a sound.'),
  audio('95', ['Get', TEXT('Volume', 'property'), 'of', VAR(), '→', VAR()], 'Reads any property of a sound.'),
  audio('6', ['Set audio volume to', NUM('0.5')], 'The older volume of all sounds.', LEGACY),

  // Navigation
  navigation('4', ['Redirect to', slot('', 'string', undefined, { href: 'true' })], 'Opens another page, for example mysite.rbx/shop.'),
  navigation('117', ['Get URL →', VAR()], 'Reads the address of this page.'),
  navigation('67', ['Get query string parameter', TEXT(), '→', VAR()], 'Reads a value from the address, such as view in ?view=intro.'),

  // Hierarchy
  hierarchy('58', ['Parent', OBJ(), 'under', OBJ()], 'Moves an element into another one.'),
  hierarchy('97', ['Get parent of', OBJ(), '→', VAR()], 'Finds the element around an element.'),
  hierarchy('99', ['Find child named', TEXT(), 'in', OBJ(), '→', VAR()], 'Finds an element directly inside another one, by its name.'),
  hierarchy('100', ['Find descendant named', TEXT(), 'in', OBJ(), '→', VAR()], 'Finds an element anywhere inside another one, by its name.'),
  hierarchy('98', ['Find ancestor named', TEXT(), 'in', OBJ(), '→', VAR()], 'Finds an element around another one, by its name.'),
  hierarchy('101', ['Get children of', OBJ(), '→', TABLE()], 'Lists the elements directly inside.'),
  hierarchy('102', ['Get descendants of', OBJ(), '→', TABLE()], 'Lists all elements inside.'),
  hierarchy('104', ['If', OBJ(), 'is child of', OBJ()], 'Checks if an element is directly inside another one.', OPENS),
  hierarchy('105', ['If', OBJ(), 'is descendant of', OBJ()], 'Checks if an element is anywhere inside another one.', OPENS),
  hierarchy('103', ['If', OBJ(), 'is ancestor of', OBJ()], 'Checks if an element is around another one.', OPENS),

  // Cookies
  cookies('34', ['Set', TEXT('', 'cookie'), 'to', RAW()], 'Saves a value on this device, also for the next visit.'),
  cookies('35', ['Increase', TEXT('', 'cookie'), 'by', NUM('1')], 'Adds a number to a cookie.'),
  cookies('36', ['Get cookie', TEXT('', 'cookie'), '→', VAR()], 'Reads a cookie.'),
  cookies('62', ['Delete cookie', TEXT('', 'cookie')], 'Removes a cookie.'),

  // Network
  network('32', ['Broadcast', TEXT('', 'message'), 'across page'], 'Sends a message to all players on this page, over the servers of Roblox. For your own scripts, run a function instead.'),
  network('33', ['Broadcast', TEXT('', 'message'), 'across site'], 'Sends a message to all players on this site, over the servers of Roblox.'),
  network('130', ['Broadcast', TEXT('', 'message'), 'cross-site to', slot('', 'string', 'page', { href: 'true' })], 'Sends a message to all players on another site. It arrives there in When cross-site message received.'),
  network('51', ['Get local username →', VAR()], 'Name of the visitor.'),
  network('53', ['Get local display name →', VAR()], 'Display name of the visitor.'),
  network('52', ['Get local user ID →', VAR()], 'Roblox user ID of the visitor.'),

  // Time
  time('68', ['Get unix timestamp →', VAR()], 'Seconds since 1970, from the clock of the visitor.'),
  time('116', ['Get server unix timestamp →', VAR()], 'Seconds since 1970, from the server.'),
  time('83', ['Get tick →', VAR()], 'Seconds since 1970 with decimals, good for measuring.'),
  time('118', ['Get timezone →', VAR()], 'Hours between UTC and the visitor.'),
  time('71', ['Format current date/time', TEXT('LT', 'format'), '→', VAR()], 'The time right now as text. LT is the time, LL the date.'),
  time('72', ['Format from unix', NUM(), TEXT('LT', 'format'), '→', VAR()], 'Turns a unix timestamp into text.'),

  // Colour
  color('119', ['Convert', TEXT('ffffff', 'hex'), 'to RGB →', VAR()], 'Turns a hex color into red, green, blue.'),
  color('120', ['Convert', TEXT('ffffff', 'hex'), 'to HSV →', VAR()], 'Turns a hex color into hue, saturation, value.'),
  color('121', ['Convert', TEXT('255, 255, 255', 'RGB'), 'to hex →', VAR()], 'Turns red, green, blue into a hex color.'),
  color('122', ['Convert', TEXT('0, 0, 1', 'HSV'), 'to hex →', VAR()], 'Turns hue, saturation, value into a hex color.'),
  color('123', ['Lerp', TEXT('000000', 'hex'), 'to', TEXT('ffffff', 'hex'), 'by', NUM('0.5', 'alpha'), '→', VAR()], 'Mixes two colors.'),

  // Console
  log('0', ['Log', RAW()], 'Writes into the console.'),
  log('1', ['Warn', RAW()], 'Writes a warning into the console.'),
  log('2', ['Error', RAW()], 'Writes an error into the console and ends this event.'),
  log('124', [TEXT('', 'comment')], 'A note. It does nothing.', { comment: true })
];

export const EVENT_BY_ID = new Map(EVENTS.map((spec) => [spec.id, spec]));
export const ACTION_BY_ID = new Map(ACTIONS.map((spec) => [spec.id, spec]));

export const END_ID = '25';
export const ELSE_ID = '112';
export const COMMENT_ID = '124';
export const FUNCTION_ID = '6';

/** Deprecated IDs and the ones that took their place. */
export const MODERN_ID = { 87: '132', 63: '133', 128: '134' };

/**
 * Blocks with a grey icon in the editor of the game: it has a newer version of them, and still runs these.
 * For 31 (Set) and 88 (Tween) the ID of the newer one isn't known, so they stay in the palette.
 */
const GREY_ONLY = new Set(['31', '88']);
export const isOld = (block, isEvent = false) => {
  const id = String(block?.id);
  return isEvent ? Boolean(EVENT_BY_ID.get(id)?.legacy) : GREY_ONLY.has(id) || Boolean(ACTION_BY_ID.get(id)?.legacy);
};

export const opens = (block) => Boolean(ACTION_BY_ID.get(String(block?.id))?.opens);
export const isLoop = (block) => Boolean(ACTION_BY_ID.get(String(block?.id))?.loop);
export const isCondition = (block) => opens(block) && !isLoop(block);
export const isEnd = (block) => String(block?.id) === END_ID;
export const isElse = (block) => String(block?.id) === ELSE_ID;
/** How many blocks people see: "end" and "else" are a part of the one they belong to. */
export const countBlocks = (actions) => actions.filter((action) => !isEnd(action) && !isElse(action)).length;

/** Category of an event or action; blocks nobody knows are shown with the console ones. */
export function categoryOf(block, isEvent = false) {
  const spec = (isEvent ? EVENT_BY_ID : ACTION_BY_ID).get(String(block?.id));
  return spec?.category ?? (isEvent ? 'events' : 'console');
}

/** The slots of a block: the objects between the words. */
export function slotsOf(block) {
  return (Array.isArray(block?.text) ? block.text : []).filter((part) => part && typeof part === 'object');
}

/**
 * Does this slot take a result, as the ones behind "→" and "Get URL →" do? The words can have a note behind them or
 * be empty (block_words.js), so they are only asked when the block isn't a known one.
 * @param {number} at - Where the slot is in `block.text`
 */
export function takesResult(block, at, isEvent = false) {
  if (!Array.isArray(block?.text)) return false;
  if (typeof block.text[at - 1] === 'string' && /→( \(|$)/.test(block.text[at - 1])) return true;
  const spec = (isEvent ? EVENT_BY_ID : ACTION_BY_ID).get(String(block.id));
  const wanted = spec ? slotsOf(spec) : [];
  if (wanted.length !== slotsOf(block).length) return false;
  let place = spec?.text.indexOf(wanted[slotsOf({ text: block.text.slice(0, at) }).length]) ?? -1;
  // Run function protected has two results, one right behind the other
  while (place > 0 && typeof spec.text[place - 1] === 'object') place--;
  return place > 0 && spec.text[place - 1].endsWith('→');
}

/** Name of a block for menus and search: "Set … of … to …". */
export function labelOf(spec) {
  return spec.text
    .map((part) => (typeof part === 'string' ? part.replace(/\.\.\.$/, '') : slotHint(part)))
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slotHint(part) {
  return part.l === 'comment' ? 'Comment' : '…';
}

/** A new event with its default values. */
export function makeEvent(id, globalid, values = [], place = {}) {
  return {
    id: String(id),
    text: fill(EVENT_BY_ID.get(String(id)).text, values),
    globalid,
    x: String(Math.round(place.x ?? 4900)),
    y: String(Math.round(place.y ?? 4900)),
    width: String(Math.round(place.width ?? 350)),
    actions: []
  };
}

/** A new action. `values` replaces the default values of its slots, in order. */
export function makeAction(id, globalid, values = []) {
  return { id: String(id), text: fill(ACTION_BY_ID.get(String(id)).text, values), globalid };
}

function fill(text, values) {
  let i = 0;
  return text.map((part) => {
    if (typeof part === 'string') return part;
    const value = values[i++];
    if (part.t === 'tuple') return { ...part, value: (value ?? []).map((v) => (typeof v === 'object' ? v : ANY(String(v)))) };
    return { ...part, value: value === undefined ? part.value : String(value) };
  });
}

/**
 * A block with other slots. `change(slot, i)` gets every slot, counted without the words
 * between, and returns it or a new one. Nothing changed: the block itself comes back.
 */
export function mapSlots(block, change) {
  let i = -1;
  let same = true;
  const text = [];
  for (const part of Array.isArray(block?.text) ? block.text : []) {
    const next = part && typeof part === 'object' ? change(part, ++i) : part;
    if (next !== part) {
      same = false;
      const words = text.at(-1);
      if (typeof words === 'string') text[text.length - 1] = wordsFor(words, part, next);
    }
    text.push(next);
  }
  return same ? block : patched(block, { text });
}

/** Words can repeat the value behind them, "to (10)" (JSONScript.md §3.4). The game writes the name of an element there. */
function wordsFor(words, slot, next) {
  const copy = Array.isArray(slot.value) ? null : `(${slot.value})`;
  if (copy && words.endsWith(copy)) {
    const rest = words.slice(0, -copy.length);
    return next.value === '' ? rest.trimEnd() : `${rest}(${next.value})`;
  }
  return slot.t === 'object' ? words.replace(/\s*\(Object "[^"]*"\)$/, '') : words;
}

/* ============================================================
 * SLOTS
 * ============================================================ */

/**
 * What a slot is for, which decides how it is edited:
 * object, variable, table, function, math, property, key, text, number, color, image,
 * audio, url, entry, style, direction, tuple, comment, …
 */
export function slotKind(block, part) {
  const l = String(part?.l ?? '');
  if (part?.t === 'tuple') return 'tuple';
  if (part?.t === 'object') return 'object';
  if (part?.t === 'key') return 'key';
  if (part?.assetbrowser === 'audio') return 'audio';
  if (part?.assetbrowser === 'image') return 'image';
  if (part?.href) return 'url';
  if (l === 'variable' || l === 'variable?' || l === 'success_variable?' || l === 'var') return 'variable';
  if ((l === 'x' || l === 'y') && String(block?.id) !== '127') return 'variable';
  if (l === 'table' || l === 'array') return 'table';
  if (l === 'function') return ['114', '86'].includes(String(block?.id)) ? 'math' : 'function';
  if (l === 'property' || l === 'p') return ['94', '95'].includes(String(block?.id)) ? 'sound-property' : 'property';
  if (l === 'hex') return 'color';
  if (['style', 'direction', 'comment', 'cookie', 'entry', 'format', 'message', 'attribute', 'info'].includes(l)) return l;
  if (l === 'resolution?') return 'resolution';
  if (part?.t === 'number') return 'number';
  return 'text';
}

/** True for slots that may stay empty. */
export const isOptional = (part) => String(part?.l ?? '').endsWith('?');

/** Slots that take a name instead of a text with {variables}. */
export const NAME_KINDS = new Set(['variable', 'table']);

export const TWEEN_STYLES = ['Linear', 'Sine', 'Back', 'Quad', 'Quart', 'Quint', 'Bounce', 'Elastic', 'Exponential', 'Circular', 'Cubic'];
export const TWEEN_DIRECTIONS = ['In', 'Out', 'InOut'];
export const AVATAR_RESOLUTIONS = ['High', 'Medium', 'Low'];
export const SOUND_PROPERTIES = ['Volume', 'Playback Speed', 'Time Position', 'Time Length', 'Is Playing', 'Looping', 'Loudness', 'Pitch Shift Octave'];
export const ASSET_INFO = ['Name', 'Description', 'PriceInRobux', 'Creator', 'AssetTypeId', 'IsForSale', 'Created', 'Updated'];
export const MATH_FUNCTIONS = [
  'abs', 'acos', 'asin', 'atan', 'atan2', 'ceil', 'clamp', 'cos', 'cosh', 'deg', 'exp', 'floor', 'fmod', 'huge', 'log', 'log10',
  'max', 'min', 'noise', 'pi', 'pow', 'rad', 'random', 'round', 'sign', 'sin', 'sinh', 'sqrt', 'tan', 'tanh'
];
export const DATE_FORMATS = ['LT', 'LTS', 'L', 'LL', 'LLL', 'LLLL', 'YYYY-MM-DD', 'DD.MM.YYYY', 'HH:mm', 'HH:mm:ss', 'dddd', 'MMMM'];

/* ============================================================
 * TREES
 * ============================================================ */

/**
 * Nests the flat action list of an event:
 *   { action }                                        a plain block
 *   { action, body, end }                             a loop or If
 *   { action, body, otherwise, body2, end }           an If with else
 * A body that is never closed has `end: null`. An `else` or `end` without an opener stays a
 * plain block, so nothing gets lost.
 */
export function toTree(actions) {
  const root = [];
  const stack = [{ list: root, node: null }];
  for (const action of Array.isArray(actions) ? actions : []) {
    const top = stack.at(-1);
    if (opens(action)) {
      const node = { action, body: [], end: null };
      top.list.push(node);
      stack.push({ list: node.body, node });
    } else if (isEnd(action) && top.node) {
      top.node.end = action;
      stack.pop();
    } else if (isElse(action) && top.node && isCondition(top.node.action) && !top.node.otherwise) {
      top.node.otherwise = action;
      top.node.body2 = [];
      top.list = top.node.body2;
    } else {
      top.list.push({ action });
    }
  }
  return root;
}

/** The flat list again. */
export function fromTree(nodes, out = []) {
  for (const node of nodes) {
    out.push(node.action);
    if (!node.body) continue;
    fromTree(node.body, out);
    if (node.otherwise) {
      out.push(node.otherwise);
      fromTree(node.body2, out);
    }
    if (node.end) out.push(node.end);
  }
  return out;
}

/** Index of the block after a block with everything inside it. */
export function endOfBlock(actions, index) {
  if (!opens(actions[index])) return index + 1;
  let depth = 0;
  for (let i = index; i < actions.length; i++) {
    if (opens(actions[i])) depth++;
    else if (isEnd(actions[i]) && --depth === 0) return i + 1;
  }
  return actions.length;
}
