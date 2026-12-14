<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Choosing a build machine

Releases · **Partly here**. Part of it works on this website.

## What it is

The build picks a machine that is available at that moment.

## On this website

Tools has a Choosing a build machine page. Self-hosted runner inventory lists four sample runners with their labels, state and capacity, with search and an Online switch for each; the labels a job needs are marked, and a list your own repository's gh api command printed can be pasted in instead. Where this job runs takes a Trigger and a Job and decides at once: a runner that is online, idle and carries every label the job asks for, otherwise the pinned windows-2025 hosted image, and never a self-hosted runner for a pull\_request on this public repository. It says why, shows the three rules, and a sample dispatch names where the job would go. Workflow file that makes this choice shows a real workflow whose pick job reads the runner list at run time and whose build job runs where it chose, to copy or save.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/runners.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Choosing a build machine page reads the runner list that the gh api command prints (a sample, pasted text or a saved file), shows live where each job would run for each trigger, keeps a pull\_request on a public repository off self-hosted runners, and saves a workflow file that makes the same choice at run time. The app never calls GitHub itself, and a dispatch is only a preview.

## Settings

Open Tools, then Choosing a build machine.

## When it goes wrong

The project's own workflows still ask for one fixed kind of machine per job, so the choice here is an example. The website cannot read a live runner list or start a run by itself, because that needs a token with admin read access; paste the list instead.

## Privacy

A runner list you paste is read in the tab only and never sent anywhere. The saved workflow keeps its token in a repository secret.

## How it was checked

Tests read the gh api runner list, check the choice for each trigger and job, load the workflow as YAML, and run its pick script for real with a stand-in for gh to see it choose the same as the page, including a busy runner, a pull\_request and no token. A scripted run switched runners off and on, picked pull\_request, sent a sample dispatch and read a pasted list; captures at desktop in dark and at 320 pixels in light with larger text.

## Related

- [Build machines that set themselves up](ci-bootstrap.md): The build machines install what they need first and publish only checked outputs.
- [Encrypted builds on public machines](encrypted-public-builder.md): A build can run on public machines with its inputs encrypted.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/runner-selection.html) · [Every feature](README.md)
