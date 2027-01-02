/**
 * Opening, keeping and handing out documents: files, the clipboard, links and what the
 * browser remembers.
 *
 * Nothing somebody worked on may disappear. The open site is saved with every change, and
 * before another one takes its place it moves to "Your sites".
 */

import { removeUrlPayload } from '../api_protocol.js';
import { compilePage, isPageCode } from '../language/page_compiler.js';
import { printPage } from '../language/page_printer.js';
import { DocumentIndex, documentName, keyOf, patched, replaceNode, rootsOf } from '../model/document.js';
import { isTaken, keepSite, keptAt, LastDocument, newSiteId, readDraft } from '../model/library.js';
import { PRELOADED_SAMPLES } from '../model/samples.js';
import { readBlocks } from '../scripting/block_edit.js';
import { freshNotes, withWords } from '../scripting/block_words.js';
import { namedVariables, numberVariables } from '../scripting/variables.js';
import { copyText, debounce, h, isTyping, saveFile } from '../ui/dom.js';
import { confirm, dialogOpen, toast } from '../ui/dialog.js';
import { nodesFromText } from './editing.js';

const SAVE_DELAY = 400;

/**
 * What a text from a file or the clipboard is.
 * @returns {{ kind: 'site'|'elements'|'blocks'|'broken'|'code'|'other', doc?: any, nodes?: object[], problem?: string }}
 *   'code' is page code with a mistake. Without one it is a site or elements like any other
 */
