<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Drop a words file onto the window

Language and voice · **Works here**. It works on this website.

## What it is

Dropping a words file anywhere on the window checks it and applies it at once.

## On this website

Dropping a words file anywhere on any page of this website checks it and uses it at once. A glass panel shows while the file is over the window, a toast says how many entries it holds, and Undo puts the earlier words back. Drop areas of their own, such as those on the Tools page, keep their files.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#words)

## In the desktop app

In the desktop app, a words file dropped anywhere on the window is checked and used at once, with a panel while the file is over the window.

## Settings

Drag a .json words file over any page and let go. The Settings page under Your own words shows that it is in use.

## When it goes wrong

A file that is not .json, is over 256 KiB or does not have the words file shape is named with the reason, and nothing changes. School mode leaves the words file out, so a drop then is refused with that reason.

## Privacy

The file is read in this browser and kept in its storage. It is never sent anywhere.

## How it was checked

In a browser, a good file was dropped and used with the panel showing, Undo removed it, a picture file and a file with the wrong schema version were refused with their reasons, and a drop area on the Tools page kept its file without the panel.

## Related

- [Your own words file](personal-vocabulary.md): A setting that loads a JSON file of your own words, keeps it on your device, and uses those words in place of the standard ones.
- [Toasts and a notification centre](notifications.md): Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.
- [Motion and the reduced-motion path](motion.md): Animation follows Material motion, and anyone who asks for less motion gets less.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/vocabulary-drop-apply.html) · [Every feature](README.md)
