<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Markdown shown as it should look

Records and history · **Works here**. It works on this website.

## What it is

Release notes and other Markdown text are drawn as formatted text by one safe renderer.

## On this website

The articles, the roadmap, the move map and every release's notes are Markdown drawn by the website's own renderer. Release notes sit folded under each release on the Changes page and under the newest one on the Download page; raw HTML in them is shown as text, only https links stay links, and headings are made small.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/changes.html)

## In the desktop app

The desktop app draws release notes with the same safe reader as its Help. Raw HTML stays visible as text, only https links stay links, pictures are named and not loaded, and a list says what was not drawn as written.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

Nothing is recorded as going wrong with it on this website.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

Tests render release notes holding a script tag, a javascript: link, a heading and a code block, and check the tag comes out as text, the link as its plain label, the heading small with no id and the code block kept. The Changes and Download pages were looked at with the notes open at 1440 and 320 pixels wide, Chromium only.

## Related

- [Help that works offline](offline-docs.md): The app carries every article inside it, so help opens with no connection.
- [Changelog](changelog.md): A viewer of every released version with its date, its changes and its commit.
- [Publishing to GitHub from the app](forge-publishing.md): The app can publish a repository under an account you choose, with tokens kept in the credential store of the system.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/rendered-provider-text.html) · [Every feature](README.md)
