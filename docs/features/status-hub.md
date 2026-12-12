<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Status Hub

Status reporting · **Partly here**. Part of it works on this website.

## What it is

A shared place where each project reports its repository, its release channel and the result of its release checks.

## On this website

This project's side of it works: the Status page shows what a Status Hub would see, as on the Status Hub board. It has the registration (repository, default branch, release channel, stable link), each release gate with its verdict and evidence, and how complete the project is. The same report is published as status.json at the stable link for a hub to read. The shared Status Hub itself is a separate project and is not built here.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/status.html)

## In the desktop app

From the app's record, docs/app-features.md: A feature of the website, not of the app. The website publishes the project's status report as status.json with a Status page; the shared Status Hub is a separate project.

## Settings

Nothing to set. The release gates can be searched and filtered by verdict.

## When it goes wrong

When the release check fails, the Status page and status.json both say failing with the reason, and nothing is reported as passing. A release build running when the page was built shows as a waiting gate. The website never sends the report anywhere, so a hub that does not read the file sees nothing.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

On 12 December 2026 five tests ran on the report and the page, and the Status page was looked at in dark at 1440 and 320 pixels and in light at 390 pixels, with 5 gates passing and 1 waiting for the build running then.

## Related

- [Status in Discord](discord-status-bridge.md): The Status Hub can pass status on to Discord through a bridge.
- [Alarm messages](panic-webhooks.md): Verified alarm conditions are sent out through destinations that are set in the Status Hub.
- [Status on a Tidbyt display](tidbyt-displays.md): Status frames for a small pixel display.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/status-hub.html) · [Every feature](README.md)
