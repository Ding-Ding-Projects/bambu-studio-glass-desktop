<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Status on a Tidbyt display

Status reporting · **Partly here**. Part of it works on this website.

## What it is

Status frames for a small pixel display.

## On this website

The Pixel display tab on the Tools page draws the status frames the Status Hub's design describes for a 64 by 32 pixel display, pixel for pixel at 10 times size: an event frame that scrolls its message with a status light and a progress bar, a batch frame that counts the rest, an idle frame that stays animated at full progress, and a frame made from this site's status.json for the newest release. It plays the frames, steps through them, saves one as a PNG, and saves the whole animation as a looping lossless WebP, the format the display takes, or as a GIF for sharing; either file is read back pixel for pixel and checked against the display's 32 KiB limit. Display frames are suspended in the Status Hub, a separate app, so the registered displays are shown as paused and Try a send says plainly that nothing was sent.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#display)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Tidbyt status frames page draws the 64 by 32 event and idle frames, plays them, encodes them as a looping lossless WebP or a GIF, reads each back and checks it against the size limit, and can save the file. It lists the displays the Status Hub registered. Frames stay suspended and nothing is sent; a send is only ever simulated.

## Settings

Open Tools and choose Pixel display. Pick an event or the idle frame, switch batch on or off, move the progress, then save the frame, or the animation as WebP or GIF.

## When it goes wrong

If the frame file is past 32 KiB, shorten the message: a long message makes a long scroll.

## Privacy

Frames are drawn in this browser from the public status.json. Nothing is sent or kept.

## How it was checked

Tests check the font, the scrolling and idle frames, the progress bar, that the GIF and the WebP read back pixel for pixel through noise and the dictionary reset, the size limit, and that the tab sends and keeps nothing. The saved GIFs were also read by a separate decoder, which agreed pixel for pixel. The WebP files were read by libwebp through Pillow and by the browser's own image decoder, and every frame of every file matched pixel for pixel. Checked on desktop, phone and light theme.

## Related

- [Status Hub](status-hub.md): A shared place where each project reports its repository, its release channel and the result of its release checks.
- [Alarm messages](panic-webhooks.md): Verified alarm conditions are sent out through destinations that are set in the Status Hub.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/tidbyt-displays.html) · [Every feature](README.md)
