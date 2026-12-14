<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Website as a desktop app for private repositories

This website and links · **Partly here**. Part of it works on this website.

## What it is

A private repository ships its website as a desktop app instead of hosting it.

## On this website

Tools has a Website as a desktop app page. Repository visibility switches between the real setting, public, where the rule is out of scope, and a private what-if, and checks the rule against this website for real: its content comes from its own search index, and its files come from itself alone. Content the website carries lists every page, docs article and feature article, with search. How it ships shows the route each visibility takes. The window opens the home page, a docs article and a feature article for real and checks every file each one loaded; a page in that window keeps every storage write in memory, so it adds nothing to your own tabs or settings. The desktop wrapper saves as a zip: a small Electron app that opens the built website from its own files and refuses every other request, an offline check, and one build script.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/private-app.html)

## In the desktop app

From the app's record, docs/app-features.md: Nothing to build in the app. The repository is public, so its website is hosted. The website checks the rule against itself, opens three real pages in a window that checks every file, and saves a desktop wrapper whose offline check passed against the built website on the Website as a desktop app page; the rule is a what-if because the repository is public.

## Settings

Open Tools, then Website as a desktop app.

## When it goes wrong

This repository is public, so the rule is a what-if here. The wrapper was run against this website on Linux and opened all three pages with no network request, but it has not been packaged on Windows yet.

## Privacy

Nothing is sent. The window opens this website's own pages, and the zip is made in the tab.

## How it was checked

Tests check the content list against the real search index, the rule while public and private, each route, the offline count, the wrapper's files and that both of its scripts refuse remote requests and switch off the spelling dictionary download, and that a page in a preview window keeps storage writes in memory. The wrapper's own offline check was run with Electron against the built website: home, a docs article and a feature article opened, 57 files, 0 remote requests. A scripted run opened the three pages in the window with all 52 files from this website and left the visitor's tabs untouched, at 1440, 390 and 320 pixels wide.

## Related

- [This website](landing-site.md): A public repository gets a website that presents the app and carries each feature in a form that works in the browser.
- [Website linked from the repository](homepage-link.md): The About box of the repository links to the live website.
- [Wiki and website kept current](wiki-pages-sync.md): The wiki and the website are rebuilt from the repository, so they never fall behind it.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/private-pages-app.html) · [Every feature](README.md)
