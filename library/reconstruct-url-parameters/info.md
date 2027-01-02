---
title: "Reconstruct URL Parameters"
author: "Unknown"
category: "snippet"
catweb_version: "2.17.3.0"
tags: [script, utility, function, url, query-string, parameters]
type: "json"
source: "catwebtemplates.com"
---

A function that adds a parameter to a URL or changes its value. Run `reconstructParameters` with the URL, the name and the new value, and it returns the new URL with percent codes decoded. Use `current` as the URL for the page the visitor is on. Changing an existing value only works that way, because the old value is always read from the open page: with another URL, `?a=1` becomes `?a=91` instead of `?a=9`. Adding one also goes wrong if another name ends in the same letters: adding `a` to `?data=5` gives `?data=95`. `%7C` becomes a backtick instead of `|`. It brings its own function called `decodeURL`, so rename one of them if you also use the Decode URL template.
