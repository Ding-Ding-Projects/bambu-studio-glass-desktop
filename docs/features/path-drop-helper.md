<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Drop a file to fill a path

Finding your way · **Works here**. It works on this website.

## What it is

Beside each path field is a spot where you drop a file or folder to fill in the path.

## On this website

The Web app tab has a Data folder on the host field for the Compose file, with a spot beside it: drop a folder or file there, or press it to choose a folder, and the path is filled in. A browser does not tell where the folder is on the disk, so the path is filled in next to the project, and the line under the field says so.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#webapp)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Preferences, Projects and files has two folder boxes, Project folder (where Open project starts and attached files are saved first) and G-code output folder (where Export G-code saves first). Each has a clear button, Browse and a spot beside it: drop a folder, or a file to use its folder, or press it to browse. The main process checks that the folder is there and writable before it is kept, and the line under the box says In use, Not set or what is wrong. Other path boxes in the app (Convert's result folder) do not have the spot yet.

## Settings

Open Tools, press Web app, and drop a folder on the spot beside Data folder on the host, or type a path. Make version writes it into compose.yaml and the README.

## When it goes wrong

A path Compose cannot take (no ./, ../, ~/, / or drive at the start, a colon, a quote, a $ sign or a line break) is named under the field, and Make version refuses it with the same reason. A dropped file is filled in with a note that Compose mounts a folder there.

## Privacy

Only the folder's name is read. The browser does not hand over where it is, and nothing is sent anywhere.

## How it was checked

Tests check the paths that are kept and refused and the Compose line and README they make. In a browser, a dropped file filled the path with its note, the window-wide words drop left it alone, and a ZIP made with /srv/farm data had that path in compose.yaml. A real folder dragged from a file manager was not tried here.

## Related

- [Choosing where data is kept](data-folder-choice.md): The app lets you choose its profile folder and its save folder with a real folder picker.
- [First-run setup](onboarding-wizard.md): A first-run guide that really sets things up, step by step, and can be skipped or picked up again.
- [Your own words file](personal-vocabulary.md): A setting that loads a JSON file of your own words, keeps it on your device, and uses those words in place of the standard ones.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/path-drop-helper.html) · [Every feature](README.md)
