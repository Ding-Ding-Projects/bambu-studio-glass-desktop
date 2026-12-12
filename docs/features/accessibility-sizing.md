<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Accessibility tools and sizing

Look and layout · **Works here**. It works on this website.

## What it is

Keyboard reach, visible focus, contrast, reduced motion and text that is never cut off are treated as must-haves.

## On this website

The figure in the top bar of every page (or Alt+Shift+U) opens the accessibility menu: text size, glass, motion, underlined links and a strong focus ring, each applied at once and kept, plus Read this page aloud and Put these back with Undo. Every control works from the keyboard, Tab stays inside the open menu and Escape closes it, and each page starts with a skip link.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Interface size, visible focus, the reduced-motion path and the Accessibility menu in the top bar; text cut-off checked at two window sizes only.

## Settings

The accessibility menu in the top bar, or Text size, Glass, Motion, Links and Focus ring on the Settings page.

## When it goes wrong

Nothing here depends on a mouse. If a label were cut off at a narrow width, the capture script would report it.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

Tests check the menu's five choices, its key and the page head that sets the looks before paint. The menu was opened, changed, put back, undone and closed by Escape, by a press outside and by its key on three pages at 1280 and 390 pixels in Electron's Chromium, and looked at in captures at 1280, 390 and 320 pixels. No screen reader run has been recorded.

## Related

- [Nothing cut off at any size](clipping-matrix.md): Every screen is checked for cut-off text and overflow across sizes, themes and text scales.
- [Motion and the reduced-motion path](motion.md): Animation follows Material motion, and anyone who asks for less motion gets less.
- [Menus and panels that stay on screen](overlay-panels.md): Every menu, list and panel draws its own background, stays inside the window and scrolls when it is too long.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/accessibility-sizing.html) · [Every feature](README.md)
