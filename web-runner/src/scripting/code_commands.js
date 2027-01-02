/**
 * What the code editor calls the blocks that have no operator of their own.
 *
 * Each entry names a block, which of its slots are arguments (`args`) and which hold the
 * result (`outs`), counted without the words between them:
 *   random(1, 10)     27  ["Set", <var>, "to random", <n>, "-", <n>]   args [1, 2], outs [0]
 * `inPlace` blocks change the variable in that slot: `x = round(x)`.
 */

const command = (id, args, outs, params, more) => ({ id, args, outs, params, ...more });

/** name(…) */
export const COMMANDS = new Map(Object.entries({
  log: command('0', [0], [], ['value']),
  warn: command('1', [0], [], ['value']),
  error: command('2', [0], [], ['value']),
  wait: command('3', [0], [], ['seconds']),

  random: command('27', [1, 2], [0], ['from', 'to']),
  round: command('16', [], [], ['value'], { inPlace: 0 }),
  floor: command('17', [], [], ['value'], { inPlace: 0 }),
  ceil: command('78', [], [], ['value'], { inPlace: 0 }),

  concat: command('109', [0, 1], [2], ['a', 'b']),
  length: command('48', [0], [1], ['text']),
  replace: command('43', [0, 2], [], ['text', 'old', 'new'], { inPlace: 1 }),
  sub: command('42', [1, 2], [], ['text', 'start', 'end'], { inPlace: 0 }),
  split: command('57', [0, 1], [2], ['text', 'separator']),
  lower: command('69', [0], [1], ['text']),
  upper: command('70', [0], [1], ['text']),

  len: command('59', [0], [1], ['array']),
  join: command('110', [0, 1], [2], ['array', 'separator']),

  play_sound: command('5', [0], [1], ['id']),
  loop_sound: command('26', [0], [1], ['id']),
  stop_all_sounds: command('7', [], [], []),
  set_master_volume: command('6', [0], [], ['volume'], { legacy: true }),

  cursor_position: command('85', [], [0, 1], []),
  viewport_size: command('84', [], [0, 1], []),
  objects_at: command('127', [0, 1], [2], ['x', 'y']),

  redirect: command('4', [0], [], ['url']),
  get_url: command('117', [], [0], []),
  query_param: command('67', [0], [1], ['name']),

  broadcast: command('32', [0], [], ['message']),
  broadcast_site: command('33', [0], [], ['message']),
  broadcast_to: command('130', [1, 0], [], ['site', 'message']),
  username: command('51', [], [0], []),
  display_name: command('53', [], [0], []),
  user_id: command('52', [], [0], []),
  asset_info: command('129', [1, 0], [2], ['id', 'info']),

  unix_time: command('68', [], [0], []),
  server_time: command('116', [], [0], []),
  tick: command('83', [], [0], []),
  timezone: command('118', [], [0], []),
  format_date: command('71', [0], [1], ['format']),
  format_unix: command('72', [0, 1], [2], ['seconds', 'format']),

  hex_to_rgb: command('119', [0], [1], ['hex']),
  hex_to_hsv: command('120', [0], [1], ['hex']),
  rgb_to_hex: command('121', [0], [1], ['rgb']),
  hsv_to_hex: command('122', [0], [1], ['hsv']),
  mix_colors: command('123', [0, 1, 2], [3], ['from', 'to', 'amount']),

  apply_math: command('86', [0, 1], [], ['function', 'variable'], { legacy: true })
}));

/** Other spellings people try first. */
export const COMMAND_ALIASES = { print: 'log', sleep: 'wait', substring: 'sub', concatenate: 'concat', lerp_color: 'mix_colors' };

/** Commands whose result is a text, so "+" puts it together with what stands beside it. */
export const GIVES_TEXT = new Set(['upper', 'lower', 'sub', 'replace', 'join', 'concat', 'username', 'display_name']);
/** Commands and functions of elements that give a table. */
export const GIVES_TABLE = new Set(['split', 'objects_at', 'get_children', 'get_descendants']);

/** Calls the compiler knows itself. A function with such a name has to be run with call("…"). */
export const BUILT_IN = new Set([
  ...COMMANDS.keys(), ...Object.keys(COMMAND_ALIASES),
  'exists', 'key_down', 'mouse_down', 'dark_theme',
  'call', 'encoded', 'function', 'range', 'str', 'int', 'float', 'math_call', 'comment', 'object', 'var', 'block', 'json', 'event', 'legacy', 'key'
]);

