<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Appearance editor for any element

Look and layout · **Works here**. It works on this website.

## What it is

Any element can be restyled from its right-click menu: text, fill, shape and motion, with undo and reset.

## On this website

Restyle in the menu of any part changes its text colour, fill, edge, corners, text size, see-through, weight, shadow and motion, with Undo, Put its look back, Copy style and Done. Settings lists every restyled part with a way to put each one back, or all of them.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. Right-click any part and pick Edit appearance. A glass panel opens beside the part with a ring and a line to it, and changes show live. Style tab: colours, edge, corner radius, size, density, see-through and shadow. Type tab: font, weight, size, line height, letter spacing and case. Animation tab: easing and length, with a play button. Each look can be set for default, hover, pressed and focus. Undo and redo, reset one part, copy a style and paste it on another part. Preferences, Appearance lists every restyled part with Edit and Put back, and putting every part back takes the two-key confirmation. Looks are kept in preferences and checked strictly when read. A part is found by its place in the screen, so a later change to a screen can leave a look without its part; the list still shows it so it can be put back.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

A saved look that is damaged or edited by hand is read strictly: only the listed properties, with checked values, ever reach the page.

## Privacy

Restyled parts are kept in this browser, go into the change history like other settings, and are sent nowhere.

## How it was checked

Tests check that a saved look can only ever write its own properties, and that a bad place or value is dropped. Captures of the menu, the restyle panel, the lock dialogs, the folded filters and the Settings card were looked at in dark and light at 1440, 390 and 320 pixels wide. Firefox and Safari were not checked.

## Related

- [Colour picker and translator](color-picker.md): A picker with a continuous colour field and number entry, which also translates between colour notations.
- [Locks on any element](element-locks.md): Any element can be locked behind a PIN, a password, a one-time code, or a mix of them.
- [Right-click menus](context-menus.md): Every element has its own right-click menu, with keyboard and touch ways to open it.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/appearance-editor.html) · [Every feature](README.md)
