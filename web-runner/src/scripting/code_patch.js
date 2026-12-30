/**
 * Writes changed blocks into the text somebody wrote for them.
 *
 * Only the lines of the changed blocks are printed. All others are copied with their
 * formulas, comments and empty lines, and a comment behind a changed line stays there too.
 */

import { isCondition, toTree } from './blocks.js';
import { compileCode } from './code_compiler.js';
import { quote } from './code_names.js';
import { INDENT, Printer, actionKey, actionsOf, eventKey, valuesOf } from './code_printer.js';
import { noteBehind } from './code_source.js';

/**
 * @param {string} source - The text of one event, with the comments around it
 * @param {object} event - What it should say
 * @param {string[]} ids - The IDs of the actions that the text was written for
 * @param {{ index: object, functions?: Set<string> }} options
 * @returns {string|null} The text itself if nothing has to change, null if it is not the text of an event
 */
export function patchSource(source, event, ids, options) {
  let text = source;
  let entry = readEvent(text, options);
  if (!entry) return null;
  if (says(entry, event)) return source;
  const patcher = new Patcher(options);
  patcher.open(event);
  if (eventKey(entry.event) !== eventKey(event)) {
    // First of all, because parameters decide what the names in the lines below stand for
    text = text.slice(0, entry.from) + patcher.firstLine(event).slice(0, -1) + text.slice(entry.headTo);
    entry = readEvent(text, options);
  }
  if (entry) {
    const written = patcher.write(text, entry, ids);
    const result = readEvent(written, options);
    if (result && says(result, event)) return written;
  }
  const { from, to } = readEvent(source, options);
  return source.slice(0, from) + new Printer(options).event(event) + source.slice(to + noteBehind(source, to).length);
}

function readEvent(text, options) {
  const { events, errors } = compileCode(text, options);
  return !errors.length && events.length === 1 ? events[0] : null;
}

/** Does a compiled event do the same as another one? */
export function says(entry, event) {
  const a = entry.event.actions;
  const b = actionsOf(event);
  return eventKey(entry.event) === eventKey(event) && a.length === b.length && a.every((action, i) => actionKey(action) === actionKey(b[i]));
}

/** A printer that copies the lines of `text` as long as they still say what it has to print. */
class Patcher extends Printer {
  write(text, entry, ids) {
    this.text = text;
    this.entry = entry;
    this.old = entry.event.actions;
    this.new = actionsOf(this.wanted);
    /** Index of a new action -> index of the old one it was */
    this.partner = partners(this.old, this.new, ids);
    this.statementAt = new Map(entry.statements.map((statement) => [statement.first, statement]));
    /** Index of an action -> its node in the tree, and the index behind it */
    this.nodeAt = new Map();
    this.at = new Map();
    this.place(toTree(this.new), 0);
    this.used = new Set();

    const { node } = entry;
    const colon = text.indexOf(':', entry.headTo) + 1;
    this.out.push(text.slice(node.from, colon) + noteBehind(text, colon));
    this.lines(0, this.new.length, this.inner(node.body, '', ''));
    return text.slice(0, node.from) + this.out.join('\n') + text.slice(node.to + noteBehind(text, node.to).length);
  }

  open(event) {
    super.open(event);
    this.wanted = event;
  }

  /** @private Notes where the nodes are. Returns the index behind them. */
  place(nodes, index) {
    let i = index;
    for (const node of nodes) {
      const from = i++;
      if (node.body) {
        i = this.place(node.body, i);
        if (node.otherwise) i = this.place(node.body2, i + 1);
        if (node.end) i++;
      }
      this.at.set(node, from);
      this.nodeAt.set(from, { node, end: i });
    }
    return i;
  }

  /** The printer comes here with everything that is inside of a block it has written. */
  body(nodes, pad) {
    if (!nodes.length) super.body(nodes, pad);
    else this.lines(this.at.get(nodes[0]), this.nodeAt.get(this.at.get(nodes.at(-1))).end, pad);
  }

  /** @private Writes the actions from `from` up to `to`. Returns how many statements they are. */
  lines(from, to, pad) {
    if (from === to) this.line(pad, 'pass');
    let count = 0;
    for (let i = from; i < to; count++) i = this.next(i, to, pad);
    return count;
  }

