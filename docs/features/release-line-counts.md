<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Line counts in releases

Releases · **Works here**. It works on this website.

## What it is

Release notes carry the number of lines of code.

## On this website

Each of the twelve newest releases on the Changes page, and the newest on Download, has a Lines of code panel: the total of code at the commit it was built from, each language as a bar, and how much it went up or down from the release before. Design boards, docs and data are counted apart and left out of the total. The release notes on GitHub carry the same count and the change since the release before.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/changes.html)

## In the desktop app

From the app's record, docs/app-features.md: A feature of the website, not of the app. The website counts lines of code at each release commit with git and shows them on Changes and Download; scripts/release-lines.mjs writes the count into the release notes, first seen on v0.1.171-ci.171.

## Settings

Nothing to set: the panel is closed until it is opened, like the build times beside it.

## When it goes wrong

The count is made with git when this website is built. If a release's commit is missing from the copy of the repository the build reads, that release shows no panel rather than a guess. Older releases than the twelve newest show none.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

On 12 December 2026 the counts were made for the twelve newest releases, six tests ran on the counting and the pages, the panel was looked at open at 1440 and 320 pixels in dark and at 390 pixels in light, and the published notes of v0.1.171-ci.171 were read on GitHub: 74,264 lines of code, 1,015 changed since v0.1.168-ci.168.

## Related

- [How long a person would have taken](human-time-estimate.md): The records carry an estimate of how long the work would take a person.
- [A release on every push](release-workflow.md): Every push builds and publishes a new release.
- [A README with tabs](tabbed-readme.md): The README is split into short tabs instead of one long scroll.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/release-line-counts.html) · [Every feature](README.md)
