/**
 * CatWeb AI Protocol & Headless Snapshot Engine
 *
 * Provides a standardized protocol for AI models, agents, and external tools
 * to submit CatWeb JSON and receive either:
 *   1. Validation / diagnostic errors (if invalid), OR
 *   2. A high-resolution rendered image (PNG / SVG Data URL) of the canvas.
 *
 * Supported interfaces:
 *   - URL Query & Hash Protocol: ?json=... or #data=...
 *   - Window PostMessage Protocol: { type: 'catweb:render', json: ... }
 *   - Programmatic API: window.CatWebAPI.render(json) -> Promise<result>
 *   - Global Result Anchor: window.__CATWEB_RESULT__
 *
 * Zero external dependencies.
 */

import { imagesLoaded } from './roblox_images.js';
import { compilePage, isPageCode } from './language/page_compiler.js';
import { printPage } from './language/page_printer.js';
import { validateCatWeb } from './validator.js';

const CANVAS_WIDTH = 1920;
const CANVAS_HEIGHT = 1080;

/** Global IDs from the game may contain control characters, which an SVG file can't hold. */
const NOT_IN_XML = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

/** All render requests share one preview, so each waits for the one before it. */
let renderQueue = Promise.resolve();

/* global CATWEB_ENGINE_CSS */

/**
 * Rules of the engine stylesheet; an image can't load it by itself. The bundle carries a
 * copy (see tools/bundle_runner.js), because a page opened from file:// may not read the
 * rules of its own stylesheets.
 */
function engineCss() {
  if (typeof CATWEB_ENGINE_CSS === 'string') return CATWEB_ENGINE_CSS;
  if (typeof document === 'undefined') return '';
  for (const sheet of Array.from(document.styleSheets || [])) {
    if (!/catweb-engine\.css/.test(sheet.href || '')) continue;
    try {
      return Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n');
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Markup of the rendered page as it looks right now. Typed text and scroll positions aren't
 * part of the DOM's markup, so they are written into a copy of it.
 */
function serializePage(canvasElement) {
  if (typeof XMLSerializer === 'undefined' || typeof canvasElement.cloneNode !== 'function' || !canvasElement.querySelectorAll) {
    return canvasElement.innerHTML || '';
  }
  const copy = canvasElement.cloneNode(true);
  const originals = canvasElement.querySelectorAll('*');
  const copies = copy.querySelectorAll('*');
  originals.forEach((el, i) => {
    const twin = copies[i];
    if (el.tagName === 'INPUT') twin.setAttribute('value', el.value);
    else if (el.tagName === 'TEXTAREA') twin.textContent = el.value;
    if (el.scrollLeft || el.scrollTop) {
      for (const child of Array.from(twin.children)) child.style.translate = `${-el.scrollLeft}px ${-el.scrollTop}px`;
    }
  });
  copy.querySelectorAll('.cw-empty-note').forEach((el) => el.remove());
  const serializer = new XMLSerializer();
  return Array.from(copy.childNodes).map((child) => serializer.serializeToString(child)).join('');
}

/** Draws an SVG data URL on a canvas. Rejects when the browser can't. */
function rasterize(svgDataUrl, width, height) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('The browser could not draw the page as an image.'));
    img.src = svgDataUrl;
  });
}

/**
 * Captures the preview canvas DOM element into an image data URL.
 *
 * The page is wrapped in an SVG <foreignObject> together with the engine stylesheet. In a
 * browser that SVG is drawn on a canvas and returned as PNG; in Node.js, and when the
 * browser refuses, the SVG itself is returned.
 *
 * @param {HTMLElement} canvasElement - The CatWeb canvas DOM element (1920x1080)
 * @param {object} [options={}]
 * @param {number} [options.width=1920] - The page is scaled to this size
 * @param {number} [options.height=1080]
 * @param {{ width: number, height: number }} [options.page] - Size of the page itself, when it isn't 1920x1080
 * @param {string} [options.format='png'] - 'png' or 'svg'
 * @returns {Promise<{ mime: string, dataUrl: string, width: number, height: number }>}
 */
