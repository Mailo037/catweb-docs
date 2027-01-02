---
title: "Decode URL"
author: "@electricdog"
category: "snippet"
catweb_version: "2.17.3.0"
tags: [script, utility, function, url, decoder, text]
type: "json,upload-code"
upload_code: "KmZ4eL"
source: "catwebtemplates.com"
---

A function that turns percent codes in a URL back into characters, so `Hello%20World%21` becomes `Hello World!`. Run `decodeURL` with the text and take the result. It is reliable for spaces and most punctuation, but has mistakes: `%31` becomes `+` instead of `1`, `%2B` stays as it is, `%25` becomes `%%` instead of `%`, umlauts, accents and emoji come out as wrong characters, small letters as in `%2f` are ignored, and the word "percent" in the text is turned into `%`.
