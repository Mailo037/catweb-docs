/**
 * CatWeb Script Properties
 *
 * Maps the names scripts use in Get / Set / Tween property ("Background Color", "Outline
 * Thickness", …; see game/CatDocs.md, "Properties Reference") to the JSON key they stand
 * for on each kind of element, with the value type for tweens and the value a missing key
 * reads as.
 *
 * Zero external dependencies.
 */

const TEXT = ['TextLabel', 'TextButton', 'TextBox'];
const IMAGE = ['ImageLabel', 'ImageButton'];
const VISUAL = ['Frame', 'ScrollingFrame', ...TEXT, ...IMAGE];
const LAYOUTS = ['UIListLayout', 'UIGridLayout'];
const ANY = null;

/**
 * [names, classes, JSON key, value type, default]
 * A name can have several rows; the first one whose classes fit the element wins.
 * Keys starting with "@" are computed from the drawn element by the runtime.
 */
const ROWS = [
  ['Name, Alias', ANY, 'alias', 'string', ''],

  // Geometry
  ['Position', VISUAL, 'position', 'udim2', '{0, 0},{0, 0}'],
  ['Size', VISUAL, 'size', 'udim2', '{0, 100},{0, 100}'],
  ['Width', VISUAL, 'width', 'udim', '0, 0'],
  ['Height', VISUAL, 'height', 'udim', '0, 0'],
  ['Anchor Point, Anchor', VISUAL, 'anchor', 'vector2', '0, 0'],
  ['Rotation', VISUAL, 'rotation', 'number', '0'],
  ['Layer, Z Index', VISUAL, 'z_index', 'number', '0'],
  ['Order, Layout Order', VISUAL, 'order', 'number', '0'],
  ['Visible', VISUAL, 'visible', 'boolean', 'true'],
  ['Clips Descendants', VISUAL, 'canvas', 'boolean', 'false'],
  ['Absolute Position', VISUAL, '@absolutePosition'],
  ['Absolute Size', VISUAL, '@absoluteSize'],
  ['Absolute Rotation', VISUAL, '@absoluteRotation'],
  ['Tooltip', VISUAL, 'tooltip', 'string', ''],
  ['Mouse Icon', VISUAL, 'mouse_icon', 'string', ''],

  // Paint
  ['Background Color, Background Color3', VISUAL, 'background_color', 'color', '#ffffff'],
  ['Background Color, Background Color3', ['Page'], 'background_color', 'color', '#ffffff'],
  ['Background Transparency, Transparency', VISUAL, 'background_transparency', 'number', '0'],
  ['Automatic Color', ['TextButton', 'ImageButton'], 'auto_color', 'boolean', 'true'],

  // Text
  ['Text', ['TextBox'], 'text', 'string', ''],
  ['Text', TEXT, 'text', 'string', 'Text'],
  ['Content Text', TEXT, '@contentText'],
  ['Text Bounds', TEXT, '@textBounds'],
  ['Text Color, Text Color3, Font Color', TEXT, 'font_color', 'color', '#000000'],
  ['Text Transparency, Font Transparency', TEXT, 'font_transparency', 'number', '0'],
  ['Text Size, Font Size', TEXT, 'font_size', 'number', '14'],
  ['Font', TEXT, 'font', 'string', 'SourceSans'],
  ['Font Weight', TEXT, 'font_weight', 'string', 'Regular'],
  ['Font Style', TEXT, 'font_style', 'string', 'Normal'],
  ['Line Height', TEXT, 'line_height', 'number', '1'],
  ['Max Visible Graphemes', TEXT, 'max_visible_graphemes', 'number', '-1'],
  ['Rich', TEXT, 'rich', 'boolean', 'false'],
  ['Wrap Text', TEXT, 'wrap', 'boolean', 'true'],
  ['Truncate Text', TEXT, 'truncate', 'truncate', 'AtEnd'],
  ['Horizontal Alignment', TEXT, 'align_x', 'string', 'Left'],
  ['Vertical Alignment', TEXT, 'align_y', 'string', 'Top'],
  ['Placeholder', ['TextBox'], 'placeholder', 'string', ''],
  ['Placeholder Color', ['TextBox'], 'placeholder_color', 'color', '#b2b2b2'],
  ['Editable', ['TextBox'], 'editable', 'boolean', 'true'],
  ['Cursor Position', ['TextBox'], '@cursorPosition'],
  ['Selection Start', ['TextBox'], '@selectionStart', 'number'],

  // Images
  ['Image ID, Image', IMAGE, 'image_id', 'image', ''],
  ['Tint, Image Color', IMAGE, 'image_color', 'color', '#ffffff'],
  ['Image Transparency', IMAGE, 'image_transparency', 'number', '0'],
  ['Scale Type', IMAGE, 'scale_type', 'string', 'Stretch'],
  ['Resample Mode', IMAGE, 'resample_mode', 'string', 'Default'],
  ['Tile Size', IMAGE, 'tile_size', 'udim2', '{1, 0},{1, 0}'],
  ['Image Rect Offset', IMAGE, 'image_rect_offset', 'vector2', '0, 0'],
  ['Image Rect Size', IMAGE, 'image_rect_size', 'vector2', '0, 0'],
  ['Slice Center', IMAGE, 'slice_center', 'string', '0, 0, 0, 0'],
  ['Slice Scale', IMAGE, 'slice_scale', 'number', '1'],
  ['Is Loaded', IMAGE, '@isLoaded'],

  // Links and products
  ['Reference', ['TextButton', 'ImageButton'], 'href', 'string', ''],
  ['Icon', ['Page'], 'favicon', 'string', ''],
  ['Icon', VISUAL, 'icon', 'string', ''],
  ['Title', ['Page'], 'title', 'string', ''],
  ['Identifier', ['TextButton', 'ImageButton'], 'transfer_id', 'string', '0'],
  ['Item ID', ['TextButton', 'ImageButton'], 'product', 'string', '0'],
  ['Product Type', ['TextButton', 'ImageButton'], 'product_type', 'string', 'Product'],
  ['Robux Amount', ['TextButton', 'ImageButton'], 'robux_amount', 'number', '50'],

  // Scrolling
  ['Canvas Size', ['ScrollingFrame'], 'canvassize', 'udim2', '{0, 0},{0, 0}'],
  ['Canvas Position', ['ScrollingFrame'], '@canvasPosition', 'vector2'],

  // Modifiers
  ['Radius', ['UICorner'], 'radius', 'udim', '0.1, 0'],
  ['Outline Color', ['UIStroke'], 'stroke_color', 'color', '#000000'],
  ['Outline Thickness', ['UIStroke'], 'stroke_thickness', 'number', '1'],
  ['Outline Transparency', ['UIStroke'], 'stroke_transparency', 'number', '0'],
  ['Stroke Mode', ['UIStroke'], 'stroke_mode', 'string', 'Border'],
  ['Stroke Position', ['UIStroke'], 'stroke_position', 'string', 'Outer'],
  ['Stroke Offset', ['UIStroke'], 'stroke_offset', 'udim', '0, 0'],
  ['Stroke Sizing Mode', ['UIStroke'], 'stroke_sizing_mode', 'string', 'FixedSize'],
  ['Stroke Type', ['UIStroke'], 'stroke_type', 'string', 'Round'],
  ['Rotation', ['UIGradient'], 'rotation', 'number', '0'],
  ['Offset', ['UIGradient'], 'gradient_offset', 'vector2', '0, 0'],
  ['Top Padding', ['UIPadding'], 'top', 'udim', '0, 0'],
  ['Bottom Padding', ['UIPadding'], 'bottom', 'udim', '0, 0'],
  ['Left Padding', ['UIPadding'], 'left', 'udim', '0, 0'],
  ['Right Padding', ['UIPadding'], 'right', 'udim', '0, 0'],
  ['Direction', LAYOUTS, 'direction', 'string', 'Vertical'],
  ['Sort Order', LAYOUTS, 'sort', 'string', 'LayoutOrder'],
  ['Horizontal Alignment, List Horizontal Alignment', LAYOUTS, 'alignment_horizontal', 'string', 'Left'],
  ['Vertical Alignment, List Vertical Alignment', LAYOUTS, 'alignment_vertical', 'string', 'Top'],
  ['List Padding', ['UIListLayout'], 'padding', 'udim', '0, 5'],
  ['Wrap List', ['UIListLayout'], 'wrap_list', 'boolean', 'false'],
  ['List Horizontal Flex', ['UIListLayout'], 'horizontal_flex', 'string', 'None'],
  ['List Vertical Flex', ['UIListLayout'], 'vertical_flex', 'string', 'None'],
  ['Cell Size', ['UIGridLayout'], 'size', 'udim2', '{0, 100},{0, 100}'],
  ['Cell Padding', ['UIGridLayout'], 'padding', 'udim2', '{0, 5},{0, 5}'],
  ['Ratio', ['UIAspectRatioConstraint'], 'ratio', 'number', '1'],
  ['Minimum Size', ['UISizeConstraint'], 'min_size', 'vector2', '0, 0'],
  ['Maximum Size', ['UISizeConstraint'], 'max_size', 'vector2', 'inf, inf'],
  ['Minimum Text Size', ['UITextSizeConstraint'], 'min_text_size', 'number', '1'],
  ['Maximum Text Size', ['UITextSizeConstraint'], 'max_text_size', 'number', '100'],
  ['Flex Mode', ['UIFlexItem'], 'flex_mode', 'string', 'None'],
  ['Grow Ratio', ['UIFlexItem'], 'grow_ratio', 'number', '0'],
  ['Shrink Ratio', ['UIFlexItem'], 'shrink_ratio', 'number', '0'],
  ['Item Line Alignment', ['UIListLayout', 'UIFlexItem'], 'alignment_item_line', 'string', 'Automatic']
];

