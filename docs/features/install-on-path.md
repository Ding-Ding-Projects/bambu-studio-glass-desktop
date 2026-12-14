<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A command on PATH after installing

Build and install · **Article only**. This website describes it and builds nothing for it.

## What it is

Installing adds a command to your PATH, and uninstalling removes it.

## On this website

The Download page mentions the command.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/download.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Windows setup adds one bambu-studio-glass launcher to the user PATH and uninstalling removes only that entry (app/squirrel.cjs). The command opens 3MF, STL, OBJ and G-code files, --plate N shows that plate of a project, --printer NAME picks a saved printer, and --version and --help print and quit. A second start hands its files to the window already open. Preferences, General, Command line shows the command, an example to copy and the PATH entries with the one setup added marked; it never changes PATH. Checked on Linux: --version, --help, a wrong option and the hand-over to a running window. Not yet tried on a Windows install, so the PATH edit and the console output there are unchecked.

## Settings

Nothing of it runs on this website, so there is nothing to set here. Anything the app offers for it is under In the desktop app.

## When it goes wrong

Nothing of it runs on this website, so nothing of it can go wrong here.

## Privacy

Nothing of it runs on this website, so it keeps and sends nothing here.

## How it was checked

Nothing of it runs on this website, so nothing of it was checked here. In docs/app-features.md a feature is marked Built only once it was tried in the app.

## Related

- [Windows installer](squirrel-installer.md): The app is packaged as a Squirrel.Windows installer with its release files.
- [Build scripts](build-entrypoints.md): The repository builds with build.bat and makes an installer with build-installer.bat.
- [Automatic updates](auto-updates.md): The app updates itself and shows a banner when an update is ready.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/install-on-path.html) · [Every feature](README.md)