export async function captureCanvasImage(canvasElement, options = {}) {
  const page = options.page ?? { width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
  const width = options.width || page.width;
  const height = options.height || page.height;
  const format = options.format || 'png';

  if (!canvasElement) {
    throw new Error('No canvas element provided for image capture.');
  }

  await imagesLoaded();

  // A snippet has no background of its own; the stage around it carries the colour.
  const background = canvasElement.style?.backgroundColor || canvasElement.parentElement?.style?.backgroundColor || '#0f0f11';
  const pageStyle = [
    `width:${page.width}px`, `height:${page.height}px`, 'position:relative', 'overflow:hidden',
    `background-color:${background}`,
    ...['backgroundImage', 'display', 'containerType', 'flexDirection', 'justifyContent', 'alignItems', 'alignContent',
      'justifyItems', 'gap', 'flexWrap', 'isolation', 'gridTemplateColumns', 'gridTemplateRows', 'gridAutoRows', 'gridAutoColumns',
      'gridAutoFlow', 'padding']
      .filter((key) => canvasElement.style?.[key])
      .map((key) => `${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${canvasElement.style[key]}`)
  ].join(';');

  const svgData = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${page.width} ${page.height}" style="background:${escapeXml(background)}">`,
    `<style>*{box-sizing:border-box}\n${escapeXml(engineCss())}</style>`,
    `<rect width="100%" height="100%" fill="${escapeXml(background)}"/>`,
    `<foreignObject width="${page.width}" height="${page.height}">`,
    `<div xmlns="http://www.w3.org/1999/xhtml" style="${escapeXml(pageStyle)}">${serializePage(canvasElement)}</div>`,
    '</foreignObject></svg>'
  ].join('\n').replace(NOT_IN_XML, '');

  const svgBase64 = typeof btoa === 'function'
    ? btoa(unescape(encodeURIComponent(svgData)))
    : (typeof Buffer !== 'undefined' ? Buffer.from(svgData).toString('base64') : '');
  const svg = { mime: 'image/svg+xml', dataUrl: `data:image/svg+xml;base64,${svgBase64}`, width, height };

  if (format !== 'png' || typeof document === 'undefined' || typeof Image === 'undefined') return svg;
  try {
    return { mime: 'image/png', dataUrl: await rasterize(svg.dataUrl, width, height), width, height };
  } catch {
    return svg;
  }
}

function escapeXml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Lets a freshly rendered page settle: scaled text and similar are finished a frame later. */
function nextFrames() {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, 250); // hidden tabs get no frames
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

/**
 * Executes an AI render request:
 *   1. Parses JSON (if string).
 *   2. Validates against schema (tools/validate.js).
 *   3. If invalid: returns `{ success: false, errors: [...] }`.
 *   4. If valid: renders on canvas and captures image:
 *      returns `{ success: true, image: dataUrl, format: ..., elementCount: ... }`.
 *
 * @param {string|object|Array} jsonPayload
 * @param {object} appInstance - The CatWebRunnerApp instance
 * @param {object} [options={}] - Also see captureCanvasImage
 * @param {boolean} [options.fromUrl] - The document comes from the page address
 * @returns {Promise<object>} Result payload
 */
export function handleAiRenderRequest(jsonPayload, appInstance, options = {}) {
  const result = renderQueue.then(() => renderRequest(jsonPayload, appInstance, options));
  renderQueue = result.catch(() => {});
  return result;
}

/** Nothing is drawn. */
function refused(message, code = 'DOCUMENT_IN_USE') {
  return { success: false, format: 'unknown', elementCount: 0, errors: [{ code, message, path: '$', severity: 'error' }], warnings: [] };
}

/** Mistakes in page code, in the form of every other answer. They have a line and a column. */
function codeProblems(errors, warnings) {
  const all = (list, severity) => list.map(({ code = 'PAGE_CODE', message, line, column }) => ({ code, message, path: `line ${line}:${column}`, line, column, severity }));
  return { success: false, format: 'code', elementCount: 0, errors: all(errors, 'error'), warnings: all(warnings, 'warning') };
}

/** What other programs may choose. Where a document comes from isn't theirs to say. */
function pictureOptions(options) {
  const { format, width, height } = options ?? {};
  return { format, width, height };
}

