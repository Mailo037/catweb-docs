/**
 * What CatWeb elements are made of: which keys each class has, how they are edited and what
 * a new one looks like (game/UIGPT.md, §5 to §7, plus the keys real exports use).
 *
 * The import refuses unknown keys, so everything the editor writes comes from these tables.
 */

import { VALID_VALUES } from '../allowed_values.js';
import { baseClass, hasPropertyKey } from '../properties.js';

/* ============================================================
 * FIELDS
 * ============================================================ */

/**
 * type: text, lines, number, percent (0-1 shown as 0-100 %), degrees, boolean, choice, color,
 *       udim, udim2, vector2, anchor, size, canvas, font, textsize, image, url, gradient,
 *       fade, limits
 * fallback: what the game uses while the key is missing
 */
const field = (label, type, fallback = '', more = {}) => ({ label, type, fallback, ...more });
const choice = (label, options, fallback, more) => field(label, 'choice', fallback, { options, ...more });

export const FIELDS = {
  // Place and size
  position: field('Position', 'udim2', '{0, 0},{0, 0}'),
  size: field('Size', 'size', '{0, 100},{0, 100}'),
  width: field('Width', 'udim', '0, 0'),
  height: field('Height', 'udim', '0, 0'),
  anchor: field('Anchor', 'anchor', '0, 0'),
  rotation: field('Rotation', 'degrees', '0'),
  z_index: field('Layer', 'number', '0', { step: 1, hint: 'Higher layers are in front' }),
  order: field('Order', 'number', '0', { step: 1, hint: 'Place in a list or grid' }),
  canvas: field('Clip content', 'boolean', 'false', { hint: 'Cut off what sticks out' }),
  visible: field('Visible', 'boolean', 'true'),

  // Fill
  background_color: field('Fill', 'color', '#ffffff', { alpha: 'background_transparency' }),
  background_transparency: field('Fill transparency', 'percent', '0'),
  auto_color: field('Darken on hover', 'boolean', 'true'),

  // Text
  text: field('Text', 'lines', 'Text'),
  rich: field('Formatting', 'boolean', 'false', { hint: 'Read <b>, <i>, <u> and <font color="#4e9bff"> in the text' }),
  font: field('Font', 'font', 'SourceSans'),
  font_size: field('Size', 'textsize', '14'),
  font_weight: choice('Weight', VALID_VALUES.font_weight, 'Regular'),
  font_style: choice('Style', VALID_VALUES.font_style, 'Normal'),
  font_color: field('Color', 'color', '#000000', { alpha: 'font_transparency' }),
  font_transparency: field('Text transparency', 'percent', '0'),
  align_x: choice('Align', VALID_VALUES.align_x, 'Left', { icons: ['align-left', 'align-center', 'align-right'] }),
  align_y: choice('Align vertically', VALID_VALUES.align_y, 'Top', { icons: ['align-top', 'align-middle', 'align-bottom'] }),
  line_height: field('Line height', 'number', '1', { step: 0.1, min: 0 }),
  wrap: field('Wrap lines', 'boolean', 'true'),
  truncate: choice('Cut off', VALID_VALUES.truncate, 'AtEnd', { names: { AtEnd: 'With …', None: 'Never', SplitWord: 'Split words' } }),

  // Text box
  placeholder: field('Placeholder', 'text', ''),
  placeholder_color: field('Placeholder color', 'color', '#b2b2b2'),
  editable: field('Editable', 'boolean', 'true'),
  multiline: field('Several lines', 'boolean', 'false'),

  // Images
  image_id: field('Image', 'image', ''),
  image_color: field('Tint', 'color', '#ffffff', { alpha: 'image_transparency' }),
  image_transparency: field('Image transparency', 'percent', '0'),
  scale_type: choice('Fit', VALID_VALUES.scale_type, 'Stretch'),
  resample_mode: choice('Scaling', VALID_VALUES.resample_mode, 'Default', { names: { Default: 'Smooth', Pixelated: 'Pixelated' } }),
  tile_size: field('Tile size', 'udim2', '{0.1, 0},{0.1, 0}', { when: (node) => node.scale_type === 'Tile' }),
  slice_center: field('Slice', 'text', '', { hint: 'The part that stretches: left, top, right and bottom edge in pixels', placeholder: '128, 128, 128, 128', when: (node) => node.scale_type === 'Slice' }),

  // Scrolling
  canvassize: field('Content size', 'canvas', '{0, 0},{0, 0}'),
  scrollbar_thickness: field('Scrollbar', 'number', '12', { step: 1, min: 0, unit: 'px' }),
  scrollbar_color: field('Scrollbar color', 'color', '#000000', { alpha: 'scrollbar_transparency' }),
  scrollbar_transparency: field('Scrollbar transparency', 'percent', '0.5'),
  scrollbar_top_image_id: field('Scrollbar top image', 'image', ''),
  scrollbar_mid_image_id: field('Scrollbar middle image', 'image', ''),
  scrollbar_bottom_image_id: field('Scrollbar bottom image', 'image', ''),

  // Links and products
  href: field('Goes to', 'url', '', { placeholder: 'mysite.rbx/page' }),
  new_tab: field('New tab', 'boolean', 'false'),
  product: field('Product ID', 'text', ''),
  product_type: choice('Product type', VALID_VALUES.product_type, 'Product', { names: { GamePass: 'Game pass', Asset: 'Asset', Product: 'Product' } }),
  thanks_href: field('After buying', 'url', '', { placeholder: 'mysite.rbx/thanks' }),
  robux_amount: field('Robux', 'number', '50', { step: 1, min: 1 }),
  transfer_id: field('Identifier', 'text', '', { hint: 'Tells your scripts which donation it was' }),

  // Behaviour
  tooltip: field('Tooltip', 'text', ''),
  mouse_icon: field('Mouse cursor', 'image', ''),
  enabled: field('Enabled', 'boolean', 'true'),

  // Modifiers
  radius: field('Radius', 'udim', '0.1, 0'),
  radius_top_left: field('Top left', 'udim', '', { optional: true }),
  radius_top_right: field('Top right', 'udim', '', { optional: true }),
  radius_bottom_left: field('Bottom left', 'udim', '', { optional: true }),
  radius_bottom_right: field('Bottom right', 'udim', '', { optional: true }),
  stroke_color: field('Color', 'color', '#000000', { alpha: 'stroke_transparency' }),
  stroke_transparency: field('Transparency', 'percent', '0'),
  stroke_thickness: field('Thickness', 'number', '1', { step: 1, min: 0 }),
  stroke_mode: choice('Around', VALID_VALUES.stroke_mode, 'Border', { names: { Border: 'Box', Contextual: 'Text' } }),
  stroke_type: choice('Corners', VALID_VALUES.stroke_type, 'Round'),
  stroke_position: choice('Side', ['Outer', 'Center', 'Inner'], 'Outer'),
  stroke_offset: field('Distance', 'udim', '0, 0', { hint: 'Leaves a gap between the element and its outline' }),
  stroke_sizing_mode: choice('Thickness in', ['FixedSize', 'ScaledSize'], 'FixedSize', { names: { FixedSize: 'Pixels', ScaledSize: 'Share of the size' } }),
  shadow_color: field('Color', 'color', '#000000', { alpha: 'shadow_transparency' }),
  shadow_transparency: field('Transparency', 'percent', '0'),
  shadow_offset: field('Offset', 'udim2', '{0, 0},{0, 0}'),
  shadow_spread: field('Spread', 'udim2', '{0, 0},{0, 0}'),
  blur_radius: field('Blur', 'udim', '0, 0'),
  gradient_color: field('Colors', 'gradient', '[[0,"ffffff"],[1,"ffffff"]]'),
  gradient_transparency: field('Fade', 'fade', '[[0,0],[1,0]]'),
  gradient_offset: field('Offset', 'vector2', '0, 0'),
  top: field('Top', 'udim', '0, 0'),
  bottom: field('Bottom', 'udim', '0, 0'),
  left: field('Left', 'udim', '0, 0'),
  right: field('Right', 'udim', '0, 0'),
  direction: choice('Direction', VALID_VALUES.direction, 'Vertical', { icons: ['arrow-down', 'arrow-right'] }),
  padding: field('Gap', 'udim', '0, 5'),
  sort: choice('Sort by', VALID_VALUES.sort, 'LayoutOrder', { names: { LayoutOrder: 'Order', Name: 'Name' } }),
  alignment_horizontal: choice('Align', VALID_VALUES.alignment_horizontal, 'Left', { icons: ['align-left', 'align-center', 'align-right'] }),
  alignment_vertical: choice('Align vertically', VALID_VALUES.alignment_vertical, 'Top', { icons: ['align-top', 'align-middle', 'align-bottom'] }),
  horizontal_flex: choice('Spread sideways', VALID_VALUES.horizontal_flex, 'None', { names: flexNames() }),
  vertical_flex: choice('Spread up and down', VALID_VALUES.vertical_flex, 'None', { names: flexNames() }),
  alignment_item_line: choice('Align in the line', VALID_VALUES.alignment_item_line, 'Automatic'),
  wrap_list: field('New line when full', 'boolean', 'false'),
  ratio: field('Width : height', 'number', '1', { step: 0.05, min: 0.01 }),
  min_size: field('At least', 'limits', '0, 0'),
  max_size: field('At most', 'limits', 'inf, inf'),
  min_text_size: field('At least', 'number', '1', { step: 1, min: 1 }),
  max_text_size: field('At most', 'number', '100', { step: 1, min: 1 }),
  flex_mode: choice('Mode', VALID_VALUES.flex_mode, 'None'),
  grow_ratio: field('Grow', 'number', '0', { step: 1, min: 0, when: (node) => node.flex_mode === 'Custom' }),
  shrink_ratio: field('Shrink', 'number', '0', { step: 1, min: 0, when: (node) => node.flex_mode === 'Custom' })
};

