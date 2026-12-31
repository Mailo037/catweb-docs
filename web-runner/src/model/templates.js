/**
 * Ready-made elements, components and sites.
 *
 * Nodes are written without IDs. Scripts are written as code (`code`), which finds its
 * elements by their names inside of the same template.
 */

import { compileCode } from '../scripting/code_compiler.js';
import { freePlace } from '../scripting/code_sync.js';
import { DocumentIndex, collectIds, newId } from './document.js';
import { MODIFIERS } from './element_schema.js';

/* ============================================================
 * BUILDING BLOCKS
 * ============================================================ */

const corner = (px) => ({ class: 'UICorner', radius: `0, ${px}` });
const outline = (color = '#2e2e34') => ({ class: 'UIStroke', stroke_color: color, stroke_thickness: '1', stroke_transparency: '0', stroke_mode: 'Border' });
const pad = (y, x = y) => ({ class: 'UIPadding', top: `0, ${y}`, bottom: `0, ${y}`, left: `0, ${x}`, right: `0, ${x}` });
const list = (direction, gap, more = {}) => ({ class: 'UIListLayout', direction, padding: `0, ${gap}`, sort: 'LayoutOrder', ...more });
const box = (alias, size, color, children = [], more = {}) => ({
  class: 'Frame', alias, position: '{0, 0},{0, 0}', size, background_color: color, background_transparency: '0', ...more, children
});
const clear = (alias, size, children, more = {}) => ({
  class: 'Frame', alias, position: '{0, 0},{0, 0}', size, background_transparency: '1', ...more, children
});
const text = (alias, value, size, more = {}) => ({
  class: 'TextLabel', alias, position: '{0, 0},{0, 0}', size: `{1, 0},{0, ${Math.round(size * 1.6)}}`, text: value, font: 'BuilderSans', font_size: String(size),
  font_color: '#f4f4f6', align_x: 'Left', align_y: 'Center', rich: 'false', wrap: 'true', background_transparency: '1', ...more
});
const button = (alias, value, more = {}, children = [corner(10)]) => ({
  class: 'TextButton', alias, position: '{0, 0},{0, 0}', size: '{0, 140},{0, 40}', text: value, font: 'BuilderSansBold', font_size: '16',
  font_color: '#ffffff', background_color: '#3f7ee8', background_transparency: '0', align_x: 'Center', align_y: 'Center', auto_color: 'true', ...more, children
});
const input = (alias, placeholder, more = {}) => ({
  class: 'TextBox', alias, position: '{0, 0},{0, 0}', size: '{0, 260},{0, 40}', text: '', placeholder, placeholder_color: '#85858f',
  font: 'BuilderSans', font_size: '16', font_color: '#f4f4f6', background_color: '#26262b', background_transparency: '0',
  align_x: 'Left', align_y: 'Center', editable: 'true', multiline: 'false', rich: 'false', ...more, children: [corner(10), pad(0, 12)]
});
const image = (alias, id, more = {}) => ({
  class: 'ImageLabel', alias, position: '{0, 0},{0, 0}', size: '{0, 120},{0, 120}', image_id: id, image: `rbxassetid://${id}`,
  image_color: '#ffffff', scale_type: 'Fit', background_transparency: '1', ...more, children: []
});
const ordered = (nodes) => nodes.map((node, i) => ({ ...node, order: String(i + 1) }));
const CENTER = { position: '{0.5, 0},{0.5, 0}', anchor: '0.5, 0.5' };

/* ============================================================
 * PALETTE
 * ============================================================ */

