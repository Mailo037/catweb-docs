/**
 * Keeps the pages an AI app works on for a day, so that it can go on with an ID and a few edits
 * instead of sending everything again. Every version gets an ID of its own and never changes.
 * Nobody can guess an ID, and nothing lists them.
 */
export const DAY = 24 * 60 * 60;
const ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
const ID = /^p[a-z2-9]{20}$/;
/** What the cache of Vercel takes as one entry is 2 MB, and some signs need more than one byte. */
const LONGEST = 600_000;
const MOST_IN_MEMORY = 200;

const newId = () => `p${[...crypto.getRandomValues(new Uint8Array(20))].map((byte) => ID_CHARS[byte % ID_CHARS.length]).join('')}`;

/** For a server that runs on one computer. */
export class Memory {
  entries = new Map();

  async get(key) {
    return this.entries.get(key);
  }

  async set(key, value) {
    this.entries.set(key, value);
    if (this.entries.size > MOST_IN_MEMORY) this.entries.delete(this.entries.keys().next().value);
  }
}

export class Pages {
  /**
   * @param {{ get: (key: string) => Promise<any>, set: (key: string, value: any, options: { ttl: number }) => Promise<void> }} [store]
   * @param {string} [address] - The website that can open a page by its ID, if there is one
   */
  constructor(store = new Memory(), address = undefined) {
    this.store = store;
    this.address = address;
  }

  /** @returns {Promise<{ id: string|null, until?: number }>} The ID is null when the page can't be kept. Everything else works without it */
  async keep(text, files = {}) {
    const plain = (whole) => whole.replace(/\r\n/g, '\n');
    const until = Date.now() + DAY * 1000;
    const value = { until, text: plain(text), files: Object.fromEntries(Object.entries(files).map(([name, whole]) => [name, plain(whole)])) };
    if (JSON.stringify(value).length > LONGEST) return { id: null };
    const id = newId();
    try {
      await this.store.set(id, value, { ttl: DAY });
      return { id, until };
    } catch (error) {
      console.error(error);
      return { id: null };
    }
  }

  /** @returns {Promise<{ until: number, text: string, files: Record<string, string> }|null>} */
  async open(id) {
    if (!ID.test(id)) return null;
    return (await this.store.get(id)) ?? null;
  }

  /** What the user can open, for the answer of a tool. */
  links({ id, until }) {
    if (!id || !this.address) return {};
    return { preview_url: `${this.address}?id=${id}`, json_url: `${this.address}api/page?id=${id}`, code_url: `${this.address}api/page?id=${id}&as=code`, links_expire: `${new Date(until).toISOString().slice(0, 16).replace('T', ' ')} UTC` };
  }
}
