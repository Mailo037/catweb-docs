/**
 * Drives an installed Chrome, Chromium or Edge for the editor tests, without any package.
 * It talks to the browser over a pipe, so no port is opened.
 *
 * Set CHROME_PATH when the browser is somewhere unusual.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const windows = (app) => ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].map((root) => process.env[root] && path.join(process.env[root], app));
const PLACES = [
  process.env.CHROME_PATH,
  '/opt/pw-browsers/chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ...windows('Google\\Chrome\\Application\\chrome.exe'), ...windows('Microsoft\\Edge\\Application\\msedge.exe')
];

/** Virtual key codes; letters and digits are worked out. */
const CODES = { Enter: 13, Escape: 27, Backspace: 8, Tab: 9, Delete: 46, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, F2: 113 };
const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * @param {object} [options]
 * @param {boolean} [options.offline] - Only this computer can be reached
 * @param {string[]} [options.hosts] - Only these hosts and this computer can be reached, e.g. "*.rbxcdn.com"
 * @param {{ app: string, args: string[] }} [options.browser] - Another browser than an installed one, with the arguments it needs
 */
export async function openBrowser({ width = 1440, height = 900, offline = false, hosts = offline ? [] : null, browser } = {}) {
  const app = browser?.app ?? PLACES.find((place) => place && existsSync(place));
  if (!app) throw new Error('No Chrome, Chromium or Edge found. Install one of them or set CHROME_PATH.');
  const profile = mkdtempSync(path.join(tmpdir(), 'web-runner-'));
  const child = spawn(app, [
    ...(browser ? [...browser.args, '--headless'] : ['--headless=new']), '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps',
    // The tests are the same with and without a connection
    ...(hosts ? [`--host-resolver-rules=${['MAP * ~NOTFOUND', ...['127.0.0.1', 'localhost', ...hosts].map((host) => `EXCLUDE ${host}`)].join(' , ')}`] : []),
    '--mute-audio', '--force-color-profile=srgb', '--allow-file-access-from-files',
    // The sandbox of the browser doesn't start for root and in most containers
    ...(process.getuid?.() === 0 || process.env.CI ? ['--no-sandbox'] : []), 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [, , , toBrowser, fromBrowser] = child.stdio;

  let nextId = 1;
  let rest = '';
  const waiting = new Map();
  const listeners = new Set();
  const stopped = new Promise((_, fail) => child.once('exit', () => fail(new Error('The browser has stopped'))));
  stopped.catch(() => {});
  fromBrowser.setEncoding('utf8');
  fromBrowser.on('data', (part) => {
    const messages = (rest + part).split('\0');
    rest = messages.pop();
    for (const text of messages) {
      const message = JSON.parse(text);
      if (message.id) {
        const { done, fail } = waiting.get(message.id);
        waiting.delete(message.id);
        if (message.error) fail(new Error(message.error.message));
        else done(message.result);
      } else for (const listen of listeners) listen(message);
    }
  });
  const send = (method, params = {}, sessionId = undefined) => Promise.race([stopped, new Promise((done, fail) => {
    const id = nextId++;
    waiting.set(id, { done, fail });
    toBrowser.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  })]);

  /** All windows share what the browser remembers. */
  const openWindow = async () => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page((method, params) => send(method, params, sessionId), listeners, sessionId);
    page.close = () => send('Target.closeTarget', { targetId });
    await page.start(width, height);
    return page;
  };
  const page = await openWindow();
  return {
    page,
    openWindow,
    async close() {
      await send('Browser.close').catch(() => {});
      child.kill();
      await new Promise((done) => (child.exitCode === null && child.signalCode === null ? child.once('exit', done) : done()));
      // Parts of the browser may still be writing; what is left there is only the temporary profile
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch { /* the system clears its temporary folder */ }
    }
  };
}

class Page {
  constructor(send, listeners, sessionId) {
    this.send = send;
    /** What went wrong inside of the page; every test expects this to be empty. */
    this.errors = [];
    this.at = [0, 0];
    this.held = 0;
    this.pressed = false;
    /** How long `until` waits (ms) */
    this.patience = 5000;
    listeners.add((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Runtime.exceptionThrown') {
        const { exception, text } = message.params.exceptionDetails;
        this.errors.push(exception?.description ?? text);
      }
      if (message.method === 'Page.loadEventFired') this._loaded?.();
    });
  }

  async start(width, height) {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.resize(width, height);
  }

  async resize(width, height, { touch = false } = {}) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: 1 });
  }

  async open(url) {
    const loaded = new Promise((done) => { this._loaded = done; });
    await this.send('Page.navigate', { url });
    await loaded;
    await this.frames();
  }

  /** Runs a function in the page. Arguments and result travel as JSON. */
  async run(fn, ...args) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression: `(${fn})(${args.map((arg) => JSON.stringify(arg) ?? 'undefined').join(', ')})`, awaitPromise: true, returnByValue: true, userGesture: true
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  /** Two frames later everything that was asked for has been drawn. */
  frames() {
    return this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  }

  /** Waits until a function in the page gives something truthy. */
  async until(fn, ...args) {
    const end = Date.now() + this.patience;
    for (;;) {
      const value = await this.run(fn, ...args);
      if (value) return value;
      if (Date.now() > end) throw new Error(`This didn't happen within ${this.patience / 1000} seconds: ${args.length ? JSON.stringify(args) : fn}`);
      await sleep(25);
    }
  }

  /**
   * Middle of the first visible element, or of the one whose text starts like this; spaces don't count.
   * Waits for elements that are still moving.
   */
  where(selector, text = null, { x = 0.5, y = 0.5 } = {}) {
    return this.until(async (css, wanted, fx, fy) => {
      const el = [...document.querySelectorAll(css)].find((one) => one.getClientRects().length && getComputedStyle(one).visibility !== 'hidden' && (wanted === null || one.textContent.replace(/\s+/g, '').startsWith(wanted.replace(/\s+/g, ''))));
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const place = () => { const box = el.getBoundingClientRect(); return [box.x + box.width * fx, box.y + box.height * fy]; };
      const before = place();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const now = place();
      return el.isConnected && before[0] === now[0] && before[1] === now[1] ? now : null;
    }, selector, text, x, y);
  }

  /* ---------------- mouse ---------------- */

  async mouse(type, [x, y] = this.at, { button = 'left', count = 1 } = {}) {
    this.at = [x, y];
    await this.send('Input.dispatchMouseEvent', {
      type, x, y, modifiers: this.held, clickCount: type === 'mouseMoved' ? 0 : count,
      button: type === 'mouseMoved' && !this.pressed ? 'none' : button, buttons: this.pressed ? 1 : 0
    });
  }

  async press(point = this.at, options) {
    await this.mouse('mouseMoved', point);
    this.pressed = true;
    await this.mouse('mousePressed', point, options);
  }

  async release(options) {
    this.pressed = false;
    await this.mouse('mouseReleased', this.at, options);
    await this.frames();
  }

  /** Clicks a point or an element. */
  async click(target, text = null, options = undefined) {
    const point = Array.isArray(target) ? target : await this.where(target, text);
    await this.press(point, options);
    await this.release(options);
  }

  async doubleClick(target, text = null) {
    const point = Array.isArray(target) ? target : await this.where(target, text);
    await this.click(point);
    await this.click(point, null, { count: 2 });
  }

  async drag(from, to, { hold = [], before } = {}) {
    await this.press(from);
    await this.mouse('mouseMoved', [from[0] + 5, from[1] + 5]);
    for (const key of hold) await this.keyDown(key);
    for (let i = 1; i <= 6; i++) await this.mouse('mouseMoved', [from[0] + (to[0] - from[0]) * i / 6, from[1] + (to[1] - from[1]) * i / 6]);
    await this.frames();
    if (before) await before();
    await this.release();
    for (const key of hold) await this.keyUp(key);
  }

  /* ---------------- finger ---------------- */

  /** Points are [x, y], or [x, y, id] when there are more fingers. "touchEnd" lifts the ones it gets, or all. */
  touch(type, points = []) {
    return this.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
  }

  async tap(target, text = null) {
    const point = Array.isArray(target) ? target : await this.where(target, text);
    await this.touch('touchStart', [point]);
    await this.touch('touchEnd', []);
    await this.frames();
  }

  async swipe(from, to, { hold = 0 } = {}) {
    await this.touch('touchStart', [from]);
    if (hold) await sleep(hold);
    for (let i = 1; i <= 8; i++) {
      await this.touch('touchMove', [[from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8]]);
      await sleep(16);
    }
    await this.frames();
    await this.touch('touchEnd', []);
    await this.frames();
  }

  /* ---------------- keyboard ---------------- */

  _key(type, key, text, autoRepeat = false) {
    const code = CODES[key] ?? (/^[a-z\d]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0);
    const name = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key === ' ' ? 'Space' : key;
    return this.send('Input.dispatchKeyEvent', { type, key, code: name, windowsVirtualKeyCode: code, modifiers: this.held, autoRepeat, ...(text ? { text } : {}) });
  }

  async keyDown(key) {
    this.held |= MODIFIERS[key] ?? 0;
    await this._key('rawKeyDown', key);
  }

  /** What the system sends while a key is held. */
  async repeat(key) {
    await this._key('rawKeyDown', key, '', true);
  }

  async keyUp(key) {
    this.held &= ~(MODIFIERS[key] ?? 0);
    await this._key('keyUp', key);
  }

  /** "Control+z", "Enter", "ArrowDown" */
  async keys(...list) {
    for (const combination of list) {
      const parts = combination === '+' ? ['+'] : combination.split('+');
      const key = parts.pop();
      for (const part of parts) await this.keyDown(part);
      const plain = !(this.held & ~MODIFIERS.Shift);
      const text = key === 'Enter' ? '\r' : key.length === 1 && plain ? key : '';
      await this._key(text ? 'keyDown' : 'rawKeyDown', key, text);
      await this._key('keyUp', key);
      for (const part of parts) await this.keyUp(part);
    }
    await this.frames();
  }

  /** Types like a person: every sign is a key. */
  async type(text) {
    for (const sign of text) {
      if (sign === '\n') await this._key('keyDown', 'Enter', '\r').then(() => this._key('keyUp', 'Enter'));
      else {
        await this._key('keyDown', sign, sign);
        await this._key('keyUp', sign);
      }
    }
    await this.frames();
  }

  async picture() {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    return Buffer.from(data, 'base64');
  }
}
