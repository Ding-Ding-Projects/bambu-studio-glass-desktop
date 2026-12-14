<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# The first account is the owner

Safety and locks · **Partly here**. Part of it works on this website.

## What it is

On a fresh install that has accounts, the first person to register becomes the owner and nobody else can.

## On this website

Tools has a First account owner example page with a sample print-farm server running in the tab. Create owner account checks the name, email and password, keeps the password only as a salted PBKDF2-SHA256 hash, and makes the first account the owner with no setup code; a second Create is refused and offers Sign in instead, which checks the kept hash and gives the same answer for an unknown email and a wrong password. Two people press Create at once really runs both registrations through one browser lock, with the chosen browser arriving first, so exactly one wins. Everywhere it is said lists the five places that state the rule, with search, and the startup log removes an old setup-code file for Docker, an appliance or another host.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/owner.html)

## In the desktop app

From the app's record, docs/app-features.md: Nothing to build in the app. Windows uses the local operating-system account. Hosted Glass creates one owner atomically on its first registration. Each installed instance has its own session name and data volume. The website runs a sample print-farm server on the First account owner example page, with real checks, PBKDF2 password hashing and a browser lock that lets exactly one of two registrations win.

## Settings

Open Tools, then First account owner example.

## When it goes wrong

This slicer has no accounts, so the server is a sample that lives only in this tab: nothing is kept, a reload gives a fresh server, and the lock covers the tabs of this browser rather than a database transaction.

## Privacy

Names, emails and password hashes stay in this tab and are gone when it closes. The password itself is never kept, and nothing is sent anywhere.

## How it was checked

A scripted run refused a short password, made Sam the owner and read the kept salt and hash, refused a second account, refused a wrong password and signed in with the right one, raced two registrations through the browser lock with Browser B first and saw B win, switched the startup host and searched the list; captures at desktop in dark and at 320 pixels in light with larger text.

## Related

- [First-run setup](onboarding-wizard.md): A first-run guide that really sets things up, step by step, and can be skipped or picked up again.
- [Setup wizard in the terminal](interactive-setup.md): One command starts a guided setup in the terminal.
- [Games that shorten a wait](unlock-ladder.md): After wrong tries there is a wait. Small games can clear the wait, but never the lock itself.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/first-account-owner.html) · [Every feature](README.md)
