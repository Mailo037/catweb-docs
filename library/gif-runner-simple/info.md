---
title: "GIF Runner (first version)"
author: "Unknown"
category: "snippet"
catweb_version: "2.17.3.0"
tags: [GIF, script, spritesheet, animation, loop]
type: "json"
source: "catwebtemplates.com"
---

The older and simpler version: it plays one spritesheet in one image, over and over. Set the number of frames, the size of a frame, the width of the sheet and the time per frame at the top of the load event, and choose your picture on the image itself. To play several animations, at once or one after the other, take the newer version by @pugwares, but write `{l!object}` instead of `l!object` in its two Set blocks first, or it stops with an error.