function flexNames() {
  return { None: 'Off', Fill: 'Fill', SpaceAround: 'Around', SpaceBetween: 'Between', SpaceEvenly: 'Evenly' };
}

/** Fields that mean something else on one class. */
const FIELD_VARIANTS = {
  UIGridLayout: {
    size: field('Cell size', 'udim2', '{0, 100},{0, 100}'),
    padding: field('Gap', 'udim', '0, 5')
  },
  TextBox: { text: field('Text', 'lines', '') },
  'TextButton?avataritem': { product: field('Item ID', 'text', '') },
  'ImageButton?avataritem': { product: field('Item ID', 'text', '') },
  UIGradient: { rotation: field('Angle', 'degrees', '0') },
  UIStroke: { z_index: field('Layer', 'number', '0', { step: 1 }) },
  UIShadow: { z_index: field('Layer', 'number', '0', { step: 1 }) }
};

/** How a key is edited on an element. Unknown keys are plain text. */
export function fieldOf(node, key) {
  return FIELD_VARIANTS[node?.class]?.[key] ?? FIELD_VARIANTS[baseClass(node)]?.[key] ?? FIELDS[key] ?? field(key, 'text');
}

/** The value of a key, or what the game uses while it is missing. */
export function valueOf(node, key) {
  const value = node?.[key];
  return value === undefined || value === null ? fieldOf(node, key).fallback : String(value);
}

