/**
 * Test Suite: the document of the editor
 * Edits without a window: what changes, what stays the same object, and undo.
 */

import { describe, expect, test } from './harness.js';
import { layoutKind, renumber, reorder, restack, setLayout, shownOrder, unwrap, wrap } from '../src/model/arrange.js';
import {
  applyProps, cloneForPaste, collectIds, DocumentIndex, insertNodes, keyOf, moveNodes, newId, reconcile, removeNodes, setProps, usesOf
} from '../src/model/document.js';
import { classOf, holdsChildren } from '../src/model/element_schema.js';
import { growAxis, num, readSize, sizeChanges } from '../src/model/geometry.js';
import { canFix, nodeAtPath, repair } from '../src/model/repair.js';
import { PRELOADED_SAMPLES } from '../src/model/samples.js';
import { DocumentStore } from '../src/model/store.js';
import { COMPONENTS, ELEMENTS, instantiate, LAYOUTS, makeSite, SITES } from '../src/model/templates.js';
import { validateCatWeb } from '../src/validator.js';
import { slotKind, slotsOf } from '../src/scripting/blocks.js';

const page = () => [
  { class: 'Frame', globalid: 'a', alias: 'panel', children: [
    { class: 'UICorner', globalid: 'c1', radius: '0,8' },
    { class: 'TextLabel', globalid: 'b', alias: 'title', text: 'Hi' },
    { class: 'TextButton', globalid: 'c', alias: 'go', text: 'Go' }
  ] },
  { class: 'Frame', globalid: 'd', alias: 'list', children: [
    { class: 'UIListLayout', globalid: 'l1' },
    { class: 'Frame', globalid: 'e', alias: 'one', order: '1' },
    { class: 'Frame', globalid: 'f', alias: 'two', order: '2' },
    { class: 'Frame', globalid: 'g', alias: 'three', order: '3' }
  ] },
  { class: 'script', globalid: 's', alias: 'logic', content: [{ id: '1', globalid: 'v', text: ['When', { value: 'c', t: 'object' }, 'pressed...'], actions: [{ id: '32', globalid: 'x', text: ['Show', { value: 'b', t: 'object' }] }] }] }
];
const open = (doc = page()) => {
  const index = new DocumentIndex(doc);
  return { doc, index, key: (id) => keyOf(index.byId.get(id)) };
};
/** "panel(title go) list(one two three)" */
const tree = (doc) => {
  const show = (nodes) => nodes.filter((node) => node.alias && node.class !== 'script').map((node) => node.alias + (node.children?.some((child) => child.alias) ? `(${show(node.children)})` : '')).join(' ');
  return show(Array.isArray(doc) ? doc : doc.webcontent);
};
const order = (doc, id) => { const { index, key } = open(doc); return shownOrder(index, key(id)).map((node) => node.alias).join(' '); };

