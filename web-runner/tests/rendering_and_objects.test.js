/**
 * What real CatWeb sites need from the runner: Roblox geometry, live changes to rendered
 * elements, duplicates, tweens, protected functions, value conversions and the validator's
 * tolerance for exports of the game.
 */

import { describe, test, expect } from './harness.js';
import { ANY, OBJ, P, V, act, defineFunction, end, event, getProperty, onLoad, open, pause, script, setProperty, setVar } from './blocks.js';
import { measureElement, snippetBackground } from '../src/elements.js';
import { getProceduralAssetBadgeSvg, resolveRobloxAsset } from '../src/assets.js';
import { anchorToCss } from '../src/coordinates.js';
import { ease, interpolate } from '../src/tween.js';
import { AudioPlayer } from '../src/audio_player.js';
import { findProperty } from '../src/properties.js';
import { captureCanvasImage } from '../src/api_protocol.js';
import { validateCatWeb } from '../src/validator.js';
import {
  formatDate, hexToRgb, hsvToRgb, keyMatches, parseTemplate, rgbToHex, rgbToHsv, robloxKeyName, toHexColor, toNumberIfNumeric
} from '../src/script_values.js';

describe('Rendering: Roblox geometry', () => {
  test('elements turn around their centre, whatever their anchor', () => {
    expect(anchorToCss('0,0', 30).transformOrigin).toBe('50% 50%');
    expect(anchorToCss('1,1', 30).transform).toContain('rotate(30deg)');
  });

  test('a Folder is invisible but its children are drawn', () => {
    const { find } = open([{ class: 'Folder', globalid: 'fo', children: [{ class: 'Frame', globalid: 'fr', size: '{0,10},{0,10}' }] }]);
    expect(find('fo').style.display).toBe('contents');
    expect(find('fr').style.width).toContain('10px');
  });

  test('globalids with quotes, backslashes and control characters can be used', () => {
    for (const id of ['a"', '\\4', "']", 'x\u0007']) {
      const { rt, page } = open([
        { class: 'TextLabel', globalid: id, text: 'old' },
        script('s1', onLoad(setProperty('Text', id, 'new')))
      ]);
      expect(rt.getVariable('missing')).toBe(0);
      expect(page.textContent).toBe('new');
    }
  });

  test('measureElement calculates UDim2 elements like AbsolutePosition and AbsoluteSize', () => {
    const { page, find } = open([{
      class: 'Frame', globalid: 'f1', size: '{0.5,0},{0.5,0}', position: '{0,100},{0,50}',
      children: [
        { class: 'UIPadding', left: '0,10', right: '0,10', top: '0,0', bottom: '0,0' },
        { class: 'Frame', globalid: 'f2', size: '{0.5,0},{0,20}', position: '{1,0},{0.5,0}', anchor: '1,0.5' }
      ]
    }]);
    page.offsetWidth = 1000;
    page.offsetHeight = 800;
    expect(measureElement(find('f1'), page)).toEqual({ x: 100, y: 50, width: 500, height: 400 });
    // The padding leaves 480px: 240 wide, right edge at 100 + 10 + 480
    expect(measureElement(find('f2'), page)).toEqual({ x: 350, y: 240, width: 240, height: 20 });
  });

  test('sizes below 0 are kept, and texts are drawn from the other side', () => {
    const { page, find } = open([{ class: 'TextLabel', globalid: 't1', text: 'x', size: '{0,50},{-0.5,0}', position: '{0,10},{1,0}', anchor: '0,0.25' }]);
    page.offsetWidth = 1000;
    page.offsetHeight = 800;
    expect(measureElement(find('t1'), page)).toEqual({ x: 10, y: 900, width: 50, height: -400 });
    // From 900 up to 500: 800 less 75% of 400
    expect(find('t1').style.height).toContain('50%');
    expect(find('t1').style.transform).toBe('translate(0%, -75%)');
  });

  test('an aspect ratio is measured without rounding', () => {
    const { page, find } = open([{ class: 'Frame', globalid: 'f1', size: '{0.5,0},{0.3,0}', children: [{ class: 'UIAspectRatioConstraint', globalid: 'ua', ratio: '1.5' }] }]);
    page.offsetWidth = 1001;
    page.offsetHeight = 801;
    const { width, height } = measureElement(find('f1'), page);
    expect([width.toFixed(3), height.toFixed(3)]).toEqual(['360.450', '240.300']);
  });

  test('asset IDs cannot smuggle markup into the page', () => {
    const svg = getProceduralAssetBadgeSvg('"><img src=x onerror=alert(1)>');
    expect(svg).not.toContain('<img');
    expect(svg).not.toContain('onerror=');
    expect(resolveRobloxAsset('avatar:1').content).toContain('cw-asset-avatar');
  });

  test('a snippet with dark text on nothing gets a white canvas', () => {
    expect(snippetBackground([{ class: 'TextLabel', text: 'Hi', font_color: '#000000', background_transparency: '1' }])).toBe('#ffffff');
    expect(snippetBackground([{ class: 'TextLabel', text: 'Hi', font_color: '#ffffff', background_transparency: '1' }])).toBe('#0f0f11');
  });

  test('the SVG export scales the page to the wanted size and keeps its colour', async () => {
    const { page } = open([{ class: 'TextLabel', globalid: 't1', text: 'Hello' }]);
    const image = await captureCanvasImage(page, { format: 'svg', width: 960, height: 540 });
    const svg = Buffer.from(image.dataUrl.split(',')[1], 'base64').toString('utf8');
    expect(svg).toContain('width="960" height="540" viewBox="0 0 1920 1080"');
    expect(svg).toContain('background-color:#000000');
  });
});

