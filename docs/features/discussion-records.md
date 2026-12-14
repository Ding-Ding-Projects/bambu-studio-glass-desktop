<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Discussions as a running record

Repository records · **Works here**. It works on this website.

## What it is

GitHub Discussions keep a running record of the work.

## On this website

The Discussion records page keeps a running record of the work, made from the repository's own history every time the website is built: one announcement for each of the newest 30 releases, with the commits it carried and the release itself as comments that link the exact commit; one progress record for each roadmap section, with each ticked line as a milestone; and one record for each feature, made once from the catalogue and found again by its id, with the commits that changed its article. Only the newest announcement is pinned by the app, and the project's own welcome pin is never touched. Check coverage confirms every feature has exactly one record, Simulate a new build shows the pin moving to a new announcement, and ideas you write are kept as written.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/records.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Discussion records reads the record with git from a repository folder on this computer (app/ui/records.js, app/records.cjs): one announcement per release tag with its commits, the newest pinned by the app and a welcome record pinned by the project; one progress record per roadmap section with its ticked lines; and one record per feature with the commits that changed its article and its state in this list. Check coverage, Simulate a new build (only the app pin moves, nothing is posted) and ideas kept in the app profile work, and were pictured on this repository's own history (14 December 2026). Nothing is posted: GitHub Discussions are not turned on. Website: The website keeps the running record itself on its Discussion records page, rebuilt from git each build: an announcement per release, a progress record per roadmap section and one record per feature found by its id. GitHub Discussions are not turned on.

## Settings

Roadmap, Records: the categories rail, the search with the pattern switch, the Category and sort lists, a record's comments, Check coverage, Simulate a new build, and Write an idea with Delete this idea.

## When it goes wrong

These are not GitHub Discussions: Discussions are not turned on for this repository and its settings were not changed, so the records live on this website and are rebuilt from git each time. Simulate a new build changes this page only, and an idea you write is seen only in your own browser, never by anyone else.

## Privacy

Ideas stay in this browser under one key and can be deleted here; nothing is posted or sent. Everything else on the page comes from the public repository history.

## How it was checked

Tests check one record per feature id with no duplicates, that only the newest release and the welcome record are pinned, that every build comment links GitHub, and that the page stores ideas in one place and makes no network calls. In Chromium, picking a record, the category rail, sorting, Check coverage, Simulate a new build, adding and deleting an idea and search all worked, at 1440, 390 and 320 pixels wide.

## Related

- [Hand-off record](handoff-record.md): HANDOFF.md says where the work stands, for whoever picks it up next.
- [Project board](project-board.md): A project board linked to the repository tracks the work.
- [A release on every push](release-workflow.md): Every push builds and publishes a new release.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/discussion-records.html) · [Every feature](README.md)
