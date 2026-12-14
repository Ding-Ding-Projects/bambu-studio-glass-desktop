<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Build times in release notes

Releases · **Works here**. It works on this website.

## What it is

Release notes say how long each part of the build took.

## On this website

Each release on the Changes page says how long its whole build took, read from its release notes, and the ten newest also fold out how long each part of the build took: every step of the GitHub Actions run that built it, as a bar with its time, the longest part named on top, and the steps GitHub adds around the build drawn quieter. The Download page shows the same for the newest release.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/changes.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Help, Notes shows each kept release's build time from its release notes: how long it took, when it started and finished, and a bar against the longest kept build. The list and What is new say "built in" beside each release. How long each part of the build took is not shown, because the release notes give the total only.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

A release whose build run cannot be read when the website is built shows only its total. A step with no start or end time is left out and counted under the bars. The release notes themselves still give the total only.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

On 12 December 2026 the ten newest releases' runs were read with the GitHub API into the build's release record and the Changes and Download pages were looked at in Electron's Chromium at 1440, 390 and 320 pixels. The reader is tested with made-up runs, including a step with no times, an end before its start and an address that is not GitHub's.

## Related

- [A release on every push](release-workflow.md): Every push builds and publishes a new release.
- [Encrypted builds on public machines](encrypted-public-builder.md): A build can run on public machines with its inputs encrypted.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/release-timing.html) · [Every feature](README.md)