describe('Scripts: objects', () => {
  test('Set property changes the rendered element, Get property reads it back', async () => {
    const { rt, find, finished } = open([
      { class: 'Frame', globalid: 'f1', background_color: '#000000', size: '{0,10},{0,10}' },
      script('s1', onLoad(
        setProperty('Background Color', 'f1', '#ff0000'),
        setProperty('Size', 'f1', '{0,50},{0,60}'),
        getProperty('Size', 'f1', '1')
      ))
    ]);
    await finished;
    expect(find('f1').style.backgroundColor).toBe('#ff0000');
    expect(find('f1').style.height).toContain('60px');
    expect(rt.getVariable('1')).toBe('{0, 50},{0, 60}');
  });

  test('a second point in a number is ignored, also from a script', async () => {
    const { rt, logs, finished } = open([
      { class: 'Frame', globalid: 'f1' },
      script('s1', onLoad(setProperty('Position', 'f1', '{0.5.0, 0},{0.7, 0}'), getProperty('Position', 'f1', '1')))
    ]);
    await finished;
    expect(rt.getVariable('1')).toBe('{0.5, 0},{0.7, 0}');
    expect(logs.length).toBe(0);
  });

  test('a property the class does not have is an error, and protected functions catch it', async () => {
    const { rt, logs, finished } = open([
      { class: 'Frame', globalid: 'f1' },
      script('s1',
        defineFunction('probe', [], getProperty('Text', 'f1', '9'), act(115, 'Return', ANY('has text'))),
        onLoad(
          act(134, 'Run function protected', P('probe', 'string', 'function'), P([], 'tuple'), '→', P('1', 'string', 'success_variable?'), P('2', 'string', 'variable?')),
          act(92, 'If', V('1'), 'exists'), setVar('3', 'went on'), end(),
          getProperty('Text', 'f1', '4'),
          setVar('5', 'not reached')
        ))
    ]);
    await finished;
    expect(rt.getVariable('1')).toBe('false');
    expect(rt.getVariable('3')).toBe('went on');
    expect(rt.getVariable('5')).toBe(0);
    expect(logs.filter((l) => l.level === 'error').length).toBe(1);
  });

  test('duplicates get their own IDs, elements and scripts', async () => {
    const { rt, find, page, finished } = open([
      {
        class: 'Frame', globalid: 'f1',
        children: [
          { class: 'TextLabel', globalid: 't1', text: 'template' },
          script('s2', onLoad(act(12, 'Increase', V('9'), 'by', P('1', 'number')), setProperty('Text', 't1', 'started')))
        ]
      },
      script('s1', onLoad(act(49, 'Duplicate', OBJ('f1'), '→', V('1')), setProperty('Position', '{1}', '{0,7},{0,0}')))
    ]);
    await finished;
    await pause(80); // scripts of a duplicate start in the next frame
    const copy = rt.getVariable('1');
    expect(copy).not.toBe('f1');
    expect(find(copy).style.left).toContain('7px');
    expect(find('f1').style.left || '').not.toContain('7px');
    expect(rt.getVariable('9')).toBe(2);
    expect(page.querySelectorAll('.cw-textlabel').map((el) => el.textContent)).toEqual(['started', 'started']);
    rt.stop();
  });

  test('Tween property arrives at its goal', async () => {
    const { rt, find } = open([
      { class: 'Frame', globalid: 'f1', position: '{0,0},{0,0}' },
      script('s1', onLoad(act(88, 'Tween', P('Position', 'string', 'property'), 'of', OBJ('f1'), 'to', ANY('{0,100},{0,0}'),
        '-', P('0.15', 'number', 'time'), P('Linear', 'string', 'style'), P('Out', 'string', 'direction'))))
    ]);
    await pause(60);
    const halfway = parseFloat(/([\d.]+)px/.exec(find('f1').style.left)[1]);
    expect(halfway > 0 && halfway < 100).toBe(true);
    await pause(200);
    expect(find('f1').style.left).toContain('100px');
    rt.stop();
  });

  test('a function that starts itself twice in the background keeps one loop going', async () => {
    const start = () => act(133, 'Run function in background', P('loop', 'string', 'function'), P([], 'tuple'));
    const { rt } = open([script('s1',
      defineFunction('loop', [], act(12, 'Increase', V('1'), 'by', P('1', 'number')), start(), start()),
      onLoad(start())
    )]);
    await pause(150);
    const rounds = rt.getVariable('1');
    expect(rounds > 2 && rounds < 1000).toBe(true); // one round per frame instead of 2, 4, 8, …
    rt.stop();
  });
});

