<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Starting points for an empty editor

Finding your way · **Works here**. It works on this website.

## What it is

An editor that opens empty offers presets made from the real defaults.

## On this website

On the Workspace page, the G-code editors read the real printer presets of the A1, A1 mini, P1S and X1 Carbon, following each preset's parent files. An editor that is empty says so and offers starting points: the printer's own default (the same text Reset to defaults puts back), the same field from another printer, a pause at a layer for the layer fields, and a plain comment. Apply fills it, and Undo takes it back. A card shows when the editor and the preset agree.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/workspace.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. A Machine G-code page (tab menu or command) lists the printer preset's G-code fields with line counts and search. An empty field offers starting points built only from the presets: the printer default (the same lines Reset to defaults writes), the same field from another printer, a pause at a layer template for per layer fields, and a plain comment. It has Undo (Ctrl+Z), Reset to defaults, Clear editor and a local history. Edits are kept per printer on this computer and go with every slice on that printer. A field longer than 2000 characters cannot go with a slice yet, and the page says so; other editors (notes, JSON) do not have starting points yet.

## Settings

Pick the printer preset and the editor. Edits stay in this browser until Reset to defaults or Clear editor.

## When it goes wrong

Starting points are built only from the presets bundled with the website. A preset changed in the app itself does not show here.

## Privacy

Everything stays in this browser.

## How it was checked

Tests check that each starting point is built only from the presets and the pause template, and that the printer default is exactly what Reset gives back. In a browser, an empty layer change editor offered its starting points, Apply and Undo worked, and Reset brought the preset back. Pictures were taken at desk and 320 px sizes.

## Related

- [Nothing fake on screen](functional-ui.md): Anything that looks usable does what its label says, and empty or failed states say so plainly.
- [Version history on your device](local-history.md): Changes to what you manage are kept as history on your device, so an earlier state can be brought back.
- [Appearance editor for any element](appearance-editor.md): Any element can be restyled from its right-click menu: text, fill, shape and motion, with undo and reset.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/blank-editors.html) · [Every feature](README.md)
