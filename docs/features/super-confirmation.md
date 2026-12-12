<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Two-key confirmation

Safety and locks · **Works here**. It works on this website.

## What it is

Anything destructive needs two separate keys and names exactly what will be lost.

## On this website

Reset on the Settings page opens a two-key lock: turn key 1 and key 2, then slide all the way to the end. Nothing is typed. Sparks, stripes and a shake grow the further the slider goes; stopping short slides it back.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. Two keys and a full slide, nothing typed (Kit.confirmTwoKey), on every reset and remove.

## Settings

Open Settings and press Reset every setting. Keep them closes the lock without changing anything.

## When it goes wrong

With reduced motion the keys, the armed state and the slide all still work, without the movement. Escape closes the lock.

## Privacy

Resetting only clears the look settings kept in this browser.

## How it was checked

Turned both keys, slid to the end and saw every setting go back to its default in a built page; a short slide springs back. A test checks the lock has two keys and no text box. Firefox and Safari were not checked.

## Related

- [Select many, act once](bulk-actions.md): Every list lets you tick several rows, or all that match, and act on them together.
- [Help desk for lockouts](support-tickets.md): Someone who is locked out can reach a small help desk that shows where the data is kept.
- [Built-in authenticator](authenticator.md): A place to keep one-time code secrets and read the current six-digit codes.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/super-confirmation.html) · [Every feature](README.md)
