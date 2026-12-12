<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Action sounds

Language and voice · **Works here**. It works on this website.

## What it is

Short sounds for a few meaningful actions, with one switch that turns them all off.

## On this website

Settings has Action sounds: a short sound when something is saved, when something goes wrong, when a two-key confirmation goes through and when a build is ready, with one switch, a volume and a button to hear each sound. The sounds are made in the browser; no sound file is downloaded.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#sounds)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Preferences, Sound and voice: on or off, volume, quiet hours and a cue check; six cues played by the app, each with a visible signal (app/ui/lib/voice.js). The cues are made in the app, not recordings, and there is no cue map screen yet.

## Settings

Open Settings and find Action sounds. Turn the switch off to silence every sound, or set the volume.

## When it goes wrong

A browser that cannot make sounds says so under the switch. Low stimulation mode keeps the sounds quiet without changing the switch, and a burst of actions plays one sound, not many.

## Privacy

Nothing is recorded or sent. The choice stays in this browser.

## How it was checked

In a browser, each test button made its notes, a done notice and a problem notice played their sounds, and with the switch off or Low stimulation on no sound was made. How the sounds feel was not judged by ear here.

## Related

- [Spoken narrator](narration.md): A voice that reads events aloud, off until you turn it on, in English, Cantonese or both.
- [Toasts and a notification centre](notifications.md): Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.
- [Drop a words file onto the window](vocabulary-drop-apply.md): Dropping a words file anywhere on the window checks it and applies it at once.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/action-sound-effects.html) · [Every feature](README.md)
