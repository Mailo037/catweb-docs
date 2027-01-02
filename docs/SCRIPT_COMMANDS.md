<!-- Made by tools/script_commands.js. Change the text there. -->
# Script Commands

Everything a script can call, on one page: events, commands, functions of elements, and what each property is called. This is for looking things up. [CatWeb Code](CODE.md) explains the language, and [Page code](PAGE_CODE.md) the elements around it.

- [Dollar signs, braces and loops](#dollar-signs-braces-and-loops)
- [Sizes and places with a variable](#sizes-and-places-with-a-variable)
- [One script for many elements](#one-script-for-many-elements)
- [Properties](#properties)

## Dollar signs, braces and loops

A page is built once, and its scripts run later. `$` belongs to the building, braces belong to the running.

| | In names and texts of elements | In values of elements | In a script |
|---|---|---|---|
| A value of the page code, a parameter or `i` of a loop | `$i`, `${i + 1}` | `i`, `i + 1`, `(i * 10)%`, without `$` | `$i`, `"$accent"`: it is put in before the script starts |
| A variable of a script | not possible | not possible | `points`, in a text `"{points}"` |
| `for i in range(1, 5):` | makes elements, also whole scripts | | runs blocks, and stands inside of an event |

So it is `Text cell$i("Number ${i + 1}", position=(i * 40, 0))`, and for a component `card(i)`, not `card($i)`. Only names fit between braces: put `points + 1` into a variable first.

## Sizes and places with a variable

Sizes and places are texts in a script: scale and pixels across, then scale and pixels down. Without the inner braces a variable fits in:

```python
when page.start.pressed:
    l!part = points / 10
    page.bar.size = "{l!part}, 0, 1, 0"
    page.bar.tween(size="1, 0, 1, 0", time=0.5)
    page.dot.position = "0.5, {l!x}, 0, 20"
```

## One script for many elements

```catweb
Frame board(size=(400, 40), layout=row, gap=8):
    for i in range(1, 5):
        Button answer$i("$i", size=(80, 40)):
            script:
                when script.parent.pressed:
                    choose($i)

script logic:
    def choose(number):
        log("Chosen: {number}")
```

## Events

Every script starts with one of these at the start of a line. A loop can’t stand around an event.

| Write | What it does |
|---|---|
| `when loaded:` | Runs once, as soon as the page is ready. |
| `when any_key:` | Runs for every key. The key is in {key}. |
| `when message:` | Runs for a broadcast across the page or the site. The text is in {messageContent}. |
| `when site_message:` | Runs for a cross-site broadcast from another site. The text is in {messageContent}, the site in {sourceDomain}. |
| `when donated:` | Runs when a donation went through, which can take up to 7 days, and only on the page with the button. It brings {identifier}, {robuxAmount} and {purchasedNow}. |
| `when key("E"):` | Runs when a key is pressed. |
| `when page.box.pressed:` | Runs when a button is clicked or tapped. |
| `when page.box.right_clicked:` | Runs when a button is clicked with the right mouse button. |
| `when page.box.mouse_down:` | Runs as soon as the mouse button goes down on a button. |
| `when page.box.mouse_up:` | Runs when the mouse button is let go on a button. |
| `when page.box.mouse_entered:` | Runs when the cursor moves onto an element. |
| `when page.box.mouse_left:` | Runs when the cursor moves off an element. |
| `when page.box.submitted:` | Runs when Enter is pressed in a text box. |
| `when page.box.changed:` | Runs when a property of an element changes. Its name is in {changedProperty}. |
| `when page.box.bought:` | Runs when an avatar item was bought with this button. |
| `def name(value):` | A function. Its blocks run when the function is called |

## Console

| Write | What it does |
|---|---|
| `log(value)` | Writes into the console. |
| `warn(value)` | Writes a warning into the console. |
| `error(value)` | Writes an error into the console and ends this event. |

## Logic

| Write | What it does |
|---|---|
| `if a == b:` | Runs the lines below only when it is true. Also != > >= < <=, and, or, not |
| `elif …: / else:` | Runs when the if above it was not true |
| `if "a" in text:` | Is a text part of another one? |
| `if a in [1, 2, 3]:` | Is a value one of several? |
| `if exists(variable):` | Checks if a variable has a value. |
| `if key_down(key):` | Checks if a key is held down right now. |
| `if mouse_down(button?):` | Checks if the left mouse button is held down. |
| `if dark_theme():` | Checks if the visitor uses the dark theme. |
| `if page.box.is_child_of(element):` | Checks if an element is directly inside another one. |
| `if page.box.is_descendant_of(element):` | Checks if an element is anywhere inside another one. |
| `if page.box.is_ancestor_of(element):` | Checks if an element is around another one. |
| `wait(seconds)` | Pauses this script. Other events keep running. |

## Loops

There is no `continue`: put the rest of the loop into an `if`.

| Write | What it does |
|---|---|
| `repeat 10:` | Runs the lines below a number of times |
| `forever:` | Runs the lines below again and again, until break |
| `while a < b:` | Runs the lines below as long as it is true |
| `for item in list:` | Runs the lines below once per entry of a table |
| `for key, value in table:` | The same with the names of the entries |
| `for i in range(10):` | Counts from 0 to 9 |
| `break` | Leaves the innermost loop. |

## Looks

| Write | What it does |
|---|---|
| `page.box.property = value` | Changes an element. See [Properties](#properties) |
| `value = page.box.property` | Reads what an element looks like |
| `page.box.attributes["key"] = value` | Keeps a value on an element |
| `page.box.show()` | Shows an element. |
| `page.box.hide()` | Hides an element. |
| `page.box.set_text(text)` | Changes the text of an element. |
| `page.box.set_image(id)` | Changes the picture of an image. |
| `page.box.set_avatar(user_id, resolution?)` | Shows the avatar of a Roblox user. |
| `page.box.tween(property=value, time)` | Animates a property over time. |
| `copy = page.box.clone()` | Copies an element. The variable holds the copy. |
| `page.box.delete()` | Removes an element from the page. |

## Hierarchy

| Write | What it does |
|---|---|
| `page.box.move_to(parent)` | Moves an element into another one. |
| `parent = page.box.get_parent()` | Finds the element around an element. |
| `found = page.box.find_child(name)` | Finds an element directly inside another one, by its name. |
| `found = page.box.find_descendant(name)` | Finds an element anywhere inside another one, by its name. |
| `found = page.box.find_ancestor(name)` | Finds an element around another one, by its name. |
| `children = page.box.get_children()` | Lists the elements directly inside. |
| `children = page.box.get_descendants()` | Lists all elements inside. |

## Navigation

| Write | What it does |
|---|---|
| `redirect(url)` | Opens another page, for example mysite.rbx/shop. |
| `url = get_url()` | Reads the address of this page. |
| `result = query_param(name)` | Reads a value from the address, such as view in ?view=intro. |

## Variables

| Write | What it does |
|---|---|
| `name = value` | A variable for all scripts of the page |
| `o!name = value` | Only for this script |
| `l!name = value` | Only for this run of the event |
| `name += 1` | Also -= *= /= %= **= |
| `"Hi {name}"` | A text with a variable in it |
| `text = encoded("words")` | Harmless words of your own that Roblox censors by mistake, written as numbers. The page needs a decoder for it |
| `del name` | Removes a variable |
| `number = random(from, to)` | Sets a variable to a random whole number. |
| `text = round(text)` | Rounds a variable to the nearest whole number. |
| `text = floor(text)` | Rounds a variable down. |
| `text = ceil(text)` | Rounds a variable up. |
| `result = math_call(name, value)` | Runs the math function whose name is in a variable. With a fixed name write math.name(…): the game refuses it in this block. |

`result = math.…`, angles in radians: `abs(x)`, `acos(x)`, `asin(x)`, `atan(x)`, `atan2(y, x)`, `ceil(x)`, `clamp(x, min, max)`, `cos(x)`, `cosh(x)`, `deg(x)`, `exp(x)`, `floor(x)`, `fmod(x, y)`, `huge`, `log(x, base)`, `log10(x)`, `max(a, b)`, `min(a, b)`, `noise(x, y, z)`, `pi`, `pow(x, y)`, `rad(x)`, `random(from, to)`, `round(x)`, `sign(x)`, `sin(x)`, `sinh(x)`, `sqrt(x)`, `tan(x)`, `tanh(x)`.

## Sound

| Write | What it does |
|---|---|
| `play_sound(id)` | Plays a sound once. The variable controls it later. |
| `sound = loop_sound(id)` | Plays a sound again and again. |
| `stop_all_sounds()` | Stops every sound of the page. |
| `sound.volume = 0.5` | Changes the volume of a sound |
| `sound.speed = 1` | Changes the speed of a sound |
| `sound.pause()` | Pauses a sound. |
| `sound.resume()` | Goes on with a paused sound. |
| `sound.stop()` | Stops a sound for good. |

## Input

| Write | What it does |
|---|---|
| `x, y = cursor_position()` | Reads where the cursor is, in pixels. |
| `width, height = viewport_size()` | Reads the size of the page, in pixels. |
| `text = page.box.get_text()` | Reads what was typed into a text box. |

## Network

`broadcast` is only for talking to other players. For the scripts of your own page call a function.

| Write | What it does |
|---|---|
| `broadcast(message)` | Sends a message to all players on this page, over the servers of Roblox. For your own scripts, run a function instead. |
| `broadcast_site(message)` | Sends a message to all players on this site, over the servers of Roblox. |
| `broadcast_to(site, message)` | Sends a message to all players on another site. It arrives there in When cross-site message received. |
| `name = username()` | Name of the visitor. |
| `name = display_name()` | Display name of the visitor. |
| `id = user_id()` | Roblox user ID of the visitor. |

## Cookies

Kept for the next visit. Needs the gamepass for cookies.

| Write | What it does |
|---|---|
| `cookies["name"] = value` | Kept for the next visit |
| `value = cookies["name"]` | Reads it |
| `del cookies["name"]` | Deletes it |

## Time

| Write | What it does |
|---|---|
| `result = unix_time()` | Seconds since 1970, from the clock of the visitor. |
| `result = server_time()` | Seconds since 1970, from the server. |
| `result = tick()` | Seconds since 1970 with decimals, good for measuring. |
| `result = timezone()` | Hours between UTC and the visitor. |
| `result = format_date(format)` | The time right now as text. LT is the time, LL the date. |
| `result = format_unix(seconds, format)` | Turns a unix timestamp into text. |

## Color

| Write | What it does |
|---|---|
| `result = hex_to_rgb(hex)` | Turns a hex color into red, green, blue. |
| `result = hex_to_hsv(hex)` | Turns a hex color into hue, saturation, value. |
| `result = rgb_to_hex(rgb)` | Turns red, green, blue into a hex color. |
| `result = hsv_to_hex(hsv)` | Turns hue, saturation, value into a hex color. |
| `result = mix_colors(from, to, amount)` | Mixes two colors. |

## Text

| Write | What it does |
|---|---|
| `text = concat(a, b)` | Puts two texts together. |
| `count = length(text)` | Counts the characters of a text. |
| `text = replace(text, old, new)` | Replaces a part of the text in a variable. |
| `text = sub(text, start, end)` | Keeps only a part of the text in a variable. |
| `parts = split(text, separator)` | Cuts a text into an array. |
| `result = lower(text)` | Turns a text into lower case. |
| `result = upper(text)` | Turns a text into upper case. |

## Tables

The first entry is number 1. `"{list.1}"` and `"{prices.apple}"` also work inside of a text.

| Write | What it does |
|---|---|
| `list = [1, 2, 3]` | A table with entries in order, the first one is number 1 |
| `table = {"name": "Mia"}` | A table with names |
| `list = encoded(["a", "b", "c"])` | A long list of words in three blocks. The page needs a decoder for it |
| `table["name"] = value` | Also reads: value = table["name"] |
| `del table["name"]` | Removes an entry |
| `list.insert(position, value)` | Adds a value to an array, at the end when no position is given. |
| `list.append(value)` | Adds a value to an array, at the end when no position is given. |
| `list.pop(position?)` | Takes a value out of an array, the last one when no position is given. |
| `count = len(array)` | Counts the entries of an array. |
| `text = join(array, separator)` | Puts all entries of an array into one text. |

## Functions

| Write | What it does |
|---|---|
| `name(value)` | Runs a function |
| `result = name(value)` | Runs a function and keeps what it returns |
| `spawn name(value)` | Runs a function without waiting for it |
| `return value` | Ends the function and gives a value back |

## Names that are not one word

| Write | What it does |
|---|---|
| `page.box` | An element by its name |
| `page["my box"]` | An element whose name is not one word, or its ID |
| `page.box.property[name] = value` | A property whose name is in a variable, as CatWeb writes it: "Text Color" |
| `object("{found}")` | An element that a variable holds, where only an element fits |
| `var("my name")` | A variable whose name is not one word |
| `call("my function", value)` | Runs a function whose name is not one word |
| `table["run"] = function(greet)` | Puts a function into a table |
| `# note` | A comment. Inside of an event it becomes a block of its own |

## Properties

`page.name.property = value` changes it, `value = page.name.property` reads it, and `page.name.tween(property=value, time=0.3)` animates it. Many have another name on the element in page code. What belongs to a `Corner`, `Stroke` or `Gradient` needs that element with a name of its own: `Stroke edge(color=#333, thickness=1)`, then `page.edge.outline_color = "#f00"`.

| In a script | On the element | Elements | Value |
|---|---|---|---|
| `absolute_position` | only to read | all you can see |  |
| `absolute_rotation` | only to read | all you can see |  |
| `absolute_size` | only to read | all you can see |  |
| `alias` | `alias` | all you can see, Corner, Stroke, Shadow, Gradient, Padding, List, Grid, AspectRatio, SizeLimits, TextSizeLimits, FlexItem | a text |
| `anchor_point` | `anchor` | all you can see | `"0.5,0.5"` |
| `automatic_color` | `auto_color` | Button, ImageButton | `true`, `false` |
| `background_color` | `fill` | all you can see | `"#3b82f6"` |
| `background_transparency` | `background_transparency` | all you can see | a number |
| `bottom_padding` | `bottom` | Padding | `"0,12"` |
| `canvas_position` | only to read | Scroll | `"0.5,0.5"` |
| `canvas_size` | `canvassize` | Scroll | `"{0.5,0},{0,80}"` |
| `cell_padding` | `gap` | Grid | `"{0.5,0},{0,80}"` |
| `cell_size` | `cell` | Grid | `"{0.5,0},{0,80}"` |
| `clips_descendants` | `clip` | all you can see | `true`, `false` |
| `content_text` | only to read | Text, Button, Input |  |
| `cursor_position` | only to read | Input |  |
| `direction` | `direction` | List, Grid | a text |
| `editable` | `editable` | Input | `true`, `false` |
| `flex_mode` | `mode` | FlexItem | a text |
| `font` | `font` | Text, Button, Input | a text |
| `font_style` | `font_style` | Text, Button, Input | a text |
| `font_weight` | `weight` | Text, Button, Input | a text |
| `grow_ratio` | `grow` | FlexItem | a number |
| `height` | `height` | all you can see | `"0,12"` |
| `horizontal_alignment` | `align_x` | Text, Button, Input | a text |
| `horizontal_alignment` | `alignment_horizontal` | List, Grid | a text |
| `icon` | `icon` | all you can see | a text |
| `identifier` | `transfer_id` | Button, ImageButton | a text |
| `image_id` | `image` | Image, ImageButton | a text |
| `image_rect_offset` | `image_rect_offset` | Image, ImageButton | `"0.5,0.5"` |
| `image_rect_size` | `image_rect_size` | Image, ImageButton | `"0.5,0.5"` |
| `image_transparency` | `image_transparency` | Image, ImageButton | a number |
| `is_loaded` | only to read | Image, ImageButton |  |
| `item_id` | `product` | Button, ImageButton | a text |
| `item_line_alignment` | `alignment_item_line` | List, FlexItem | a text |
| `layer` | `layer` | all you can see | a number |
| `left_padding` | `left` | Padding | `"0,12"` |
| `line_height` | `line_height` | Text, Button, Input | a number |
| `list_horizontal_alignment` | `alignment_horizontal` | List, Grid | a text |
| `list_horizontal_flex` | `horizontal_flex` | List | a text |
| `list_padding` | `gap` | List | `"0,12"` |
| `list_vertical_alignment` | `alignment_vertical` | List, Grid | a text |
| `list_vertical_flex` | `vertical_flex` | List | a text |
| `max_visible_graphemes` | `max_visible_graphemes` | Text, Button, Input | a number |
| `maximum_size` | `max` | SizeLimits | `"0.5,0.5"` |
| `maximum_text_size` | `max` | TextSizeLimits | a number |
| `minimum_size` | `min` | SizeLimits | `"0.5,0.5"` |
| `minimum_text_size` | `min` | TextSizeLimits | a number |
| `mouse_icon` | `mouse_icon` | all you can see | a text |
| `name` | `alias` | all you can see, Corner, Stroke, Shadow, Gradient, Padding, List, Grid, AspectRatio, SizeLimits, TextSizeLimits, FlexItem | a text |
| `offset` | `offset` | Gradient | `"0.5,0.5"` |
| `order` | `order` | all you can see | a number |
| `outline_color` | `color` | Stroke | `"#3b82f6"` |
| `outline_thickness` | `thickness` | Stroke | a number |
| `outline_transparency` | `transparency` | Stroke | a number |
| `placeholder` | `placeholder` | Input | a text |
| `placeholder_color` | `placeholder_color` | Input | `"#3b82f6"` |
| `position` | `position` | all you can see | `"{0.5,0},{0,80}"` |
| `product_type` | `product_type` | Button, ImageButton | a text |
| `radius` | `radius` | Corner | `"0,12"` |
| `ratio` | `ratio` | AspectRatio | a number |
| `reference` | `href` | Button, ImageButton | a text |
| `resample_mode` | `resample_mode` | Image, ImageButton | a text |
| `rich` | `rich` | Text, Button, Input | `true`, `false` |
| `right_padding` | `right` | Padding | `"0,12"` |
| `robux_amount` | `robux_amount` | Button, ImageButton | a number |
| `rotation` | `rotation` | all you can see | a number |
| `rotation` | `angle` | Gradient | a number |
| `scale_type` | `scale_type` | Image, ImageButton | a text |
| `selection_start` | only to read | Input | a number |
| `shrink_ratio` | `shrink` | FlexItem | a number |
| `size` | `size` | all you can see | `"{0.5,0},{0,80}"` |
| `slice_center` | `slice_center` | Image, ImageButton | a text |
| `slice_scale` | `slice_scale` | Image, ImageButton | a number |
| `sort_order` | `sort` | List, Grid | a text |
| `stroke_mode` | `mode` | Stroke | a text |
| `stroke_offset` | `offset` | Stroke | `"0,12"` |
| `stroke_position` | `side` | Stroke | a text |
| `stroke_sizing_mode` | `stroke_sizing_mode` | Stroke | a text |
| `stroke_type` | `type` | Stroke | a text |
| `text` | `text` | Text, Button, Input | a text |
| `text_bounds` | only to read | Text, Button, Input |  |
| `text_color` | `color` | Text, Button, Input | `"#3b82f6"` |
| `text_size` | `font_size` | Text, Button, Input | a number |
| `text_transparency` | `font_transparency` | Text, Button, Input | a number |
| `tile_size` | `tile_size` | Image, ImageButton | `"{0.5,0},{0,80}"` |
| `tint` | `color` | Image, ImageButton | `"#3b82f6"` |
| `tooltip` | `tooltip` | all you can see | a text |
| `top_padding` | `top` | Padding | `"0,12"` |
| `truncate_text` | `truncate` | Text, Button, Input | a text |
| `vertical_alignment` | `align_y` | Text, Button, Input | a text |
| `vertical_alignment` | `alignment_vertical` | List, Grid | a text |
| `visible` | `visible` | all you can see | `true`, `false` |
| `width` | `width` | all you can see | `"0,12"` |
| `wrap_list` | `wrap_list` | List | `true`, `false` |
| `wrap_text` | `wrap` | Text, Button, Input | `true`, `false` |