/** `dark` tells whether the page below is dark, so that new text is readable. */
export const ELEMENTS = [
  { id: 'frame', name: 'Frame', icon: 'frame', hint: 'A box for other elements', make: () => box('frame', '{0, 240},{0, 160}', '#26262b', [corner(12)]) },
  { id: 'text', name: 'Text', icon: 'text', hint: 'Shows text', make: ({ dark }) => text('text', 'Text', 20, { size: '{0, 200},{0, 32}', font_color: dark ? '#f4f4f6' : '#18181b' }) },
  { id: 'button', name: 'Button', icon: 'button', hint: 'Can be clicked', make: () => button('button', 'Button') },
  { id: 'textbox', name: 'Text box', icon: 'textbox', hint: 'Visitors can type into it', make: () => input('input', 'Type here…') },
  { id: 'image', name: 'Image', icon: 'image', hint: 'Shows a Roblox image', make: () => image('image', '76478225596850') },
  { id: 'imagebutton', name: 'Image button', icon: 'image-button', hint: 'An image that can be clicked', make: () => ({ ...image('image_button', '100984531058540', { size: '{0, 48},{0, 48}' }), class: 'ImageButton', auto_color: 'true' }) },
  { id: 'link', name: 'Link', icon: 'link', hint: 'Opens another page', make: () => ({ ...button('link', 'Link', { size: '{0, 120},{0, 32}', background_transparency: '1', font_color: '#4e9bff' }, []), class: 'TextButton?link', href: 'example.rbx', new_tab: 'false' }) },
  { id: 'scroll', name: 'Scroll area', icon: 'scroll', hint: 'Scrolls when there is more than fits', make: () => ({ ...box('scroller', '{0, 280},{0, 240}', '#1c1c20', [corner(12), pad(12), list('Vertical', 8)]), class: 'ScrollingFrame', canvassize: 'auto_y', scrollbar_thickness: '6', scrollbar_color: '#55555f' }) },
  { id: 'folder', name: 'Folder', icon: 'folder', hint: 'Keeps the layers tidy', make: () => ({ class: 'Folder', alias: 'folder', children: [] }) },
  { id: 'script', name: 'Script', icon: 'script', hint: 'Makes the page do something', make: () => ({ class: 'script', alias: 'script', enabled: 'true', code: '' }) },
  { id: 'donation', name: 'Donation', icon: 'coin', hint: 'Sells a game pass or product', make: () => ({ ...button('donate', 'Donate', { background_color: '#2f9e5b' }), class: 'TextButton?transfer', product: '', product_type: 'Product' }) },
  { id: 'avataritem', name: 'Avatar item', icon: 'shirt', hint: 'Sells an avatar item', make: () => ({ ...button('buy_item', 'Get item', { background_color: '#7d5bd9' }), class: 'TextButton?avataritem' }) }
];

export const LAYOUTS = [
  { id: 'row', name: 'Row', icon: 'row', hint: 'Elements side by side', make: () => clear('row', '{0, 360},{0, 48}', [list('Horizontal', 8, { alignment_vertical: 'Center' })]) },
  { id: 'column', name: 'Column', icon: 'column', hint: 'Elements below each other', make: () => clear('column', '{0, 280},{0, 240}', [list('Vertical', 8)]) },
  { id: 'grid', name: 'Grid', icon: 'grid', hint: 'Elements in equal cells', make: () => clear('grid', '{0, 520},{0, 260}', [{ class: 'UIGridLayout', ...MODIFIERS.UIGridLayout.make }]) },
  { id: 'page', name: 'Page area', icon: 'page', hint: 'Fills the page and scrolls', make: () => ({ ...clear('page_area', '{1, 0},{1, 0}', [list('Vertical', 24, { alignment_horizontal: 'Center' }), pad(32)]), class: 'ScrollingFrame', canvassize: 'auto_y', scrollbar_thickness: '8', scrollbar_color: '#55555f' }) }
];

