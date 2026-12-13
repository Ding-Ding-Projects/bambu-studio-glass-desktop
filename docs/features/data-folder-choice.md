<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Choosing where data is kept

Finding your way · **Partly here**. Part of it works on this website.

## What it is

The app lets you choose its profile folder and its save folder with a real folder picker.

## On this website

Every page of Tools now has a Files save to bar. In Chrome and Edge, Choose a folder opens the browser's own folder picker, and from then on every Save on the page, a GIF, an icon pack, a report, writes straight into that folder for the rest of the visit. A file of the same name is never overwritten: the new one gets a number, the way a downloads folder does it. Use Downloads goes back. Browsers without a folder picker keep saving to Downloads and the bar says so. The website keeps what it remembers in the storage this browser gives this site, and that place cannot be chosen, so the app's profile folder choice stays the app's own.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#base64)

## In the desktop app

From the app's record, docs/app-features.md: Not built in the app yet. Preferences shows the settings folder but cannot move it. The website's Tools page lets a folder be picked with the browser's own picker, and every Save there writes into it for the visit without overwriting.

## Settings

Open Tools, press Choose a folder in the Files save to bar and pick a folder. Press Use Downloads to go back.

## When it goes wrong

If the browser says the page may not write there, pick another folder or press Use Downloads; the file that failed is not saved anywhere.

## Privacy

The folder you pick is known to this page only until you leave it. Its name is never kept, and nothing in it is read or sent.

## How it was checked

Tests check safe names, numbered copies that never overwrite, a folder that refuses, and that the saver keeps and sends nothing. Checked on desktop, phone and light theme, with a picked folder and without one.

## Related

- [Settings that explain themselves](settings-explanations.md): Each setting says what it does, not just its name, and says where its value came from.
- [Fix it right where it is mentioned](settings-quick-add.md): When a message tells you to set something in Settings, the field and its Save button are right there.
- [Real controls, not printouts](rich-controls.md): Where a value is shown, the real control for it is shown too, wired to the same checks.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/data-folder-choice.html) · [Every feature](README.md)
