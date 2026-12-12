<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A recording of the built app

Proof and captures · **Works here**. It works on this website.

## What it is

A real recording of the built app at a known commit, shown in the README and on the website.

## On this website

The Recording page plays a 1 min 56 s film of the desktop app made at a named commit: first start, a project, Prepare, Ink, Melodies, slicing, Preview and Device. It says how the film was made, that the Windows installer was not used, and whether the app has changed since that commit. Screens links to it and the README shows its poster.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/recording.html)

## In the desktop app

From the app's record, docs/app-features.md: A feature of the website, not of the app. tools/recording/record.mjs films the app at a known commit on Linux; the film is in docs/recording, shown in the README and on the website's Recording page.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

A record that names no commit, points outside its folder or holds no real WebM film is left out, so the page is never built on a bad record.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

12 December 2026: film made at commit 9f94849 by tools/recording/record.mjs, frames looked at by hand; the page tried in Electron's Chromium at 1440, 390 in the light theme and 320 pixels; tests check the record, the git comparison and the page.

## Related

- [Real captures, never mockups](product-evidence.md): The README and the website show real captures of every screen that has one, in both themes.
- [A README with tabs](tabbed-readme.md): The README is split into short tabs instead of one long scroll.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/screen-recording.html) · [Every feature](README.md)
