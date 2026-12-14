<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Playful levels and the emoji switch

Language and voice · **Partly here**. Part of it works on this website.

## What it is

Two sliders from 1 (serious) to 5 (most playful), one for each language, and a switch for emoji in messages.

## On this website

Two playful levels from 1 (serious) to 5 (most playful), one for English and one for Cantonese, each with its own Back to 5, and the emoji switch for notices. Every fixed notice the website shows, 213 of them, has its own wording at each level in both languages, and 116 patterns give the same five levels to notices built from a name, a number or a message, such as Saved notes.txt or Removed Old printer. At 1 it is plain, at 5 it jokes, and Both shows the two side by side. The patterns only apply inside notices and the Activity list, so page text is never changed by them.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#language)

## In the desktop app

The desktop app has both playful levels from 1 to 5 and the emoji switch, in Preferences under Comfort and focus.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

A few notices pass on text from another part of the website or from the browser, such as a reason a check gives or the browser's own error message; those still show one wording at every level. Page text is not written in five voices.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

Tests read every fixed notice in the website's scripts and fail when one has no five voices in English and Cantonese, check each voice and pattern has five levels, and check a list of built notices each match a pattern. Built notices were shown at level 5 in English, Cantonese and Both at 320 and 1440 pixels with nothing cut off, a notice already given a voice was not voiced twice, and the same words placed in the page were left alone.

## Related

- [Three language modes](language.md): A saved choice between English, playful Hong Kong Cantonese, and both together.
- [Spoken narrator](narration.md): A voice that reads events aloud, off until you turn it on, in English, Cantonese or both.
- [Toasts and a notification centre](notifications.md): Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/funny-emoji.html) · [Every feature](README.md)
