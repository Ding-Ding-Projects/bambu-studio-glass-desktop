<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Fetching what a build needs

Build and install · **Partly here**. Part of it works on this website.

## What it is

One step fetches the tools and libraries that a build needs.

## On this website

The Downloads tab on the Tools page lists every tool a Windows build downloads, read from build.manifest.json when the site is built: Node.js, CMake, the GitHub CLI and the slicing engine, each with its version, exact file, pinned SHA-256, official address and the folder it goes in. Drop a download there and the page reads it in pieces, works out its SHA-256 itself and says whether it is the pinned file, a file the build would refuse, or none of them. It also reads the .receipt.json the build leaves in each tool's folder and says whether that folder is current, and compares a SHA-256 you paste. The website downloads nothing itself; the build does that on your PC.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#deps)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. download-dependencies.bat, and the build assistant fetches its tools. The website's Tools page checks a download or receipt against the pins.

## Settings

Open Tools and choose Downloads. Drop a file or a .receipt.json on Check a file, or paste a SHA-256 and press Compare.

## When it goes wrong

If a file says Do not use this file, delete it: the build refuses it too and downloads the pinned file again. If a receipt says it is not the pinned one, the next build replaces that folder by itself.

## Privacy

A file you drop is read in this browser and never sent. Checks are listed only until you leave the page.

## How it was checked

Tests read the pinned downloads from build.manifest.json, check files by SHA-256 rather than name, tidy pasted hashes, read current, old and broken receipts in the shape download-dependencies.ps1 writes, and check that the tab sends and keeps nothing. A 9 MB file, receipts and a short text were dropped on the built page. Checked on desktop, phone and light theme.

## Related

- [Build scripts](build-entrypoints.md): The repository builds with build.bat and makes an installer with build-installer.bat.
- [One command to build and run](fresh-build-run-command.md): One command on a fresh Windows machine installs what is missing, builds the app and starts it.
- [Everything bundled, works offline](bundled-dependencies.md): The app carries every tool it needs, so it works with no connection.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/dependency-fetcher.html) · [Every feature](README.md)