/* ============================================================
 * CLASSES
 * ============================================================ */

const GEOMETRY = ['position', 'size', 'width', 'height', 'anchor', 'rotation', 'z_index', 'order', 'canvas'];
const FILL = ['background_color', 'background_transparency'];
const TEXT_KEYS = ['text', 'rich', 'font', 'font_size', 'font_weight', 'font_style', 'font_color', 'font_transparency', 'align_x', 'align_y', 'line_height', 'wrap', 'truncate'];
const IMAGE_KEYS = ['image_id', 'image_color', 'image_transparency', 'scale_type', 'resample_mode', 'tile_size', 'slice_center'];
const BEHAVIOUR = ['tooltip', 'mouse_icon'];

const group = (name, keys) => ({ name, keys });
const LAYOUT = group('Layout', GEOMETRY);
const TEXT = group('Text', TEXT_KEYS);
const IMAGE = group('Image', IMAGE_KEYS);
const LINK = group('Link', ['href', 'new_tab']);
const PRODUCT = group('Product', ['product', 'product_type', 'thanks_href']);
const TRANSFER = group('Donation', ['robux_amount', 'transfer_id']);
const ITEM = group('Item', ['product']);
const FILL_GROUP = group('Fill', FILL);
const MORE = group('More', BEHAVIOUR);
const BUTTON_MORE = group('More', ['auto_color', ...BEHAVIOUR]);

