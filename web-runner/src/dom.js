/**
 * Small DOM helpers shared by the renderer, runtime, inspector and script workspace.
 */

/**
 * Escapes a value for use inside a quoted attribute selector. CatWeb globalids may
 * hold any printable ASCII character, including quotes and backslashes ('"i', '}L').
 *
 * @param {string} s
 * @returns {string}
 */
export function cssEscape(s) {
  if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(s);
  return String(s).replace(/["\\]/g, '\\$&');
}

/**
 * Gets the active DOM document instance (supporting browser global, context, or fallback).
 *
 * @param {object} [context]
 * @returns {Document}
 */
export function getActiveDocument(context = {}) {
  if (context?.document) return context.document;
  if (typeof document !== 'undefined') return document;
  if (typeof globalThis !== 'undefined' && globalThis.document) return globalThis.document;

  // Standalone lightweight Mock Document for bare Node environments without harness
  return createFallbackMockDocument();
}

/**
 * Minimal fallback mock document for standalone Node execution.
 */
function createFallbackMockDocument() {
  class MinimalMockElement {
    constructor(tagName) {
      this.tagName = (tagName || 'DIV').toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attributes = {};
      this.dataset = {};
      this.listeners = {};
      // Mirrors CSSStyleDeclaration: unset properties read as '' and the
      // setProperty/getPropertyValue/removeProperty helpers exist.
      this.style = new Proxy({}, {
        get(target, prop) {
          if (prop === 'setProperty') return (key, value) => { target[key] = String(value); };
          if (prop === 'getPropertyValue') return (key) => target[key] ?? '';
          if (prop === 'removeProperty') return (key) => { delete target[key]; };
          if (typeof prop !== 'string') return target[prop];
          return target[prop] ?? '';
        }
      });
      this.classList = {
        _classes: new Set(),
        add(...cls) { cls.forEach(c => this._classes.add(c)); },
        remove(...cls) { cls.forEach(c => this._classes.delete(c)); },
        contains(c) { return this._classes.has(c); },
        get value() { return Array.from(this._classes).join(' '); },
        set value(v) { this._classes = new Set((v || '').split(/\s+/).filter(Boolean)); }
      };
      this._textContent = '';
      this._value = '';
      this._innerHTML = '';
    }

    get className() { return this.classList.value; }
    set className(val) { this.classList.value = val; }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map(c => c.textContent).join('');
    }
    set textContent(val) {
      this._textContent = String(val);
      this.children = [];
    }

    get innerHTML() { return this._innerHTML; }
    set innerHTML(val) { this._innerHTML = String(val); }

    get value() { return this._value; }
    set value(v) { this._value = String(v); }

    setAttribute(name, val) {
      this.attributes[name] = String(val);
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[key] = String(val);
      }
      if (name === 'class') this.className = val;
    }

    getAttribute(name) {
      if (name in this.attributes) return this.attributes[name];
      if (name === 'class') return this.className;
      return null;
    }

    hasAttribute(name) {
      return name in this.attributes || (name === 'class' && Boolean(this.className));
    }

    removeAttribute(name) {
      delete this.attributes[name];
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete this.dataset[key];
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }

    addEventListener(type, fn) {
      if (!this.listeners[type]) this.listeners[type] = [];
      this.listeners[type].push(fn);
    }

    removeEventListener(type, fn) {
      if (!this.listeners[type]) return;
      this.listeners[type] = this.listeners[type].filter(l => l !== fn);
    }

    dispatchEvent(event) {
      const type = typeof event === 'string' ? event : event.type;
      const fns = this.listeners[type] || [];
      for (const fn of fns) fn(event);
      return true;
    }

    click() {
      this.dispatchEvent({ type: 'click', target: this });
    }

    querySelector(selector) {
      const matches = this.querySelectorAll(selector);
      return matches.length > 0 ? matches[0] : null;
    }

    querySelectorAll(selector) {
      const results = [];
      const match = (el) => {
        if (!el || typeof el.getAttribute !== 'function') return false;
        if (selector.startsWith('[data-globalid="') && selector.endsWith('"]')) {
          const gid = selector.slice(17, -2);
          return el.getAttribute('data-globalid') === gid;
        }
        if (selector.startsWith('[data-alias="') && selector.endsWith('"]')) {
          const alias = selector.slice(13, -2);
          return el.getAttribute('data-alias') === alias;
        }
        if (selector.startsWith('.')) {
          return el.classList.contains(selector.slice(1));
        }
        return false;
      };

      const traverse = (node) => {
        for (const child of node.children) {
          if (match(child)) results.push(child);
          traverse(child);
        }
      };
      traverse(this);
      return results;
    }
  }

  return {
    createElement(tag) {
      return new MinimalMockElement(tag);
    }
  };
}
