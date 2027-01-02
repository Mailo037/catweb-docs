# CatWeb Code

The Web Runner can show every CatWeb script as blocks and as code. Both are the same script: what you change on one side changes on the other, and what you copy into the game is always blocks.

The code looks like Python. Press a script under **Objects** in the [Web Runner](https://mailo037.github.io/catweb-docs/) and then **Code** (or `3`). The list button beside it opens every command, a press puts it into your script.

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
- [When both sides change](#when-both-sides-change)

Every command on one page: [Script commands](SCRIPT_COMMANDS.md).

## Events

Everything runs inside of an event. A script starts with `when …:`, and the lines below it are indented by four spaces. `pass` stands for "nothing", because an event, an `if` and a loop need at least one line.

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
| `when message:` | a message from `broadcast` or `broadcast_site` arrives. It brings `messageContent`, `messageSenderId` and `messageSenderName` |
| `when site_message:` | a message from `broadcast_to` arrives, sent on another site. It brings the same three and `sourceDomain` |
| `when donated:` | a donation went through. It brings `identifier` (the `transfer_id` of the button), `robuxAmount` and `purchasedNow`. This can take up to 7 days, and it only runs on the page with the button |
| `when page.name.bought:` | an avatar item was bought with this button |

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
    letters = length(loud)
```

`length(text)` counts the characters of a text, and `len(list)` the entries of a table. The game has a block for each. Where it is clear that something is a text, as in `len("hello")` or `len(page.name.text)`, `len` counts characters too. A variable could hold either one, so there you have to pick the right one.

Only names and entries fit between the braces: `"{score}"`, `"{prices.apple}"`, `"{list.1}"`. For anything else, also for an entry whose key is in a variable, put the result into a variable first.

`+` puts texts together when one side is surely a text, such as `"Hi "` in quotes, `str(x)` or `upper(x)`. Between two variables it always counts, because the game doesn't know what they hold. Then write both into one text:

```python
when key("1"):
    pin += "1"
    full_name = "{first}{last}"
    label = "Level " + level
    total = price + tax
```

### Addresses

Roblox normally censors an address such as `catweb.rbx/users` in a block to `###` when it is imported. [Page code](PAGE_CODE.md#scripts) takes it apart by itself. In a script that you import alone, do it yourself. The editor warns about it:

```python
when loaded:
    l!site = "catweb."
    l!site += "rbx"
    page.profile.reference = "{l!site}/users/1"
```

This goes for `redirect("mysite.rbx/shop")` as well: write `redirect("{l!site}/shop")`. Only the `href` of an element can have the address as it is.

### Words written as numbers

Sometimes Roblox censors harmless words of your own, and a long list of words is a block for each of them. `encoded(…)` writes such a text as numbers, and a decoder turns it back while the page runs:

```python
when loaded:
    page.hint.text = encoded("Slow and heavy")
    page.price.text = encoded("Half price: 50") + "%"
    animals = encoded(["cat", "dog", "fish"])
    page.first.text = animals[1]
```

> [!IMPORTANT]
> **The page needs the decoder.** Import the script [Text Encoder/Decoder](../library/text-encoder-decoder) by @StudioCompile into the page in CatWeb, upload code `RlBByg`. Without it the event stops at the first `encoded(…)`. It does more than decoding, so read [what it does](../game/Assets.md#44-the-decoder-to-import-and-its-codes) first. Building the page and the problems list say so once.

- Nothing is encoded without this word. Write all other text normally, and never use it for words the filter is right to block.
- Only texts in quotes and numbers go in, no `{variables}`, names or calls. What people type has to go through the filter.
- Letters, digits, accents and common signs work, but no emoji, no tab and no `%`.
- In a list, a comma stands between the entries, or a dot if one of them has a comma in it. When both are in the entries, make two lists.
- The decoder is a function called `d`. Name nothing else `d`.
- A script that has a function of its own called `encoded` goes on using that one.

The Web Runner decodes these texts by itself and says so once in the Console. In the blocks and after a way back to code they are `d("0330690910")`. Look at the text in the game before you publish. If it is empty or garbled there, or the event stops, move the event into the script of the decoder.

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

`in` looks for a part of a text. With a list written out it compares with every entry: `level in [5, 10, 15]` is the same as `level == 5 or level == 10 or level == 15`. To look through a list in a variable, use a loop:

```python
when loaded:
    if level in [5, 10, 15]:
        log("A new world")
    has_sword = false
    for item in bag:
        if item == "sword":
            has_sword = true
```

`or` stops at the first side that is true, and `and` at the first one that isn't. So `if vip == true or buy():` only runs `buy` when it has to.

Where a value belongs, `a or b` is `a` if there is something in it, and `b` if not. That is the short way to write a default. `a and b` is `b` if there is something in `a`, and otherwise an empty text. A variable that doesn't exist, an empty text and `0` count as nothing. The text `false` in a variable counts as something in the game, so write `if owned == true:` for a variable that holds true or false.

```python
when loaded:
    name = cookies["name"] or "Guest"
    page.hello.text = "Hi " + (nickname or name)
```

`none` is an empty text. `name == none` is true after `name = none` or when a text box is empty, but not for a variable, an entry or a cookie that was never set. For those there is `exists(name)`.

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

Parameters and `l!` variables belong to one run of the function. In the game, an `l!` variable that is set for the first time inside of `if`, `else` or a loop is gone after it: write `l!y = 0` before the `if` when you need it later. The problems list warns about it, and [page code](PAGE_CODE.md) adds the line by itself. CatWeb has no local scope for other names. A function has at most six parameters, each with a name of its own.

When a function ends without `return`, `x = greet()` leaves `x` as it was. Inside of something larger, as in `if is_big(5):` or `log(greet())`, the result is an empty text.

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
    board = [0] * 12    # twelve zeros
    boxes = [page.red, page.blue]
```

A list times a number is written out while the code becomes blocks. The number has to stand there itself, from 1 up, and the list can get 1000 entries. `[roll()] * 3` runs `roll` three times. For a number in a variable, append the entries in a loop.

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

    broadcast("Hi from {visits}")   # to all players on the page
    l!site = "mysite."
    l!site += "rbx"
    redirect("{l!site}/shop")
```

> [!IMPORTANT]
> **`broadcast()` is only for talking to other players.** It is like an HTTP POST to the servers of Roblox, which hand the message to everybody on the page or site. Never use it to make scripts of the same page work together: call a function or set a variable.

A message has at most 979 bytes. A table is packed before it is sent, and the brackets, quotes and commas you don't see count, too: keep clearly below the limit, or send a short text with a separator such as `|` and split it.

## Special cases

| You need | Write |
|---|---|
| A variable whose name is not one word | `var("my name")` |
| A function whose name is not one word | `call("my function", value)` |
| An element that a variable holds, where only an element fits | `object("{found}")` |
| A property whose name is in a variable, as CatWeb writes it: `"Text Color"` | `page.box.property[name]` |
| A function inside of a table | `table["run"] = function(greet)` |
| A block the editor doesn't know | it stays in the code as `block({…})` and comes out unchanged |

A comment on a line of its own inside of an event becomes a comment block. A comment behind a command, and everything outside of an event, is only kept in this browser.

## What becomes of a line

Most lines are exactly one block. What the game has no block for is made of several:

| Code | Blocks |
|---|---|
| `x = a + b * 2` | Set, Set, Multiply, Increase. The value in between goes into a variable from `l!9001` up |
| `l!x = 6 * (1 - y)` | Set, Decrease, Multiply. With `+` and `*`, a number in front waits until the rest is worked out. Only for a local variable: others take one block more, because after an error somebody could read half of the result |
| `t = [1, 2, 3]` | One Split of the text `1,2,3`. When an entry has a comma in it, such as `"1,0"`, a dot stands between them. Look for `###` after the import, a long list could be censored as a whole |
| `t = ["a", "b"]` | Create table and an Insert for each entry, as soon as one of them is no number, or when both signs are in them, as in `["0.5,0", "1,0"]`. Roblox could censor words in one long text |
| `x = encoded("Cat")` | Run function `d` with `0330690910` |
| `t = encoded(["cat", "dog"])` | Set the variable for the result to nothing, Run function `d`, and one Split, no matter how long the list is |
| `t = [page.a, page.b]` | Create table and a Set entry for each element |
| `t = [0] * 12` | The same as the list with twelve entries, so one Split |
| `x in [3, 5]` | The same as `x == 3 or x == 5`, so an If for every entry |
| `elif` | An If inside of the else |
| `a and b` | One If inside of the other, or the block for AND when both sides are variables |
| `a or b` | An If for each side that notes in a variable whether it is true, and one more for what follows |
| `x = a or b` | Set `x` to `a`, an If that looks whether something is in it, and Set `x` to `b`. A local variable, also the one for a value in between, is set once before the If when it has to be, or the game forgets it at the end |
| `1 < f() < 10` | The middle is worked out once and goes into a variable |
| `log(f() + 1)` | Set the variable for the result to nothing, Run function, and then the line itself |
| `while a < b:` | Repeat forever with an If and a Break |
| `log(list[i])` | Get entry, and then the line itself |
| `for i in range(5):` | Repeat with a counter |
| `for l!value in l!value:` | Set another variable to the inner list, and the loop over that one. The game reads the list again before every round, and by then `l!value` is something else |

The game allows 90 events in a script and 360 blocks in an event. The editor tells you when a script gets too large.

## When both sides change

When blocks change, only the lines they belong to are written again. The rest of your code keeps its comments, formulas and empty lines. When you delete an event in the blocks, the comment right above it goes too. Comments that an empty line keeps apart from it stay, such as a title or an event you have switched off. When the event comes back, they stand there once, and a copy of it doesn't bring them along. When an element gets another name, the code follows. An element that was deleted stays in the code with its ID, as in `page["k3"]`.

While the code has a mistake, the blocks stay as they were, and the editor says what is wrong and in which line. What you have typed is kept in this browser until it can be read, also when you open another script or reload the page. If the browser has no room left for it, the editor says so.

You can go on with the blocks meanwhile. Changes in other events come into your code. Only when you have changed the same event on both sides does the editor ask: **Keep the code** or **Use the blocks**. The answer is only about that event, even when its mistake reaches further, such as a text without closing quotes. The comments beside it stay as they are.

When the same site is open in two windows and you write in both, the second one goes on as a site of its own. The other version is in **Your sites**, with its comments and everything unfinished.

`Ctrl+Z` in the code takes back what was typed, also after a look at the blocks or another script. What you have changed in the blocks between two looks at the code is one step there. When nothing typed is left, it goes on with the other changes of the site.
