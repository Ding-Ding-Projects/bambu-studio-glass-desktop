<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Help that works offline

Records and history · **Works here**. It works on this website.

## What it is

The app carries every article inside it, so help opens with no connection.

## On this website

Settings has Read offline. Turn it on and this website's own keeper (sw.js) keeps every article, every feature page, the main pages, the scripts, the fonts and the PDF in this browser, about 10 MB, so they open with no connection. It keeps them again by itself when the website changes, and turning it off removes every kept file and the keeper. Screen pages and pictures are left out because they are most of the website's weight.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#offline)

## In the desktop app

The desktop app carries 147 articles inside it, so Help opens with no connection. They can be searched, read at three text sizes, and their links open inside Help.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

Nothing is recorded as going wrong with it on this website.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

Tried in Electron's Chromium on a phone-size window: turned on, the 188 files were kept, then the website's server was stopped and Docs and a feature page still opened with their fonts; turned off, the store and the keeper were gone. Safari was not tried.

## Related

- [An article for every feature](feature-articles.md): Every feature has its own article: what it does, its settings, what can go wrong, privacy, and how it was checked.
- [Markdown shown as it should look](rendered-provider-text.md): Release notes and other Markdown text are drawn as formatted text by one safe renderer.
- [Search with patterns](regex-search.md): Every search field takes regular expressions and has a builder that writes them for you.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/offline-docs.html) · [Every feature](README.md)
