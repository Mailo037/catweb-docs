# Template Library

104 ready-made CatWeb pages, games, components and scripts, made by the community. Every folder in here is one template you can import into CatWeb.

The easiest way to look through them is the gallery: **<https://mailo037.github.io/catweb-docs/library/>**. It shows pictures, opens templates in the Web Runner and copies their JSON.

## What is in a folder

| File           | Required | What it holds                                                                 |
| -------------- | :------: | ----------------------------------------------------------------------------- |
| `info.md`      |    ✓     | A short block with the facts (below) and one paragraph about the template.    |
| `content.json` |    ✓\*   | The exported CatWeb JSON, unchanged.                                          |
| `credits.md`   |          | Who made it, with links to their profiles. Useful when it was several people. |
| `preview.webp` |          | A small picture for the gallery. We draw it, you do not need to add one.      |

\* Not needed when `info.md` has an `upload_code`.

The facts in `info.md`:

```markdown
---
title: "Neon button pack"
author: "@your-handle"
category: "component"
catweb_version: "2.19.0.0"
tags: [buttons, neon, ui]
type: "json"
---

Six neon buttons with hover effects. Each one works on its own, so you can delete the ones you do not need.
```

| Field            | Required | Value                                                                                          |
| ---------------- | :------: | ---------------------------------------------------------------------------------------------- |
| `title`          |    ✓     | Short name of the template                                                                     |
| `author`         |    ✓     | Whoever made it                                                                                |
| `category`       |    ✓     | `site`, `page`, `component` or `snippet`                                                       |
| `catweb_version` |    ✓     | The CatWeb version you tested it with                                                          |
| `tags`           |    ✓     | A list like `[menu, animation]`                                                                |
| `type`           |    ✓     | `json`, `upload-code` or `json,upload-code`, matching what is there                            |
| `upload_code`    |          | The six characters CatWeb shows when you upload a layout                                       |
| `site`           |          | The CatWeb site it comes from, like `your-site.rbx`                                            |
| `source`         |          | Where it was posted first                                                                      |

## Add your own

1. Copy [`_template/`](./_template/) and give the copy a short name in lowercase with dashes, such as `neon-button-pack`.
2. Fill in `info.md` and replace `content.json` with your export. Do not put comments in the JSON.
3. Import it into CatWeb once to make sure it works.
4. Several creators, or you want your profile linked? Fill in `credits.md`. Otherwise delete it.
5. Run `node tools/check_library.js` if you have Node.js, then open a pull request.

## I want my stuff gone

If you find your JSON or site in here and want it removed:

- Open a **pull request that deletes the folder**.
- Include **proof that it is yours**, such as a Discord message or a screenshot from inside CatWeb that shows the same site under your account.

We will merge it promptly once that checks out.

## Good to know

- The JSON is kept the way the game exported it. Real exports contain repeated IDs and older blocks, so the [validator](../tools/validate.js) complains about many of them.
- Templates that only have an upload code cannot be opened outside of CatWeb.
- The library used to be its own repository, [catweb-additional-resources](https://github.com/Mailo037/catweb-additional-resources). It moved here from commit [`3983eb5`](https://github.com/Mailo037/catweb-additional-resources/tree/3983eb59203d9cf93ecc02ab0b3b8024ac026a8e), where you can still see the originals and their history.

Big thanks to everyone who shared their work.
