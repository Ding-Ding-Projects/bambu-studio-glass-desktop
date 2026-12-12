<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Wiki and website kept current

Repository records · **Works here**. It works on this website.

## What it is

The wiki and the website are rebuilt from the repository, so they never fall behind it.

## On this website

The website and the wiki are both made from the repository's files on every push. The wiki pages (one for each article, plus Home, a sidebar and a footer) are made by site/wiki.mjs with their links turned into wiki links and their pictures pointing at the repository, kept in docs/wiki, and offered on the Docs page as one ZIP with a list of what each page is made from. The website build stops when docs/wiki falls behind those files, so neither can drift from the repository.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/docs.html#wiki)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The website is rebuilt from the repository on every push, and the wiki pages in docs/wiki are made from the same files by site/wiki.mjs; GitHub's own Wiki tab is turned off for this repository.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

GitHub's own Wiki tab is turned off for this repository, so the pages are not on github.com's wiki; they live in docs/wiki and on this website, and copying them into a GitHub wiki publishes them as they are. A doc that changes without running node site/wiki.mjs stops the website build until it is run.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

On 12 December 2026 the pages were made from the nine articles, every link in them was checked to be a wiki link or a full address, the ZIP was opened back and listed, and the Docs page was looked at in Electron's Chromium at 1440, 390 and 320 pixels in dark and light. The link rewriting is tested with pages, pictures, folders, web addresses, paths outside the repository and fenced code.

## Related

- [An article for every feature](feature-articles.md): Every feature has its own article: what it does, its settings, what can go wrong, privacy, and how it was checked.
- [This website](landing-site.md): A public repository gets a website that presents the app and carries each feature in a form that works in the browser.
- [Website linked from the repository](homepage-link.md): The About box of the repository links to the live website.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/wiki-pages-sync.html) · [Every feature](README.md)