async function renderRequest(jsonPayload, appInstance, options) {
  let parsedJson = jsonPayload;

  // 1. Page code, or JSON as text
  if (isPageCode(jsonPayload)) {
    const { doc, errors, warnings } = compilePage(jsonPayload);
    if (!doc) {
      const result = codeProblems(errors, warnings);
      if (typeof window !== 'undefined') window.__CATWEB_RESULT__ = result;
      return result;
    }
    parsedJson = doc;
  } else if (typeof jsonPayload === 'string') {
    try {
      parsedJson = JSON.parse(jsonPayload);
    } catch (parseErr) {
      const result = {
        success: false,
        format: null,
        elementCount: 0,
        errors: [
          {
            code: 'JSON_SYNTAX_ERROR',
            message: `Malformed JSON: ${parseErr.message}`,
            path: '$',
            severity: 'error'
          }
        ],
        warnings: []
      };
      if (typeof window !== 'undefined') window.__CATWEB_RESULT__ = result;
      return result;
    }
  }

  // 2. Schema Validation
  const validation = validateCatWeb(parsedJson);

  if (!validation.valid) {
    const result = {
      success: false,
      format: validation.format || 'unknown',
      elementCount: validation.stats?.elementsCount || 0,
      errors: validation.errors,
      warnings: validation.warnings || []
    };
    if (typeof window !== 'undefined') window.__CATWEB_RESULT__ = result;
    return result;
  }

  // 3. Render in Web Runner Application, on the standard screen whatever somebody looks at here
  const stage = appInstance?.stage;
  const screen = stage?.screen;
  const another = Boolean(screen && screen.id !== 'desktop');
  try {
    if (another) stage.setScreen(null);
    if (appInstance && typeof appInstance.loadDocument === 'function') {
      // What a program has drawn doesn't take the place of what the person here has saved
      const opened = appInstance.loadDocument(parsedJson, { fromUrl: options.fromUrl, remembered: Boolean(options.fromUrl), sure: options.fromUrl });
      if (opened === false) return refused('The site that is open here can’t be kept, because the browser has no room for it.');
      await nextFrames();
    }

    const canvasEl = appInstance?.previewCanvas || (typeof document !== 'undefined' ? document.getElementById('previewCanvas') : null);
    const imgResult = await captureCanvasImage(canvasEl, options);

    const result = {
      success: true,
      format: validation.format || appInstance?.currentFormat || 'snippet',
      elementCount: validation.stats?.elementsCount || 0,
      image: imgResult.dataUrl,
      mime: imgResult.mime,
      width: imgResult.width,
      height: imgResult.height,
      errors: [],
      warnings: validation.warnings || []
    };

    if (typeof window !== 'undefined') window.__CATWEB_RESULT__ = result;
    return result;
  } catch (renderErr) {
    const result = {
      success: false,
      format: validation.format || 'unknown',
      elementCount: validation.stats?.elementsCount || 0,
      errors: [
        {
          code: 'RENDER_EXCEPTION',
          message: `Internal rendering error: ${renderErr.message}`,
          path: '$',
          severity: 'error'
        }
      ],
      warnings: []
    };
    if (typeof window !== 'undefined') window.__CATWEB_RESULT__ = result;
    return result;
  } finally {
    if (another) stage.setScreen(screen);
  }
}

/**
 * Initializes AI Protocol listeners (URL params, Hash, postMessage) on the application shell.
 *
 * @param {object} appInstance - Active CatWebRunnerApp instance
 */
export function initAiProtocol(appInstance) {
  if (typeof window === 'undefined') return;

  // 1. Expose public programmatic API
  window.CatWebAPI = {
    render: (json, opts) => handleAiRenderRequest(json, appInstance, pictureOptions(opts)),
    captureImage: (opts) => captureCanvasImage(appInstance.previewCanvas, { page: appInstance.stage?.screen, ...opts }),
    validate: (json) => validateCatWeb(json),
    compile: (code, opts) => compilePage(code, opts),
    toCode: (json) => printPage(typeof json === 'string' ? JSON.parse(json) : json)
  };

  // 2. Window PostMessage Listener (for Iframes & Parent Agent Automation)
  window.addEventListener('message', async (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'catweb:render') {
      const requestId = data.requestId || null;
      // The page around a frame may change what is in it, other windows only while nobody works here
      const isOther = window.parent === window && event.origin !== window.location.origin;
      const result = isOther && appInstance?.documents?.edited
        ? refused('Somebody is editing a site in this window.')
        : await handleAiRenderRequest(data.json, appInstance, pictureOptions(data.options));

      const response = {
        type: 'catweb:render_result',
        requestId,
        ...result
      };

      // Reply back to source window
      if (event.source && typeof event.source.postMessage === 'function') {
        const targetOrigin = event.origin && event.origin !== 'null' ? event.origin : '*';
        event.source.postMessage(response, targetOrigin);
      }
    }
  });

  // 3. Check URL Query Parameters & Hash on startup, and whenever the hash changes
  setTimeout(() => {
    checkUrlPayload(appInstance);
  }, 100);

  window.addEventListener('hashchange', () => {
    checkUrlPayload(appInstance);
  });
}

/**
 * True when the current page URL carries a document (?json=, ?code=, ?url=, #json=, #code=, #data=).
 * The app uses this to skip loading its default sample, so a shared link does not
 * briefly flash the counter demo before the real payload renders.
 *
 * @returns {boolean}
 */