  /** @private Writes what starts with action `i`. Returns the index behind it. */
  next(i, to, pad) {
    const { node, end } = this.nodeAt.get(i);
    const old = this.partner.get(i);
    const statement = this.statementAt.get(old);
    if (statement) {
      const size = statement.end - statement.first;
      if (i + size <= to && this.equal(statement.first, i, size) && this.fits(statement, pad)) {
        this.copy(statement, pad);
        return i + size;
      }
      const match = statement.node.body && (this.branches(statement, i) ?? this.regions(statement, i));
      if (match) {
        this.compound(statement, match, pad);
        return match.end;
      }
    }
    const owner = old === undefined ? null : this.entry.statements.find((other) => other.first <= old && old < other.end);
    const isFirst = owner && !this.used.has(owner);
    if (isFirst) this.gap(owner);
    const line = this.out.length;
    super.node(node, pad);
    const note = isFirst ? this.note(owner) : '';
    // "# text" would swallow the comment behind it
    if (note && this.out[line].startsWith(`${pad}#`)) this.out[line] = `${pad}comment(${quote(valuesOf(node.action)[0])})`;
    this.out[line] += note;
    return end;
  }

  /** @private */
  equal(first, i, size) {
    for (let n = 0; n < size; n++) if (!this.new[i + n] || actionKey(this.old[first + n]) !== actionKey(this.new[i + n])) return false;
    return true;
  }

  /* ---------------- lines of the text ---------------- */

  /** @private What is in front of a statement in its line. */
  before({ node }) {
    return this.text.slice(this.text.lastIndexOf('\n', node.from - 1) + 1, node.from);
  }

  /** @private The empty lines above a statement. */
  gap(statement) {
    this.used.add(statement);
    const before = this.before(statement);
    if (before.trim()) return;
    const above = this.text.slice(0, statement.node.from - before.length);
    const lines = /(?:^|\n)((?:[ \t]*\n)*)$/.exec(above)[1].split('\n').length - 1;
    for (let i = 0; i < lines; i++) this.out.push('');
  }

  /** @private The comment behind a statement, or behind the first line of a block. */
  note({ node }) {
    const end = node.headTo === undefined ? node.to : this.text.indexOf(':', node.headTo) + 1;
    return noteBehind(this.text, end);
  }

