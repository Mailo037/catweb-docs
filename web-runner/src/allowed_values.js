/** How much fits into one script, and into one event of it. */
export const MAX_EVENTS = 90;
export const MAX_ACTIONS = 360;

/** What the keys with a fixed set of values may hold. CatWeb refuses everything else. */

export const VALID_VALUES = {
  visible:              ['true', 'false'],
  auto_color:           ['true', 'false'],
  canvas:               ['true', 'false'],
  rich:                 ['true', 'false'],
  wrap:                 ['true', 'false'],
  truncate_text:        ['true', 'false'],
  multiline:            ['true', 'false'],
  editable:             ['true', 'false'],
  new_tab:              ['true', 'false'],
  enabled:              ['true', 'false'],
  wrap_list:            ['true', 'false'],
  align_x:              ['Left', 'Center', 'Right'],
  align_y:              ['Top', 'Center', 'Bottom'],
  font_weight:          ['Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Heavy'],
  font_style:           ['Normal', 'Italic'],
  truncate:             ['AtEnd', 'None', 'SplitWord'],
  scale_type:           ['Crop', 'Fit', 'Slice', 'Stretch', 'Tile'],
  resample_mode:        ['Default', 'Pixelated'],
  stroke_mode:          ['Border', 'Contextual'],
  stroke_type:          ['Round', 'Miter', 'Bevel'],
  direction:            ['Vertical', 'Horizontal'],
  alignment_horizontal: ['Left', 'Center', 'Right'],
  alignment_vertical:   ['Top', 'Center', 'Bottom'],
  horizontal_flex:      ['None', 'Fill', 'SpaceAround', 'SpaceBetween', 'SpaceEvenly'],
  vertical_flex:        ['None', 'Fill', 'SpaceAround', 'SpaceBetween', 'SpaceEvenly'],
  alignment_item_line:  ['Automatic', 'Start', 'Center', 'End', 'Stretch'],
  flex_mode:            ['None', 'Grow', 'Shrink', 'Fill', 'Custom'],
  sort:                 ['LayoutOrder', 'Name'],
  product_type:         ['GamePass', 'Asset', 'Product']
};
