<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Build machines that set themselves up

Releases · **Partly here**. Part of it works on this website.

## What it is

The build machines install what they need first and publish only checked outputs.

## On this website

The Workflows tab on the Tools page opens each job and lists what it installs before it builds and where each piece comes from, read from .github/workflows/DEPENDENCIES.md, next to the job's own steps from its workflow file. It shows the start check that stops a release before anything is published. The machines themselves are GitHub's, so the website shows the setup and never runs it.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#workflows)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The release machines install what they need; the release publishes only after its start check passes. The website's Tools page lists what each job installs first and its steps.

## Settings

Open Tools, choose Workflows and open any job to see What it installs first and its steps.

## When it goes wrong

A job with no list under What it installs first has no row in DEPENDENCIES.md yet.

## Privacy

Everything comes from the public workflow files. Nothing is sent and nothing is kept.

## How it was checked

Tests check that every job named in the dependency list exists in the workflows. Checked on desktop, phone and light theme.

## Related

- [A release on every push](release-workflow.md): Every push builds and publishes a new release.
- [Choosing a build machine](runner-selection.md): The build picks a machine that is available at that moment.
- [Build scripts](build-entrypoints.md): The repository builds with build.bat and makes an installer with build-installer.bat.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/ci-bootstrap.html) · [Every feature](README.md)
