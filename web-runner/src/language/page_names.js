/**
 * What elements and their keys are called in page code.
 *
 * Every class and every key of the JSON works under its own name, too. The short names are
 * only added, so nobody has to unlearn anything.
 */

import { baseClass, hasPropertyKey } from '../properties.js';
import { CLASSES, MODIFIERS, keysOf, takesKey } from '../model/element_schema.js';
import { suggest } from '../scripting/code_compiler.js';

/** Short name -> class. The first name of a class is the one that gets written. */
export const SHORT_CLASSES = {
  Text: 'TextLabel', Button: 'TextButton', Input: 'TextBox', Image: 'ImageLabel', Scroll: 'ScrollingFrame',
  Link: 'TextButton?link', ImageLink: 'ImageButton?link', Donate: 'TextButton?transfer', ImageDonate: 'ImageButton?transfer',
  Item: 'TextButton?avataritem', ImageItem: 'ImageButton?avataritem',
  Corner: 'UICorner', Stroke: 'UIStroke', Shadow: 'UIShadow', Gradient: 'UIGradient', Padding: 'UIPadding', List: 'UIListLayout', Grid: 'UIGridLayout',
  AspectRatio: 'UIAspectRatioConstraint', SizeLimits: 'UISizeConstraint', TextSizeLimits: 'UITextSizeConstraint', FlexItem: 'UIFlexItem'
};
const SHORT_OF = new Map(Object.entries(SHORT_CLASSES).map(([name, cls]) => [cls, name]));

/** What people know from other languages. */
const FOREIGN_CLASSES = {
  div: 'Frame', section: 'Frame', box: 'Frame', container: 'Frame', view: 'Frame', card: 'Frame', row: 'Frame(layout=row)', column: 'Frame(layout=column)',
  span: 'Text', p: 'Text', h1: 'Text', h2: 'Text', h3: 'Text', label: 'Text', textlabel: 'Text', heading: 'Text', title: 'Text',
  img: 'Image', picture: 'Image', icon: 'Image', a: 'Link', textarea: 'Input(multiline=true)', textinput: 'Input', textbox: 'Input', btn: 'Button',
  scrollframe: 'Scroll', scrollview: 'Scroll', scrollarea: 'Scroll', border: 'the value stroke=(#27272a, 1)', outline: 'the value stroke=(#27272a, 1)'
};

/** Keys with a shorter name, for every class that has them. */
const SHORT_KEYS = { fill: 'background_color', clip: 'canvas', layer: 'z_index', image: 'image_id', weight: 'font_weight' };
const SHORT_KEY_OF = new Map(Object.entries(SHORT_KEYS).map(([name, key]) => [key, name]));

/** The same where it depends on the class. */
const KEYS_BY_CLASS = {
  UIStroke: { color: 'stroke_color', thickness: 'stroke_thickness', transparency: 'stroke_transparency', mode: 'stroke_mode', type: 'stroke_type', side: 'stroke_position', offset: 'stroke_offset' },
  UIShadow: { color: 'shadow_color', transparency: 'shadow_transparency', offset: 'shadow_offset', spread: 'shadow_spread', blur: 'blur_radius' },
  UIGradient: { colors: 'gradient_color', transparency: 'gradient_transparency', offset: 'gradient_offset', angle: 'rotation' },
  UIListLayout: { gap: 'padding' },
  UIGridLayout: { gap: 'padding', cell: 'size' },
  UISizeConstraint: { min: 'min_size', max: 'max_size' },
  UITextSizeConstraint: { min: 'min_text_size', max: 'max_text_size' },
  UIFlexItem: { mode: 'flex_mode', grow: 'grow_ratio', shrink: 'shrink_ratio' }
};
const TEXT_KEYS = { color: 'font_color' };
const IMAGE_KEYS = { color: 'image_color' };
const BY_CLASS = { ...KEYS_BY_CLASS, TextLabel: TEXT_KEYS, TextButton: TEXT_KEYS, TextBox: TEXT_KEYS, ImageLabel: IMAGE_KEYS, ImageButton: IMAGE_KEYS };
const BY_CLASS_OF = new Map(Object.entries(BY_CLASS).map(([cls, keys]) => [cls, new Map(Object.entries(keys).map(([name, key]) => [key, name]))]));

/** Values of an element that become elements inside of it, or several keys. See page_compiler.js. */
export const EXTRAS = ['corner', 'stroke', 'padding', 'gradient', 'aspect', 'layout', 'gap', 'align', 'spread', 'cell', 'wrap_list'];
/** Those need `layout` beside them. */
export const LAYOUT_EXTRAS = ['gap', 'spread', 'cell', 'wrap_list'];