export const COMPONENTS = [
  {
    id: 'navbar', name: 'Navigation bar', icon: 'navbar', hint: 'Title and links at the top',
    make: () => box('navbar', '{1, 0},{0, 56}', '#18181b', [
      pad(0, 24),
      text('nav_title', 'My site', 18, { size: '{0.5, 0},{1, 0}', font: 'BuilderSansBold' }),
      clear('nav_links', '{0.5, 0},{1, 0}', [
        list('Horizontal', 4, { alignment_horizontal: 'Right', alignment_vertical: 'Center' }),
        ...ordered(['Home', 'About', 'Contact'].map((name) => ({
          ...button(`nav_${name.toLowerCase()}`, name, { size: '{0, 92},{0, 36}', font: 'BuilderSansMedium', font_size: '15', font_color: '#d4d4da', background_color: '#26262b', background_transparency: '1' }, [corner(8)]),
          class: 'TextButton?link', href: 'example.rbx', new_tab: 'false'
        })))
      ], { position: '{0.5, 0},{0, 0}' })
    ], { z_index: '10' })
  },
  {
    id: 'card', name: 'Card', icon: 'card', hint: 'Picture, title and text',
    make: () => box('card', '{0, 260},{0, 280}', '#1f1f24', [
      corner(14), outline(),
      box('card_picture', '{1, 0},{0, 140}', '#2a2a31', [corner(14), image('card_icon', '76478225596850', { ...CENTER, size: '{0, 48},{0, 48}', image_color: '#85858f' })]),
      text('card_title', 'Title', 18, { position: '{0, 16},{0, 152}', size: '{1, -32},{0, 28}', font: 'BuilderSansBold' }),
      text('card_text', 'A short description that tells what this is about.', 15, { position: '{0, 16},{0, 184}', size: '{1, -32},{0, 80}', font_color: '#a9a9b4', align_y: 'Top' })
    ])
  },
  {
    id: 'hero', name: 'Hero', icon: 'hero', hint: 'Big heading with a button',
    make: () => box('hero', '{1, 0},{0, 420}', '#16161a', [
      text('hero_title', 'Welcome', 56, { position: '{0.5, 0},{0, 110}', anchor: '0.5, 0', size: '{0.8, 0},{0, 72}', align_x: 'Center', font: 'BuilderSansExtraBold' }),
      text('hero_text', 'Say in one sentence what your site is about.', 20, { position: '{0.5, 0},{0, 192}', anchor: '0.5, 0', size: '{0.6, 0},{0, 40}', align_x: 'Center', font_color: '#a9a9b4' }),
      button('hero_button', 'Get started', { position: '{0.5, 0},{0, 264}', anchor: '0.5, 0', size: '{0, 180},{0, 48}', font_size: '18' }, [corner(12)])
    ])
  },
  {
    id: 'dialog', name: 'Dialog', icon: 'dialog', hint: 'Opens over the page, with its script',
    make: () => ({
      class: 'Folder', alias: 'dialog_parts', children: [
        button('open_dialog', 'Open dialog', { position: '{0, 40},{0, 40}' }),
        box('dialog_shade', '{1, 0},{1, 0}', '#000000', [
          box('dialog', '{0, 380},{0, 210}', '#1f1f24', [
            corner(16), pad(24),
            text('dialog_title', 'Are you sure?', 22, { font: 'BuilderSansBold' }),
            text('dialog_text', 'Tell the visitor what happens next.', 16, { position: '{0, 0},{0, 42}', size: '{1, 0},{0, 50}', font_color: '#a9a9b4', align_y: 'Top' }),
            button('dialog_yes', 'Yes', { position: '{1, 0},{1, 0}', anchor: '1, 1', size: '{0, 110},{0, 40}' }),
            button('dialog_no', 'Cancel', { position: '{1, -118},{1, 0}', anchor: '1, 1', size: '{0, 110},{0, 40}', background_color: '#33333b' })
          ], CENTER)
        ], { background_transparency: '0.45', visible: 'false', z_index: '50' }),
        {
          class: 'script', alias: 'dialog_script', enabled: 'true', code: `when page.open_dialog.pressed:
    page.dialog.position = "{0.5, 0},{0.5, 24}"
    page.dialog_shade.show()
    page.dialog.tween(position="{0.5, 0},{0.5, 0}", time=0.25)

when page.dialog_no.pressed:
    page.dialog_shade.hide()

when page.dialog_yes.pressed:
    page.dialog_shade.hide()
    log("Yes")`
        }
      ]
    })
  },
  {
    id: 'tabs', name: 'Tabs', icon: 'tabs', hint: 'Switches between pages, with its script',
    make: () => box('tabs', '{0, 460},{0, 300}', '#1f1f24', [
      corner(14), pad(12),
      clear('tab_bar', '{1, 0},{0, 40}', [
        list('Horizontal', 6),
        ...ordered(['One', 'Two', 'Three'].map((name, i) => button(`tab_${i + 1}`, name, { size: '{0, 110},{1, 0}', background_color: i ? '#26262b' : '#3a3a43', font_size: '15' }, [corner(8)])))
      ]),
      clear('tab_pages', '{1, 0},{1, -52}', ['First page', 'Second page', 'Third page'].map((name, i) => clear(`tab_page_${i + 1}`, '{1, 0},{1, 0}', [
        text(`tab_text_${i + 1}`, name, 18, { align_x: 'Center', size: '{1, 0},{1, 0}' })
      ], { visible: i ? 'false' : 'true' })), { position: '{0, 0},{0, 52}' }),
      {
        class: 'script', alias: 'tabs_script', enabled: 'true', code: `def show_tab(tab, content):
    page.tab_1.background_color = "#26262b"
    page.tab_2.background_color = "#26262b"
    page.tab_3.background_color = "#26262b"
    page.tab_page_1.hide()
    page.tab_page_2.hide()
    page.tab_page_3.hide()
    tab.background_color = "#3a3a43"
    content.show()

when page.tab_1.pressed:
    show_tab(page.tab_1, page.tab_page_1)

when page.tab_2.pressed:
    show_tab(page.tab_2, page.tab_page_2)

when page.tab_3.pressed:
    show_tab(page.tab_3, page.tab_page_3)`
      }
    ])
  },
  {
    id: 'toggle', name: 'Switch', icon: 'toggle', hint: 'On or off, with its script',
    make: () => button('switch', '', { size: '{0, 52},{0, 30}', background_color: '#3a3a43', auto_color: 'false' }, [
      { class: 'UICorner', radius: '1, 0' },
      box('switch_knob', '{0, 22},{0, 22}', '#ffffff', [{ class: 'UICorner', radius: '1, 0' }], { position: '{0, 4},{0.5, 0}', anchor: '0, 0.5' }),
      {
        class: 'script', alias: 'switch_script', enabled: 'true', code: `when page.switch.pressed:
    o!on = not o!on
    if o!on:
        page.switch.tween(background_color="#2f9e5b", time=0.15)
        page.switch_knob.tween(position="{0, 26},{0.5, 0}", time=0.15)
    else:
        page.switch.tween(background_color="#3a3a43", time=0.15)
        page.switch_knob.tween(position="{0, 4},{0.5, 0}", time=0.15)`
      }
    ])
  }
];

