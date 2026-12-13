<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Automatic updates

Build and install · **Works here**. It works on this website.

## What it is

The app updates itself and shows a banner when an update is ready.

## On this website

With Read offline on, the website keeps each new build by itself and shows a banner on the open page with the exact build, What changed, Later and Reload to use it. Settings has a switch for the banner and Check for a newer build. Without kept pages, every page you open is already the newest build.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#offline)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. A running installed copy can offer a newer build and verify its installer. The upgrade from 0.1.186 to 0.1.244 used the installed updater with a verified package. Background installation and independent rollback tests remain open. The website keeps each new build by itself when Read offline is on and shows a ready banner with Reload to use it and Later.

## Settings

Settings, Read offline: Tell me when a newer build is ready (on by default) and Check for a newer build.

## When it goes wrong

If no banner shows, check that Keep for reading offline and Tell me when a newer build is ready are both on, then press Check for a newer build. Later hides the banner until the next visit; the new build opens the next time a page is loaded.

## Privacy

The browser asks this website's own address for the newest keeper file; nothing else is sent, and the switch and Later are kept in this browser only.

## How it was checked

Tests run the keeper with a pretend browser: a new build tells every open page once its files are kept, and nothing is said when nothing is kept. In Chromium a real second build was kept, the banner showed on an open page, and Reload opened the new build, at 1440, 390 and 320 pixels wide.

## Related

- [Windows installer](squirrel-installer.md): The app is packaged as a Squirrel.Windows installer with its release files.
- [Toasts and a notification centre](notifications.md): Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.
- [Free, and never nagging](honest-monetization.md): Free by default. Accessibility, language and export are never sold, and nothing nags.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/auto-updates.html) · [Every feature](README.md)
