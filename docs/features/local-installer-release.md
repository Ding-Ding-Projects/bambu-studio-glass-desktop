<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A local build can publish a release

Build and install · **Partly here**. Part of it works on this website.

## What it is

A build on your own PC can publish its installer as a GitHub release.

## On this website

Tools has a Local installer release page. Run build-installer.bat picks how your PC looks (clean and pushed, uncommitted changes, HEAD not pushed, release already exists, gh not signed in, an update package missing, the source changed during the build, or a read back that differs) and runs the script's checks in its own order with its own messages, with a switch for --no-publish; a failed check stops before anything is uploaded or tagged. Console shows what the script prints, to copy. The installer folder lists the files with real SHA-256 hashes and search, and saves SHA256SUMS.txt and release-notes.md in the script's own format and copies the exact gh release create command. GitHub release shows the tag, target commit, assets and notes read back, and checks a release answer you paste from gh api against the files by tag, commit, draft state, name, size and SHA-256. Check my own installer folder hashes files you pick and shows which expected files are there.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/local-release.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The installer script prepares a source-bound release with checksums and publication controls. The local verification used --no-publish to avoid duplicating the automatic release. Full publication from the local script remains unverified. The website runs build-installer.bat's checks with its own messages, hashes the installer files, writes SHA256SUMS.txt, release-notes.md and the publish command, and verifies a pasted release answer on the Local installer release page.

## Settings

Open Tools, then Local installer release.

## When it goes wrong

The engine and the installer build only on Windows, and publishing needs your GitHub sign-in, so the website shows those two steps without running them; the files it hashes in a run are samples.

## Privacy

Files you pick are hashed in the tab only and nothing is uploaded. A release answer you paste stays in the tab.

## How it was checked

Tests compare the expected files and the tag prefix with build.manifest.json and the script, see every refusal stop with the script's message and nothing published, check the hashes, notes and command of a clean run and of --no-publish, and see the read back check refuse a draft, another tag and a wrong digest and accept a name GitHub changed from spaces to dots. A scripted run published the sample, verified a pasted answer, changed a size, ran HEAD not pushed, --no-publish and a missing package; captures at desktop in dark, at 320 pixels in light with larger text and at 390 pixels in dark.

## Related

- [Build scripts](build-entrypoints.md): The repository builds with build.bat and makes an installer with build-installer.bat.
- [Windows installer](squirrel-installer.md): The app is packaged as a Squirrel.Windows installer with its release files.
- [A release on every push](release-workflow.md): Every push builds and publishes a new release.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/local-installer-release.html) · [Every feature](README.md)