describe('Scripts: missing functions', () => {
  test('Run function (132) stops the event, the older block (87) only warns', async () => {
    const call = (id) => act(id, 'Run function', P('nope', 'string', 'function'), P([], 'tuple'));
    const { rt, logs, finished } = open([script('s1',
      onLoad(call(87), setVar('1', 'went on')),
      onLoad(call(132), setVar('2', 'went on'))
    )]);
    await finished;
    expect(rt.getVariable('1')).toBe('went on');
    expect(rt.getVariable('2')).toBe(0);
    expect(logs.map((l) => l.level).sort()).toEqual(['error', 'warn']);
  });
});

describe('Scripts: values', () => {
  test('a text is read once, so braces inside of braces stay', async () => {
    expect(parseTemplate('a{b}c').length).toBe(3);
    const { rt, finished } = open([script('s1', onLoad(
      setVar('i', '2'),
      act(57, 'Split', P('x,y,z'), P(','), '→', P('list', 'string', 'table')),
      setVar('1', 'entry {list.{i}}')
    ))]);
    await finished;
    expect(rt.getVariable('1')).toBe('entry {list.2}');
  });

  test('text that only looks like a number keeps its form', () => {
    expect(toNumberIfNumeric('42')).toBe(42);
    expect(toNumberIfNumeric('007')).toBe('007');
    expect(toNumberIfNumeric('1.50')).toBe('1.50');
  });

  test('colours convert both ways', () => {
    expect(hexToRgb('#0af')).toEqual([0, 170, 255]);
    expect(rgbToHex(hsvToRgb(rgbToHsv([12, 200, 99])))).toBe('#0cc863');
    expect(toHexColor('240,240,240')).toBe('#f0f0f0');
  });

  test('dates use the tokens of the game', () => {
    const date = new Date(2026, 0, 5, 15, 4, 9);
    expect(formatDate(date, 'YYYY-MM-DD HH:mm:ss')).toBe('2026-01-05 15:04:09');
    expect(formatDate(date, 'dddd, MMMM D')).toBe('Monday, January 5');
  });

  test('keys have their Roblox names', () => {
    expect(robloxKeyName({ key: '1', code: 'Digit1' })).toBe('One');
    expect(robloxKeyName({ key: ' ', code: 'Space' })).toBe('Space');
    expect(keyMatches('w', { key: 'W', code: 'KeyW' })).toBe(true);
    expect(keyMatches('w', { key: 's', code: 'KeyS' })).toBe(false);
  });

  test('easing starts at 0, ends at 1, and follows its direction', () => {
    for (const style of ['Linear', 'Quad', 'Bounce', 'Elastic', 'Back']) {
      expect(ease(0, style, 'InOut')).toBe(0);
      expect(ease(1, style, 'InOut')).toBe(1);
    }
    expect(ease(0.5, 'Quad', 'In')).toBe(0.25);
    expect(ease(0.5, 'Quad', 'Out')).toBe(0.75);
    expect(interpolate('color', '#000000', '#ffffff')(0.5)).toBe('#808080');
    expect(interpolate('udim2', '{0,0},{0,0}', '{1,10},{0,0}')(0.5)).toBe('{0.5, 5},{0, 0}');
    expect(interpolate('number', '0', 'abc')).toBeNull();
  });

  test('sounds can be paused, resumed and stopped', () => {
    let time = 0;
    const audio = new AudioPlayer({ isAudible: () => false, now: () => time });
    const handle = audio.play('123', true);
    time = 5;
    audio.pause(handle);
    time = 9;
    audio.resume(handle);
    time = 10;
    audio.pause(handle);
    expect(audio.has(handle)).toBe(true);
    audio.stop(handle);
    expect(audio.has(handle)).toBe(false);
  });

  test('property names depend on the class', () => {
    expect(findProperty('Text', { class: 'TextLabel' }).property.key).toBe('text');
    expect(findProperty('Text', { class: 'Frame' }).property).toBeNull();
    expect(findProperty('Image Id', { class: 'ImageLabel' }).property.key).toBe('image_id');
    expect(findProperty('No Such Thing', { class: 'Frame' }).known).toBe(false);
  });
});

