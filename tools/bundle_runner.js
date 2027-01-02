import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SRC_DIR = path.resolve(__dirname, '../web-runner/src');
const ENGINE_CSS = path.resolve(__dirname, '../web-runner/css/catweb-engine.css');
const OUTPUT_BUNDLE = path.resolve(__dirname, '../web-runner/bundle.js');
/** The bundle holds this module and everything that it imports. */
const ENTRY = 'app.js';


/** `../ui/dom.js` imported by `studio/shell.js` -> `./ui/dom.js`, the name of the module in the bundle. */
function resolveImport(fromFile, modulePath) {
  return `./${path.posix.join(path.posix.dirname(fromFile), modulePath)}`;
}

function transformModule(fileName, code) {
  let transformed = code;

  // 1. Transform imports:
  // e.g. import { a, b as c } from './parser.js'; -> const { a, b: c } = require('./parser.js');
  transformed = transformed.replace(/import\s*\{([\s\S]*?)\}\s*from\s*['"](\.[^'"]+)['"];?/g, (match, imports, modulePath) => {
    // replace ' as ' with ': ' inside destructuring
    const cjsImports = imports.replace(/\b(\w+)\s+as\s+(\w+)\b/g, '$1: $2');
    return `const {${cjsImports}} = require('${resolveImport(fileName, modulePath)}');`;
  });

  // 2. Transform whole module imports:
  // e.g. import * as foo from './foo.js'; -> const foo = require('./foo.js');
  transformed = transformed.replace(/import\s*\*\s*as\s+(\w+)\s+from\s*['"](\.[^'"]+)['"];?/g,
    (match, name, modulePath) => `const ${name} = require('${resolveImport(fileName, modulePath)}');`);

  // e.g. import './foo.js'; -> require('./foo.js');
  transformed = transformed.replace(/import\s+['"](\.[^'"]+)['"];?/g, (match, modulePath) => `require('${resolveImport(fileName, modulePath)}');`);

  // 3. Collect named function and class exports to attach to exports object
  const exportedIdentifiers = [];

  // Transform export (async) function name(...) -> (async) function name(...) + record name
  transformed = transformed.replace(/export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)/g, (match, asyncKw, fnName) => {
    exportedIdentifiers.push(fnName);
    return `${asyncKw || ''}function ${fnName}`;
  });

  // Transform export class Name -> class Name + record name
  transformed = transformed.replace(/export\s+class\s+([A-Za-z0-9_$]+)/g, (match, className) => {
    exportedIdentifiers.push(className);
    return `class ${className}`;
  });

  // Transform export const/let/var x = ... -> const/let/var x = exports.x = ...
  transformed = transformed.replace(/export\s+(const|let|var)\s+([A-Za-z0-9_$]+)\s*=/g, (match, declType, varName) => {
    exportedIdentifiers.push(varName);
    return `${declType} ${varName} = exports.${varName} =`;
  });

  // Transform standalone export { a, b as c };
  transformed = transformed.replace(/export\s*\{([\s\S]*?)\};?/g, (match, exportsList) => {
    const assignments = exportsList.split(',').map(entry => entry.trim()).filter(Boolean).map(entry => {
      const parts = entry.split(/\s+as\s+/);
      const localName = parts[0].trim();
      const exportName = (parts[1] || localName).trim();
      return `exports.${exportName} = ${localName};`;
    }).join('\n');
    return assignments;
  });

  // Append any collected function/class exports
  if (exportedIdentifiers.length > 0) {
    const exportStatements = exportedIdentifiers
      .filter((val, idx, self) => self.indexOf(val) === idx)
      .map(id => `exports.${id} = ${id};`)
      .join('\n');
    transformed += `\n/* Module Exports */\n${exportStatements}\n`;
  }

  return transformed;
}

/**
 * The entry and every module it needs, in a stable order. Modules that import each other in a circle would get
 * `undefined` for what isn't there yet, without any error, so they stop the build.
 */
