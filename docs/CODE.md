# CatWeb Code

The Web Runner can show every CatWeb script as blocks and as code. Both are the same script: what you change on one side changes on the other, and what you copy into the game is always blocks.

The code looks like Python. Open a script in the [Web Runner](https://mailo037.github.io/catweb-docs/) and press **Code** (or `3`). The list on the left has every command, a press puts it into your script.

```python
when loaded:
    points = 0

when page.click.pressed:
    points += 1
    page.score.text = "Points: {points}"
    if points == 10:
        play_sound(9114223170)
```

- [Events](#events)
- [Variables](#variables)
- [Text and numbers](#text-and-numbers)
- [Conditions](#conditions)
- [Loops](#loops)
- [Elements](#elements)
- [Functions](#functions)
- [Tables](#tables)
- [Cookies, sounds and messages](#cookies-sounds-and-messages)
- [Special cases](#special-cases)
- [What becomes of a line](#what-becomes-of-a-line)

## Events

Everything runs inside of an event. A script starts with `when …:`, and the lines below it are indented by four spaces.

```python
when loaded:
    log("The page is ready")

when page.start.pressed:
    page.menu.hide()

when key("E"):
    page.menu.show()

when page.search.submitted:
    query = page.search.get_text()

when message:
    log("{messageSenderName}: {messageContent}")
```

| Event | Runs when |
|---|---|
| `when loaded:` | the page is ready |
| `when page.name.pressed:` | a button is clicked or tapped. Also `right_clicked`, `mouse_down`, `mouse_up` |
| `when page.name.mouse_entered:` | the cursor moves onto an element. `mouse_left` when it moves off |
| `when page.name.submitted:` | Enter is pressed in a text box |
| `when page.name.changed:` | a property changes, its name is in `changedProperty` |
| `when key("E"):` | a key is pressed. `when any_key:` for all keys, the key is in `key` |
| `when message:` | a broadcast arrives, the text is in `messageContent` |
| `when site_message:` | a broadcast from another site arrives |
| `when donated:` / `when page.name.bought:` | something was bought |

## Variables

```python
when loaded:
    name = "Mia"        # for all scripts of the page
    o!speed = 2         # only for this script
    l!step = 0          # only for this run of the event
    l!step += o!speed   # also -= *= /= %= **=
    del name
```

Roblox filters the names of variables like chat messages, numbers always get through. You don't have to write them yourself: **Copy with numbered variables** in the menu of the site turns the names into numbers for the game and leaves your script as it is. A variable that already is a number, such as `{1}`, is written `v1`.

## Text and numbers

Braces put a variable into a text. Arithmetic works as you know it, the editor breaks it into the blocks it needs.

```python
when loaded:
    a = 6
    area = (a + 2) * a / 2
    text = "The area is {area}"
    rest = a % 4
    side = math.sqrt(area)
    lucky = random(1, 100)
    text = replace(text, "area", "size")
    words = split(text, " ")
    loud = upper("hello")
```

## Conditions

```python
when page.buy.pressed:
    if points >= price and not exists(owned):
        points -= price
        owned = true
    elif owned == "true":
        page.hint.text = "You have it already"
    else:
        page.hint.text = "Not enough points"

    if "cat" in title or title == "":
        log("fine")
    if 1 < points < 10:
        log("almost")
    size = "big" if points > 100 else "small"
```

`==` `!=` `>` `>=` `<` `<=` `in` `not in` `and` `or` `xor` `nor` `not` all work, and so do `exists(x)`, `key_down("W")`, `mouse_down("left")` and `dark_theme()`.

## Loops

```python
when loaded:
    repeat 3:
        log("three times")
    for i in range(5):
        log(i)            # 0 1 2 3 4
    for item in list:
        log(item)
    for name, value in prices:
        log("{name} costs {value}")
    while count < 10:
        count += 1
    forever:
        wait(1)
        if count == 0:
            break
```

A `forever` without a `wait` runs once per frame.

## Elements

`page.` and the name of an element. What fits comes up while you type.

```python
when page.open.pressed:
    page.menu.visible = true
    page.menu.background_color = "#1e1e22"
    height = page.menu.absolute_size
    page.menu.tween(position="{0.5, 0},{0.5, 0}", time=0.3, style="Back", direction="Out")
    page["my box"].text = "A name with a space needs quotes"

    copy = page.row.clone()
    copy.text = "New row"
    copy.move_to(page.list)
    copy.attributes["price"] = 20
    page.row.delete()
```

`site` is the page itself, `script` the script and `script.parent` the element it is in. All properties are at the end of the list on the left.

## Functions

```python
def greet(name, points):
    if points > 10:
        return "Hello champion {name}"
    return "Hello {name}"

when loaded:
    text = greet("Mia", 12)
    spawn count_down(3)               # doesn't wait for it
    ok, result = try greet("Tom", 1)  # goes on when it fails

def count_down(seconds):
    repeat seconds:
        wait(1)
    log("Done")
```

Parameters and `l!` variables belong to one run of the function. CatWeb has no local scope for other names.

## Tables

The first entry of a list is number 1.

```python
when loaded:
    list = ["a", "b"]
    list.append("c")
    list.insert(1, "first")
    list.pop()          # takes the last one away
    second = list[2]
    prices = {"apple": 2, "pear": 3}
    prices["plum"] = 4
    prices["apple"] += 1
    del prices["pear"]
    count = len(list)
    line = join(list, ", ")
```

## Cookies, sounds and messages

```python
when loaded:
    visits = cookies["visits"]
    if not exists(visits):
        visits = 0
    visits += 1
    cookies["visits"] = visits

    music = loop_sound(9114223170)
    music.volume = 0.4
    wait(5)
    music.stop()

    broadcast("Hi from {visits}")
    redirect("mysite.rbx/shop")
```

## Special cases

| You need | Write |
|---|---|
| A variable whose name is not one word | `var("my name")` |
| A function whose name is not one word | `call("my function", value)` |
| An element that a variable holds, where only an element fits | `object("{found}")` |
| A function inside of a table | `table["run"] = function(greet)` |
| A block the editor doesn't know | it stays in the code as `block({…})` and comes out unchanged |

A comment on a line of its own inside of an event becomes a comment block. A comment behind a command, and everything outside of an event, is only kept in this browser.

## What becomes of a line

Most lines are exactly one block. What the game has no block for is made of several:

| Code | Blocks |
|---|---|
| `x = a + b * 2` | Set, Set, Multiply, Increase. The value in between goes into a variable from `l!9001` up |
| `elif` | An If inside of the else |
| `a and b` | One If inside of the other, or the block for AND when both sides are variables |
| `while a < b:` | Repeat forever with an If and a Break |
| `for i in range(5):` | Repeat with a counter |

When blocks change, only the lines they belong to are written again. The rest of your code keeps its comments and empty lines. While the code has a mistake, the blocks stay as they were, and the editor says what is wrong and in which line.

The game allows 90 events in a script and 360 blocks in an event. The editor tells you when a script gets too large.
