<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Project memory folders

Shared rules and other projects · **Works here**. It works on this website.

## What it is

A rule about where the notes of a project are kept.

## On this website

Tools has a Project memory folders page. Pick a memory/projects folder from your computer, or use the four samples, and every project folder is listed with search. Each folder shows its README.md (required), lessons.md and private/ (both optional), filtered to all, required or optional files, in the repository view or the public mirror view, where private snapshots are left out. Run the layout check reads every folder for real: a scoped profile README in each, a Scope section in each profile, no wording that speaks for every project, plain lower-case folder names, and no private snapshot in the mirror. Save the public mirror saves the folders without their private snapshots, and New project folder makes a README.md with a Scope section and an optional lessons.md, refusing a bad name or a scope that speaks for every project.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/project-memory.html)

## In the desktop app

From the app's record, docs/app-features.md: Nothing to build in the app. A rule for where a project keeps notes, not a feature of this app. The website runs the layout check, the public mirror view and save, and the new folder maker on any memory/projects folder you pick on the Project memory folders page; this project has no memory folder of its own.

## Settings

Open Tools, then Project memory folders.

## When it goes wrong

This rule is for the shared rules repository, not for this slicer, so the website checks the folder you give it, and this project has no memory folder of its own.

## Privacy

Nothing is sent. The folder you pick is read in the tab and forgotten when you leave; the mirror and new folders are saved only when you press Save or Make.

## How it was checked

Tests check reading folders from memory/projects or from a picked projects folder, all four checks passing and failing, the mirror leaving out every private snapshot, and the new folder maker passing its own check and refusing a bad name or a scope for every project. A scripted run picked folders, switched to the public mirror view and saw the private snapshot left out, filtered to required files, ran the check, saved the mirror, and made a new folder after two refusals, at 1440, 390 and 320 pixels wide.

## Related

- [Single-file editions](single-file-editions.md): The shared rules also come as single files.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/project-profile.html) · [Every feature](README.md)