/* ============================================================
 * SITES
 * ============================================================ */

const DARK = '#111114';
const site = (title, webcontent) => ({ favicon: '16944769468', title, background: DARK, webcontent });

export const SITES = [
  { id: 'blank', name: 'Blank page', hint: 'Start with nothing', make: () => site('My site', []) },
  {
    id: 'landing', name: 'Landing page', hint: 'Navigation, hero and cards',
    make: () => site('My site', [
      {
        ...clear('scroller', '{1, 0},{1, 0}', [
          list('Vertical', 0, { alignment_horizontal: 'Center' }),
          { ...component('hero'), order: '1', size: '{1, 0},{0, 520}' },
          clear('features', '{1, 0},{0, 380}', [
            list('Horizontal', 24, { alignment_horizontal: 'Center', alignment_vertical: 'Center' }),
            ...ordered([
              ['fast', '98819316845453', 'Fast', 'Tell people what makes your site quick and easy to use.'],
              ['safe', '116015031695975', 'Safe', 'Explain why visitors can trust what they find here.'],
              ['fun', '73775766036081', 'Fun', 'Show the part that everybody comes back for.']
            ].map(([alias, icon, title, about]) => box(`card_${alias}`, '{0, 300},{0, 210}', '#1b1b1f', [
              corner(14), pad(24),
              image(`icon_${alias}`, icon, { size: '{0, 28},{0, 28}' }),
              text(`title_${alias}`, title, 20, { position: '{0, 0},{0, 44}', font: 'BuilderSansBold' }),
              text(`text_${alias}`, about, 16, { position: '{0, 0},{0, 80}', size: '{1, 0},{0, 80}', font_color: '#a9a9b4', align_y: 'Top' })
            ])))
          ], { order: '2' })
        ], { position: '{0, 0},{0, 56}', size: '{1, 0},{1, -56}' }),
        class: 'ScrollingFrame', canvassize: 'auto_y', scrollbar_thickness: '8', scrollbar_color: '#55555f'
      },
      component('navbar'),
      {
        class: 'script', alias: 'main', enabled: 'true', code: `when loaded:
    # The title fades in
    page.hero_title.text_transparency = 1
    page.hero_title.tween(text_transparency=0, time=0.8)

when page.hero_button.pressed:
    page.scroller.tween(canvas_position="0, 520", time=0.5)`
      }
    ])
  },
  {
    id: 'clicker', name: 'Clicker game', hint: 'Points, upgrades and saved progress',
    make: () => site('Clicker', [
      text('points', '0', 72, { position: '{0.5, 0},{0.5, -190}', anchor: '0.5, 0.5', size: '{1, 0},{0, 90}', align_x: 'Center', font: 'BuilderSansExtraBold' }),
      button('click', 'Click!', { ...CENTER, size: '{0, 200},{0, 200}', font_size: '28' }, [{ class: 'UICorner', radius: '1, 0' }]),
      button('upgrade', 'Upgrade: 20 points', { position: '{0.5, 0},{0.5, 170}', anchor: '0.5, 0.5', size: '{0, 280},{0, 52}', background_color: '#26262b' }, [corner(12)]),
      {
        class: 'script', alias: 'game', enabled: 'true', code: `when loaded:
    # Cookies need the Cookies gamepass of CatWeb
    points = cookies["points"]
    power = cookies["power"]
    if not exists(points):
        points = 0
    if not exists(power):
        power = 1
    show()

when page.click.pressed:
    points += power
    show()
    page.click.size = "{0, 188},{0, 188}"
    page.click.tween(size="{0, 200},{0, 200}", time=0.2)

when page.upgrade.pressed:
    if points >= price:
        points -= price
        power += 1
        show()

def show():
    price = power * 20
    page.points.set_text(points)
    page.upgrade.set_text("Upgrade: {price} points")
    cookies["points"] = points
    cookies["power"] = power`
      }
    ])
  },
  {
    id: 'todo', name: 'To-do list', hint: 'Adds, ticks off and removes entries',
    make: () => site('To-do', [
      box('panel', '{0, 480},{0, 560}', '#1b1b1f', [
        corner(16), pad(20),
        text('heading', 'To-do', 26, { font: 'BuilderSansBold' }),
        input('entry', 'What needs to be done?', { position: '{0, 0},{0, 56}', size: '{1, -108},{0, 44}' }),
        button('add', 'Add', { position: '{1, 0},{0, 56}', anchor: '1, 0', size: '{0, 96},{0, 44}' }),
        {
          ...clear('entries', '{1, 0},{1, -120}', [list('Vertical', 8)], { position: '{0, 0},{0, 120}' }),
          class: 'ScrollingFrame', canvassize: 'auto_y', scrollbar_thickness: '6', scrollbar_color: '#55555f'
        },
        button('template', 'Entry', { size: '{1, -10},{0, 44}', background_color: '#26262b', font: 'BuilderSansMedium', align_x: 'Left', visible: 'false' }, [corner(10), pad(0, 14)])
      ], CENTER),
      {
        class: 'script', alias: 'todo', enabled: 'true', code: `when page.add.pressed:
    add_entry()

when page.entry.submitted:
    add_entry()

def add_entry():
    l!text = page.entry.get_text()
    if l!text != "":
        l!item = page.template.clone()
        l!item.text = l!text
        l!item.visible = true
        l!item.move_to(page.entries)
        page.entry.set_text("")

# The copies react to a click too. The first click ticks an entry off, the second removes it.
when page.template.pressed:
    l!done = l!clone.attributes["done"]
    if l!done == true:
        l!clone.delete()
    else:
        l!clone.attributes["done"] = true
        l!clone.text_transparency = 0.6`
      }
    ])
  },
  {
    id: 'chat', name: 'Message wall', hint: 'Everybody on the page sees the messages',
    make: () => site('Message wall', [
      box('panel', '{0, 560},{0, 600}', '#1b1b1f', [
        corner(16), pad(20),
        text('heading', 'Message wall', 26, { font: 'BuilderSansBold' }),
        {
          ...clear('messages', '{1, 0},{1, -120}', [list('Vertical', 6, { alignment_vertical: 'Bottom' })], { position: '{0, 0},{0, 56}' }),
          class: 'ScrollingFrame', canvassize: 'auto_y', scrollbar_thickness: '6', scrollbar_color: '#55555f'
        },
        input('message', 'Write something…', { position: '{0, 0},{1, 0}', anchor: '0, 1', size: '{1, -108},{0, 44}' }),
        button('send', 'Send', { position: '{1, 0},{1, 0}', anchor: '1, 1', size: '{0, 96},{0, 44}' }),
        text('line', '', 16, { size: '{1, -10},{0, 26}', visible: 'false', rich: 'true' })
      ], CENTER),
      {
        class: 'script', alias: 'chat', enabled: 'true', code: `when page.send.pressed:
    send()

when page.message.submitted:
    send()

def send():
    l!text = page.message.get_text()
    if l!text != "":
        broadcast(l!text)
        page.message.set_text("")

when message:
    l!line = page.line.clone()
    l!line.text = "<b>{l!messageSenderName}</b>  {l!messageContent}"
    l!line.visible = true
    l!line.move_to(page.messages)`
      }
    ])
  }
];