/** name shown to people, icon and the groups of keys, in the order of the panel */
export const CLASSES = {
  Frame: { name: 'Frame', icon: 'frame', holds: true, groups: [LAYOUT, FILL_GROUP, MORE] },
  ScrollingFrame: {
    name: 'Scroll area', icon: 'scroll', holds: true,
    groups: [LAYOUT, group('Scrolling', ['canvassize', 'scrollbar_thickness', 'scrollbar_color', 'scrollbar_transparency', 'scrollbar_top_image_id', 'scrollbar_mid_image_id', 'scrollbar_bottom_image_id']), FILL_GROUP, MORE]
  },
  TextLabel: { name: 'Text', icon: 'text', holds: true, groups: [LAYOUT, TEXT, FILL_GROUP, MORE] },
  TextButton: { name: 'Button', icon: 'button', holds: true, groups: [LAYOUT, TEXT, FILL_GROUP, BUTTON_MORE] },
  'TextButton?link': { name: 'Link', icon: 'link', holds: true, groups: [LINK, LAYOUT, TEXT, FILL_GROUP, BUTTON_MORE] },
  'TextButton?transfer': { name: 'Donation button', icon: 'coin', holds: true, groups: [TRANSFER, LAYOUT, TEXT, FILL_GROUP, BUTTON_MORE] },
  'TextButton?donation': { name: 'Old donation button', icon: 'coin', holds: true, groups: [PRODUCT, LAYOUT, TEXT, FILL_GROUP, BUTTON_MORE] },
  'TextButton?avataritem': { name: 'Item button', icon: 'shirt', holds: true, groups: [ITEM, LAYOUT, TEXT, FILL_GROUP, BUTTON_MORE] },
  TextBox: {
    name: 'Text box', icon: 'textbox', holds: true,
    groups: [group('Input', ['placeholder', 'placeholder_color', 'editable', 'multiline']), LAYOUT, TEXT, FILL_GROUP, MORE]
  },
  ImageLabel: { name: 'Image', icon: 'image', holds: true, groups: [IMAGE, LAYOUT, FILL_GROUP, MORE] },
  ImageButton: { name: 'Image button', icon: 'image-button', holds: true, groups: [IMAGE, LAYOUT, FILL_GROUP, BUTTON_MORE] },
  'ImageButton?link': { name: 'Image link', icon: 'link', holds: true, groups: [LINK, IMAGE, LAYOUT, FILL_GROUP, BUTTON_MORE] },
  'ImageButton?transfer': { name: 'Image donation', icon: 'coin', holds: true, groups: [TRANSFER, IMAGE, LAYOUT, FILL_GROUP, BUTTON_MORE] },
  'ImageButton?donation': { name: 'Old image donation', icon: 'coin', holds: true, groups: [PRODUCT, IMAGE, LAYOUT, FILL_GROUP, BUTTON_MORE] },
  'ImageButton?avataritem': { name: 'Image item', icon: 'shirt', holds: true, groups: [ITEM, IMAGE, LAYOUT, FILL_GROUP, BUTTON_MORE] },
  Folder: { name: 'Folder', icon: 'folder', holds: true, groups: [] },
  script: { name: 'Script', icon: 'script', groups: [group('Script', ['enabled'])] }
};

