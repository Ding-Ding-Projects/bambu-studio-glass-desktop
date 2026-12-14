<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Project board

Repository records · **Works here**. It works on this website.

## What it is

A project board linked to the repository tracks the work.

## On this website

The Project board page shows the roadmap as a board linked to this repository, in three columns: To do, In progress and Done. Every card comes from a line of ROADMAP.md each time the website is built, with its section as its label and when it was added. A ticked line is a Done card with its Completion time and its Remote proof, the commit that ticked it, read from the repository's own history. Start moves a To do card to In progress, and Back to To do moves it back. Search with a pattern and a label filter narrow every column at once, with a count on each. How cards move explains the three steps, and Simulate a Projects limitation shows what the page says where GitHub Projects does not work.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/board.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Project board reads ROADMAP.md from a repository folder on this computer (app/ui/board.js, app/board.cjs), with when each line was added and the commit that ticked it, read with git. To do, In progress and Done, with a search and a label filter; done cards show their completion time and the commit as proof. Start and Back to To do are kept in the app profile and dropped once the line is ticked. Simulate a Projects limitation is off by default and writes nothing. Pictured on this repository's own roadmap (14 December 2026). GitHub Projects is not used. Website: The website shows the roadmap as a project board linked to the repository: To do, In progress and Done, each done card with the commit that ticked it (Project board page).

## Settings

Roadmap, Board view, or the Project board page: Search cards with the pattern switch, the Label filter, Start and Back to To do on each open card, the Remote proof link on each done card, List view, and Simulate a Projects limitation.

## When it goes wrong

This is the website's own board built from ROADMAP.md, not a GitHub Projects board: the repository's settings were not changed to add one. Start and Back to To do are kept in this browser only; to move a card for everyone, tick its line in ROADMAP.md. Lines ticked before the history was kept show no proof.

## Privacy

The board is built from the public ROADMAP.md and its public history. Which cards you started stays in this browser and is never sent.

## How it was checked

Tests check that every roadmap line is a card once, in the right column, that done cards carry the commit that ticked them, and that the page makes no network calls. In Chromium, Start and Back to To do moved a card and were kept, search and the label filter updated every column count, and the simulated limitation showed its note, at 1440, 390 and 320 pixels wide.

## Related

- [Discussions as a running record](discussion-records.md): GitHub Discussions keep a running record of the work.
- [Hand-off record](handoff-record.md): HANDOFF.md says where the work stands, for whoever picks it up next.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/project-board.html) · [Every feature](README.md)
