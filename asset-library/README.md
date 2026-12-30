# CatWeb Asset Library

6,108 labelled icons and 2,406 labelled UI sounds from the Roblox Creator Store, ready to use in CatWeb by ID.

**Browse it with previews and search:** <https://mailo037.github.io/catweb-docs/asset-library/>

[`game/Assets.md`](../game/Assets.md) stays the short list of 84 matching Lucide icons and 8 sounds. Use that one first when you want everything on a page to match, and this library when it doesn't have what you need.

## For AI agents

- Search the category files below (or `icons.json` / `sounds.json`) for a name or a word from the last column. Don't load `icons.json` whole: it is large.
- Copy IDs exactly. Never change or invent one.
- Keep one look per page. Don't mix `outline`, `filled` and `cartoon` icons in the same bar.
- Icons whose look says `white` take any colour through `image_color`. For all other icons keep `image_color` at `#ffffff`, which leaves the colours as they are.
- Icons whose look says `dark` disappear on a dark page. Use them on light backgrounds only.

## Using an icon

```json
{
  "class": "ImageLabel",
  "globalid": "ic",
  "alias": "rocket",
  "size": "{0,24},{0,24}",
  "position": "{0,0},{0,0}",
  "image_id": "16149155554",
  "image": "rbxassetid://16149155528",
  "image_color": "#ffffff",
  "scale_type": "Fit",
  "background_transparency": "1"
}
```

- **`image_id` and `image` are two different numbers.** `image_id` is the decal, `image` is the texture inside it. Every row lists both, so copy both.
- **Favicon:** put the `image_id` number into the page's `favicon`. Rows marked `favicon` are bold and colourful enough to be recognised at tab size.
- **Set image (`106`)** takes the `image_id` number.

## Using a sound

```json
{"id": "5", "globalid": "s1", "text": ["Play audio", {"value": "15674975792", "t": "string", "l": "id", "assetbrowser": "audio"}, "→", {"value": "", "t": "string", "l": "variable?"}]}
```

The sounds were chosen and labelled from their Creator Store title, description, length and uploader. **Nobody listened to them while building this list**, so play a sound on its Creator Store page (`https://create.roblox.com/store/asset/<ID>`, the "Listen" button on the page above) before you publish. The 8 sounds in [`game/Assets.md`](../game/Assets.md) are the confirmed ones.

## Icons

| Category | Entries | Examples |
|---|---|---|
| [Navigation and arrows](icons/navigation.md) | 352 | home, menu, arrow-down, arrow-up, arrow-right, chevron-right |
| [Actions](icons/actions.md) | 561 | gear, pencil, search, refresh, trash-can, plus |
| [Status and alerts](icons/status.md) | 523 | lock, alert-triangle, bell, shield, check-circle, x-circle |
| [People and hands](icons/people.md) | 315 | users, user, thumbs-up, user-circle, users-group, user-gear |
| [Communication](icons/communication.md) | 171 | message-text, message-dots, mail, paper-plane, send, megaphone |
| [Media and design](icons/media.md) | 459 | microphone, volume-high, camera, paintbrush, headphones, image |
| [Shop and rewards](icons/commerce.md) | 396 | trophy, shopping-cart, star, crown, dollar-coin, shopping-bag |
| [Files, time and data](icons/files.md) | 413 | clock, folder, stopwatch, book-open, calendar, file-text |
| [Tech and devices](icons/tech.md) | 398 | gamepad, laptop, monitor, atom, globe, code |
| [Places and transport](icons/places.md) | 257 | map-pin, airplane, car, bicycle, compass, anchor |
| [Nature and weather](icons/nature.md) | 316 | lightning-bolt, fire, cloud, crescent-moon, sun, four-leaf-clover |
| [Animals](icons/animals.md) | 186 | paw-print, butterfly, penguin, snail, tiger-face, dragon-head |
| [Food and drink](icons/food.md) | 237 | apple, cheese, cherries, egg, bread, carrot |
| [Gaming and sports](icons/gaming.md) | 392 | crosshair, sword, backpack, crossed-swords, gamepad, pickaxe |
| [Symbols and shapes](icons/symbols.md) | 290 | heart, cube, sparkle, sparkles, triangle, halo |
| [Emoji and faces](icons/emoji.md) | 158 | smiley-face, ghost, skull, angry-face, crying-face, dead-face |
| [Brand logos](icons/brands.md) | 214 | roblox-premium-logo, roblox-logo, roblox-studio-logo, twitter-logo, roblox-plus-logo, robux-logo |
| [Everyday objects](icons/objects.md) | 204 | package, flashlight, lightbulb, backpack, t-shirt, binoculars |
| [UI parts and key prompts](icons/ui.md) | 266 | cursor, cursor-click, hand-pointer, checkbox-empty, hand-click, hand-tap |

## Sounds

