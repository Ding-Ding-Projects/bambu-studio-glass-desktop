<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A lock on the wording rules

Repository records · **Works here**. It works on this website.

## What it is

Builds and pushes check that the wording rules have not been changed quietly.

## On this website

The section of AGENTS.md that says which words may appear in public files is locked by its SHA-256 in wording-rules.lock.json. scripts/wording-lock.mjs checks it, and this website's build, the Release workflow and an optional pre-push hook (scripts/hooks/pre-push) all stop when the section changed without a lock update. An update needs a reason, which stays in the lock's history. The Docs page shows the lock, its hash and that history.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/docs.html#wording-lock)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. wording-rules.lock.json locks the wording rules section of AGENTS.md; scripts/wording-lock.mjs checks it in the Release workflow, the website build and the optional pre-push hook.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

If a build stops with a wording rules lock message, the section was changed. If the change is meant, run node scripts/wording-lock.mjs --update --reason "why it changed" and commit the lock file with it.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

site/tests/wording-lock.test.mjs changes a copy of AGENTS.md inside and outside the section and checks that only the inside change is caught, that an update without a reason is refused and that a reason stays in the history, that a hash edited by hand is caught, and that the Release workflow and the hook run the check. The Release workflow step has not run yet on a published release.

## Related

- [Wording rules in AGENTS.md](agents-md-vocabulary-block.md): AGENTS.md carries the rules for which words may appear in public files.
- [Build scripts](build-entrypoints.md): The repository builds with build.bat and makes an installer with build-installer.bat.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/vocabulary-hash-lock.html) · [Every feature](README.md)
