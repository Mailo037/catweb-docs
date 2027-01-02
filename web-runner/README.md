# CatWeb Web Runner

Build whole [CatWeb](https://www.roblox.com/games/16855862021) sites in your browser: draw the page, write its scripts as blocks or as code, press Run, and copy the result into the game.

**Open it:** [mailo037.github.io/catweb-docs](https://mailo037.github.io/catweb-docs/). Or download the repository and open `web-runner/index.html`. Nothing to install, no account, and your sites stay in your browser.

## Build the page

- Start with a blank page or a finished one: landing page, clicker game, to-do list, message wall.
- **Objects** on the left lists the page, its elements and its scripts. A press on a script opens it, with all blocks in a list beside it, and a button switches between blocks and code.
- **Add** below the objects: drag elements, layouts and whole components (navigation bar, hero, card, dialog, tabs, switch) onto the page.
- Move, resize and sort right on the page. Lines show when things line up. Hold `Ctrl` to put something into another element, `Alt` to move freely.
- Objects with search, renaming and drag and drop. Every property of CatWeb, with color picker, fonts, images and effects.
- Arrange the window as you like: drag a panel by its dots to the other side, and a section of the properties to another place or above the page. **…** → **Everything back in its place** undoes that.
- Undo for everything.

## Write the scripts

- **Blocks:** all blocks of the game, and they look as they do there. Drag them together, press a value to change it, pick elements on the page. A block moves alone, with what is inside of it. Hold `Shift` to take those below along.
- **Code:** the same script as text that looks like Python, with suggestions, colors and messages that say what is wrong. See [CatWeb Code](../docs/CODE.md).
- Switch between the two whenever you like. Nothing gets lost.

## Try it

- **Run** starts the page with its scripts, the way the game does. Blocks light up while they run.
- **Find Images** and **Find Audio** at the end of every field for an ID: search the asset library by name or category and pick one.
- **Logs** shows what scripts print and their errors, and takes you to the block they come from. A second tab shows all variables while they change.
- The list of problems knows what CatWeb would refuse, and repairs what it can.

## Take it with you

- Everything is behind **Export**. **Copy for CatWeb** puts the site on your clipboard for the import of the game. **Copy with numbered variables** also turns the names of variables into numbers, because Roblox can censor names. The copy also has beside every field of a block [what belongs into it](../docs/PAGE_CODE.md#when-roblox-censors-something), in case Roblox censors it. **Copy with less text** leaves out the words of the blocks. **Copy as page code** is the site as [short text](../docs/PAGE_CODE.md) for AI apps. Paste such text or open a `.catweb` file, and it becomes a page.
- Save a file, copy a link that opens your site for others, or save a picture.
- You don't need the ID of an icon: click the small picture next to an image field and search for it by name.
- Paste or drop JSON from the game to go on with an existing site.

Works with mouse and keyboard and on a phone, in dark and in light. Press `?` for all shortcuts.

## What a browser can't show

Roblox hands out sounds only with a login, so they are a short tone. Pictures are the real ones. With `npm run serve` the server asks Roblox for them; on the website and from `file://` the browser asks [RoProxy](https://roproxy.com), a public mirror of the Roblox API, because Roblox itself doesn't answer other websites. Only the IDs are sent. A picture that isn't handed out is a placeholder with its ID. Purchases, messages to other sites and asset info are skipped with a note in the console. Always try the finished site in the game as well.