/** The UI… elements that change the element they are in. */
export const MODIFIERS = {
  UICorner: { name: 'Rounded corners', icon: 'corner', keys: ['radius', 'radius_top_left', 'radius_top_right', 'radius_bottom_left', 'radius_bottom_right'], make: { radius: '0, 12' } },
  UIStroke: {
    name: 'Outline', icon: 'stroke', many: true,
    keys: ['stroke_color', 'stroke_transparency', 'stroke_thickness', 'stroke_mode', 'stroke_position', 'stroke_type', 'stroke_offset', 'stroke_sizing_mode', 'z_index'],
    make: { stroke_color: '#3f3f46', stroke_thickness: '1', stroke_transparency: '0', stroke_mode: 'Border' }
  },
  UIShadow: {
    name: 'Shadow', icon: 'shadow',
    keys: ['shadow_color', 'shadow_transparency', 'shadow_offset', 'shadow_spread', 'blur_radius', 'z_index'],
    make: { shadow_color: '#000000', shadow_transparency: '0.6', shadow_offset: '{0, 0},{0, 8}', shadow_spread: '{0, 0},{0, 0}', blur_radius: '0, 24', z_index: '0' }
  },
  UIGradient: {
    name: 'Gradient', icon: 'gradient',
    keys: ['gradient_color', 'gradient_transparency', 'rotation', 'gradient_offset'],
    make: { gradient_color: '[[0,"ffffff"],[1,"9a9aa2"]]', gradient_transparency: '[[0,0],[1,0]]', rotation: '90' }
  },
  UIPadding: { name: 'Padding', icon: 'padding', keys: ['top', 'bottom', 'left', 'right'], make: { top: '0, 16', bottom: '0, 16', left: '0, 16', right: '0, 16' } },
  UIListLayout: {
    name: 'List', icon: 'list-layout', layout: true,
    keys: ['direction', 'padding', 'alignment_horizontal', 'alignment_vertical', 'horizontal_flex', 'vertical_flex', 'wrap_list', 'alignment_item_line', 'sort'],
    make: { direction: 'Vertical', padding: '0, 8', sort: 'LayoutOrder', alignment_horizontal: 'Left', alignment_vertical: 'Top' }
  },
  UIGridLayout: {
    name: 'Grid', icon: 'grid-layout', layout: true,
    keys: ['size', 'padding', 'alignment_horizontal', 'alignment_vertical', 'sort'],
    make: { size: '{0, 160},{0, 120}', padding: '0, 12', sort: 'LayoutOrder', alignment_horizontal: 'Left', alignment_vertical: 'Top' }
  },
  UIAspectRatioConstraint: { name: 'Aspect ratio', icon: 'ratio', keys: ['ratio'], make: { ratio: '1' } },
  UISizeConstraint: { name: 'Size limits', icon: 'limits', keys: ['min_size', 'max_size'], make: { min_size: '0, 0', max_size: 'inf, inf' } },
  UITextSizeConstraint: { name: 'Text size limits', icon: 'text-size', keys: ['min_text_size', 'max_text_size'], make: { min_text_size: '10', max_text_size: '32' } },
  UIFlexItem: { name: 'Flex item', icon: 'flex', keys: ['flex_mode', 'grow_ratio', 'shrink_ratio', 'alignment_item_line'], make: { flex_mode: 'Fill' } }
};

/** Keys of a site itself. */
export const SITE_FIELDS = {
  title: field('Title', 'text', ''),
  favicon: field('Icon', 'image', ''),
  background: field('Background', 'color', '#ffffff'),
  thumbnail_id: field('Thumbnail', 'image', '')
};

export function classOf(node) {
  const cls = String(node?.class ?? '');
  return CLASSES[cls] ?? MODIFIERS[cls] ?? CLASSES[baseClass(node)] ?? { name: cls || 'Element', icon: 'frame', groups: [] };
}

/** Can other elements go inside? */
export const holdsChildren = (node) => Boolean(classOf(node).holds);

