<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Personal words stay behind sign-in

This website and links · **Works here**. It works on this website.

## What it is

Pages that anyone can open use ordinary wording. Personal wording appears only after signing in.

## On this website

Settings, Words behind a lock: your words file can be locked with a PIN, a password or a security key. Signing in lasts only for that tab until it closes or you sign out; every other tab, and anyone else using the browser, sees the website's own wording. A sample page shows a signed-out visitor and you side by side. The release gate scans every signed-out page of the website (the full list ships with it) and this page as a signed-out visitor sees it for the words only you use, and Simulate a leak shows it stopping.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#words-lock)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Words behind a lock page (New tab, the command search, or the Own words line in Comfort) seals your own words file in the settings file with a PIN or a password (PBKDF2, then AES-GCM in app/ui/lib/wordlock.js); the PIN itself is never kept, the backup is replaced with a fresh copy when the lock is set, and while locked every screen, title, dialog and accessible name uses the app's own words. Lock now, Open, Change PIN and Take the lock off are there, and a switch locks the words again when the computer locks or sleeps. A leak scan reads seven places someone could see without the lock (the window, its title, the settings file, its backup, a damaged file set aside, problem reports and the lock dialogs) for a word only you use, and offers a fix for each. Sealing, opening, locking and the scan were tried in the app in the screenshots and app/tests/wordlock.test.cjs; locking again on a real computer's lock screen or sleep has not been tried, and there is no security key option yet. The website locks a words file per tab with a PIN, password or security key, and its release gate scans every signed-out page for the words only you use (Settings, Words behind a lock).

## Settings

Settings, Words behind a lock: Who is looking (Signed out or Signed in), Keep my words behind a lock with its lock kind, Sign in, Sign out, Your word list with a search, and the Release gate with Run leak scan, Simulate a leak and Put it back.

## When it goes wrong

It is a comfort lock in this browser: clearing this website's site data removes it. If a word shows as Also on the website when it is a phrase, the phrase check uses a filter that wrongly says yes about once in a hundred. If the security key is not offered, this browser or address cannot use one; pick a PIN or password.

## Privacy

Your words file, the lock (a salted hash, or a security key's public half) and the scan all stay in this browser; the signed-in mark is kept only for the open tab. The public word list is the website's own wording and holds nothing of yours.

## How it was checked

Tests check the public word list, the word and phrase checks, the whole-word scan and the gate. In Chromium, a PIN lock was set, a second tab stayed signed out with ordinary words, a wrong PIN was refused, signing out and in worked, the scan was clear, a simulated leak was blocked and put back, and removing the lock reached the other tab, at 1440, 390 and 320 pixels wide.

## Related

- [Your own words file](personal-vocabulary.md): A setting that loads a JSON file of your own words, keeps it on your device, and uses those words in place of the standard ones.
- [Status Hub](status-hub.md): A shared place where each project reports its repository, its release channel and the result of its release checks.
- [Wording rules in AGENTS.md](agents-md-vocabulary-block.md): AGENTS.md carries the rules for which words may appear in public files.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/vocabulary-unlock-boundary.html) · [Every feature](README.md)
