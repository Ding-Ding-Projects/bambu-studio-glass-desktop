<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Live print charts

Look and layout · **Works here**. It works on this website.

## What it is

Charts that update while you watch move smoothly, with a pulsing dot on the newest value.

## On this website

Settings has a live chart of how smoothly the page draws, in frames per second: one point every half second for the last 30 seconds, a line that glides along between points, a pulsing dot on the newest value, and the newest, average and lowest values with a count of slow frames beside it. It measures only while its card is on screen and the tab is in front, can be paused and cleared, and keeps still with Motion set to Reduced or Off. Nothing it measures leaves this browser.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#live)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. On the Device page the Nozzle, Bed and Chamber lines (last 10 minutes) and a Print progress line move each time the printer reports, with the area filled in and a pulsing dot on the newest reading. The progress line runs solid from the start of the print and dashed to 100% at the finish time, with start, now and finish times under it and a pill that says whether the print sped up or slowed down in the last 10 minutes (app/ui/lib/livechart.js). The lines are kept while the window is open, not across a restart. Charts in Preview (time per layer), Calibration (history) and Multi-device do not move while you watch.

## Settings

Open Settings and scroll to How smoothly this page draws. Pause stops measuring, Resume starts again, Clear empties the chart.

## When it goes wrong

On a slow or busy device the numbers drop; the chart says what it measured, not why. In a background tab it waits, and it says so.

## Privacy

It counts the frames this browser paints on this page. Nothing is kept or sent anywhere.

## How it was checked

12 December 2026: the chart ran, paused and resumed in Electron's Chromium at 1440 pixels in the dark theme and 390 pixels in the light theme; the pure parts are tested in Node (site/tests/livechart.test.mjs). Software drawing on the test machine made the numbers low.

## Related

- [Motion and the reduced-motion path](motion.md): Animation follows Material motion, and anyone who asks for less motion gets less.
- [Material Design 3](material-design.md): Every surface follows Material Design 3: its colour roles, type scale, shapes, elevation, motion and the anatomy of its parts.
- [Appearance editor for any element](appearance-editor.md): Any element can be restyled from its right-click menu: text, fill, shape and motion, with undo and reset.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/live-charts.html) · [Every feature](README.md)
