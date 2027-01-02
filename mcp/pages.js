/**
 * Keeps the pages an AI app works on for a day, so that it can go on with an ID and a few edits
 * instead of sending everything again. Every version gets an ID of its own and never changes.
 * Nobody can guess an ID, and nothing lists them.
 */
import { MAIN_FILES } from '../web-runner/src/language/page_files.js';

export const DAY = 24 * 60 * 60;
const ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
const ID = /^p[a-z2-9]{20}$/;
/** In bytes. The cache of Vercel takes 2 MB as one entry. */
const LONGEST = 1_900_000;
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

  /**
   * @param {string} [main] - What the main file is called
   * @returns {Promise<{ id: string|null, until?: number, files: object }>} The ID is null when the page can't be kept. Everything else works without it
   */
  async keep(text, files = {}, main = MAIN_FILES[0]) {
    const plain = (whole) => whole.replace(/\r\n/g, '\n');
    const until = Date.now() + DAY * 1000;
    const value = { until, main, text: plain(text), files: Object.fromEntries(Object.entries(files).map(([name, whole]) => [name, plain(whole)])) };
    if (new TextEncoder().encode(JSON.stringify(value)).length > LONGEST) return { id: null, files };
    const id = newId();
    try {
      await this.store.set(id, value, { ttl: DAY });
      return { id, until, files };
    } catch (error) {
      console.error(error);
      return { id: null, files };
    }
  }

  /** @returns {Promise<{ until: number, main?: string, text: string, files: Record<string, string> }|null>} */
  async open(id) {
    if (!ID.test(id)) return null;
    return (await this.store.get(id)) ?? null;
  }

  /** What the user can open, for the answer of a tool. */
  links({ id, until, files = {} }) {
    if (!id || !this.address) return {};
    return { preview_url: `${this.address}?id=${id}`, json_url: `${this.address}api/page?id=${id}`, code_url: `${this.address}api/page?id=${id}&as=code`, ...(Object.keys(files).length && { folder_url: `${this.address}api/page?id=${id}&as=tar` }), links_expire: `${new Date(until).toISOString().slice(0, 16).replace('T', ' ')} UTC` };
  }
}