const normalize = (name) => String(name ?? '').replace(/[\s_]+/g, '').toLowerCase();

const PROPERTIES = new Map();
for (const [names, classes, key, type = 'string', fallback = ''] of ROWS) {
  for (const name of names.split(',')) {
    const id = normalize(name);
    if (!PROPERTIES.has(id)) PROPERTIES.set(id, []);
    PROPERTIES.get(id).push({ classes, key, type, fallback });
  }
}

/** Class of an element without its ?link / ?donation subtype. */
export function baseClass(node) {
  return String(node?.class ?? '').split('?')[0];
}

/**
 * Finds what a script property means on an element.
 *
 * @param {string} name - Property name as scripts write it
 * @param {object} node - Element or modifier node
 * @returns {{ known: boolean, property: { key: string, type: string, fallback: string }|null }}
 *   `known` is false for names CatWeb doesn't have; `property` is null when this kind of
 *   element doesn't have the property.
 */
export function findProperty(name, node) {
  const variants = PROPERTIES.get(normalize(name));
  if (!variants) return { known: false, property: null };
  const cls = baseClass(node);
  return { known: true, property: variants.find((v) => v.classes === null || v.classes.includes(cls)) || null };
}

/** Scripts can use these, but the import refuses an element that has them as a key. */
const ONLY_SCRIPTS = new Set(['max_visible_graphemes', 'image_rect_offset', 'image_rect_size']);

/** Is this the key of a property that scripts can use on this kind of element? */
export function hasPropertyKey(node, key) {
  const cls = baseClass(node);
  if (ONLY_SCRIPTS.has(key) || (key === 'direction' && cls === 'UIGridLayout')) return false;
  return ROWS.some(([, classes, name]) => name === key && classes?.includes(cls));
}

/** Script names of all properties an element has, for suggestions. */
export function propertyNames(node) {
  const cls = baseClass(node);
  const names = ROWS.filter(([, classes]) => classes === null || classes.includes(cls)).map(([all]) => all.split(',')[0]);
  return [...new Set(names)];
}
