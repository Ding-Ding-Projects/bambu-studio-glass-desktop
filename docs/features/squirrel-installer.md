<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Windows installer

Build and install · **Partly here**. Part of it works on this website.

## What it is

The app is packaged as a Squirrel.Windows installer with its release files.

## On this website

Tools has a Windows installer release check page that runs the release's own checks with real hashes. Release files lists a sample release made in the tab with fixed bytes, or every file of a release of your own read and hashed in the tab, with search. Run the release check goes in the release's order: every asset the publish script requires, every package that RELEASES lists present with the same size and SHA-1, then SHA256SUMS.txt written in the same form, which can be saved; the first failure blocks the release and no other installer is offered in its place. RELEASES can be edited, written again from the packages and saved. The app's own updater starts a downloaded Setup.exe only if it matches SHA256SUMS.txt, and only a copy installed by Setup can install updates itself. Setup.exe, first run shows the unsigned warning with the release notes' wording, then the per-user install steps, and lists what the app does for each Squirrel event.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/squirrel.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. The release packages a Squirrel.Windows setup (.github/workflows/release.yml). The website runs the release checks with real hashes on a sample release or your own release files on the Windows installer release check page.

## Settings

Open Tools, then Windows installer release check.

## When it goes wrong

Building a real Setup.exe needs Windows and the Squirrel tools, so the sample release has small sample files instead of a working installer, and the first run is a sample that installs nothing.

## Privacy

Files you pick are read and hashed in this tab only. Nothing is uploaded or kept.

## How it was checked

Tests read the required asset list from the publish script, compare the hashes with Node's, check that a complete sample passes and that a missing delta package, a missing asset and a changed byte each block the release, read SHA256SUMS.txt back with the updater's own reader, and match the Squirrel events with the app. A scripted run passed a release check, saw a changed Setup.exe refused, ran the first install and blocked a release with a missing delta package; captures at desktop in dark and at 320 pixels in light with larger text.

## Related

- [Automatic updates](auto-updates.md): The app updates itself and shows a banner when an update is ready.
- [Signing only where it is required](self-signing.md): Files are self-signed only where a format demands a signature.
- [Build scripts](build-entrypoints.md): The repository builds with build.bat and makes an installer with build-installer.bat.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/squirrel-installer.html) · [Every feature](README.md)
