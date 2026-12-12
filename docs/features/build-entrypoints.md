<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Build scripts

Build and install · **Partly here**. Part of it works on this website.

## What it is

The repository builds with build.bat and makes an installer with build-installer.bat.

## On this website

The Build tab on the Tools page plans a build with build.bat or build-installer.bat: what you want to make, where the source is, which window you type in, and the flags for no questions, starting the app, uncommitted changes and publishing. It writes the exact command, lists every step the scripts print, read from the scripts when the site is built, says what you need first, flags answers the scripts would refuse, and saves the plan as a .bat file. The website runs nothing; you run the command on your Windows PC.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#build)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. build.bat and build-installer.bat at the top of the repository. The website's Tools page plans the command and its steps; it runs nothing.

## Settings

Open Tools and choose Build. Answer the four questions, copy the command or press Save as a .bat file, then run it in the source folder on your Windows PC.

## When it goes wrong

If Save as a .bat file stays off, the red note above the command says which answer the scripts would refuse and what to change. If the script stops on your PC, the Building article explains each step.

## Privacy

Everything stays in this browser. Your answers are not saved anywhere, and nothing is sent.

## How it was checked

Tests read the flags and steps straight from the scripts and compare them with the planner, check each command and the saved .bat for the app, the installer and both, check the refused answers, and check that the tab sends nothing. Checked on desktop, phone, larger text and light theme.

## Related

- [One command to build and run](fresh-build-run-command.md): One command on a fresh Windows machine installs what is missing, builds the app and starts it.
- [Fetching what a build needs](dependency-fetcher.md): One step fetches the tools and libraries that a build needs.
- [Windows installer](squirrel-installer.md): The app is packaged as a Squirrel.Windows installer with its release files.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/build-entrypoints.html) · [Every feature](README.md)
