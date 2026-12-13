<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A release on every push

Releases · **Partly here**. Part of it works on this website.

## What it is

Every push builds and publishes a new release.

## On this website

The Workflows tab on the Tools page reads every workflow file in .github/workflows when the site is built, with the site's own YAML reader, and shows what a push, a run by hand or a finished release starts: which workflows and jobs, in which order, on which machine, with which time limit, and whether a newer run waits or cancels. Type the branch and the changed files, or pick a run by hand and its inputs, and it says for every workflow why it starts or not, and for every job why it runs or is skipped. The summary copies as text or saves as JSON. Running a release needs GitHub's build machines, so this page explains and checks but never starts one; the Download page reads the newest release when the website is built.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#workflows)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. Every push to main builds and publishes a release when its checks pass. The website's Tools page shows what each push or run by hand starts, read from the workflow files. The website's Tools page shows what each push or run by hand starts, read from the workflow files. The website's Tools page shows what each push or run by hand starts, read from the workflow files.

## Settings

Open Tools and choose Workflows. Pick A push, By hand or After Release, set the branch and the changed files or the inputs, and open a job to see its steps and what it installs.

## When it goes wrong

If a workflow you expected does not start, its line says why: the branch it watches, the files it watches, or that it cannot be run by hand.

## Privacy

Everything comes from the public workflow files. Nothing is sent and nothing is kept.

## How it was checked

Tests read every YAML file in the repository and compare the site's reader with a full YAML library, then check what a push to main, a push to another branch, a finished release and a run by hand with different inputs start. Checked on desktop, phone and light theme.

## Related

- [Build times in release notes](release-timing.md): Release notes say how long each part of the build took.
- [Line counts in releases](release-line-counts.md): Release notes carry the number of lines of code.
- [A dim sum photo in each release](release-dim-sum-photo.md): Each release shows one dim sum photo.
- [Build machines that set themselves up](ci-bootstrap.md): The build machines install what they need first and publish only checked outputs.
- [Choosing a build machine](runner-selection.md): The build picks a machine that is available at that moment.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/release-workflow.html) · [Every feature](README.md)
