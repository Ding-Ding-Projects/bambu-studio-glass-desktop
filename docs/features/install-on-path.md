<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A command on PATH after installing

Build and install · **Partly here**. Part of it works on this website.

## What it is

Installing adds a command to your PATH, and uninstalling removes it.

## On this website

Tools has a Command on PATH example page that runs the installer's own PATH rules on a sample user PATH in the tab. Install adds one folder at the end and leaves every other entry, variable and long value as written; a second Install or an Update changes nothing; Uninstall removes only that entry; a portable .exe never edits PATH. A sample terminal splits each typed line by the Windows command line rules and reads it with the app's own option rules and help text: --version, --help, files with --plate and --printer made whole from the terminal's folder, a wrong option, and a second start handing its files to the open window. A terminal finds the command only if it was opened after setup. The launcher file setup writes can be saved.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/path.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Windows setup adds one bambu-studio-glass launcher to the user PATH and uninstalling removes only that entry (app/squirrel.cjs). The command opens 3MF, STL, OBJ and G-code files, --plate N shows that plate of a project, --printer NAME picks a saved printer, and --version and --help print and quit. A second start hands its files to the window already open. Preferences, General, Command line shows the command, an example to copy and the PATH entries with the one setup added marked; it never changes PATH. Checked on Linux: --version, --help, a wrong option and the hand-over to a running window. Not yet tried on a Windows install, so the PATH edit and the console output there are unchecked. The website runs the same PATH and argument rules on a sample PATH with a sample terminal on the Command on PATH example page.

## Settings

Open Tools, then Command on PATH example.

## When it goes wrong

A website cannot change the PATH on your computer, so the PATH is a sample value in the tab and the terminal is a sample one that only runs this command.

## Privacy

The sample PATH and what you type stay in this tab and are gone when it closes. Nothing is sent anywhere.

## How it was checked

Tests compare the page's rules with the installer and command code in the app for adding, removing, argument reading, help and version text, and check the Windows splitting rules. A scripted run installed, saw an older terminal miss the command, opened a new one, opened a project on plate 2 with a printer, handed two models to the open window and installed again with no change; captures at desktop in dark and at 320 pixels in light with larger text.

## Related

- [Windows installer](squirrel-installer.md): The app is packaged as a Squirrel.Windows installer with its release files.
- [Build scripts](build-entrypoints.md): The repository builds with build.bat and makes an installer with build-installer.bat.
- [Automatic updates](auto-updates.md): The app updates itself and shows a banner when an update is ready.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/install-on-path.html) · [Every feature](README.md)
