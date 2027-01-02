# CatWeb design kit

Blocks in [page code](https://mailo037.github.io/catweb-docs/docs/page-code.md) that follow the [design rules](SKILL.md). Copy the values and styles first, change the colors to fit your subject, then copy the blocks you use. They work in one file or as `include "kit.catweb"`. A component that isn't used costs nothing in the page.

The kit gives you correct parts, not a finished look. Put your own picture, your own color and one detail of your own into it.

- [Values and styles](#values-and-styles)
- [Page and bar](#page-and-bar)
- [Opening](#opening)
- [Section and feature](#section-and-feature)
- [Cards](#cards)
- [Offers](#offers)
- [Form](#form)
- [Dialog](#dialog)
- [Status](#status)
- [Results and loading](#results-and-loading)
- [Feed](#feed)
- [Toast](#toast)
- [Tool with a side bar](#tool-with-a-side-bar)
- [Pictures from frames](#pictures-from-frames)
- [Icons](#icons)

## Values and styles

```catweb
# Neutrals with a trace of the accent. Change all of them together.
ground = #141614
surface = #1d201d
raised = #282c28
line = #3a403a
ink = #eef1ec
quiet = #a7aea5
accent = #b7e26b
on_accent = #18210a
bad = #ff8f85
good = #7fd99a
display = "16658237174"

style Text(font=BuilderSans, font_size=17, color=ink, wrap=true, align=left)
style Button(font=BuilderSans, weight=SemiBold, font_size=17)
style headline(font=display, weight=SemiBold, font_size=42)
style title(font_size=24, weight=SemiBold)
style name(font_size=18, weight=SemiBold)
style note(color=quiet)
style small(color=quiet, font_size=14, weight=Medium)
style primary(fill=accent, color=on_accent, corner=12)
style second(fill=raised, color=ink, corner=12)
```

For a light page: `ground = #f4f5f1`, `surface = #ffffff`, `raised = #e8eae3`, `line = #cfd3c8`, `ink = #20241e`, `quiet = #5b6357`, `accent = #3f6212`, `on_accent = #ffffff`, `bad = #b3261e`, `good = #1b6e3a`.

## Page and bar

`screen` scrolls and centers its sections. `bar` stays at the top, so it stands outside of `screen`.

```catweb
component screen():
    Scroll(size=(100%, 100% - 56), position=(0, 56), fill=none, scrollbar_thickness=4, scrollbar_color=line, padding=(24, 24, 64, 24), layout=column, gap=72, align=(center, top)):
        slot

component bar(brand, action, width=860):
    Frame(size=(100%, 56), fill=ground, padding=(0, 24), layer=10, layout=row, align=(center, center)):
        Frame(size=full, fill=none):
            SizeLimits(max=(width, inf))
            Text("$brand", size=(60%, 100%), weight=Bold, font_size=20, align=(left, center))
            Button $name_action("$action", size=(132, 40), position=(right, center), style=second)
```

`to_part` scrolls `screen` to one of its parts, for links in the bar. It reads the place while the page runs, so it stays right when something above grows.

```catweb
component to_part(scroller, link, part):
    Folder():
        script:
            when page.$link.pressed:
                l!part = page.$part.absolute_position
                l!top = page.$scroller.absolute_position
                l!now = page.$scroller.canvas_position
                l!part = split(l!part, ",")
                l!top = split(l!top, ",")
                l!now = split(l!now, ",")
                l!y = l!part[2] - l!top[2]
                l!y += l!now[2]
                l!y -= 24
                page.$scroller.tween(canvas_position="0, {l!y}", time=0.4, style="Quad", direction="Out")
```

## Opening

Text on the left, a picture of the real thing on the right. What is indented below `opening` becomes the picture.

```catweb
component opening(headline, text, action, width=860):
    Frame(size=(100%, 256), fill=surface, corner=20, clip=true):
        SizeLimits(max=(width, inf))
        Frame(size=(52%, 100%), fill=none, padding=(0, 16, 0, 32), layout=column, gap=24, align=(left, center)):
            Frame(size=(100%, auto), fill=none, layout=column, gap=8):
                Text("$headline", size=(100%, auto), style=headline)
                Text("$text", size=(100%, auto), style=note)
            Button $name_action("$action", size=(168, 44), style=primary)
        Frame(size=(48%, 100%), position=(right, 0), fill=none, clip=true):
            slot
```

## Section and feature

```catweb
component section(heading, width=860):
    Frame(size=(100%, auto), fill=none, layout=column, gap=20):
        SizeLimits(max=(width, inf))
        Text("$heading", size=(100%, auto), style=title)
        slot

# Picture and text side by side. flip=true puts the picture on the right.
component feature(heading, text, flip=false, width=860):
    Frame(size=(100%, 240), fill=none):
        SizeLimits(max=(width, inf))
        Frame(size=(50%, 100%), position=(right, 0) if flip else (0, 0), fill=surface, corner=20, clip=true):
            slot
        Frame(size=(50% - 32, 100%), position=(0, 0) if flip else (right, 0), fill=none, layout=column, gap=8, align=(left, center)):
            Text("$heading", size=(100%, auto), style=title)
            Text("$text", size=(100%, auto), style=note)
```

## Cards

Surfaces have no outline: they are one step brighter than what is around them. Only where that isn't enough, for example over a picture, put `faint edge()` into the surface. It is barely visible, and it should stay that way.

```catweb
component faint():
    Stroke(color=ink, thickness=1, transparency=0.92)

component cards():
    Frame(size=(100%, auto), fill=none, layout=row, wrap_list=true, gap=12):
        slot

component card(picture, heading, text):
    Frame(size=(33.3% - 8, 136), fill=surface, corner=12, padding=20, layout=column, gap=6):
        SizeLimits(min=(220, 0))
        Image(picture, size=(24, 24), color=accent)
        Text("$heading", size=(100%, auto), style=name)
        Text("$text", size=(100%, auto), style=note, font_size=16)
```

## Offers

The button says what state the offer is in. Connect your own purchase where the comment is.

```catweb
component offer(heading, benefit, price, main=false):
    Frame(size=(33.3% - 8, 208), fill=raised if main else surface, corner=12, padding=20):
        SizeLimits(min=(220, 0))
        Frame(size=(100%, 100% - 56), fill=none, layout=column, gap=6):
            Text("$heading", size=(100%, auto), style=name)
            Text("$price", size=(100%, auto), style=title)
            Text("$benefit", size=(100%, auto), style=note, font_size=16)
        Button $name_buy("Buy", size=(100%, 44), position=(0, bottom), style=primary if main else second)
        script:
            when page.$name_buy.pressed:
                # Ask for the purchase here, and go on only when it went through
                page.$name_buy.text = "Owned"
                page.$name_buy.background_color = "$line"
                page.$name_buy.text_color = "$ink"
```

## Form

```catweb
component form(heading, text):
    Frame(size=(100%, auto), fill=surface, corner=20, padding=24, layout=column, gap=20):
        SizeLimits(max=(440, inf))
        Frame(size=(100%, auto), fill=none, layout=column, gap=4):
            Text("$heading", size=(100%, auto), style=title)
            Text("$text", size=(100%, auto), style=note)
        slot

# $name_input is the field, $name_help the line below it. The outline is only there while something is wrong: wrong_… shows it, right_… hides it.
component field(label, hint, help=""):
    Frame(size=(100%, auto), fill=none, layout=column, gap=6):
        Text("$label", size=(100%, auto), weight=Medium)
        Input $name_input("$hint", size=(100%, 44), fill=raised, color=ink, placeholder_color=quiet, font=BuilderSans, font_size=17, corner=12, padding=(0, 14), align=(left, center)):
            Stroke $name_edge(color=bad, thickness=1.5, transparency=1, mode=Border)
        Text $name_help("$help", size=(100%, auto), style=small)
        script:
            def wrong_$name(reason):
                page.$name_edge.tween(outline_transparency=0, time=0.2, style="Quad", direction="Out")
                page.$name_help.text = reason
                page.$name_help.text_color = "$bad"

            def right_$name():
                page.$name_edge.tween(outline_transparency=1, time=0.2, style="Quad", direction="Out")
                page.$name_help.text = "$help"
                page.$name_help.text_color = "$quiet"
```

## Dialog

Place it at the end of the page, outside of `screen`. `open_…` and `close_…` show and hide it.

```catweb
component dialog(heading, text, action, cancel="Cancel"):
    Frame(size=full, fill=#000000, background_transparency=0.4, layer=50, visible=false):
        Frame $name_box(size=(360, auto), position=center, fill=surface, corner=20, padding=24, layout=column, gap=20):
            Frame(size=(100%, auto), fill=none, layout=column, gap=8):
                Text("$heading", size=(100%, auto), style=title)
                Text("$text", size=(100%, auto), style=note)
            Frame(size=(100%, 44), fill=none, layout=row, gap=12):
                Button $name_no("$cancel", size=(50% - 6, 44), style=second)
                Button $name_yes("$action", size=(50% - 6, 44), style=primary)
        script:
            def open_$name():
                page.$name_box.position = "{0.5,0},{0.5,24}"
                page.${name}.show()
                page.$name_box.tween(position="{0.5,0},{0.5,0}", time=0.3, style="Exponential", direction="Out")

            def close_$name():
                page.${name}.hide()

            when page.$name_no.pressed:
                close_$name()
```

## Status

The answer first. Use `good` or `bad` for the color, never color alone.

```catweb
component status(picture, heading, text, tone=good, width=700):
    Frame(size=(100%, auto), fill=none, layout=column, gap=12, align=(center, top)):
        SizeLimits(max=(width, inf))
        Image $name_sign(picture, size=(64, 64), color=tone)
        Text $name_answer("$heading", size=(100%, auto), style=headline, font_size=32, align=center)
        Text $name_why("$text", size=(100%, auto), style=note, align=center)
```

## Results and loading

`waiting` has the shape of `result`. Show it first, hide it when the results are there.

```catweb
component result(source, heading, text):
    Frame(size=(100%, auto), fill=none, layout=column, gap=4):
        SizeLimits(max=(560, inf))
        Text("$source", size=(100%, auto), style=small)
        Text("$heading", size=(100%, auto), style=name)
        Text("$text", size=(100%, auto), style=note)

component waiting(first=45%, second=90%):
    Frame(size=(100%, auto), fill=none, layout=column, gap=8):
        SizeLimits(max=(560, inf))
        Frame(size=(22%, 12), fill=raised, corner=4)
        Frame(size=(first, 18), fill=raised, corner=4)
        Frame(size=(second, 14), fill=raised, corner=4)
```

## Feed

```catweb
component post(who, when_, text):
    Frame(size=(100%, auto), fill=none, layout=column, gap=8):
        SizeLimits(max=(480, inf))
        Frame(size=(100%, 32), fill=none, layout=row, gap=10, align=(left, center)):
            Frame(size=(32, 32), fill=raised, corner=16)
            Text("$who", size=(auto, 32), style=name, wrap=false, align=(left, center))
            Text("$when_", size=(auto, 32), style=small, wrap=false, align=(left, center))
        Frame(size=(100%, auto), fill=surface, corner=12, padding=(12, 16)):
            Text("$text", size=(100%, auto))
```

## Toast

Says that something worked, and goes away again. Errors belong where they happened, not here.

```catweb
component toast():
    Frame(size=(auto, 44), position=(center, bottom + 60), fill=raised, corner=12, padding=(0, 20), layer=60):
        Text $name_text("", size=(auto, 44), wrap=false, align=(center, center))
        script:
            def say_$name(text):
                page.$name_text.text = text
                page.${name}.tween(position="{0.5,0},{1,-24}", time=0.4, style="Exponential", direction="Out")
                wait(2.5)
                page.${name}.tween(position="{0.5,0},{1,60}", time=0.3, style="Quad", direction="In")
```

## Tool with a side bar

For a panel, a dashboard or settings. `side` holds the places, `work` the content. `figure` is one number, `entries` one card for a whole list, `entry` a line in it.

```catweb
component side():
    Frame(size=(216, 100% - 56), position=(0, 56), fill=ground, padding=8, layout=column, gap=4):
        slot

component place(picture, label, here=false):
    Button("", size=(100%, 40), fill=raised if here else none, corner=12):
        Image(picture, size=(20, 20), position=(12, center), color=ink if here else quiet)
        Text("$label", size=(100% - 44, 100%), position=(44, 0), color=ink if here else quiet, weight=Medium, align=(left, center))

component work(width=800):
    Scroll(size=(100% - 216, 100% - 56), position=(216, 56), fill=none, scrollbar_thickness=4, scrollbar_color=line, padding=(24, 24, 48, 24), layout=column, align=(center, top)):
        Frame(size=(100%, auto), fill=none, layout=column, gap=12):
            SizeLimits(max=(width, inf))
            slot

component figure(label, value, hint=""):
    Frame(size=(33.3% - 8, 112), fill=surface, corner=12, padding=16, layout=column, gap=2):
        Text("$label", size=(100%, 20), style=note, font_size=16)
        Text $name_value("$value", size=(100%, 32), style=title)
        Text("$hint", size=(100%, 20), style=small)

component entries(heading):
    Frame(size=(100%, auto), fill=surface, corner=12, padding=(8, 16)):
        Frame(size=(100%, auto), fill=none, layout=column):
            Text("$heading", size=(100%, 44), style=name, align=(left, center))
            slot

# state says how it is. With wrong=true it says what to do, in the color for errors.
component entry(heading, state, amount, action="Edit", wrong=false):
    Frame(size=(100%, 72), fill=none):
        Frame(size=(100%, 1), fill=line)
        Text("$heading", size=(100% - 190, 24), position=(0, 14), style=name, wrap=false)
        Text $name_state("$state", size=(100% - 190, 20), position=(0, 38), style=small, color=bad if wrong else quiet, wrap=false)
        Text("$amount", size=(80, 24), position=(right - 100, center), align=(right, center))
        Button $name_edit("$action", size=(84, 40), position=(right, center), style=second)
```

## Pictures from frames

Pieces with their middle at `position` can be turned. `drawing` is a stage of a fixed size in the middle, so nothing moves apart when the page gets narrower. Clipping ignores round corners: keep what is drawn away from the corners, or round the piece that touches them.

```catweb
component drawing(width, height):
    Frame(size=(100%, 100%), fill=none, clip=true):
        Frame(size=(width, height), position=center, fill=none):
            slot

component piece(x, y, width, height, paint, turn=0, round=3):
    Frame(size=(width, height), position=(x, y), anchor=(0.5, 0.5), rotation=turn, fill=paint, corner=round)
```

## Icons

White icons of one set that take any `color`. Don't mix them with others. In one row all have the same size, and the middle of icon and text lies on one line. More are in the [library](https://mailo037.github.io/catweb-docs/asset-library/index.html).

```catweb
icon_check = (112808388077811, 114592686614728)
icon_close = (115618879633231, 85185328783890)
icon_search = (77505819126275, 122573675988962)
icon_menu = (79255772679253, 133861962933866)
icon_home = (77267754233811, 107161927526146)
icon_settings = (123045282429289, 78473877791839)
icon_next = (110369366014847, 137800873455939)
icon_plus = (120619574272967, 94122143082656)
icon_warning = (136188578550326, 104463236123312)
icon_done = (136359820253042, 106855593386237)
icon_star = (114977965236166, 97216314189993)
icon_user = (76527276016929, 81489458260315)
icon_shield = (140222131134233, 93618804747319)
icon_picture = (76689869000450, 80756050981651)
icon_bell = (97583588538433, 122049191647082)
icon_heart = (85566723106626, 105291564639239)
icon_play = (96618943241588, 138745967577280)
icon_trash = (134000466029585, 137246078911422)
icon_download = (80339124484731, 123012623525091)
```
