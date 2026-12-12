<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# One Markdown file per feature

Repository records · **Works here**. It works on this website.

## What it is

Each feature of the app has its own Markdown article in the repository.

## On this website

The repository holds one Markdown article for each of the 138 features in docs/features, with an index that groups them, and each feature page here links to its file. The articles are made from the same list as the Features pages, and the website build stops if any article is missing, changed by hand or left over. The repository's other articles are drawn on the Docs page.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/docs.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. docs/features, one article per feature.

## Settings

Nothing to set. To change an article, change the feature in site/src/features.json and run node site/feature-docs.mjs.

## When it goes wrong

An article edited by hand, or a feature changed without running the script, stops the website build and names the files that are behind. Text that looks like Markdown is written so it stays plain: a line starting with a hash or a number is not turned into a heading or a list.

## Privacy

The articles hold only what the Features pages already show.

## How it was checked

Tests check one article per feature with the right sections and links, that a changed or removed feature is reported as behind, and that plain text stays plain when the articles are drawn here and on GitHub. The Docs page and a feature page were looked at with their new links.

## Related

- [An article for every feature](feature-articles.md): Every feature has its own article: what it does, its settings, what can go wrong, privacy, and how it was checked.
- [Request collections](postman-collections.md): Projects with a web API keep request collections for it.
- [The roadmap is a real checklist](roadmap-checklist.md): ROADMAP.md is a checklist that is ticked only when an item is built and checked.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/feature-docs.html) · [Every feature](README.md)
