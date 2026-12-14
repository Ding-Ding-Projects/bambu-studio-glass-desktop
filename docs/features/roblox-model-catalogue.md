<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Roblox model catalogue

Shared rules and other projects · **Works here**. It works on this website.

## What it is

A shared catalogue of models for Roblox games.

## On this website

Tools has a Shared game model catalogue page. It checks a game's ledger against the rule: every model, nested ones included, counts as used only with a native place in the game, a working interaction and evidence, and only while its original hash is in the manifest. Run it on the sample ledger or pick your own CSV or JSON ledger and a manifest of original hashes. Each model shows Integrated, Pending or Unavailable with the reason, filtered by state; attach a capture as evidence; and the switch that would count a copy that only sits in storage refuses and snaps back. Save the checked ledger as CSV.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/game-models.html)

## In the desktop app

From the app's record, docs/app-features.md: Nothing to build in the app. For Roblox games. The website checks a sample or picked game ledger and manifest against the rule on the Shared game model catalogue page, refusing storage-only copies.

## Settings

Open Tools, then Shared game model catalogue.

## When it goes wrong

This rule is for video games built from a shared model catalogue. This slicer is not a game, so it has no ledger of its own; printing a model from a game is still an ordinary 3MF import.

## Privacy

Nothing is sent. Picked ledgers, manifests and captures stay in this tab.

## How it was checked

Tests check nested models, storage-only copies always refused, a missing original hash making a model unavailable, CSV and JSON ledgers, and the CSV round trip. A scripted run checked the sample ledger at 1440, 390 and 320 pixels wide.

## Related

- [Roblox visual realism](roblox-visual-realism.md): Rules for realistic visuals in Roblox games.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/roblox-model-catalogue.html) · [Every feature](README.md)
