<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Progress where it started, recovery where it broke

Tools and hand-off · **Works here**. It works on this website.

## What it is

A long job shows its real progress in the window that started it, and a failure offers the fix right there.

## On this website

On the Tools page, a long Base64 or conversion job shows its real progress in the card that started it, with pause or cancel there. When it fails, the same card says what went wrong and where, and offers the fix as a button beside the error, with Try again and Choose another file.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#converter)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The job queue shows active slices, waiting projects and retry or cancel actions. A failed slice pauses work behind it. Other operations do not all support recovery yet.

## Settings

Nothing to set. Progress and fixes appear in the card you are working in.

## When it goes wrong

If a fix does not help, the card shows the new error in the same place, so the steps stay together.

## Privacy

Jobs run in this browser and nothing about them is sent anywhere.

## How it was checked

Captured with a broken CSV that shows its fix buttons in the converter card. Tests check that table errors carry their line, character and fix.

## Related

- [Downloads handed to the browser](download-handoff.md): A download starts only after you can see what the file is, where it comes from and how big it is.
- [Publishing to GitHub from the app](forge-publishing.md): The app can publish a repository under an account you choose, with tokens kept in the credential store of the system.
- [Toasts and a notification centre](notifications.md): Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/progress-recovery.html) · [Every feature](README.md)