  /** @private A text over several lines can't be moved to the side without changing it. */
  fits(statement, pad) {
    return this.before(statement) === pad || !/"""|'''/.test(this.text.slice(statement.node.from, statement.node.to));
  }

  /** @private */
  copy(statement, pad) {
    this.gap(statement);
    const { from, to, elif } = statement.node;
    const [first, ...rest] = (this.text.slice(elif ? from + 2 : from, to) + noteBehind(this.text, to)).split('\n');
    const old = /^[ \t]*/.exec(this.before(statement))[0];
    this.line(pad, first);
    for (const line of rest) this.out.push(line.startsWith(old) ? pad + line.slice(old.length) : line);
  }

  /** @private How far in the lines inside of a block start. */
  inner(body, old, pad) {
    const [first] = body;
    const space = first ? this.before({ node: first }) : '';
    return first && !space.trim() && space.length > old.length && space.startsWith(old) ? pad + space.slice(old.length) : pad + INDENT;
  }

  /* ---------------- blocks with a body ---------------- */

  /** @private An If of the text that is still one. Its condition may be another one, and "else" may have come or gone. */
  branches({ node, first }, i) {
    const place = this.nodeAt.get(i);
    const { bodies } = this.entry;
    const plain = ['if', 'raw'].includes(node.type) && isCondition(this.old[first]) && bodies.get(node.body)?.[0] === first + 1;
    if (!plain || !place.node.body || !place.node.end || !isCondition(this.new[i]) || (node.otherwise && !bodies.has(node.otherwise))) return null;
    const middle = place.node.otherwise ? this.new.indexOf(place.node.otherwise, i) : place.end - 1;
    return {
      same: this.equal(first, i, 1), end: place.end, action: place.node.action,
      body: [i + 1, middle], otherwise: place.node.otherwise ? [middle + 1, place.end - 1] : null
    };
  }

  /** @private Any other block: everything but the lines inside of it has to be the same. */
  regions({ node, first, end }, i) {
    const { bodies } = this.entry;
    const lists = [node.body, node.otherwise].filter(Boolean);
    if (!lists.every((list) => bodies.has(list))) return null;
    const found = new Map();
    let old = first;
    let at = i;
    for (const list of lists.sort((a, b) => bodies.get(a)[0] - bodies.get(b)[0])) {
      const [from, to] = bodies.get(list);
      if (!this.equal(old, at, from - old)) return null;
      at += from - old;
      const start = at;
      while (this.nodeAt.has(at)) at = this.nodeAt.get(at).end;
      found.set(list, [start, at]);
      old = to;
    }
    if (!this.equal(old, at, end - old)) return null;
    return { same: true, end: at + end - old, body: found.get(node.body), otherwise: found.get(node.otherwise) ?? null };
  }

  /** @private */
  compound(statement, match, pad) {
    const { text } = this;
    const { node } = statement;
    this.gap(statement);
    const old = /^[ \t]*/.exec(this.before(statement))[0];
    const head = match.same ? text.slice(node.elif ? node.from + 2 : node.from, text.indexOf(':', node.headTo) + 1) : this.condition(match.action);
    this.line(pad, head + this.note(statement));
    this.lines(...match.body, this.inner(node.body, old, pad));
    if (!match.otherwise) return;

    const elif = node.otherwise?.[0]?.elif;
    if (elif || !node.otherwise) {
      const start = this.out.length;
      const alone = this.lines(...match.otherwise, pad) === 1;
      const line = this.out.findIndex((written, i) => i >= start && written);
      if (alone && this.out[line].startsWith(`${pad}if `)) {
        this.out[line] = `${pad}el${this.out[line].slice(pad.length)}`;
        return;
      }
      this.out.length = start;
      for (const other of this.entry.statements) if (other.first > statement.first && other.end <= statement.end) this.used.delete(other);
    }
    const colon = elif || !node.otherwise ? 0 : text.indexOf(':', node.elseFrom) + 1;
    this.line(pad, `else:${colon ? noteBehind(text, colon) : ''}`);
    this.lines(...match.otherwise, colon ? this.inner(node.otherwise, old, pad) : pad + INDENT);
  }

  /** @private The first line of an If. */
  condition(action) {
    const { out } = this;
    this.out = [];
    super.block({ action, body: [] }, '');
    const [head] = this.out;
    this.out = out;
    return head;
  }
}

/** Finds the old action of every new one: by its ID, by what it does, or as the only change between two others. */
function partners(before, after, ids) {
  const partner = new Map();
  const taken = new Set();
  const pair = (i, old) => {
    partner.set(i, old);
    taken.add(old);
  };
  if (ids.length === before.length) {
    const news = after.map((action) => String(action?.globalid ?? ''));
    news.forEach((id, i) => {
      const old = ids.indexOf(id);
      if (id && old >= 0 && old === ids.lastIndexOf(id) && i === news.lastIndexOf(id) && i === news.indexOf(id)) pair(i, old);
    });
  }
  const free = (count, isFree) => Array.from({ length: count }, (_, i) => i).filter(isFree);
  for (const [i, old] of align(free(after.length, (i) => !partner.has(i)), free(before.length, (i) => !taken.has(i)), (i) => actionKey(after[i]), (i) => actionKey(before[i]))) pair(i, old);
  for (const i of free(after.length, (n) => !partner.has(n))) {
    const old = i ? (partner.get(i - 1) ?? -2) + 1 : 0;
    if (before[old] && !taken.has(old) && String(before[old].id) === String(after[i]?.id)) pair(i, old);
  }
  return partner;
}

/** Longest common subsequence as pairs [a, b], in order. */
export function align(a, b, keyOf, keyOfB = keyOf) {
  const x = a.map(keyOf);
  const y = b.map(keyOfB);
  const pairs = [];
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) pairs.push([a[start], b[start++]]);
  let endX = x.length;
  let endY = y.length;
  const tail = [];
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) tail.push([a[--endX], b[--endY]]);
  const n = endX - start;
  const m = endY - start;
  if (n && m) {
    const width = m + 1;
    const length = new Uint16Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        length[i * width + j] = x[start + i] === y[start + j]
          ? length[(i + 1) * width + j + 1] + 1
          : Math.max(length[(i + 1) * width + j], length[i * width + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (x[start + i] === y[start + j]) pairs.push([a[start + i++], b[start + j++]]);
      else if (length[(i + 1) * width + j] >= length[i * width + j + 1]) i++;
      else j++;
    }
  }
  return [...pairs, ...tail.reverse()];
}