function findModules() {
  const found = new Set([ENTRY]);
  const needs = new Map();
  for (const file of found) {
    const code = fs.readFileSync(path.join(SRC_DIR, file), 'utf-8');
    needs.set(file, [...code.matchAll(/^import\b[^'"]*?['"](\.[^'"]+)['"]/gm)].map(([, target]) => resolveImport(file, target).slice(2)));
    for (const target of needs.get(file)) found.add(target);
  }
  const done = new Set();
  const follow = (file, way) => {
    if (way.includes(file)) throw new Error(`These modules import each other: ${[...way.slice(way.indexOf(file)), file].join(' > ')}`);
    if (done.has(file)) return;
    for (const target of needs.get(file)) follow(target, [...way, file]);
    done.add(file);
  };
  follow(ENTRY, []);
  return [...found].sort();
}

function buildBundle() {
  console.log('Building standalone CatWeb Runner bundle...');

  const modulesObject = [];

  for (const file of findModules()) {
    const filePath = path.join(SRC_DIR, file);
    const code = fs.readFileSync(filePath, 'utf-8');
    const transformed = transformModule(file, code);

    modulesObject.push(`  './${file}': function(module, exports, require) {\n${transformed}\n  }`);
  }

  const engineCss = fs.readFileSync(ENGINE_CSS, 'utf-8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n/g, '\n').trim();
  const bundleCode = `/**
 * CatWeb Web Runner & Renderer — Unified Standalone Distribution Bundle
 * 
 * Auto-generated by tools/bundle_runner.js
 * Compatible with all modern browsers via file:// protocol (CORS-free) or HTTP/HTTPS.
 * Zero external dependencies.
 */
(function() {
  'use strict';

  // Image export puts the engine stylesheet into the picture (api_protocol.js).
  const CATWEB_ENGINE_CSS = ${JSON.stringify(engineCss)};

  const installedModules = {};

  function normalizePath(id) {
    if (!id.endsWith('.js')) id += '.js';
    if (!id.startsWith('./')) id = './' + id.replace(/^\\.\\//, '');
    return id;
  }

  function require(id) {
    const resolvedId = normalizePath(id);
    if (installedModules[resolvedId]) {
      return installedModules[resolvedId].exports;
    }
    if (!modules[resolvedId]) {
      throw new Error('Module not found in CatWeb bundle: ' + id + ' (resolved as: ' + resolvedId + ')');
    }
    const module = installedModules[resolvedId] = {
      exports: {}
    };
    modules[resolvedId](module, module.exports, require);
    return module.exports;
  }

  const modules = {
${modulesObject.join(',\n\n')}
  };

  // Expose global CatWeb API on window / globalThis
  if (typeof window !== 'undefined') {
    const parser = require('./parser.js');
    const validator = require('./validator.js');
    const coordinates = require('./coordinates.js');
    const layout = require('./layout.js');
    const styling = require('./styling.js');
    const assets = require('./assets.js');
    const elements = require('./elements.js');
    const runtime = require('./runtime.js');
    const documents = require('./model/document.js');
    const code = require('./scripting/code_sync.js');
    const app = require('./app.js');

    window.CatWeb = {
      parser,
      validator,
      coordinates,
      layout,
      styling,
      assets,
      elements,
      runtime,
      documents,
      code,
      app,
      // Top-level shortcuts
      parseCatWebJson: parser.parseCatWebJson,
      validateCatWeb: validator.validateCatWeb,
      renderCatWebTree: elements.renderCatWebTree,
      CatWebRuntime: runtime.CatWebRuntime,
      keyOf: documents.keyOf,
      CatWebRunnerApp: app.CatWebRunnerApp,
      PRELOADED_SAMPLES: app.PRELOADED_SAMPLES
    };
  }

  // Loading the app starts it on a page that asks for it: <body data-web-runner>
  const mainApp = require('./app.js');

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = mainApp;
  }

  return mainApp;
})();
`;

  fs.writeFileSync(OUTPUT_BUNDLE, bundleCode, 'utf-8');
  console.log(`Bundle successfully generated at: ${OUTPUT_BUNDLE} (${(bundleCode.length / 1024).toFixed(1)} KB)`);
}

buildBundle();
