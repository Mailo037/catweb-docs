---
title: "Chess Bot"
author: "@Mailo037"
category: "snippet"
catweb_version: "2.19.0.0"
tags: [chess, bot, ai, engine, script, function, game]
type: "json"
---

One script that plays chess. It has no elements and sends no broadcasts, so it fits into any chess page. Run the function `chessbot` with two arguments: the position as a [FEN](https://en.wikipedia.org/wiki/Forsyth%E2%80%93Edwards_Notation) and a level from 1 (easy) to 5 (strong). It returns the move as text, such as `e2e4`, or `e7e8q` when a pawn becomes a queen, or `none` when there is no legal move. In page code that is `move = chessbot("{fen}", 3)`.

It thinks for up to 2 seconds on level 1 and up to 7 on level 5, and the rest of the page keeps running. The first move prepares its tables and takes longer; run `chessbot_load` in the background when your page loads to avoid that. `chessbot_stop` ends a calculation that is still going on, which then returns the best move found so far. Your page has to know the rules of chess itself to check the moves of the player and to write the FEN. All variables of the bot are local or belong to its script (7300 and up), so they can't meet yours. It was tested in the Web Runner against Stockfish, not yet in the game. Free to use and to change.
