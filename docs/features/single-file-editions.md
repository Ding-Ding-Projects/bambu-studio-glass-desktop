<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Single-file editions

Shared rules and other projects · **Works here**. It works on this website.

## What it is

The shared rules also come as single files.

## On this website

The Docs page offers this project's docs as single files, made from the same source files every time the website is built: one Markdown file and one web page that needs no other files, each holding every docs article and every feature article with its contents, beside the phone-size PDF. Links between articles become links inside the file, and links to anything else point at the repository or this website. The build reads both files back and stops if an article is missing, a link inside the file lands nowhere, a link points at a file left behind, or the web page runs a script.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/docs.html#single-file)

## In the desktop app

From the app's record, docs/app-features.md: Nothing to build in the app. A rule for the shared rule book, not this app. The website makes this project's docs as one Markdown file and one self-contained web page, beside the phone PDF, on the Docs page; the shared rule book itself is not here.

## Settings

Docs, Single-file editions: Download the Markdown, Download for each of the three files, and Open the one-page edition.

## When it goes wrong

This website builds single-file editions of this project's own docs, agent rules included. The shared rule book this rule comes from is kept elsewhere and is not on this website. Pictures in the one-page edition load from this website, so they show only when you are online.

## Privacy

The files are made from the public repository when the website is built. Downloading them sends nothing.

## How it was checked

Tests check that headings move down outside code blocks only, that links between articles become links inside the file and others point outside, that the checks catch a link that lands nowhere, and that the built files hold every docs and feature article. Both files were opened and read at 1440, 390 and 320 pixels wide.

## Related

- [README prompt banner](readme-prompt-banner.md): A rule for the README of the shared rule book.
- [Project memory folders](project-profile.md): A rule about where the notes of a project are kept.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/single-file-editions.html) · [Every feature](README.md)
