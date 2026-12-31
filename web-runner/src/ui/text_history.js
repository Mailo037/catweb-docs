/**
 * The steps of a text, for undo. The browser has a history of its own, but forgets it when
 * the field leaves the page or its text is set by the app.
 */

const MAX_STEPS = 300;
/** Characters in all steps together, so that a large text can't fill the memory */
const MAX_SIZE = 2e7;
/** Typing goes on in the same step until there is a pause this long. */
const PAUSE_MS = 1000;

export class TextHistory {
  constructor(text = '') {
    /** The text after every step, the first one is where it began. The owner can keep more in them. */
    this.steps = [{ text }];
    this.at = 0;
    this._typing = null;
  }

  /** The step whose text is shown. */
  get step() {
    return this.steps[this.at];
  }

  /**
   * @param {string} text - What the text has become
   * @param {object} [change]
   * @param {string|null} [change.kind] - Changes of the same kind right behind each other are one step
   * @param {boolean} [change.starts] - Begins a new step, which others of its kind can join
   * @param {number} [change.before] - Where the caret was
   * @param {number} [change.after] - Where it is now
   * @param {number} [change.time]
   */
  add(text, { kind = null, starts = false, before = 0, after = 0, time = Date.now() } = {}) {
    const last = this._typing;
    const joins = kind && !starts && last?.kind === kind && last.caret === before && time - last.time < PAUSE_MS;
    this._typing = { kind, time, caret: after };
    // Some browsers report a new line twice
    if (text === this.step.text) return;
    this.steps.length = this.at + 1;
    if (joins) this.step.text = text;
    else this.at = this.steps.push({ text }) - 1;
    let size = this.steps.reduce((sum, step) => sum + step.text.length, 0);
    while (this.at > 0 && (this.steps.length > MAX_STEPS || size > MAX_SIZE)) {
      size -= this.steps.shift().text.length;
      this.at--;
    }
  }

  /** Goes one step back (-1) or forward (1). False when there is none. */
  go(direction) {
    if (!this.steps[this.at + direction]) return false;
    this.at += direction;
    this._typing = null;
    return true;
  }

  /** Forgets all steps but the one that is shown. */
  restart() {
    this.steps = [this.step];
    this.at = 0;
    this._typing = null;
  }

  /** Changes something in every step, such as the name of an element that has a new one. */
  rewrite(change) {
    for (const step of this.steps) step.text = change(step.text);
  }
}

/** Where two texts differ: from the same offset `from` up to `a` in the first and `b` in the second. */
export function difference(first, second) {
  const most = Math.min(first.length, second.length);
  let from = 0;
  while (from < most && first[from] === second[from]) from++;
  let end = 0;
  while (end < most - from && first[first.length - 1 - end] === second[second.length - 1 - end]) end++;
  return { from, a: first.length - end, b: second.length - end };
}
