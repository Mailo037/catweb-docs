---
title: "Full Account System"
author: "@electricdog"
category: "component"
catweb_version: "2.17.3.0"
tags: [UI, scripted, account, login, cookies]
type: "json,upload-code"
upload_code: "0oSbjx"
source: "catwebtemplates.com"
---

A login button in the top right corner for z4 accounts. It sends the visitor to another site, `account.z4.rbx`, and keeps the name and picture that come back in cookies, so the page shows them on the next visit. Your site needs cookies for it. Use it only to show a name: nothing checks who it is, and anybody can log in under any name by adding `?u=name` to the address. There is no button to log out, and it stops working when `account.z4.rbx` is offline.