export function hasUrlPayload() {
  if (typeof window === 'undefined' || !window.location) return false;
  try {
    const urlParams = new URLSearchParams(window.location.search);
    if (['json', 'code', 'url', 'id'].some((key) => urlParams.has(key))) return true;
    const hash = window.location.hash.slice(1);
    return /^(json|code|data)=/.test(hash);
  } catch {
    return false;
  }
}

/** Removes a document from the page address, so that a reload doesn't load it again. */
export function removeUrlPayload() {
  if (typeof window === 'undefined' || !window.location || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    for (const key of ['json', 'code', 'url', 'id', 'render', 'export']) url.searchParams.delete(key);
    if (/^#(json|code|data)=/.test(url.hash)) url.hash = '';
    window.history.replaceState(null, '', url.href);
  } catch {
    // Some browsers don't allow it for local files. The link just stays.
  }
}

/**
 * Encodes a document for the `#data=` hash protocol (UTF-8 safe Base64).
 *
 * @param {object|Array|string} json
 * @returns {string}
 */
export function encodeShareData(json) {
  const text = typeof json === 'string' ? JSON.stringify(JSON.parse(json)) : JSON.stringify(json);
  return btoa(unescape(encodeURIComponent(text)));
}

/**
 * Decodes a `#data=` payload. Accepts standard and URL-safe Base64, with or
 * without padding, and tolerates percent-encoding added by chat apps.
 *
 * @param {string} b64
 * @returns {string}
 */
export function decodeShareData(b64) {
  let clean = decodeURIComponent(b64).replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
  while (clean.length % 4) clean += '=';
  return decodeURIComponent(escape(atob(clean)));
}

/**
 * The document in the page address, as text. Null when there is none.
 * @throws With a sentence for people, when it can't be read
 */
async function readUrlPayload() {
  const params = new URLSearchParams(window.location.search);
  for (const key of ['json', 'code']) if (params.get(key)) return params.get(key);
  const id = params.get('id');
  if (id) {
    // A page that an AI app made with the MCP server. The website keeps it for a day
    const response = await fetch(`api/page?id=${encodeURIComponent(id)}`).catch((err) => { throw new Error(`Could not load this page: ${err.message}`); });
    if (response.status === 404) throw new Error('This link has expired. Ask your AI app for a new one');
    if (!response.ok) throw new Error(`Could not load this page (HTTP ${response.status})`);
    return response.text();
  }
  const url = params.get('url');
  if (url) {
    const response = await fetch(url).catch((err) => { throw new Error(`Could not load ${url}: ${err.message}`); });
    if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
    return response.text();
  }
  const [, type, data] = /^#(json|code|data)=(.+)$/s.exec(window.location.hash) ?? [];
  if (!data) return null;
  try {
    return type === 'data' ? decodeShareData(data) : decodeURIComponent(data);
  } catch {
    throw new Error('A part of this link is missing or damaged, so its site can’t be opened');
  }
}

/** Opens the document of the page address, or the one from the last visit when there is none. */
async function checkUrlPayload(app) {
  if (typeof window === 'undefined' || !window.location) return;
  let payload = null;
  try {
    payload = await readUrlPayload();
    if (payload !== null && !/^\s*[[{]/.test(payload) && !isPageCode(payload)) throw new Error('This link holds no CatWeb site');
  } catch (err) {
    window.__CATWEB_RESULT__ = refused(err.message, 'NO_DOCUMENT');
    app?.showToast?.(err.message, 'error');
    payload = null;
  }
  if (payload === null) {
    app?.loadFallbackDocument?.();
    return;
  }
  if (app?.documents && !(await app.documents.mayLeave())) {
    removeUrlPayload();
    window.__CATWEB_RESULT__ = refused('The person here wants to keep the site that is open.');
    return;
  }
  const result = await handleAiRenderRequest(payload, app, { format: 'png', fromUrl: true });
  const params = new URLSearchParams(window.location.search);
  if (!result.success && result.format === 'code') {
    app?.showToast?.(`The page code of this link has a mistake in ${result.errors[0].path}: ${result.errors[0].message}`, 'error');
    app?.loadFallbackDocument?.();
  } else if (!result.success) {
    // Only valid documents were drawn. A person who opens the link should see what is wrong.
    app?.loadDocument?.(payload, { fromUrl: true });
    app?.toggleDiagnostics?.(true);
  } else if (result.image && [params.get('render'), params.get('export')].includes('image')) {
    const link = document.createElement('a');
    link.href = result.image;
    link.download = 'catweb_preview.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
  console.log('[CatWebAPI] URL payload processed. Result stored in window.__CATWEB_RESULT__');
}
