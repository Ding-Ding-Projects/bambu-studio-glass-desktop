<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Update coming soon

Look and layout · **Works here**. It works on this website.

## What it is

While a newer build is being made, the app says so and shows each stage of that build.

## On this website

While the Release workflow is building a commit newer than the newest release, the Download page opens with an Update coming soon card: which commit, a segmented bar of its stages, when it started, how long it has run and about how long is left (estimated from how long each step took in the last release), then two tabs. Stages lists every step with its state, a bar and its time; What it brings lists the commits it adds since the newest release. Home shows a chip that links to the card. With no newer build running, neither appears.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/download.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. The Home update card while a release builds and once it is ready (app/ui/home.js).

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

The website is a static page, so the card shows the build as it stood when the page was built and says that time; it does not move on its own. The page is built again on every push and when each Release run ends. An estimate is only given when every step left had a time in the last release.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

On 12 December 2026 a real Release run in progress was read with the GitHub API into the build's release record, and the Download and Home pages were looked at in Electron's Chromium at 1440, 390 and 320 pixels in dark and light, including the larger text size and both tabs. The reader is tested with made-up runs: a finished run, the released commit, another branch, another workflow, a queued run, an odd address and a step the last build never had.

## Related

- [Motion and the reduced-motion path](motion.md): Animation follows Material motion, and anyone who asks for less motion gets less.
- [Toasts and a notification centre](notifications.md): Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.
- [Live print charts](live-charts.md): Charts that update while you watch move smoothly, with a pulsing dot on the newest value.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/update-coming-soon.html) · [Every feature](README.md)
