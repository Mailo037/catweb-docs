# The CatWeb browser and its editor

Where things are in CatWeb itself: the site editor, Discover, the settings and the keyboard shortcuts. Seen in the game in January 2027. Names are written as CatWeb shows them.

- [Import a page](#import-a-page)
- [Import only what changed](#import-only-what-changed)
- [Export something large](#export-something-large)
- [Find an error](#find-an-error)
- [The editor](#the-editor)
- [Pages, subdomains and error pages](#pages-subdomains-and-error-pages)
- [Your sites](#your-sites)
- [Discover](#discover)
- [Settings](#settings)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Rules for sites](#rules-for-sites)
- [Experiments](#experiments)
- [What is not described yet](#what-is-not-described-yet)

All addresses are in [Special Pages](CatDocs.md#special-pages).

## Import a page

1. Open the editor of the site: `catweb://domains/editor?site=mysite.rbx`.
2. Choose the right page in the menu with the name of the site, at the top left.
3. Press **Import**, the arrow down into a tray at the top right of the **Elements** panel, and give it the JSON.
4. Look for `###` in the blocks. Page code writes the original beside the field, as in `to (Hello)`: type it in again now, because the notes are gone once the page is loaded anew. [More about it](../docs/PAGE_CODE.md#when-roblox-censors-something).
5. Try it with **Test** (`F5`) and read the **Output** for errors of the scripts.
6. **Publish** (`Alt + P`). Visitors see nothing of it before that.

What happens to the IDs on import is in [JSON Import Behavior](CatDocs.md#json-import-behavior).

### Import only what changed

Importing a large page again takes minutes. When only a script changed, import that script alone and delete the old one:

1. Export **table**, **menu** and whatever else has elements, to learn the IDs they have in the game now. They are not the ones of your file.
2. Put these IDs into the references of the new script, and import it as an array with one element: `[{"class": "script", …}]`.
3. Delete the old script with the same name. Two of them would run everything twice.

This only works while the variables keep their numbers. If page code gives them new ones, the other scripts have to be imported as well.

### Export something large

When a page or element is too large, **Export** → **JSON** opens a window with an empty text field, and `Ctrl + C` copies nothing. A page of 950,000 characters did that, a single script of 134,000 was fine (January 2027). Export the parts one by one then: select an element or a script in **Elements** and press **Export** in its **Properties**.

### When publishing fails

**"Publish Failed. Failed to publish site. Please try again later."** can also mean that the page is too large. Trying again or loading the editor anew doesn't help then, while saving still works. Measured on the pages of a chess game (January 2027):

| Blocks in all scripts | JSON of page code with `--small` | The same, compressed with zstd | Publish |
|---|---|---|---|
| 4,295 | 590,000 characters | 57,800 bytes | works |
| 4,478 | 576,000 | 57,200 | works |
| 4,696, parts of scripts twice | 652,000 | 60,100 | works |
| 4,760, parts of scripts twice | 673,000 | 61,200 | fails |
| 4,613 | 641,000 | 61,400 | fails |
| 4,795 | 679,000 | 66,000 | fails |

So neither blocks nor characters decide. What fits all measurements is the **compressed size**, with a limit near 60,000 bytes: things that repeat cost little, everything new costs a lot. CatWeb doesn't confirm that. A page with up to 4,000 blocks should be safe. What helps:

- **Put a part onto a page of its own**, such as the bot of a game, and go there with `redirect`. Values travel in the address: [A site with several pages](../docs/PAGE_CODE.md#a-site-with-several-pages).
- **One button instead of many equal ones.** A board can be a single button that works out the square from the cursor position. 64 squares with an event each are 128 blocks and events.
- **One template instead of many elements.** Put one square, dot or row on the page and let a script make the others with `clone()` and `move_to()`. 64 squares took 0.03 seconds. It also makes the import faster: 147 elements instead of 376.
- **Loops.** Go through `get_children()` or a table, instead of one `Set` for each element.
- **Comments count as blocks.** In page code, put them behind a command, where they stay out of the JSON.

### Find an error

1. Press the red line in the **Output**, and then **Jump**. This ends the test, opens the script and marks the block that failed.
2. To see which script that is, press the list button above the `<>` button: in **Elements** it is the selected one.

## The editor

`catweb://domains/editor?site=mysite.rbx`

**At the left edge,** three buttons choose what the panel shows:

| Button | Panel |
|---|---|
| List | **Elements:** the tree of the page. Scripts are in it as well, with the sign `<>` |
| `<>` | **Output:** messages, warnings and errors of the scripts. Two buttons at its top right |
| Light bulb | The tutorial |

**Elements** has **Add Element** (Frame, Text, Image, Link, Image Link, Button, Image Button, Donation, Avatar Item, Input and more) and **Import** at the top right. **Back** leaves the list of new elements.

**Properties** is below it and belongs to the selected element, for example "root Properties". Its three buttons are **Export**, duplicate and delete. Export takes the selected element with everything in it, so select the one you want to share. The two ways to export are in [Sharing Elements / Pages](CatDocs.md#sharing-elements--pages).

**At the top right:**

| Button | What it does |
|---|---|
| Cup | Achievements (Roblox badges) |
| Share | Shares the site |
| Arrow out of a box | **Open public version:** the site as visitors see it |
| Arrows | Undo and redo |
| **Publish** | Puts the changes online |
| Arrow beside Publish | **Save** (`Ctrl + S`), **Test** (`F5`) and **Back to public version** |

Save and Publish are two things: saving keeps the work, publishing shows it to visitors. **Back to public version** is for going back to what is online.

## Pages, subdomains and error pages

The menu with the name of the site, at the top left of the editor, has three parts. A check mark is at the one that is open, and **+ Add** makes a new one: it is a text field, so type the name in lowercase letters and press Enter. Then press the new page in the list to open it.

- **Subdomains.** `(home)` is the site without a subdomain.
- **Pages on (home).** `/` is the start page, others are `/shop` or `/item`. The number beside it is used and possible, such as 4/30 with Premium. It counts the pages of the chosen subdomain.
- **Error Pages.** Your own page for **404 (Not Found)**, **403 (Private Page)** and **403 (Banned)**. The plus makes one.

The limits are in [Platform Features & Limits](CatDocs.md#platform-features--limits). An AI app can't make pages. It has to ask the user to add them here, and then to import each JSON into its page.

## Your sites

`catweb://domains` lists your sites with the time of the last edit, the one you edited last on top. There are buttons to sort and to search. A lock means that not everybody can open the site, a megaphone that it has an ad campaign. Three dots at the right open a menu.

**A new one** is made at `catweb://domains/register`. The name has to be unique and may only have letters and digits (some players can use hyphens as well). Each extra domain costs 29 Robux. Whoever registers one agrees to the [rules](#rules-for-sites).

**Everything about one site** is at `catweb://domains/info?site=mysite.rbx`:

| Entry | Address | What it is for |
|---|---|---|
| Analytics | `domains/analytics/overview?site=` | Visits since the beginning, average and total time of the last 7 days, and the most visited pages. Further areas: Engagement, Reach, Demographics |
| Ads Portal | `domains/ads?site=` | [Ad campaigns](CatDocs.md#ads-portal) |
| Version History | `domains/version-history?site=` | Go back to a version you published |
| Access | `domains/access?site=` | Who may open the site |
| Edit | `domains/editor?site=` | [The editor](#the-editor) |
| Delete | | Deletes the site |

The title of a site goes through the filter of Roblox. If this page shows `####` as its title, everybody else sees that, too: choose another title.

### Version history

It has the published versions of the last 30 days. Of several within one hour only the last one is kept, so export a copy before you try something big.

### Access

- **Public**, **Friends** or **Private** for the whole site.
- **Private Pages:** single pages that are closed while the rest is open.
- **Allowed Users** get in anyway, also to private pages.
- **Banned Users** are kept out. They see the error page 403 (Banned), the others 403 (Private Page).

People are added by username or ID. Nothing counts before **Save**.

## Discover

`catweb://discover` shows sites as cards, six in a row on a wide screen. A card has the thumbnail, the favicon and title, the domain, the description, and at the bottom the owner and the number of visits.

- A card that is an ad says **Sponsored** in place of the owner and the visits. It stands between the others and looks the same otherwise ([Ads Portal](CatDocs.md#ads-portal)).
- A long title is cut off with dots, here at about 28 characters. A description of up to three short lines is shown.
- The thumbnail is what people see first. A plain or empty one says nothing about the site, so show its name or the real thing.

How CatWeb chooses and sorts the sites is not known. An experiment called `remove_discover_page` was active for some players in January 2027, so this page may move or go.

## Settings

`catweb://settings/…` with the list of areas at the left.

| Area | Address | What is there |
|---|---|---|
| Appearance | `appearance` | **Theme** (18 colors, dark and light) and **Custom Themes**. **Show bookmarks bar:** without it the bar is only in new tabs. **New UI:** Enable New UI (experimental), Use new themes, Page glow, Send feedback |
| Accessibility | `accessibility` | **Saturation** from 0 to 100 %, which leaves images and websites as they are. **Sync with Roblox settings**, **Reduced Motion**, **High Contrast**, and a link to the keybinds |
| Cookies | `cookies` | Every site that stores something about you, with size and number of cookies, and a bin to delete it |
| Content | `content` | **Sites** and **Uploads**, with how many you have |
| Chat | `chat` | **Show chat window:** the button and window at the bottom right. **Show chat tag in chat**, also with `/hidetag`. The tag setting is not saved |
| Keybinds | `keybinds` | The list [below](#keyboard-shortcuts) |
| About | `about` | The version (v2.19.3.0 in January 2027), and links to What's New, Rules and Credits |

These settings are about CatWeb. Accessibility says itself that saturation doesn't change websites, and a site has no block to read any of them.

### Cookies can be deleted at any time

The bin asks "Delete site data?" and then deletes everything a site has saved for this visitor for good. CatWeb warns that this includes purchases the site saved that way. So as the maker of a site:

- A missing cookie is normal. Start with a default value instead of an error.
- Don't keep the only proof of a purchase or of a long game in a cookie of the visitor. See [Persistent / Cross-User Data](CatDocs.md#persistent--cross-user-data-relay-account).

### Uploads

`catweb://settings/content/uploads` lists what you shared with an upload code: the code, its name, the day it was made and how often it was used. The three buttons are:

- **Copy Upload Code:** shows the code to copy
- **Rename Upload:** a name of up to 50 characters. Others see it when they import the upload
- **Delete**

## Keyboard shortcuts

From `catweb://settings/keybinds`.

| In the browser | Keys |
|---|---|
| Open a new tab | `Ctrl + T` |
| Jump to the address bar | `Ctrl + L`, `Alt + D` or `F6` |
| Next tab, previous tab | `Ctrl + Tab`, `Ctrl + Shift + Tab` |
| A specific tab, the rightmost tab | `Ctrl + 1` to `8`, `Ctrl + 9` |
| Forward, backward | `Alt + Right`, `Alt + Left` |
| Close the tab | `Ctrl + W` or `Ctrl + F4` |
| Reopen a closed tab | `Ctrl + Shift + T` |
| Reload the page | `Ctrl + R` or `F5` |

| In the editor | Keys |
|---|---|
| Publish | `Alt + P` |
| Save | `Ctrl + S` |
| Undo, redo | `Ctrl + Z`, `Ctrl + Y` |
| Test | `F5` |
| Run current script | `Ctrl + F5` |
| Find in current script | `Ctrl + F` |
| Select all | `Ctrl + A` |
| Cut, copy, paste an element | `Ctrl + X`, `Ctrl + C`, `Ctrl + V` |
| Paste into the selected element | `Ctrl + Shift + V` |
| Duplicate element | `Ctrl + D` |
| Delete element | `Delete` or `Backspace` |
| Rename element | `F2` |

| With the mouse | How |
|---|---|
| Open a link in a new tab | `Ctrl` + left click, or middle click |
| Close a tab | Middle click on it |
| Delete a block in the editor | Middle click on it |
| Select several elements in the editor | `Ctrl` + left click |
| Select a range of elements in the editor | `Shift` + left click |
| Add several elements in the editor | `Shift` + left click |
| Resize from the center | Hold `Ctrl` |
| Resize and keep the proportions | Hold `Shift` |
| Scroll sideways | `Shift` + wheel |

A site that uses keys itself should stay away from these, above all from `F5`, `F6` and everything with `Ctrl` or `Alt`.

## Rules for sites

A summary. What counts are the pages in CatWeb: `catweb.rbx/en/rules` (of September 18, 2025) and `catweb.rbx/en/rules/chat` (of April 26, 2026). An AI app that is asked for something they forbid should say so and offer what is allowed.

**A site must not:**

- pretend to be CatWeb or somebody else to mislead people
- use donations to scam people
- use bugs of the editor or of CatWeb
- have political content
- have flashing pictures, fast changes or loud sounds that can cause seizures, unless a clear warning comes before them
- copy or resemble sites that break the Terms of Use of Roblox

Besides that, the Terms of Use and the Community Standards of Roblox apply, and the owner is responsible for what is on the site. Accounts made only to get free domains are forbidden, and paid things are not refunded after a ban.

### No chats between people

Everything that lets people send **their own words** to each other counts as a chat, and Broadcast must not be used for that.

| Forbidden | Allowed |
|---|---|
| A chat, private messages, a wall where people write to each other live | Texts you wrote yourself, such as menus and states |
| Replies to comments, because that is a conversation | Single comments on a post, a post on a board |
| Sending drawings or words people made to others without the filter of Roblox | A name for a pet, a text on a sign, announcements of an admin |
| Ready messages that can be put together to say anything | What happened in the game: a move, a score, who joined |

What people write or draw may only reach others through the moderation of Roblox: as a text in Broadcast, which filters it, or as permitted asset IDs. The site has to moderate it all the time. It must never become a free, live conversation in both directions.

**Ready messages to choose from** are allowed under these conditions:

- At most 12, and one every 10 seconds.
- They say what somebody wants to do in the game ("Defend the base"), not small talk. A site only for talking is not allowed.
- They fit the moment and mean nothing later, and repeating or combining them gives no new meaning.
- No slang, no contact outside, no relationships, no pressure.
- No full stop, exclamation mark or question mark at the end.
- They are sent as text, not as a number, so the filter sees them.

### What happens otherwise

- A site that breaks the chat rules can lose Broadcast. It gets it back after an appeal, once the part is removed.
- Other violations can limit the site, suspend it or block its name for good. A suspension can't be undone after 14 days, and the name is free for others then. A limited site without a successful appeal can lose its name after 3 months.
- Free domains that nobody uses can be given to others. When somebody takes the name, the old site is deleted for good.

## Experiments

`catweb://flags` lists the experiments that are on for you, and below it those of a site when you type its domain. CatWeb turns them on for some players first. So if a button or a limit is missing for one person and not for another, compare this list.

## What is not described yet

The profile of a player (`catweb.rbx/users/{id or username}`) and the search (`catweb.rbx/search?q=`) are only known by their addresses so far.
