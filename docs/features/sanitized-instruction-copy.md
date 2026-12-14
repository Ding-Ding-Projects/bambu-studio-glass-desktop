<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A clean copy of the instructions

Repository records · **Works here**. It works on this website.

## What it is

The repository keeps a copy of its working instructions that is safe to publish.

## On this website

The Instruction mirror page shows how the repository keeps a copy of its working instructions that is safe to publish. An invented private source sits beside its sanitized mirror, made as you type: machines, accounts, hosts, paths, addresses and credentials become placeholders, every rule is kept, and the private word list is left out entirely. The real AGENTS.md and README.md show beside it, with the lines that generalize on purpose marked. The wording rules lock is worked out again in the browser with SHA-256 and compared with wording-rules.lock.json. The leak scan checks the mirror, and by choice every published instruction file or the last 50 commit messages, for each kind of detail and for your own private words, and Simulate a missed detail shows a push being held back.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/mirror.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Sanitized instruction mirror page shows a private source (the invented sample, text typed in the window or a file you open) beside its README.md or AGENTS.md mirror, where every machine, account, host, folder, address and credential is generalized and the private word list is left out. Its leak scan runs on the mirror, on a whole repository folder or on its staged changes (read with git on this computer), checks the wording rules lock, and the mirror is saved only when the scan finds nothing. Nothing is pushed.

## Settings

Docs, Instruction mirror: Sample, AGENTS.md and README.md, Highlight generalized, Edit the sample and Back to the invented sample, the search with the pattern switch on each panel, What to scan, Filter detail kinds, Your own private words, Run leak scan and Simulate a missed detail.

## When it goes wrong

The private source on the page is an invented sample, never the real shared rules, which stay private. The scan looks for known shapes of detail and the words you give it, so a private detail with no known shape can still slip past it. The website build runs the same scan over the published instruction files and the latest commit messages and stops when one holds a detail.

## Privacy

What you type into the sample and your own private words stay in this tab: nothing is saved and nothing is sent. The published files and commit messages on the page are already public.

## How it was checked

Tests check the sanitized sample, each kind of detail, that public no-reply addresses pass, that the browser cuts and hashes the wording rules section the same way as the lock script, and that every published instruction file passes the scan. In Chromium, editing the sample, adding a private word, the three scan choices, Simulate a missed detail and the lock check all worked, at 1440, 390 and 320 pixels wide.

## Related

- [Wording rules in AGENTS.md](agents-md-vocabulary-block.md): AGENTS.md carries the rules for which words may appear in public files.
- [A README with tabs](tabbed-readme.md): The README is split into short tabs instead of one long scroll.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/sanitized-instruction-copy.html) · [Every feature](README.md)
