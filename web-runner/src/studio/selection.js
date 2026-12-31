/**
 * Which elements are selected. Keys stay the same while a document is edited.
 */

export class Selection {
  constructor() {
    this.keys = [];
    this._listeners = new Set();
  }

  /** The element that was selected last. */
  get last() {
    return this.keys.at(-1) ?? null;
  }

  get size() {
    return this.keys.length;
  }

  has(key) {
    return this.keys.includes(key);
  }

  set(keys, origin) {
    const next = [...new Set(keys)];
    if (next.length === this.keys.length && next.every((key, i) => key === this.keys[i])) return;
    this.keys = next;
    for (const listener of [...this._listeners]) listener(origin);
  }

  toggle(key, origin) {
    this.set(this.has(key) ? this.keys.filter((other) => other !== key) : [...this.keys, key], origin);
  }

  clear(origin) {
    this.set([], origin);
  }

  /** Forgets elements that are gone. */
  prune(index) {
    if (this.keys.some((key) => !index.has(key))) this.set(this.keys.filter((key) => index.has(key)));
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }
}
