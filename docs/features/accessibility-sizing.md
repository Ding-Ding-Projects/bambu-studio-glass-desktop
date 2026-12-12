<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Accessibility tools and sizing

Look and layout · **Partly here**. Part of it works on this website.

## What it is

Keyboard reach, visible focus, contrast, reduced motion and text that is never cut off are treated as must-haves.

## On this website

Text size, stronger glass for contrast and reduced motion are in Settings, every control works from the keyboard, and each page starts with a skip link. The one-press accessibility menu is not built yet.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html)

## Settings

Text size, Glass and Motion, on the Settings page.

## When it goes wrong

Nothing here depends on a mouse. If a label were cut off at a narrow width, the capture script would report it.

## How it was checked

The capture script looks for cut-off labels and sideways scroll at three widths. No screen reader run has been recorded.

## Related

- [Nothing cut off at any size](clipping-matrix.md): Every screen is checked for cut-off text and overflow across sizes, themes and text scales.
- [Motion and the reduced-motion path](motion.md): Animation follows Material motion, and anyone who asks for less motion gets less.
- [Menus and panels that stay on screen](overlay-panels.md): Every menu, list and panel draws its own background, stays inside the window and scrolls when it is too long.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/accessibility-sizing.html) · [Every feature](README.md)