function component(id) {
  return COMPONENTS.find((entry) => entry.id === id).make({ dark: true });
}

/* ============================================================
 * MAKING THEM REAL
 * ============================================================ */

/**
 * Gives new nodes their IDs and unique names, and turns the code of their scripts into
 * blocks.
 *
 * @param {object[]} nodes - From `make()`
 * @param {object} [options]
 * @param {Set<string>} [options.used] - IDs that are taken; the new ones are added
 * @param {Iterable<string>} [options.names] - Names that are taken
 */
export function instantiate(nodes, { used = new Set(), names = [] } = {}) {
  const taken = new Set(names);
  const withIds = (node) => {
    const { class: cls, alias, children, code, ...rest } = node;
    const out = { class: cls, globalid: newId(used) };
    if (alias) out.alias = alias;
    Object.assign(out, rest);
    if (code !== undefined) out.code = code;
    if (children) out.children = children.map(withIds);
    return out;
  };
  const made = nodes.map(withIds);
  const index = new DocumentIndex(made);

  const finish = (node) => {
    if (node.code !== undefined) {
      const { events, errors } = compileCode(node.code, { index });
      if (errors.length) throw new Error(`Template "${node.alias}": ${errors[0].message}`);
      delete node.code;
      node.content = [];
      for (const { event } of events) {
        node.content.push({
          ...event,
          globalid: newId(used),
          ...freePlace(node.content),
          actions: event.actions.map((action) => ({ ...action, globalid: newId(used) }))
        });
      }
    }
    if (node.alias) {
      const base = node.alias;
      for (let n = 2; taken.has(node.alias); n++) node.alias = `${base}${n}`;
      taken.add(node.alias);
    }
    node.children?.forEach(finish);
  };
  made.forEach(finish);
  return made;
}

/** A new site from a template. */
export function makeSite(id) {
  const doc = SITES.find((entry) => entry.id === id).make();
  return { ...doc, webcontent: instantiate(doc.webcontent, { used: collectIds(doc) }) };
}