| Category | Entries | Examples |
|---|---|---|
| [Click and tap](sounds/click.md) | 132 | button-click, ui-click, menu-click, menu-select, game-button-push, giant-button-press |
| [Hover](sounds/hover.md) | 65 | button-hover, tick, ui-hover, hover, menu-hover, ui-tick |
| [Toggle and switch](sounds/toggle.md) | 156 | ui-toggle, lever, lever-pull, car-dashboard-switch, flashlight-switch, hollow-metal-toggle-switch |
| [Open](sounds/open.md) | 108 | menu-open, ui-open, chest-open, drawer-open, mailbox-lid-open-close, popup |
| [Close and cancel](sounds/close.md) | 88 | menu-close, ui-close, cancel, drawer-close, window-close, wooden-window-close |
| [Whoosh and transition](sounds/transition.md) | 106 | ui-whoosh, reversed-whoosh, high-short-whoosh, short-dull-whoosh, wooden-swing-whoosh, soft-cloth-whoosh |
| [Paper and pages](sounds/page.md) | 70 | page-turn, book-pages-turning, page-flip, perforated-paper-rip, scrapbook-page-turn, card-flip |
| [Notification](sounds/notification.md) | 96 | notification, doorbell, phone-notification, ui-notification, popup-notification, shop-door-bell |
| [Success](sounds/success.md) | 56 | ui-confirm, correct-answer, correct-buzzer, keycard-accepted, rising-xylophone-success, success |
| [Coins and rewards](sounds/reward.md) | 129 | coin-collect, item-pickup, ui-purchase, level-up, purchase, cha-ching |
| [Error](sounds/error.md) | 74 | ui-error, wrong-answer, access-denied, error, lose, loser-sting |
| [Warning and alarm](sounds/warning.md) | 79 | alarm, siren, warning-beep, emergency-alert, fuzzy-alarm-buzzer, police-siren |
| [Typing](sounds/typing.md) | 86 | keyboard-click, keyboard-typing, typewriter-key, dialogue-blip, antique-typewriter-key, electric-typewriter |
| [Loading and startup](sounds/loading.md) | 59 | checkout-scanner-beep, giant-servo-power-up, motor-power-down, old-computer-startup, power-down, boot-up |
| [Drag, scroll and snap](sounds/drag.md) | 51 | plastic-ratchet, ratchet-wrench-winding, trackball-movement, item-grab, cardboard-box-grab, file-folder-set-down |
| [Pop and bounce](sounds/pop.md) | 107 | bubble-pop, balloon-pop, basketball-bounce, cork-pop, paper-bag-pop, small-bubble-float-pop |
| [Timer and countdown](sounds/timer.md) | 85 | clock-tick, clock-ticking, countdown-beep, three-second-countdown, timer-tick, countdown-start |
| [Sparkle and magic](sounds/magic.md) | 83 | wind-chimes, fairy-dust, soft-chime-cluster, sparkle, twinkle, falling-shimmer |
| [Impacts and risers](sounds/cinematic.md) | 101 | bass-drop, chinese-gong-hit, cymbal-screech, drum-roll, gong-hit, ominous-typewriter |
| [Tech and glitch](sounds/tech.md) | 157 | sonar-ping, tv-static, glitch, radio-beep, computer-scrolling-beeps, glassy-zap-whoosh |
| [Retro and 8-bit](sounds/retro.md) | 38 | 8-bit-jump, 8-bit-pinball-blip, 8-bit-riser, 8-bit-beep, arcade-game-over, retro-coin-collect |
| [Locks and keys](sounds/lock.md) | 80 | backpack-zipper, jeans-zipper, key-unlock-door, keys-in-padlock, locked-door, bag-zipper |
| [Camera, scissors, trash](sounds/tools.md) | 92 | camera-shutter, printer, date-stamp, pen-click, slow-scissors-cut, squeaky-scissors-snip |
| [Fun and reactions](sounds/fun.md) | 99 | party-horn, record-scratch, rubber-duck-squeak, truck-air-horn, cat-meow, dj-record-scratch |
| [Single notes](sounds/notes.md) | 118 | bar-glass-clink, ceramic-water-drip, drip-plop, finger-snap, glass-window-tap, glockenspiel |
| [Ambience loops](sounds/ambience.md) | 91 | air-conditioning-hum, airy-space-drone, city-ambience, city-night-ambience, crackling-fireplace, crickets |

## Data files

`icons.json` and `sounds.json` hold the same data as arrays with one entry per line.

| Key | Meaning |
|---|---|
| `id` | Icon: decal ID, for `image_id`, `favicon` and `Set image`. Sound: audio ID |
| `image` | Icon: texture ID, for `image` with `rbxassetid://` in front |
| `name`, `category`, `tags` | Labels, written by looking at the picture. Icons that show the same thing share a name |
| `style` | `outline`, `filled`, `color`, `cartoon`, `emoji`, `3d` or `pixel` |
| `tint` | `true` when the icon is pure white, so `image_color` can recolour it |
| `favicon` | `true` when it works as a favicon |
| `tone` | `dark` for black and dark grey icons, which need a light background |
| `docs` | `true` for the entries that are also in `game/Assets.md` |
| `seconds` | Length in whole seconds, `0` for under a second |
| `title`, `creator` | Title and uploader on the Creator Store, empty when Roblox censored the title |
| `credit` | Sound whose uploader names a source or a licence that wants credit: mention it on your page |
| `p` | Position in the preview sheets `previews/icons-NN.webp` (400 per sheet, 20 per row, 64 px each) |

## Where it comes from

Collected on 30 December 2026 from the public Creator Store search. Every entry that is not from `game/Assets.md` was labelled once and then checked a second time by another reviewer (all of them AI agents looking at the picture, or for sounds at the text). Icons were compared by picture to remove duplicates. Copyrighted characters, flags, real people, blurry images and anything unsafe were left out.

The assets belong to their uploaders on Roblox, and brand logos to the brands. An uploader or Roblox can take an asset down at any time. If an ID stops loading, pick another one with the same name.
