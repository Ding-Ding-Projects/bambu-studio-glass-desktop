<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Open in your editor

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Finds the code editors you have and opens a project or a file in the one you choose.

## On this website

Every document on the Docs page has an Open in your editor menu beside its source: vscode.dev, github.dev, a suggested change on GitHub, VS Code on this computer, or the clone command for any other editor. The last one you picked comes first. The website cannot look for the editors you have installed; the desktop app's Open in your editor page finds them.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/docs/building.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Open in your editor page finds editors on PATH and in the usual install places, lets you add one, remembers the choice, and opens the project folder, the current file or the last G-code export, also with Ctrl+Alt+E. Checked on Linux with a stand-in editor; not yet tried with real editors on Windows or macOS, and the hosted app cannot start an editor.

## Settings

Nothing to set. Open any document on the Docs page and press Open in your editor next to Source.

## When it goes wrong

VS Code on this computer opens only if VS Code is installed, and your browser asks before it starts it. If nothing happens, use vscode.dev or copy the clone command instead.

## Privacy

Every choice is a plain link. The website sends nothing and remembers only which editor you picked last, in this browser.

## How it was checked

The build adds a menu to every document with links to that file in vscode.dev, github.dev and GitHub's editor, and a test reads them back. Checked on desktop, phone and light theme.

## Related

- [Export in every format](exports.md): Every list and record can be saved to a file, in each format that can carry it.
- [Everything bundled, works offline](bundled-dependencies.md): The app carries every tool it needs, so it works with no connection.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/external-editor.html) · [Every feature](README.md)
