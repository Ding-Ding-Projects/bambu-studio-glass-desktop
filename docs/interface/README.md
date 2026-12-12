# Interface

HTML and CSS in an Electron window, with the Bambu Studio Glass design kit (Material Design 3 with glass surfaces). Every screen was drawn first in Claude Design; the boards are in `design/`.

![Home](../screenshots/home.png)

## Screens

- **Home:** quick starts, recent files with a search and All, Pinned and This week, printers, the Bambu account, and what this build can do.
- **Prepare:** open or drop an STL or OBJ, see it on the plate, set the process and slice.
- **Preview:** the sliced G-code layer by layer.
- **Device:** printers on your network, with a search, and your Bambu account.
- **Preferences:** every setting in nine categories, with a search across all of them.
- **First start:** six steps for a new profile, described below.

Not built yet: the Problems screen and the Project screen. The stages are in [the move map](../move-map.md).

## The window

- A glass title bar with the project name, the command search, accessibility, notices, Preferences and the window buttons. The workspaces are in a rail on the left.
- **Command search** (`Ctrl+Shift+F`): type to filter every command and setting category, press Enter to run it. `Ctrl+,` opens Preferences.
- **Notices:** every toast is kept in the list behind the bell for the session.
- **Themes:** dark, light or the same as the system; four accent colours; glass strength; full or reduced motion; interface size from 90% to 150%; compact lists.

![Preferences](../screenshots/preferences.png)

## House rules every screen follows

- **Dropdowns:** every dropdown is the house dropdown, with a filter, a regex builder and an "N of M shown" line. A test fails if a screen adds a plain one.
- **Search fields:** every search field has the regex builder button beside it.
- **Right-click:** the menu has a filter and always ends with "Edit appearance" and "Lock this element". A locked panel is dimmed and ignores clicks until it is unlocked the same way.
- **Settings rows:** each row has a help line and a line that says where its value comes from, such as "Default from the installer" or "Changed by you. Default was Green.", with "Use the default" beside a changed value.
- **Destructive actions:** two keys. Type the word shown and press Unlock, then press the action.
- **Wording:** the AMS is shown as "Ink Dispenser" and filament as "Ink".

![The house dropdown](../screenshots/dropdown.png)

## First start

A new profile opens on six steps: a welcome, the region, the app's own terms, the printers you own, the network choice and a summary. Preferences, General has "Run first start again".

![First start, the printers step](../screenshots/first-start-printers.png)

- **Nothing is saved until the last step.** Quitting setup closes the app and setup opens again next time.
- **Terms:** setup cannot go on until you tick "I have read these terms and I accept them". The app never ticks that box, and opening first start again never carries the tick over.
- **Printers:** pick every model you own, or none. The first one with a known plate sets the bed size in Prepare, and Preferences shows that setting as "Chosen by you during first start".
- **Network:** "Install the network plug-in" or "Your network only, no plug-in". Nothing is downloaded during setup. If you pick the plug-in, Bambu Lab's terms are shown when setup ends, with the focus on "Not now, local only", and the download starts only after you agree there.
- A settings file that cannot be read is not treated as a new profile: the notice about it comes first.

![First start, the network step](../screenshots/first-start-network.png)

## Settings on disk

Settings are saved in `prefs.json` in the app's data folder (shown under Preferences, Developer). Each save is written to a temporary file and renamed, and the copy from before the change is kept as `prefs.json.bak`; "Restore settings from the backup" brings it back. A file that cannot be read is set aside as `prefs.damaged.json` and the defaults are used. A notice at start says so and offers the backup, or the defaults when there is no backup. Recent files are in `recents.json`; the page can only ask to reopen a path that is already in that list.

## Pictures

`npm run shots` in `app/` starts the real app with a throwaway profile, a sample model and a stand-in printer, walks through the screens in `tools/screenshots/plan.cjs` and saves a picture of each one to `docs/screenshots/`. On Linux without a display, run it under `xvfb-run -a` with `--no-sandbox`.

## Safety

The window uses `contextIsolation` and `sandbox`; the page reaches the app only through `window.bsg` in `app/preload.cjs`. The page loads nothing from the network: scripts, styles and fonts are in the package, and the content rules allow only the app's own files.
