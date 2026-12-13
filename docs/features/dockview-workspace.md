<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Dockable panels

Records and history · **Works here**. It works on this website.

## What it is

Panels can be moved, split, docked and floated, and the layout is saved.

## On this website

The Workspace page has seven panels in four dock groups: left, centre, right and below the centre. A panel's tab can be dragged onto any group or out to float, moved with its menu or the keyboard (arrows, Home, End, Delete and Shift+F10), and closed and opened again. Splitters resize the groups by pointer or keys. Drop targets glow while dragging and can be turned off. Layouts can be saved by name (eight at most), picked, deleted and reset, and Narrow stacks the groups for a small window. A search finds and opens a panel.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/workspace.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. Glass uses a pinned, locally bundled dockview for workspace panes. Drag or use the tab menu to split, float, group, dock or restore views. File tabs keep their own plate, camera and slice state.

## Settings

Layout: pick, save, delete or reset. Window: wide or narrow. Dock targets: on or off.

## When it goes wrong

Layouts are kept in this browser. A layout that names a panel or place it does not know is cleaned back to the default.

## Privacy

Layouts stay in this browser.

## How it was checked

Tests cover moving, placing, sizing and cleaning layouts, including broken saved ones. In a browser, tabs were dragged between groups and out to float, moved with the menu and keys, resized, saved, reset and shown narrow. Pictures were taken of the dock targets, the move menu and a floating panel, at desk, phone and 320 px sizes.

## Related

- [Browser-style tabs](tabs.md): Content opens in tabs that can be pinned, reordered, grouped and docked to any edge.
- [Navigation and layout](workflow-navigation.md): The app opens straight into working screens, and a website about it keeps to clear navigation of its own.
- [Motion and the reduced-motion path](motion.md): Animation follows Material motion, and anyone who asks for less motion gets less.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/dockview-workspace.html) · [Every feature](README.md)
