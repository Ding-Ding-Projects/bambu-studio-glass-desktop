<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Alarm messages

Status reporting · **Partly here**. Part of it works on this website.

## What it is

Verified alarm conditions are sent out through destinations that are set in the Status Hub.

## On this website

The Alarms tab on the Tools page builds the one fixed panic.v1 message the Status Hub sends for an alarm, with its condition, time and idempotency key, and shows its size against the 512 byte limit. Add your own destinations, or use the sample list, and the page puts them in dispatch order (Home Assistant first, then the Discord bridge, then webhooks) and runs every guard the Hub uses: https only, no user names or passwords in an address, and no private, loopback, link-local or home network targets. Simulate dispatch says for each destination whether it would be ready, held because the alarm is only suspected, or refused and why, and gives a curl command that sends the same message the same way. The sending itself is the Status Hub's job, a separate app, so this page builds and checks but never sends.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#alarms)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Alarm messages page reads the destinations and the last dispatch the Status Hub writes in its folder, shows the fixed alarm message, the fail-closed guards and the dispatch order, and simulates a verified or suspected dispatch. The Status Hub sends; this app never does. Only a stand-in Hub folder was used, no real Hub or destination.

## Settings

Open Tools and choose Alarms. Pick a condition and how sure it is, add destinations or press Use the sample list, then press Simulate dispatch.

## When it goes wrong

A refused destination never stops the next one. Fix what its reason names, usually an http address or one inside your own network, and simulate again.

## Privacy

Destinations you type stay in this page only until you leave it. Nothing is sent or kept.

## How it was checked

Tests check the guards against private, loopback, link-local, mapped and local-name addresses, the dispatch order, that suspicion alone never sends, the byte limit, the curl command's quoting, and that the tab sends and keeps nothing. Checked on desktop, phone and light theme.

## Related

- [Status Hub](status-hub.md): A shared place where each project reports its repository, its release channel and the result of its release checks.
- [Status in Discord](discord-status-bridge.md): The Status Hub can pass status on to Discord through a bridge.
- [Status on a Tidbyt display](tidbyt-displays.md): Status frames for a small pixel display.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/panic-webhooks.html) · [Every feature](README.md)
