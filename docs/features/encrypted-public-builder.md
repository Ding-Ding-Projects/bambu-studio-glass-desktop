<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Encrypted builds on public machines

Releases · **Partly here**. Part of it works on this website.

## What it is

A build can run on public machines with its inputs encrypted.

## On this website

Tools has a Sealed builds on a public builder page, with an Owner view and a Public visitor view. Private repository shows the private side: no workflow files, a payload sealed before upload, an opaque id kept only there, and the release landing back in its own releases, with the three steps of a run and a switch that makes the builder unavailable so the run stops with the exact blocker and no unsealed fallback. Payload key and sealed payload makes a real AES-256-GCM key in the tab, copies it as the builder's secret value, seals the sample payload or files of your own under a new opaque id, opens it the way the builder does, refuses it when one byte is changed, and saves the .enc file. Public builder lists the builder's public files and sealed payloads with search and a Show filter, and scans every public file for the private names you list; a switch adds a README line that names the project so the scan catches it. The builder's own files shows its workflow, which takes only an opaque id, and the script that opens and seals payloads, to copy or save.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/sealed-builds.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Sealed builds on a public builder page seals a real payload (the sample source zip or a file you pick) with AES-256-GCM under an opaque id and a key made in the window, opens it with the builder's own rules and stops on a wrong key, shows the route with its builder-unavailable stop and no unsealed fallback, scans the builder's public files for private names, shows what a public visitor sees, and writes the builder files into a folder only when the scan is clean. Nothing is pushed or dispatched: there is no real public builder yet.

## Settings

Open Tools, then Sealed builds on a public builder.

## When it goes wrong

The app's own repository is public, so its releases do not build this way; the page is an example of how a private product would. Starting a run on a real builder needs a GitHub sign-in, so the website does not start one.

## Privacy

The payload key never leaves the tab unless you copy it. Files you seal are read in the tab only, and nothing is uploaded.

## How it was checked

Tests seal a payload with the page's rules and open it with the builder's own script in Node, seal output with the script and open it with the page's rules, see a wrong key, another id, a changed byte and a missing key stop the run, load the workflow as YAML, and see the scan pass on the builder's files and catch a README that names the project. A scripted run made a key, sealed and opened the sample payload, changed a byte, scanned with and without the leaking README, made the builder unavailable and switched to the visitor view; captures at desktop in dark and at 320 pixels in light with larger text.

## Related

- [A release on every push](release-workflow.md): Every push builds and publishes a new release.
- [Choosing a build machine](runner-selection.md): The build picks a machine that is available at that moment.
- [Build times in release notes](release-timing.md): Release notes say how long each part of the build took.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/encrypted-public-builder.html) · [Every feature](README.md)