/** element.name(…). `self` is the slot of the thing in front of the dot. */
export const METHODS = new Map(Object.entries({
  show: command('9', [], [], [], { self: 0 }),
  hide: command('8', [], [], [], { self: 0 }),
  set_text: command('10', [1], [], ['text'], { self: 0 }),
  get_text: command('30', [], [1], [], { self: 0 }),
  set_image: command('106', [1], [], ['id'], { self: 0 }),
  set_avatar: command('107', [1, 2], [], ['user_id', 'resolution'], { self: 0, optional: 1 }),
  tween: command('88', [0, 2, 3, 4, 5], [], ['property', 'value', 'time', 'style', 'direction'], { self: 1, tween: true, optional: 3 }),
  clone: command('49', [], [1], [], { self: 0 }),
  delete: command('50', [], [], [], { self: 0 }),
  move_to: command('58', [1], [], ['parent'], { self: 0 }),
  get_parent: command('97', [], [1], [], { self: 0 }),
  find_child: command('99', [0], [2], ['name'], { self: 1 }),
  find_descendant: command('100', [0], [2], ['name'], { self: 1 }),
  find_ancestor: command('98', [0], [2], ['name'], { self: 1 }),
  get_children: command('101', [], [1], [], { self: 0 }),
  get_descendants: command('102', [], [1], [], { self: 0 }),

  insert: command('89', [1, 0], [], ['position', 'value'], { self: 2, on: 'array' }),
  append: command('89', [0], [], ['value'], { self: 2, on: 'array', fixed: { 1: '' } }),
  pop: command('91', [0], [], ['position'], { self: 1, on: 'array', optional: 1 }),

  pause: command('75', [], [], [], { self: 0, on: 'sound' }),
  resume: command('76', [], [], [], { self: 0, on: 'sound' }),
  stop: command('74', [], [], [], { self: 0, on: 'sound' })
}));

/** Conditions that look like a call. */
export const CHECKS = new Map(Object.entries({
  exists: { id: '92', args: [0], params: ['variable'] },
  key_down: { id: '82', args: [0], params: ['key'] },
  mouse_down: { id: '79', args: [], params: ['button'], optional: 1 },
  dark_theme: { id: '108', args: [], params: [] }
}));

export const MOUSE_BUTTONS = { left: '79', middle: '80', right: '81' };

/** a.name(b) in a condition */
export const METHOD_CHECKS = new Map(Object.entries({
  is_child_of: { id: '104', params: ['element'] },
  is_descendant_of: { id: '105', params: ['element'] },
  is_ancestor_of: { id: '103', params: ['element'] }
}));

/** when … : */
export const TRIGGERS = new Map(Object.entries({
  loaded: '0',
  any_key: '16',
  message: '9',
  site_message: '14',
  donated: '15',
  global_message: '4'
}));

/** when element.… : */
export const ELEMENT_TRIGGERS = new Map(Object.entries({
  pressed: '1',
  right_clicked: '13',
  mouse_down: '11',
  mouse_up: '12',
  mouse_entered: '3',
  mouse_left: '5',
  submitted: '8',
  changed: '10',
  bought: '7'
}));

/** Operators that change a variable: x += 1 */
export const ASSIGN_IDS = { '+=': '12', '-=': '13', '*=': '14', '/=': '15', '**=': '40', '%=': '41' };
/** a == b */
export const COMPARE_IDS = { '==': '18', '!=': '19', '>': '20', '>=': '125', '<': '21', '<=': '126' };
/** Conditions with two variables: a and b */
export const GATE_IDS = { and: '44', or: '45', nor: '46', xor: '47' };
/** Conditions and their opposites; the gates are missing where there is none. */
export const OPPOSITE = {
  18: '19', 19: '18', 20: '126', 126: '20', 21: '125', 125: '21',
  37: '38', 38: '37', 92: '93', 93: '92', 45: '46', 46: '45'
};

export const byId = (table) => {
  const out = new Map();
  for (const [name, entry] of table) {
    const id = typeof entry === 'string' ? entry : entry.id;
    if (!out.has(id)) out.set(id, name);
  }
  return out;
};
