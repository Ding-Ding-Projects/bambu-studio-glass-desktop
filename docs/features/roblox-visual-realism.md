<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Roblox visual realism

Shared rules and other projects · **Works here**. It works on this website.

## What it is

Rules for realistic visuals in Roblox games.

## On this website

Tools has a Game visual realism page. Drag the compare line between a block stand-in and a convincing water-powered sawmill (or two captures you pick), and point the ring at ground contact, structural connections, working interaction or the in-world timer. Then attach native captures and inspect them check by check, in order: no check can be judged before a capture is attached or before the one above it, and the object is accepted only when all five pass. Save the inspection as a report. A searchable list shows the stand-ins that never count.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/game-realism.html)

## In the desktop app

From the app's record, docs/app-features.md: Nothing to build in the app. For Roblox games. The website runs the compare and the in-order inspection of native captures, with a saved report, on the Game visual realism page.

## Settings

Open Tools, then Game visual realism.

## When it goes wrong

This rule is for video games. This slicer is not a game, so it has nothing of its own to inspect; the page runs on the drawn sample and on captures you pick.

## Privacy

Nothing is sent. Picked captures stay in this tab.

## How it was checked

Tests check that a check needs a capture and the one above it first, that undoing a check clears the ones after it, the accepted, rejected and open verdicts, and the report. A scripted run tried to pass a check with no capture, saw it refused, moved the compare line and searched the stand-ins, at 1440, 390 and 320 pixels wide.

## Related

- [Roblox model catalogue](roblox-model-catalogue.md): A shared catalogue of models for Roblox games.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/roblox-visual-realism.html) · [Every feature](README.md)
