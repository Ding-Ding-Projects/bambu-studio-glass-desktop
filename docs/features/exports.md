<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Export in every format

Records and history · **Works here**. It works on this website.

## What it is

Every list and record can be saved to a file, in each format that can carry it.

## On this website

The Activity page exports notifications, history and this website's settings, and the Features, Screens, Changes and Roadmap lists export the rows you pick or every row the search shows. Each export comes as JSON, CSV, TSV, YAML, XML, Markdown, HTML, plain text, one ZIP of all of them, or one 7z of all of them encrypted with AES-256 under your password, file names included, each saying what it loses. The 7z is stored, not compressed, and asks for the password twice. JSON, CSV, TSV, YAML, XML, ZIP and the encrypted 7z can be imported back on the Activity page, which asks for the 7z's password and says so when it is wrong.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. G-code export, the melody picks file, the Melody creator file, Print history's Export list (CSV or JSON, every print shown or just the ticked ones), the Notices page's Export list (the same, for notices), and a Bambu Studio 3MF that keeps an object's modifiers, holes and support shapes as parts; other lists do not export yet. The website now also exports an encrypted 7z (AES-256, names hidden) and imports it back with its password on the Activity page.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

Nothing is recorded as going wrong with it on this website.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

Tests read every importable format back to the same rows and types, and the zip tool finds no fault in the ZIP. For the 7z, tests check the website's own SHA-256, AES-256 and 7-Zip key rounds against Node's crypto, a round trip with no file name or content left in the clear, a wrong password refused, and a separate 7z reader (libarchive) opening the same container unencrypted and seeing the encrypted header. A scripted run exported settings as an encrypted 7z, read it back and tried a wrong password at 1440 and 320 pixels wide. 7-Zip itself was not run here.

## Related

- [Open in your editor](external-editor.md): Finds the code editors you have and opens a project or a file in the one you choose.
- [Select many, act once](bulk-actions.md): Every list lets you tick several rows, or all that match, and act on them together.
- [Version history on your device](local-history.md): Changes to what you manage are kept as history on your device, so an earlier state can be brought back.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/exports.html) · [Every feature](README.md)