/** Is it made for having others inside? A button can have some as well, but nobody expects a paste to end up there. */
export const isContainer = (node) => ['Frame', 'ScrollingFrame', 'Folder'].includes(node?.class);

// Documents may say anything as class, also "constructor"
for (const table of [CLASSES, MODIFIERS]) Object.setPrototypeOf(table, null);

/** Every key an element of this class may have. */
export function keysOf(cls) {
  if (MODIFIERS[cls]) return MODIFIERS[cls].keys;
  return (CLASSES[cls]?.groups ?? []).flatMap((entry) => entry.keys);
}

/** The same with the keys that aren't properties. */
function everyKeyOf(cls) {
  const keys = new Set(['class', 'globalid', 'alias', 'children', ...keysOf(cls)]);
  if (cls === 'script') for (const key of ['content', 'running']) keys.add(key);
  else if (cls !== 'Folder' && !MODIFIERS[cls]) for (const key of ['visible', 'attributes', ...(cls.startsWith('Image') ? ['image'] : [])]) keys.add(key);
  return keys;
}

const allKeys = new Map();

/** Can this element have this key? CatWeb refuses the whole import when one can't. */
export function takesKey(node, key) {
  const cls = String(node?.class ?? '');
  if (!CLASSES[cls] && !MODIFIERS[cls]) return true;
  if (!allKeys.has(cls)) allKeys.set(cls, everyKeyOf(cls));
  return allKeys.get(cls).has(key) || hasPropertyKey(node, key);
}

/** Classes an element can be turned into without losing what it shows. */
export function relativesOf(cls) {
  const base = cls.split('?')[0];
  const buttons = (name) => [name, `${name}?link`, `${name}?transfer`, `${name}?avataritem`];
  if (base === 'TextLabel' || base === 'TextButton' || base === 'TextBox') return ['TextLabel', ...buttons('TextButton'), 'TextBox'];
  if (base === 'ImageLabel' || base === 'ImageButton') return ['ImageLabel', ...buttons('ImageButton')];
  if (base === 'Frame' || base === 'ScrollingFrame') return ['Frame', 'ScrollingFrame'];
  return [];
}

/** The changes that turn an element into another class: keys the new class lacks go away. */
export function changesForClass(node, cls) {
  const allowed = everyKeyOf(cls);
  const changes = { class: cls };
  for (const key of Object.keys(node)) if (!allowed.has(key)) changes[key] = undefined;
  if (cls === 'ScrollingFrame' && node.canvassize === undefined) changes.canvassize = 'auto_y';
  return changes;
}

/* ============================================================
 * IMAGES
 * ============================================================ */

/** `image_id` and `image` always go together. */
export function imageChanges(id, key = 'image_id') {
  const clean = String(id).replace(/\D/g, '');
  if (key !== 'image_id') return { [key]: clean || undefined };
  return { image_id: clean, image: clean ? `rbxassetid://${clean}` : '' };
}

export const FONTS = [
  'BuilderSans', 'BuilderSansMedium', 'BuilderSansBold', 'BuilderSansExtraBold', 'SourceSans', 'SourceSansSemibold', 'SourceSansBold',
  'Gotham', 'GothamMedium', 'GothamBold', 'GothamBlack', 'Roboto', 'RobotoCondensed', 'RobotoMono', 'RobotoSlab', 'Arial', 'ArialBold', 'Arimo', 'ArimoBold',
  'Montserrat', 'Nunito', 'Ubuntu', 'Oswald', 'TitilliumWeb', 'JosefinSans', 'Jura', 'Michroma', 'Highway', 'SciFi', 'Sarpanch',
  'Code', 'Arcade', 'SpecialElite', 'Merriweather', 'Garamond', 'Bodoni', 'Antique', 'Fantasy', 'GrenzeGotisch',
  'FredokaOne', 'LuckiestGuy', 'Bangers', 'Cartoon', 'ComicNeueAngular', 'Creepster', 'DenkOne', 'PermanentMarker', 'PatrickHand', 'IndieFlower', 'AmaticSC', 'Kalam'
];
