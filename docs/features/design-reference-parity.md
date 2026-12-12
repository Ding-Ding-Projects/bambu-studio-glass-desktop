<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Built to match the design

Proof and captures · **Works here**. It works on this website.

## What it is

What is built is compared with its design boards, screen by screen.

## On this website

Board and build sets each of the 14 screen boards beside the same screen of the built app, one board per page, with a slider that wipes the board over the build and two rough numbers: how close the colours are and how well the edges of panels, text and buttons line up. The boards are drawn from their own files by a script in the repository, which also writes the numbers. Every board now has its built screen, Calibration included.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/boards.html)

## How it was checked

12 December 2026: redone on the captures retaken at commit 6c490eb, with the Calibration capture taken from the app's Calibration tab; the 14 boards drawn and measured by site/board-shots.cjs, the pages and the slider tried in Electron's Chromium at 1440 and 390 pixels. The numbers are rough: the boards are drawn without their web fonts and hold invented sample data.

## Related

- [Material Design 3](material-design.md): Every surface follows Material Design 3: its colour roles, type scale, shapes, elevation, motion and the anatomy of its parts.
- [Design files in the repository](design-folder.md): Every design board is committed to the design folder of the repository.
- [Nothing cut off at any size](clipping-matrix.md): Every screen is checked for cut-off text and overflow across sizes, themes and text scales.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/design-reference-parity.html) · [Every feature](README.md)