export function readText(text) {
  if (isPageCode(text)) {
    const { doc, errors: [first] } = compilePage(text);
    if (!doc) return { kind: 'code', problem: `line ${first.line}: ${first.message}` };
    return Array.isArray(doc) ? { kind: 'elements', doc, nodes: doc } : { kind: 'site', doc };
  }
  if (!/^\s*[[{]/.test(text ?? '')) return { kind: 'other' };
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return { kind: /"(?:class|webcontent)"\s*:/.test(text) ? 'broken' : 'other' };
  }
  if (Array.isArray(doc?.webcontent)) return { kind: 'site', doc };
  const nodes = nodesFromText(text);
  if (nodes.length) return { kind: 'elements', doc, nodes };
  return { kind: readBlocks(text) ? 'blocks' : 'other' };
}

export class Documents {
  /** @param {import('../app.js').CatWebRunnerApp} studio */
  constructor(studio) {
    this.studio = studio;
    this.last = new LastDocument();
    /** Of the open document in "Your sites" */
    this.id = newSiteId();
    /** When the version in "Your sites" was kept that this window has */
    this.known = null;
    /** Has somebody worked on it? */
    this.edited = false;
    /** And since it was opened in this window? 'site', or 'text' when that was only the JSON of another file */
    this._touched = null;
    /** One of the examples, as long as nobody changes it */
    this.sampleKey = null;
    /** Comes back with the next visit. Pages that other programs draw don't. */
    this.remembered = true;
    /** The address of the page holds the document */
    this.fromLink = false;
    /** The browser has no room for the open site, and somebody has heard that */
    this.isFull = false;
    /** The same for unfinished JSON, which needs more room than the site */
    this._lacksDraft = false;
    /** Where Undo and Redo go over to another site: { before, after }, each { doc, id, known } */
    this._crossings = [];
    this.save = debounce(() => this.remember(), SAVE_DELAY);
  }

  /* ============================================================
   * OPENING
   * ============================================================ */

  /** Opens the last document of this browser, or an example. Does nothing when one is open. */
  openLast() {
    if (this.studio.store.doc) return;
    let failed = false;
    try {
      const entry = this.last.read();
      if (entry?.json !== undefined) {
        const { id, edit, edited, draft = null, known } = entry;
        if (this.open(JSON.parse(entry.json), { id, edit, edited: edited !== false, draft, known })) return;
      } else if (PRELOADED_SAMPLES[entry?.sampleKey]) {
        this.open(PRELOADED_SAMPLES[entry.sampleKey], { sampleKey: entry.sampleKey });
        return;
      }
    } catch (err) {
      failed = true;
      console.warn('[Web Runner] The last document could not be read:', err);
    }
    const { defaultSample } = this.studio.options;
    const key = PRELOADED_SAMPLES[defaultSample] ? defaultSample : 'interactive_counter';
    // What could not be read stays saved until another document is opened
    this.open(PRELOADED_SAMPLES[key], { sampleKey: key, remembered: !failed });
    if (failed) toast('Your last document could not be read', { kind: 'problem' });
  }

  /**
   * Opens a document.
   *
   * @param {string|object|Array} raw - CatWeb JSON
   * @param {object} [meta]
   * @param {string} [meta.id] - Its place in "Your sites"
   * @param {string} [meta.sampleKey] - One of PRELOADED_SAMPLES
   * @param {boolean} [meta.fromUrl] - Comes from the page address
   * @param {boolean} [meta.edit] - Open it for editing instead of running it
   * @param {boolean} [meta.edited] - Somebody has worked on it
   * @param {boolean} [meta.remembered] - False: don't bring it back with the next visit
   * @param {boolean} [meta.sure] - The document before may get lost
   * @param {object|null} [meta.draft] - JSON that was being written; without it the one kept beside the site
   * @param {number|null} [meta.known] - When the version was kept that this one comes from
   * @param {object|null} [meta.leaves] - The draft of the document before, when it isn't the text in the JSON editor
   * @param {string} [meta.origin] - The editor it was written in
   * @returns {boolean} False when the text is not valid JSON or the document before has no
   *   other place; it stays open then
   */
  open(raw, meta = {}) {
    const { studio } = this;
    let doc = raw;
    if (typeof raw === 'string') {
      try {
        doc = JSON.parse(raw);
      } catch {
        // Something has to be there while the text is being repaired
        this.openLast();
        if (meta.fromUrl) this.fromLink = true;
        studio.showBroken(raw, { isLink: meta.fromUrl });
        return false;
      }
    }
    if (!doc || typeof doc !== 'object') return false;
    if (studio.store.doc) studio.flush();
    if (!this.keep(meta.leaves) && !meta.sure) return false;
    if (!meta.fromUrl) this.leaveLink();
    this.fromLink = Boolean(meta.fromUrl);
    this._crossings = [];
    this._takePlace(meta.id ?? newSiteId(), meta.known);
    this.edited = Boolean(meta.edited);
    this.sampleKey = meta.sampleKey ?? null;
    this.remembered = meta.remembered !== false;
    studio.showDocument(doc, meta);
    const draft = meta.draft === undefined && meta.id ? readDraft(meta.id) : meta.draft;
    if (draft) this._restoreDraft(draft);
    this.remember();
    return true;
  }

  /** @private The open document is the one with this ID in "Your sites". */
  _takePlace(id, known = keptAt(id)) {
    this.id = id;
    this.known = known;
    this._touched = null;
    this.studio.sources.site = id;
  }

  /**
   * The open document is about to become another site. The one before moves to "Your sites".
   * @param {object|Array} next - The document of the other site
   * @returns {{ doc: object|Array, kept: boolean }|null} `doc` is what to go on with. Null when
   *   there is no room for the site before
   */
  becomeAnother(next) {
    const { doc } = this.studio.store;
    const json = JSON.stringify(next);
    // It can be the way back from such a step. What was pasted by mistake isn't worth a place
    const back = this._crossings.find(({ before }) => JSON.stringify(before.doc) === json);
    const isKept = doc !== back?.after.doc;
    if (isKept && !this.keep(null)) return null;
    const before = { doc, id: this.id, known: this.known };
    const after = back?.before ?? { doc: next, id: newSiteId(), known: null };
    this._takePlace(after.id, after.known);
    this._crossings.push({ before, after: { ...after } });
    return { doc: after.doc, kept: isKept && keptAt(before.id) !== null };
  }

  /** Undo or Redo has changed the document. Another site that was pasted has a place of its own. */
  _followUndo() {
    const { doc } = this.studio.store;
    for (const { before, after } of this._crossings) {
      for (const [from, to] of [[after, before], [before, after]]) {
        if (from.id !== this.id || to.doc !== doc) continue;
        from.known = this.known;
        this._takePlace(to.id, to.known);
        return;
      }
    }
  }

  /** The same for people: asks when something would get lost. */
  async openSafely(raw, meta = {}) {
    if (!await this.mayLeave()) return false;
    return this.open(raw, { ...meta, sure: true });
  }

  /** May another document take the place of this one? */
  async mayLeave() {
    const { studio } = this;
    if (!studio.store.doc) return true;
    studio.flush();
    return this.keep() || confirm({
      title: 'This site can’t be kept', action: 'Open anyway',
      text: 'The browser has no room left for it. Save it as a file or remove some of “Your sites” first, or it is gone when you open another one.'
    });
  }

  /** The address must not bring back the version from a link once something was changed. */
  leaveLink() {
    if (!this.fromLink) return;
    this.fromLink = false;
    removeUrlPayload();
  }

  /* ============================================================
   * KEEPING
   * ============================================================ */

  /** Somebody has changed the open document, with Undo or Redo if `goesBack`. */
  changed(goesBack = false) {
    if (goesBack) this._followUndo();
    this._touched = 'site';
    this.edited = true;
    this.sampleKey = null;
    this.changedText();
  }

  /** Somebody has written something that isn't part of the open document. */
  changedText() {
    this._touched ??= 'text';
    this.remembered = true;
    this.leaveLink();
    this.save();
  }

  /**
   * Puts the open document into "Your sites" when somebody worked on it. False when there is no room.
   * @param {object|null} [draft] - JSON that isn't finished
   */
  keep(draft = this.studio.editors.json.draft) {
    const { doc } = this.studio.store;
    if (!doc || (!draft && (!this.edited || !rootsOf(doc).length))) return true;
    if (!this._meetOther()) return false;
    const json = JSON.stringify(doc);
    if (this._isTaken(json, draft)) {
      // The version there is newer than what was only looked at here
      if (!this._touched) return true;
      this._becomeTwo();
    }
    const site = { id: this.id, name: documentName(doc), json, draft, time: Date.now() };
    // The copy for the next visit is the same document, so it can go first
    if (!keepSite(site) && !this.last.without(() => keepSite(site))) return false;
    this.known = site.time;
    return true;
  }

  /** Is this entry of "Your sites" what is open here? Another window may have kept a newer version of it. */
  holds(id) {
    return id === this.id && !this._isTaken(JSON.stringify(this.studio.store.doc));
  }

  /** @private */
  _isTaken(json, draft = this.studio.editors.json.draft) {
    this._catchUp();
    return isTaken({ id: this.id, json, draft, known: this.known });
  }

  /** @private Another window may have moved the version of this one to "Your sites". */
  _catchUp() {
    const time = keptAt(this.id);
    if (time !== null && time !== this.known && this.last.isMoved(this.id)) this.known = time;
  }

  /** @private Two windows have changed the same site: from now on these are two. */
  _becomeTwo() {
    const { id } = this;
    this.id = newSiteId();
    this.known = null;
    // Then this one is only here for the text, and the other window has the newer version
    if (this._touched === 'text') this.edited = false;
    for (const side of this._crossings.flatMap(({ before, after }) => [before, after])) if (side.id === id) Object.assign(side, { id: this.id, known: null });
    this.studio.sources.moveTo(this.id);
  }

  /**
   * Another window has written code for this site. It keeps the site, and this one goes on as a
   * site of its own. False when there is no room for both.
   */
  splitUp() {
    const { id } = this;
    const last = this.last.newest();
    // Nobody finds the code of the other window again without its site
    if (keptAt(id) === null && !(last?.id === id && last.json && keepSite({ id, name: last.name, json: last.json, draft: last.draft }))) return false;
    this._becomeTwo();
    this.changed();
    return true;
  }

  /** @private What another window has saved in the meantime moves to "Your sites". False when there is no room for it. */
  _meetOther() {
    const other = this.last.other();
    this._catchUp();
    if (!this.last.rescue()) return false;
    if (other?.id === this.id && this._touched) this._becomeTwo();
    return true;
  }

  /** Saves the open document for the next visit. */
  remember() {
    this.save.cancel();
    const { store, editors, wantsRun } = this.studio;
    if (!this.remembered || !store.doc) return;
    // The next visit gets the newest version, and that isn't the one here. A link brings its text again
    if (!this._touched && (editors.json.isLink || this.last.other()?.id === this.id)) return;
    if (!this._meetOther()) {
      this._warn();
      return;
    }
    let entry = { sampleKey: this.sampleKey };
    const draft = editors.json.draft ?? undefined;
    if (!this.sampleKey || draft) {
      let json;
      try {
        json = JSON.stringify(store.doc);
      } catch {
        return; // Not serialisable: nothing to remember
      }
      // Another window has kept a newer version of the site in the meantime
      if (this._isTaken(json, draft)) {
        if (!this._touched) return;
        this._becomeTwo();
      }
      entry = { id: this.id, name: documentName(store.doc), json, edit: !wantsRun, edited: this.edited, known: this.known, draft, code: this.studio.sources.stamp };
    }
    const isWhole = this.last.write(entry);
    if (isWhole || (draft && this.last.write({ ...entry, draft: undefined }))) {
      this.isFull = false;
      if (!isWhole && !this._lacksDraft) toast('This browser has no room to remember the JSON you are writing', { kind: 'problem', action: { label: 'Copy the text', run: () => copyText(draft.text) } });
      this._lacksDraft = !isWhole;
    } else if (!this.sampleKey) this._warn();
  }

  /** @private */
  _warn() {
    if (this.isFull) return;
    this.isFull = true;
    toast('This browser has no room to remember the site. Save it as a file.', { kind: 'problem', action: { label: 'Save', run: () => this.saveFile() } });
  }

  /** @private Unfinished JSON from the last visit. */
  _restoreDraft(draft) {
    const { studio } = this;
    if (typeof draft.text !== 'string') return;
    const { _touched } = this;
    studio.editors.json.restore(draft);
    this._touched = _touched;
    if (studio.editors.json.draft) toast('The JSON you were writing isn’t finished', { action: { label: 'Show', run: () => studio.setMode('json') } });
  }

  /** The window closes. */
  leave() {
    this.studio.flush();
    // Another window may have saved something newer, so only write when there is news
    if (this.save.pending()) this.remember();
  }

  /* ============================================================
   * FILES
   * ============================================================ */

  pickFile() {
    const input = h('input', { type: 'file', accept: '.json,.catweb,.txt,application/json' });
    input.addEventListener('change', () => { if (input.files[0]) this.openFile(input.files[0]); });
    input.click();
  }

  async openFile(file) {
    let text;
    try {
      text = await file.text();
    } catch {
      toast(`${file.name} could not be read`, { kind: 'problem' });
      return;
    }
    const { kind, doc, problem } = readText(text);
    if (kind === 'code') toast(`${file.name}, ${problem}`, { kind: 'problem' });
    else if (kind === 'broken') {
      this.open(text);
      toast(`${file.name} has a mistake in its JSON`, { kind: 'problem' });
    } else if (kind === 'site' || kind === 'elements') {
      if (await this.openSafely(doc)) toast(`Opened ${file.name}`);
    } else if (kind === 'blocks') toast(`${file.name} only holds blocks. Copy them and paste them into Blocks.`, { kind: 'problem' });
    else toast(`${file.name} is not a CatWeb file`, { kind: 'problem' });
  }

  /** Name for files. */
  get fileName() {
    return documentName(this.studio.store.doc).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'site';
  }

  saveFile() {
    const { studio } = this;
    studio.flush();
    saveFile(`${this.fileName}.json`, JSON.stringify(freshNotes(studio.store.doc), null, 2), 'application/json');
    this.tellUnfinished('Saved');
  }

  /**
   * Says when something typed has a mistake and is missing in what was handed out.
   * @param {string} done - "Copied", "Saved"
   * @returns {boolean} True when it did
   */
  tellUnfinished(done) {
    const { unfinished } = this.studio;
    if (unfinished) toast(`${done} without ${unfinished.what}`, { kind: 'problem', action: { label: 'Show', run: unfinished.show } });
    return Boolean(unfinished);
  }

  /**
   * Copies the site so that it can be pasted into the game.
   * @param {boolean} [numbers] - With numbers instead of the names of variables
   * @param {boolean} [small] - Without the words of the blocks
   * @param {boolean} [values] - With what belongs into the slots beside them: see block_words.js
   */
  async copyForGame({ numbers = false, small = false, values } = {}) {
    const { studio } = this;
    studio.flush();
    studio.validate();
    const errors = studio.validationResult.errors.length;
    let { doc } = studio.store;
    const { scripts } = studio.store.index;
    const named = namedVariables(scripts);
    const numbered = numbers && named.length ? numberVariables(scripts) : null;
    numbered?.scripts.forEach((script, i) => { doc = replaceNode(doc, new DocumentIndex(doc), keyOf(scripts[i]), patched(scripts[i], { content: script.content })); });
    if (!await copyText(JSON.stringify(withWords(doc, { small, values })))) {
      toast('The browser didn’t allow the clipboard. Save it as a file instead.', { kind: 'problem', action: { label: 'Save', run: () => this.saveFile() } });
      return;
    }
    if (this.tellUnfinished('Copied')) return;
    if (errors) toast(`Copied, but CatWeb may refuse it: ${errors === 1 ? '1 problem' : `${errors} problems`}`, { kind: 'problem', action: { label: 'Show', run: () => studio.dock.open('problems') } });
    else if (named.length && !numbers) toast(`Copied. Roblox can censor names like “${named[0].replace(/^[lo]!/, '')}”.`, { action: { label: 'Use numbers', run: () => this.copyForGame({ numbers: true, small, values }) } });
    else if (numbered?.kept) toast(`Copied. ${numbered.names.size ? 'Some names' : 'The names'} had to stay, because scripts put them together while they run.`);
    else toast(numbers ? 'Copied with numbers as names. Paste it into the import of CatWeb.' : 'Copied. Paste it into the import of CatWeb.');
  }

  /** Copies the site as page code, which is much shorter than its JSON. */
  async copyPageCode() {
    this.studio.flush();
    if (!await copyText(printPage(this.studio.store.doc))) toast('The browser didn’t allow the clipboard', { kind: 'problem' });
    else if (!this.tellUnfinished('Copied')) toast('Copied as page code. Paste it into an AI app or a text file.');
  }

  /* ============================================================
   * CLIPBOARD AND DRAGGING
   * ============================================================ */

  /**
   * Elements go into the open page, whole sites are opened.
   * @param {string} text
   */
  async paste(text) {
    const { studio } = this;
    const { kind, doc, nodes, problem } = readText(text);
    if (kind === 'elements') {
      studio.edit.paste(nodes);
      if (studio.mode !== 'page') toast(nodes.length === 1 ? 'Added to the page' : `Added ${nodes.length} elements to the page`);
    } else if (kind === 'site') {
      if (await this.openSafely(doc)) toast('Opened the pasted site');
    } else if (kind === 'broken') {
      this.open(text);
      toast('The pasted text has a mistake in its JSON', { kind: 'problem' });
    } else if (kind === 'code') toast(`The page code has a mistake in ${problem}`, { kind: 'problem' });
    else toast(kind === 'blocks' ? 'These are blocks. Paste them into Blocks.' : 'This is not CatWeb JSON', { kind: 'problem' });
  }

  /** The clipboard has something for the page or the blocks. */
  onPaste(e) {
    if (isTyping(e.target) || dialogOpen()) return;
    const text = e.clipboardData?.getData('text') ?? '';
    const { mode, editors } = this.studio;
    if (mode === 'blocks' && editors.blocks.paste(text)) {
      e.preventDefault();
      return;
    }
    if (!/^\s*[[{]/.test(text) && !isPageCode(text)) return;
    e.preventDefault();
    this.paste(text);
  }

  /** "Paste" in a menu. */
  async pasteFromClipboard() {
    const { mode, editors, edit } = this.studio;
    const blocks = mode === 'blocks' ? editors.blocks : null;
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      text = (blocks ? blocks.clipboard : edit.clipboard) ?? '';
    }
    if (blocks?.paste(text)) return;
    if (/^\s*[[{]/.test(text) || isPageCode(text)) this.paste(text);
    else toast(blocks ? 'There are no blocks in the clipboard' : 'There are no CatWeb elements in the clipboard');
  }

  /**
   * Files and text from other programs can be dropped anywhere.
   * @param {(type: string, listener: Function) => void} on - Listens on the document
   * @param {HTMLElement} hint
   */
  listenForDrops(on, hint) {
    /** Something of this window is dragged: a piece of text, or a picture on the page */
    let own = false;
    const takes = ({ dataTransfer, target }) => {
      const types = [...(dataTransfer?.types ?? [])];
      return !own && (types.includes('Files') || (types.includes('text/plain') && !isTyping(target)));
    };
    on('dragstart', () => { own = true; });
    on('dragend', () => { own = false; });
    on('dragover', (e) => {
      const mine = takes(e);
      hint.hidden = !mine;
      if (mine) e.preventDefault();
    });
    on('dragleave', (e) => { if (!e.relatedTarget) hint.hidden = true; });
    on('drop', (e) => {
      const mine = takes(e);
      own = false;
      hint.hidden = true;
      if (!mine) return;
      e.preventDefault();
      const [file] = e.dataTransfer.files ?? [];
      if (file) this.openFile(file);
      else this.paste(e.dataTransfer.getData('text'));
    });
  }
}
