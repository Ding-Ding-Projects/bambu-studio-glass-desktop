<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Choosing where data is kept

Finding your way · **Works here**. It works on this website.

## What it is

The app lets you choose its profile folder and its save folder with a real folder picker.

## On this website

Settings, Where your data lives. Profile folder: Browse opens the browser's own folder picker and checks the folder first (writable, empty, already a profile, or another Git repository, which is refused). Move data, Copy data or Start fresh then runs in a dialog that writes, records, reads everything back and only then switches; Simulate a failed move shows it stopping with nothing changed. The folder is a real Git repository on the branch main with a .gitignore: every settled change on any page is committed in the background, Profile history lists the commits with a search, and Restore puts an earlier revision back as a new commit. Back up to a private remote gives the exact commands to push it, and secret files go only to a Local GitLab. Save folder: the folder every Save on the Tools pages writes into, kept between visits.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#storage)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Where your data lives page checks a typed or browsed folder before anything moves (refusing protected, non-empty, too-small and invalid paths, warning on network and synced ones), then moves, copies or starts the profile folder fresh with every file and the history verified, and switches at the next start with Undo; the old folder is kept. The profile folder keeps a Git history of the app's own files with a .gitignore, committed in the background. The save folder can change and take its projects along. Pushing the history to a private remote is chosen and saved but not built yet. The website keeps its profile folder as a real Git repository in a folder you choose, moves it with a checked, verified dialog, lists and restores its history, and keeps the Tools save folder between visits (Settings, Where your data lives).

## Settings

Settings, Where your data lives: Profile folder with Browse, Reset to default, Move data, Copy data or Start fresh, Simulate a failed move and the move button; Save to the folder now; Profile history with a search and Restore; Left out by .gitignore; Back up to a private remote with the host, the address and Include secret files; Save folder with Browse and Downloads. The Tools pages also have Choose a folder and Use Downloads.

## When it goes wrong

Only Chrome and Edge have a folder picker; other browsers keep everything in their own storage and the page says so. The browser asks again for the folder after a restart: press Reconnect. Typing a path is the app's own. The website cannot push, so the backup is commands you run. History that Git has packed (after git gc) is not listed, and the page says so. If the move dialog stops, this browser is still in charge and nothing switched.

## Privacy

The folder stays on your computer and nothing in it is sent. The folder handle and its name are kept in this browser only. Lock codes, the code vault and your words file go into the folder's secrets folder, which .gitignore keeps out of the history unless you say otherwise.

## How it was checked

Tests make real repositories and check them with git itself: git fsck, git log, a clean git status, a commit made by git read back, packed history, secrets kept out, and the built page. In Chromium, a folder was checked, a simulated failed move wrote nothing, a real move switched, a changed setting was committed, a second page followed the folder, Restore brought a setting back, secret files were refused for GitHub, the Tools pages kept the save folder, and the folder copied to disk passed git fsck with a clean status, at 1440, 390 and 320 pixels wide.

## Related

- [Settings that explain themselves](settings-explanations.md): Each setting says what it does, not just its name, and says where its value came from.
- [Fix it right where it is mentioned](settings-quick-add.md): When a message tells you to set something in Settings, the field and its Save button are right there.
- [Real controls, not printouts](rich-controls.md): Where a value is shown, the real control for it is shown too, wired to the same checks.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/data-folder-choice.html) · [Every feature](README.md)