describe('Document of the editor', () => {
  describe('1. Edits', () => {
    test('1.1 change one element and keep all others as they are', () => {
      const { doc, key } = open();
      const next = setProps(doc, [key('b')], { text: 'Bye' });
      expect(doc[0].children[1].text).toBe('Hi');
      expect(next[0].children[1].text).toBe('Bye');
      expect(next[1] === doc[1]).toBe(true);
      expect(next[0].children[2] === doc[0].children[2]).toBe(true);
      expect(keyOf(next[0].children[1])).toBe(key('b'));
      expect(keyOf(next[0])).toBe(key('a'));
      expect(setProps(doc, [key('b')], { text: 'Hi' }) === doc).toBe(true);
    });

    test('1.2 remove a key with undefined and put new ones in front of the children', () => {
      const node = { class: 'Frame', globalid: 'a', size: '1', children: [] };
      expect(Object.keys(applyProps(node, { size: undefined, order: '1' }))).toEqual(['class', 'globalid', 'order', 'children']);
    });

    test('1.3 insert, remove and move', () => {
      const { doc, index, key } = open();
      expect(tree(insertNodes(doc, index, key('a'), 1, [{ class: 'Frame', alias: 'new' }]))).toBe('panel(new title go) list(one two three)');
      expect(tree(removeNodes(doc, [key('b'), key('f')]))).toBe('panel(go) list(one three)');
      expect(tree(moveNodes(doc, index, [key('b')], key('d'), 1))).toBe('panel(go) list(title one two three)');
      expect(tree(moveNodes(doc, index, [key('c')], key('a'), 1))).toBe('panel(go title) list(one two three)');
      expect(tree(moveNodes(doc, index, [key('b'), key('a')], null, 3))).toBe('list(one two three) panel(title go)');
      expect(moveNodes(doc, index, [key('a')], key('a')) === doc).toBe(true);
      const { index: inner, key: at } = open(moveNodes(doc, index, [key('d')], key('a')));
      expect(moveNodes(inner.doc, inner, [at('a')], at('d')) === inner.doc).toBe(true);
    });

    test('1.4 a site keeps its other keys', () => {
      const site = { title: 'T', favicon: '1', background: '#fff', webcontent: page() };
      const { index, key } = open(site);
      const next = removeNodes(site, [key('a')]);
      expect(next.title).toBe('T');
      expect(tree(next)).toBe('list(one two three)');
      expect(insertNodes(site, index, null, undefined, [{ class: 'Frame', alias: 'end' }]).webcontent.at(-1).alias).toBe('end');
    });

    test('1.5 copies get IDs of their own and scripts follow the copies', () => {
      const doc = page();
      const used = collectIds(doc);
      const before = used.size;
      const copies = cloneForPaste(doc, used);
      const { index } = open([...doc, ...copies]);
      expect(index.byId.size).toBe((before - 2) * 2); // events and blocks are not elements
      const script = copies[2];
      expect(script.content[0].text[1].value).toBe(copies[0].children[2].globalid);
      expect(script.content[0].actions[0].text[1].value).toBe(copies[0].children[1].globalid);
      expect(used.size).toBe(before * 2);
    });

    test('1.6 new IDs are short and free', () => {
      const used = new Set();
      for (let i = 0; i < 2000; i++) newId(used);
      expect(used.size).toBe(2000);
    });

    test('1.7 knows which scripts use an element', () => {
      const uses = usesOf(page(), 'c');
      expect(uses.length).toBe(1);
      expect([uses[0].listens, uses[0].blocks]).toEqual([true, 0]);
      expect(usesOf(page(), 'e')).toEqual([]);
    });

    test('1.8 values that are not elements don’t stop anything', () => {
      const { doc, index } = open([null, 5, { class: 'Frame', globalid: 'a', children: 'x' }, { class: 'Frame', globalid: 'b', children: [null] }]);
      expect(removeNodes(doc, [keyOf(doc[2])]).length).toBe(3);
      expect(index.childrenOf(keyOf(doc[2]))).toEqual([]);
    });
  });

  describe('2. A document that was typed', () => {
    test('2.1 keeps what is the same', () => {
      const before = page();
      const same = reconcile(before, structuredClone(before));
      expect(same === before).toBe(true);
      const after = structuredClone(before);
      after[0].children[1].text = 'New';
      const next = reconcile(before, after);
      expect(next[1] === before[1]).toBe(true);
      expect(next[0].children[2] === before[0].children[2]).toBe(true);
      expect(keyOf(next[0].children[1])).toBe(keyOf(before[0].children[1]));
    });

    test('2.2 follows elements that moved, came and went', () => {
      const before = page();
      const after = structuredClone(before);
      after[0].children.reverse();
      after[1].children.splice(1, 1);
      const next = reconcile(before, after);
      expect(next[0].children.map((node) => keyOf(node))).toEqual([...before[0].children].reverse().map((node) => keyOf(node)));
      expect(next[1].children[1] === before[1].children[2]).toBe(true);
      const keys = [...new DocumentIndex(next).places.keys()];
      expect(new Set(keys).size).toBe(keys.length);
    });

    test('2.3 IDs that are used twice get different keys', () => {
      const before = [{ class: 'Frame', globalid: 'a', order: '1' }, { class: 'Frame', globalid: 'a', order: '2' }];
      const next = reconcile(before, [{ class: 'Frame', globalid: 'a', order: '3' }, { class: 'Frame', globalid: 'a', order: '4' }]);
      expect(keyOf(next[0]) === keyOf(next[1])).toBe(false);
    });
  });

  describe('3. Undo', () => {
    test('3.1 goes back and forth', () => {
      const store = new DocumentStore();
      const seen = [];
      store.subscribe((change) => seen.push(change.type));
      store.load([1]);
      store.commit([2], { label: 'Two' });
      store.commit([3], { label: 'Three' });
      expect(store.undoLabel).toBe('Three');
      store.undo();
      expect([store.doc, store.redoLabel, store.undoLabel]).toEqual([[2], 'Three', 'Two']);
      store.redo();
      expect(store.doc).toEqual([3]);
      store.undo();
      store.commit([4]);
      expect(store.canRedo).toBe(false);
      expect(seen).toEqual(['load', 'edit', 'edit', 'undo', 'redo', 'undo', 'edit']);
    });

    test('3.2 takes what belongs together as one step', () => {
      const store = new DocumentStore();
      store.load([0]);
      for (let i = 1; i <= 5; i++) store.commit([i], { merge: 'text' });
      store.commit([6], { merge: 'other' });
      store.undo();
      expect(store.doc).toEqual([5]);
      store.undo();
      expect(store.doc).toEqual([0]);
      store.commit([1], { merge: 'text' });
      store.endMerge();
      store.commit([2], { merge: 'text' });
      store.undo();
      expect(store.doc).toEqual([1]);
    });

    test('3.3 a cancelled drag leaves nothing behind', () => {
      const store = new DocumentStore();
      store.load([0]);
      store.commit([1], { merge: 'drag', gesture: true });
      store.revert();
      expect([store.doc, store.canUndo, store.canRedo]).toEqual([[0], false, false]);
    });
  });

  describe('4. Lists and layers', () => {
    test('4.1 sorts inside of a list', () => {
      const { doc, index, key } = open();
      expect(order(reorder(doc, index, key('d'), [key('e')], 3), 'd')).toBe('two three one');
      expect(order(reorder(doc, index, key('d'), [key('g')], 0), 'd')).toBe('three one two');
      expect(order(reorder(doc, index, key('d'), [key('e'), key('f')], 3), 'd')).toBe('three one two');
    });

    test('4.2 puts what comes from elsewhere at the shown place', () => {
      const { doc, index, key } = open();
      for (const [position, wanted] of [[0, 'title one two three'], [2, 'one two title three'], [3, 'one two three title']]) {
        const moved = moveNodes(doc, index, [key('b')], key('d'), undefined);
        expect(order(reorder(moved, new DocumentIndex(moved), key('d'), [key('b')], position, true), 'd')).toBe(wanted);
      }
    });

    test('4.3 only changes the numbers that are different', () => {
      const { doc, index, key } = open();
      expect(renumber(doc, index, [key('e'), key('f'), key('g')]) === doc).toBe(true);
    });

    test('4.4 brings elements to the front and to the back', () => {
      const { doc, index, key } = open();
      const front = restack(doc, index, [key('a')], 'front');
      expect(front[0].z_index).toBe('2');
      expect(restack(doc, index, [key('d')], 'front') === doc).toBe(true);
      expect(restack(doc, index, [key('d')], 'back')[1].z_index).toBe('0');
    });

    test('4.5 wraps and unwraps without moving anything', () => {
      const start = open();
      const doc = setProps(setProps(start.doc, [start.key('b')], { position: '{0, 20},{0, 30}' }), [start.key('c')], { position: '{0, 20},{0, 70}' });
      const { index, key } = open(doc);
      const boxes = new Map([[key('b'), { x: 20, y: 30, width: 100, height: 20 }], [key('c'), { x: 20, y: 70, width: 60, height: 30 }]]);
      const used = collectIds(doc);
      const { doc: wrapped, key: group } = wrap(doc, index, [key('b'), key('c')], { boxes, whole: { width: 400, height: 300 }, used });
      expect(tree(wrapped)).toBe('panel(group(title go)) list(one two three)');
      const inside = new DocumentIndex(wrapped).node(group);
      expect([inside.position, inside.size, inside.children[0].position, inside.children[1].position]).toEqual(['{0, 20},{0, 30}', '{0, 100},{0, 70}', '{0, 0},{0, 0}', '{0, 0},{0, 40}']);
      const { doc: back } = unwrap(wrapped, new DocumentIndex(wrapped), group, boxes);
      expect(tree(back)).toBe('panel(title go) list(one two three)');
      expect([back[0].children[1].position, back[0].children[2].position]).toEqual(['{0, 20},{0, 30}', '{0, 20},{0, 70}']);
    });

    test('4.6 changes the layout and takes its settings along', () => {
      const { doc, index, key } = open();
      const used = collectIds(doc);
      expect(layoutKind(index, key('a'))).toBe('free');
      const list = setLayout(doc, index, key('a'), 'list', used);
      const now = new DocumentIndex(list);
      expect(layoutKind(now, key('a'))).toBe('list');
      expect(now.byId.get('b').order).toBe('1');
      expect(now.byId.get('c').order).toBe('2');
      const free = setLayout(list, now, key('a'), 'free', used);
      expect(layoutKind(new DocumentIndex(free), key('a'))).toBe('free');
    });

    test('4.7 what is relative to the window stays relative in a group', () => {
      const { doc, index, key } = open([
        { class: 'Frame', globalid: 'a', alias: 'bar', position: '{0, 0},{0, 40}', size: '{1, 0},{0, 60}' },
        { class: 'Frame', globalid: 'b', alias: 'box', position: '{0.5, -50},{0, 120}', size: '{0, 100},{0, 100}' }
      ]);
      const boxes = new Map([[key('a'), { x: 0, y: 40, width: 1000, height: 60 }], [key('b'), { x: 450, y: 120, width: 100, height: 100 }]]);
      const { doc: wrapped, key: group } = wrap(doc, index, [key('a'), key('b')], { boxes, whole: { width: 1000, height: 600 }, used: collectIds(doc) });
      expect([wrapped[0].position, wrapped[0].size]).toEqual(['{0, 0},{0, 40}', '{1, 0},{0, 180}']);
      expect(wrapped[0].children.map((child) => child.position)).toEqual(['{0, 0},{0, 0}', '{0.5, -50},{0, 80}']);
      const { doc: back } = unwrap(wrapped, new DocumentIndex(wrapped), group, new Map());
      expect(back.map((node) => [node.position, node.size])).toEqual(doc.map((node) => [node.position, node.size]));
    });

    test('4.8 a frame around one element takes its place and the element fills it', () => {
      const { doc, index, key } = open([{ class: 'Frame', globalid: 'a', alias: 'box', position: '{0.5, 0},{0.5, 0}', size: '{0.4, 0},{0, 200}', anchor: '0.5, 0.5', z_index: '3' }]);
      const { doc: [frame], key: group } = wrap(doc, index, [key('a')], { boxes: new Map([[key('a'), { x: 300, y: 200, width: 400, height: 200 }]]), whole: { width: 1000, height: 600 }, used: collectIds(doc) });
      expect([frame.position, frame.size, frame.anchor, frame.z_index]).toEqual(['{0.5, 0},{0.5, 0}', '{0.4, 0},{0, 200}', '0.5, 0.5', '3']);
      expect([frame.children[0].position, frame.children[0].size, frame.children[0].z_index]).toEqual(['{0.5, 0},{0.5, 0}', '{1, 0},{1, 0}', undefined]);
      const { doc: [back] } = unwrap([frame], new DocumentIndex([frame]), group, new Map());
      expect([back.position, back.size]).toEqual(['{0.5, 0},{0.5, 0}', '{0.4, 0},{0, 200}']);
    });

    test('4.9 elements beside each other become a row, in the order they lie in', () => {
      const { doc, index, key } = open(['a', 'b', 'c'].map((id, i) => ({ class: 'Frame', globalid: id, alias: id, position: `{0, ${[220, 0, 110][i]}},{0, 10}`, size: '{0, 100},{0, 50}' })));
      const boxes = new Map(['a', 'b', 'c'].map((id, i) => [key(id), { x: [220, 0, 110][i], y: 10, width: 100, height: 50 }]));
      const { doc: [row] } = wrap(doc, index, [key('a'), key('b'), key('c')], { boxes, whole: { width: 1000, height: 600 }, layout: 'UIListLayout', used: collectIds(doc) });
      const [layout, ...children] = row.children;
      expect([layout.direction, layout.padding]).toEqual(['Horizontal', '0, 10']);
      expect(children.map((child) => `${child.alias}${child.order}`)).toEqual(['b1', 'c2', 'a3']);
    });

    test('4.10 folders move and stack through what is in them', () => {
      const { doc, index, key } = open([
        { class: 'Folder', globalid: 'f', alias: 'folder', children: [{ class: 'Frame', globalid: 'a', alias: 'one' }, { class: 'script', globalid: 's', alias: 'logic', content: [] }] },
        { class: 'Frame', globalid: 'b', alias: 'two' }
      ]);
      expect(index.withPlace([key('f')])).toEqual([key('a')]);
      const [folder] = restack(doc, index, [key('f')], 'front');
      expect([folder.z_index, folder.children[0].z_index]).toEqual([undefined, '2']);
    });

    test('4.11 a hidden frame leaves hidden elements behind', () => {
      const { doc, index, key } = open([{ class: 'Frame', globalid: 'a', alias: 'dialog', visible: 'false', size: '{0, 200},{0, 100}', children: [{ class: 'Frame', globalid: 'b', alias: 'box' }] }]);
      expect(unwrap(doc, index, key('a'), new Map()).doc[0].visible).toBe('false');
    });
  });

  describe('5. Sizes', () => {
    test('5.1 reads and writes every way to give a size', () => {
      for (const node of [{ size: '{0.5, 10},{0, 40}' }, { size: 'auto' }, { size: 'auto_x', height: '0, 30' }, { size: 'auto_y', width: '1, 0' }]) {
        const { width, height, size } = sizeChanges(readSize(node));
        expect(JSON.parse(JSON.stringify({ size, width, height }))).toEqual(node);
      }
    });

    test('5.2 a relative size stays relative', () => {
      expect(growAxis({ scale: 0.5, offset: 0 }, 100, 1000)).toEqual({ scale: 0.6, offset: 0 });
      expect(growAxis({ scale: 0.5, offset: 10 }, 100, 1000)).toEqual({ scale: 0.5, offset: 110 });
      expect(growAxis({ scale: 0, offset: 10 }, -4, 1000)).toEqual({ scale: 0, offset: 6 });
    });

    test('5.3 writes numbers without noise', () => {
      expect([num(0.1 + 0.2), num(-0), num(-0.00001), num(NaN), num(12)]).toEqual(['0.3', '0', '0', '0', '12']);
    });

    test('5.4 knows what can hold other elements', () => {
      expect(holdsChildren({ class: 'Frame' })).toBe(true);
      expect(holdsChildren({ class: 'script' })).toBe(false);
      expect(classOf({ class: 'TextButton?link' }).name === classOf({ class: 'TextButton' }).name).toBe(false);
    });
  });

  describe('6. Problems', () => {
    test('6.1 finds what a problem is about', () => {
      const doc = page();
      expect(nodeAtPath(doc, '$[0].children[1].text').node).toBe(doc[0].children[1]);
      const { node, event, action } = nodeAtPath({ webcontent: doc }, '$.webcontent[2].content[0].actions[0].text[1].value');
      expect([node.globalid, event.globalid, action.globalid]).toEqual(['s', 'v', 'x']);
      expect(nodeAtPath(doc, '$[9].x[1]').node).toBe(null);
    });

    test('6.2 repairs what has one sensible repair', () => {
      const broken = [{ class: 'Frame', globalid: 'a', order: 5, visible: true, background_color: 'red', background_transparency: '50' }, { class: 'Frame', globalid: 'a' }, { class: 'Frame' }];
      const fixed = repair(broken);
      expect(broken[0].order).toBe(5);
      const { errors } = validateCatWeb(fixed);
      expect(errors.filter(canFix)).toEqual([]);
      expect(fixed[0].globalid).toBe('a');
      expect(new Set(fixed.map((node) => node.globalid)).size).toBe(3);
      expect([fixed[0].order, fixed[0].visible, fixed[0].background_color, fixed[0].background_transparency]).toEqual(['5', 'true', '#ff0000', '1']);
    });

    test('6.3 scripts follow an element whose ID was too long', () => {
      const doc = page();
      doc[0].children[1].globalid = 'long_title_id';
      doc[2].content[0].actions[0].text[1].value = 'long_title_id';
      doc[1].background_color = 'no color';
      const fixed = repair(doc);
      const id = fixed[0].children[1].globalid;
      expect(/^.{2,3}$/.test(id)).toBe(true);
      expect(fixed[2].content[0].actions[0].text[1].value).toBe(id);
      expect('background_color' in fixed[1]).toBe(false);
      expect(fixed[2].content[0].text[1].value).toBe('c');
    });

    test('6.4 repairs all it says it can in the example with mistakes', () => {
      const { errors } = validateCatWeb(PRELOADED_SAMPLES.invalid_examples);
      const left = validateCatWeb(repair(PRELOADED_SAMPLES.invalid_examples)).errors;
      expect(errors.some(canFix)).toBe(true);
      expect(left.filter(canFix)).toEqual([]);
      expect(left.length).toBe(errors.filter((problem) => !canFix(problem)).length);
    });

    test('6.5 an element keeps its ID when a block has the same one', () => {
      const site = { title: 'T', background: '#000000', webcontent: [
        { class: 'script', globalid: 's', content: [{ id: '1', globalid: 'e', text: ['When', { value: 'bt', t: 'object' }, 'pressed...'], actions: [{ id: '0', globalid: 'bt', text: ['Log', { value: 'x', t: 'any' }] }] }] },
        { class: 'TextButton', globalid: 'bt', font_size: 20 }
      ] };
      const fixed = repair(site);
      expect([fixed.webcontent[1].globalid, fixed.webcontent[1].font_size, 'favicon' in fixed]).toEqual(['bt', '20', false]);
      expect(fixed.webcontent[0].content[0].actions[0].globalid === 'bt').toBe(false);
      expect(validateCatWeb(fixed).errors).toEqual([]);
    });

    test('6.6 knows which keys an element may have', () => {
      const codes = (node) => validateCatWeb([node]).errors.map((problem) => `${problem.code} ${problem.path.split('.').pop()}`);
      expect(codes({ class: 'Folder', globalid: 'f', alias: 'x', children: [], position: '{0,0},{0,0}' })).toEqual(['UNKNOWN_PROPERTY position']);
      expect(codes({ class: 'Frame', globalid: 'f', padding: '0,8' })).toEqual(['UNKNOWN_PROPERTY padding']);
      expect(codes({ class: 'script', globalid: 'f', running: 'true', content: [] })).toEqual([]);
      expect(codes({ class: 'ImageLabel', globalid: 'f', image: 'rbxassetid://1', visible: 'false', attributes: [{ name: { value: '1' }, value: { value: '2' } }] })).toEqual([]);
      const [folder] = repair([{ class: 'Folder', globalid: 'f', position: '{0,0},{0,0}', visible: 'false' }]);
      expect(folder).toEqual({ class: 'Folder', globalid: 'f' });
    });

    test('6.7 gradients start at 0, end at 1 and are in order', () => {
      const gradient = (text) => [{ class: 'UIGradient', globalid: 'g', gradient_color: text }];
      const codes = (text) => validateCatWeb(gradient(text)).errors.map((problem) => problem.code);
      expect(codes('[[0,"ff0000"],[1,"0000ff"]]')).toEqual([]);
      for (const text of ['[[0.1,"ff0000"],[1,"0000ff"]]', '[[0,"ff0000"],[0.7,"00ff00"],[0.5,"00ff00"],[1,"0000ff"]]', '[[0,"ff0000"]]', 'red']) expect(codes(text)).toEqual(['INVALID_SEQUENCE']);
      expect(repair(gradient('[[0.7,"ff0000"],[0.5,"00ff00"]]'))[0].gradient_color).toBe('[[0,"00ff00"],[0.5,"00ff00"],[0.7,"ff0000"],[1,"ff0000"]]');
      expect('gradient_color' in repair(gradient('red'))[0]).toBe(false);
    });

    test('6.8 only offers a repair where there is one', () => {
      const fixable = (node) => validateCatWeb([{ class: 'TextLabel', globalid: 'a', ...node }]).errors.map(canFix);
      expect([fixable({ align_x: 'left' }), fixable({ align_x: 'Middle' }), fixable({ background_transparency: 'x' }), fixable({ font_weight: 'light' })]).toEqual([[true], [false], [false], [true]]);
    });
  });

  describe('7. Templates', () => {
    const references = (nodes) => {
      const { index } = open(nodes);
      const missing = [];
      for (const script of index.scripts) for (const event of script.content) for (const block of [event, ...event.actions]) for (const slot of slotsOf(block)) if (slotKind(block, slot) === 'object' && slot.value && !/[{(]/.test(slot.value) && !index.byId.has(slot.value)) missing.push(slot.value);
      return missing;
    };

    test('7.1 every site is valid and its scripts find their elements', () => {
      for (const { id } of SITES) {
        const site = makeSite(id);
        const { errors } = validateCatWeb(site);
        expect(errors.map((problem) => `${id}: ${problem.code} ${problem.path}`)).toEqual([]);
        expect(references(site.webcontent)).toEqual([]);
      }
    });

    test('7.2 every element, layout and building block is valid, also twice', () => {
      for (const { id, make } of [...ELEMENTS, ...LAYOUTS, ...COMPONENTS]) {
        const used = new Set();
        const nodes = () => [make({ dark: true })].flat();
        const first = instantiate(nodes(), { used });
        const second = instantiate(nodes(), { used, names: new DocumentIndex(first).byAlias.keys() });
        const both = [...first, ...second];
        const { errors } = validateCatWeb(both);
        expect(errors.map((problem) => `${id}: ${problem.code} ${problem.path}`)).toEqual([]);
        expect(references(both)).toEqual([]);
        const names = [...new DocumentIndex(both).byAlias.values()].filter((list) => list.length > 1).map((list) => list[0].alias);
        expect(names).toEqual([]);
      }
    });
  });
});