describe('Objects: what the templates showed in the game', () => {
  const elements = [{ class: 'Frame', globalid: 'fr', alias: 'box', children: [
    { class: 'TextLabel', globalid: 'tl', alias: 'label', text: '' },
    { class: 'script', globalid: 'si', alias: 'inner', enabled: 'true', content: [] }
  ] }];

  test('the element in a variable needs braces', async () => {
    const run = (target) => open([...elements, script('s1', onLoad(act(97, 'Get parent of', OBJ('tl'), '→', V('1')), setProperty('Rotation', target, '5'), setVar('2', 'done')))]);
    expect(run('{1}').rt.getVariable('2')).toBe('done');
    const { rt, logs, finished } = run('1');
    await finished;
    expect(rt.getVariable('2')).toBe(0);
    expect(logs.filter((entry) => entry.level === 'error').map((entry) => entry.message)).toEqual(['Set property: write {1} for the element in the variable 1.']);
  });

  test('scripts count as objects, a sound shows as <object>, an empty text is empty', () => {
    const { rt } = open([...elements, script('s1', onLoad(
      act(102, 'Get descendants of', OBJ('Page'), '→', V('1')), act(59, 'Get length of', P('1', 'string', 'array'), '→', V('2')),
      act(99, 'Find child named', P('inner'), 'in', OBJ('fr'), '→', V('3')), setVar('4', '{3}'),
      act(5, 'Play audio', { value: '1', t: 'string', l: 'id' }, '→', { value: '5', t: 'string', l: 'variable?' }), setVar('6', '<{5}>'),
      getProperty('Text', 'tl', '7'), setVar('8', '<{7}>')
    ))]);
    expect(['2', '4', '6', '8'].map((name) => String(rt.getVariable(name)))).toEqual(['4', 'si', '<<object>>', '<>']);
  });
});

describe('Validator: exports of the game are valid', () => {
  const site = (webcontent, extra = { favicon: '1', title: 't' }) => ({ ...extra, background: '#000000', webcontent });
  const codes = (list) => list.map((e) => e.code);

  test('comment blocks, older blocks and the older event', () => {
    const doc = site([script('s1',
      onLoad(act(124, P('a note')), act(6, 'Set audio volume to', P('1', 'number')), act(61, 'Iterate through', V('1'), '({index},{value})'), end(), act(86, 'math', P('abs'), V('1'))),
      event(4, ['When global message received...'])
    )]);
    expect(codes(validateCatWeb(doc).errors)).toEqual([]);
  });

  test('IDs with one or control characters, a missing title, clamped transparency', () => {
    const result = validateCatWeb(site([
      { class: 'Frame', globalid: '\u0011i', background_transparency: '45' },
      { class: 'TextLabel', globalid: 'V', font_weight: 'Light' },
      script('s1', onLoad(setProperty('Text', 'V', 'x')))
    ], {}));
    expect(codes(result.errors)).toEqual([]);
    expect(codes(result.warnings)).toContain('MISSING_ROOT_KEY');
    expect(codes(result.warnings)).toContain('INVALID_TRANSPARENCY');
  });

  test('blocks that share an ID are a warning, elements that share one an error', () => {
    const twice = () => ({ ...setVar('1', 'x'), globalid: 'dd' });
    const blocks = validateCatWeb(site([script('s1', onLoad(twice(), twice()))]));
    expect(blocks.valid).toBe(true);
    expect(codes(blocks.warnings)).toContain('DUPLICATE_GLOBALID');
    const elements = validateCatWeb(site([{ class: 'Frame', globalid: 'f1' }, { class: 'Frame', globalid: 'f1' }]));
    expect(codes(elements.errors)).toEqual(['DUPLICATE_GLOBALID']);
  });

  test('descriptive IDs are still refused, and a script cannot use the ID of a block as an object', () => {
    expect(codes(validateCatWeb(site([{ class: 'Frame', globalid: 'my_frame' }])).errors)).toEqual(['INVALID_GLOBALID_FORMAT']);
    const wait = { ...act(3, 'Wait', P('1', 'number'), 'seconds'), globalid: 'ww' };
    expect(codes(validateCatWeb(site([script('s1', onLoad(wait, setProperty('Text', 'ww', 'x')))])).errors)).toEqual(['UNRESOLVED_OBJECT_REFERENCE']);
  });

  test('a variable name is reported once, not once per use', () => {
    const result = validateCatWeb(site([script('s1', onLoad(setVar('speed', '1'), setVar('speed', '2'), setVar('speed', '3')))]));
    expect(codes(result.warnings).filter((c) => c === 'POTENTIAL_MODERATION_VARIABLE').length).toBe(1);
  });
});
