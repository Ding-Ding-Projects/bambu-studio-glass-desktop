<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# PDF edition for phones

This website and links · **Works here**. It works on this website.

## What it is

The website also comes as a PDF sized for a phone, with every article and working links.

## On this website

The Docs page has a phone-size PDF of every article and every feature article: 360 by 780 point pages with a contents page, bookmarks and links that go to the right page. It is made each time the website is built, from the same text, and the build reads the finished file back before it is published: page size, every inside link, the bookmarks and the count of articles. A failed check stops the build. The card shows three of its pages and the checks.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/docs.html#pdf)

## In the desktop app

From the app's record, docs/app-features.md: A feature of the website, not of the app.

## Settings

Nothing to set: Download the PDF on the Docs page.

## When it goes wrong

Text uses the PDF's built-in fonts, so a character those fonts cannot draw is left out rather than shown as a box.

## Privacy

The PDF holds only what the website already shows.

## How it was checked

Tests check the text encoding, the blocks made from each article, a small book and the full built file: 185 pages, 720 inside links all landing on a page, 9 articles and 138 feature articles, a bookmark for each. The Docs card was looked at on desk and phone sizes.

## Related

- [Website as a desktop app for private repositories](private-pages-app.md): A private repository ships its website as a desktop app instead of hosting it.
- [An article for every feature](feature-articles.md): Every feature has its own article: what it does, its settings, what can go wrong, privacy, and how it was checked.
- [Works on a phone](mobile-site.md): The website works from about 320 pixels wide, with no sideways scroll and controls big enough to touch.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/pages-pdf-edition.html) · [Every feature](README.md)
