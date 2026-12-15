<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Setup wizard in the terminal

Build and install · **Partly here**. Part of it works on this website.

## What it is

One command starts a guided setup in the terminal.

## On this website

The Build tab on the Tools page asks the setup questions one by one, in numbered steps, and turns the answers into the command to run. The website cannot open a terminal on your PC; the desktop app has a guided build assistant window instead of a terminal setup.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#build)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The build assistant is a guided window, not a terminal setup. The website's Tools page asks the same questions and gives the command.

## Settings

Open Tools, choose Build and answer the numbered questions. The command and the steps update as you answer.

## When it goes wrong

If an answer cannot work with the scripts, a red note says why and the .bat file is not offered until it is fixed.

## Privacy

Your answers are not saved anywhere and are not sent.

## How it was checked

Tests check every answer the questions offer against the commands and steps the scripts would run. Checked on desktop, phone, larger text and light theme.

## Related

- [One command to build and run](fresh-build-run-command.md): One command on a fresh Windows machine installs what is missing, builds the app and starts it.
- [Fetching what a build needs](dependency-fetcher.md): One step fetches the tools and libraries that a build needs.
- [Everything bundled, works offline](bundled-dependencies.md): The app carries every tool it needs, so it works with no connection.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/interactive-setup.html) · [Every feature](README.md)
