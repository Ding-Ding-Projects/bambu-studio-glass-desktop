<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# How long a person would have taken

Repository records · **Partly here**. Part of it works on this website.

## What it is

The records carry an estimate of how long the work would take a person.

## On this website

Each release card on Changes and the newest one on Download say how long a person would take to write the code from scratch and to make the changes since the release before, by basic COCOMO from the line counts, with the formula named. The publishing script now writes the same estimate into the release notes on GitHub; that part is marked in part until a published release shows it.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/changes.html)

## In the desktop app

From the app's record, docs/app-features.md: A feature of the website, not of the app. Release cards on the website show a basic COCOMO estimate from the line counts; scripts/release-lines.mjs writes it into the release notes, not yet seen on a published release.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

If git cannot count a commit, the card shows no estimate and the release notes leave it out; a release never fails for it.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

12 December 2026: the formula and the wording checked by tests; the estimate read on the Changes page; the lines for the release notes printed by scripts/release-lines.mjs for the current commit.

## Related

- [Line counts in releases](release-line-counts.md): Release notes carry the number of lines of code.
- [A README with tabs](tabbed-readme.md): The README is split into short tabs instead of one long scroll.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/human-time-estimate.html) · [Every feature](README.md)
