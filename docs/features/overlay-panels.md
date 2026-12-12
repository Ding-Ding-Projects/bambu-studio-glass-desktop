<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Menus and panels that stay on screen

Look and layout · **Works here**. It works on this website.

## What it is

Every menu, list and panel draws its own background, stays inside the window and scrolls when it is too long.

## On this website

The search window, the More sheet, the list of screens beside each capture and every option list stay inside the screen and scroll inside themselves.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/screens.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. Kit popups, menus and dialogs are placed by their size and stay inside the window (app/ui/kit.js).

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

On a short screen a long list scrolls inside itself, and the page behind it does not move.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

The capture script reports anything that reaches past the screen edge at three widths. Its last run reported only a decorative blur on the Settings preview.

## Related

- [Accessibility tools and sizing](accessibility-sizing.md): Keyboard reach, visible focus, contrast, reduced motion and text that is never cut off are treated as must-haves.
- [Right-click menus](context-menus.md): Every element has its own right-click menu, with keyboard and touch ways to open it.
- [Works on a phone](mobile-site.md): The website works from about 320 pixels wide, with no sideways scroll and controls big enough to touch.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/overlay-panels.html) · [Every feature](README.md)
