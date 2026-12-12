<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A full list, checked by the build

Proof and captures · **Works here**. It works on this website.

## What it is

Each project keeps a hand-written list of every feature, and its build fails when one is missing.

## On this website

The Features page is that list. The website build stops if the list misses a feature that has a design board, or names one that has none.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. This list; app/tests/app-features.test.cjs fails when a feature board is missing from it.

## Settings

Nothing to set.

## When it goes wrong

A missing or unknown feature stops the build and names it, so the website cannot go out with a gap in the list.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

A test takes one feature out of the list and expects the build to fail.

## Related

- [Version and date on the first screen](front-provenance.md): The first screen shows the running version and when it was updated, with seconds and a named time zone.
- [Real captures, never mockups](product-evidence.md): The README and the website show real captures of every screen that has one, in both themes.
- [This website](landing-site.md): A public repository gets a website that presents the app and carries each feature in a form that works in the browser.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/completeness-parity.html) · [Every feature](README.md)