const FOREIGN_KEYS = {
  margin: 'CatWeb has no margin. Use gap and padding on the element around it',
  border: 'Write stroke=(#27272a, 1)', outline: 'Write stroke=(#27272a, 1)', border_color: 'Write stroke=(#27272a, 1)', border_width: 'Write stroke=(#27272a, 1)',
  border_radius: 'Write corner=12', radius: 'Write corner=12', rounded: 'Write corner=12',
  background: 'Write fill=#18181b', bg: 'Write fill=#18181b', bg_color: 'Write fill=#18181b',
  text_color: 'Write color=#ffffff', text_size: 'Write font_size=16', text_align: 'Write align=center',
  opacity: 'Write background_transparency, font_transparency or image_transparency. 0 is opaque and 1 is invisible',
  transparency: 'Write background_transparency, font_transparency or image_transparency',
  shadow: 'Put an element inside: Shadow(color=#000000, transparency=0.6, offset=(0, 8), blur=24)',
  layout_order: 'The key is called order. In a layout it is counted for you', anchor_point: 'The key is called anchor', cell_size: 'Write cell=(160, 120) beside layout=grid',
  justify: 'Write spread=between or align=center', justify_content: 'Write spread=between or align=center', align_items: 'Write align=center', flex_direction: 'Write layout=row or layout=column',
  display: 'Write layout=row, layout=column or layout=grid', overflow: 'Use clip=true, or Scroll instead of Frame to scroll',
  min_width: 'Put an element inside: SizeLimits(min=(320, 0))', max_width: 'Put an element inside: SizeLimits(max=(1200, inf))',
  min_height: 'Put an element inside: SizeLimits(min=(0, 200))', max_height: 'Put an element inside: SizeLimits(max=(inf, 600))',
  onclick: 'Use a script: when page.name.pressed:', on_click: 'Use a script: when page.name.pressed:', font_family: 'The key is called font', src: 'Write image=16944769468',
  hidden: 'Write visible=false', z: 'Write layer=2', x: 'Write position=(x, y)', y: 'Write position=(x, y)'
};

/** How somebody may want to switch a script off. */
const FOREIGN_SCRIPT_KEYS = Object.fromEntries(['disabled', 'disable', 'off', 'on', 'active', 'inactive', 'enable'].map((name) => [name, 'Write enabled=false to switch the script off']));

const withoutPrototype = (table) => Object.setPrototypeOf(table, null);
[SHORT_CLASSES, FOREIGN_CLASSES, SHORT_KEYS, FOREIGN_KEYS, FOREIGN_SCRIPT_KEYS, BY_CLASS, ...Object.values(BY_CLASS)].forEach(withoutPrototype);

/** The class behind a name, or null. */
export function classFromCode(name) {
  return SHORT_CLASSES[name] ?? (CLASSES[name] || MODIFIERS[name] ? name : null);
}

export const classToCode = (cls) => SHORT_OF.get(cls) ?? cls;

export function unknownClass(name, components) {
  const known = FOREIGN_CLASSES[name.toLowerCase()];
  if (known) return `There is no element “${name}”. Use ${known}`;
  const names = [...components, ...Object.keys(SHORT_CLASSES), ...Object.keys(CLASSES), ...Object.keys(MODIFIERS)];
  return `There is no element or component “${name}”.${suggest(name, names)}`;
}

/** Is it an element, and not something that changes the element around it? */
const isVisual = (cls) => Boolean(CLASSES[cls]) && cls !== 'script' && cls !== 'Folder';

/**
 * The key behind a name.
 * @returns {{ key: string, extra?: boolean }|{ problem: string }}
 */
export function keyFromCode(cls, name) {
  const node = { class: cls };
  if (isVisual(cls) && EXTRAS.includes(name)) return { key: name, extra: true };
  if (name === 'align' && MODIFIERS[cls]?.layout) return { key: name, extra: true };
  if (name === 'attributes' && isVisual(cls)) return { key: name };
  const key = BY_CLASS[baseClass(node)]?.[name] ?? (SHORT_KEYS[name] && takesKey(node, SHORT_KEYS[name]) ? SHORT_KEYS[name] : name);
  if (['class', 'globalid', 'children', 'content', 'running'].includes(key)) return { problem: key === 'globalid' ? 'The ID is made for you. Write id="ab" if you need a certain one' : `“${key}” can’t be written as a value` };
  if (isVisual(cls) || MODIFIERS[cls] || cls === 'script') {
    if (keysOf(cls).includes(key) || (key === 'visible' && isVisual(cls)) || (key !== 'alias' && hasPropertyKey(node, key))) return { key };
  }
  if (cls === 'script' && FOREIGN_SCRIPT_KEYS[name]) return { problem: `“${name}” doesn’t exist. ${FOREIGN_SCRIPT_KEYS[name]}` };
  if (FOREIGN_KEYS[name] && isVisual(cls)) return { problem: `“${name}” doesn’t exist. ${FOREIGN_KEYS[name]}` };
  const names = [...keysOf(cls), ...Object.keys(BY_CLASS[baseClass(node)] ?? {}), ...Object.keys(SHORT_KEYS).filter((short) => takesKey(node, SHORT_KEYS[short])), ...(isVisual(cls) ? EXTRAS : []), 'name', 'id'];
  return { problem: `${classToCode(cls)} has no “${name}”.${suggest(name, names)}` };
}

export const keyToCode = (cls, key) => BY_CLASS_OF.get(baseClass({ class: cls }))?.get(key) ?? SHORT_KEY_OF.get(key) ?? key;
