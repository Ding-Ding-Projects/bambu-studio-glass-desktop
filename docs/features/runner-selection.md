<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Choosing a build machine

Releases · **Article only**. This website describes it and builds nothing for it.

## What it is

The build picks a machine that is available at that moment.

## On this website

The Workflows tab on the Tools page lists the kind of machine every job asks for, with the jobs that use each kind, and which jobs run once on each of several machines. Picking whichever machine is free at that moment is not built in the project yet, so each job's choice is fixed in its workflow file.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#workflows)

## In the desktop app

From the app's record, docs/app-features.md: Not built in the app yet. The website's Tools page lists the fixed machine each job asks for.

## Settings

Nothing of it runs on this website, so there is nothing to set here. Anything the app offers for it is under In the desktop app.

## When it goes wrong

Nothing of it runs on this website, so nothing of it can go wrong here.

## Privacy

Nothing of it runs on this website, so it keeps and sends nothing here.

## How it was checked

Nothing of it runs on this website, so nothing of it was checked here. In docs/app-features.md a feature is marked Built only once it was tried in the app.

## Related

- [Build machines that set themselves up](ci-bootstrap.md): The build machines install what they need first and publish only checked outputs.
- [Encrypted builds on public machines](encrypted-public-builder.md): A build can run on public machines with its inputs encrypted.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/runner-selection.html) · [Every feature](README.md)
