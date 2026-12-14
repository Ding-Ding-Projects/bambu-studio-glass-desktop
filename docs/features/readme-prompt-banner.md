<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# README prompt banner

Shared rules and other projects · **Works here**. It works on this website.

## What it is

A rule for the README of the shared rule book.

## On this website

Tools has a README prompt banner page. Write or paste a README and the first-line check reads line 1 on every change: it passes only for a level one heading linking a PROMPT.md edition, and says why it fails otherwise. Run the apply step moves the banner back to line 1, puts one fresh managed word list block right beneath it from the word list you keep, and replaces any old block wherever it was; running it twice changes nothing. Trying a line above the banner is refused, Save README.md stays off while line 1 fails, and the outline lists the banner, the block and every heading with search. This repository's own README is checked the same way at build time and rightly has no banner.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/readme-banner.html)

## In the desktop app

From the app's record, docs/app-features.md: Nothing to build in the app. A rule for the shared rule book, not this app. The website runs the first-line check, the apply step and the refusal above the banner on any README on the README prompt banner page, and checks this repository's own README, which rightly has no banner.

## Settings

Open Tools, then README prompt banner.

## When it goes wrong

This rule is for the shared rules repository, not for this slicer, so the website checks the README you give it rather than this project's own.

## Privacy

Nothing is sent. The README stays in the tab until you save or copy it.

## How it was checked

Tests check every first-line failure, this repository's own README, the apply step moving the banner, replacing an old block and doing nothing the second time, the refusal above line 1, the outline, and that the preview never makes a live link or runs a script. A scripted run refused a line above the banner, broke line 1, saw Save turn off, ran the apply step and got the banner back with a three-word block, at 1440, 390 and 320 pixels wide.

## Related

- [Single-file editions](single-file-editions.md): The shared rules also come as single files.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/readme-prompt-banner.html) · [Every feature](README.md)
