<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Everything bundled, works offline

Build and install · **Partly here**. Part of it works on this website.

## What it is

The app carries every tool it needs, so it works with no connection.

## On this website

Tools has an Everything bundled, works offline page. This website checks, in your browser now, every file the page loaded and shows whether each came from this website itself, so you can see nothing is fetched from elsewhere. Bundled tools plays the app's own lookup order for the engine, the slicing engine and the video decoder, from the override variable to the bundled copy to the developer build, with a Network cable switch that changes nothing, a combo to simulate a missing copy and see the exact message the app shows, and a combo to set an override variable. First build steps show the five pinned downloads, what happens on a new PC with the network off, and what happens when they are already kept. Check a download works out the SHA-256 of a file you pick and names the tool it matches.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/bundled.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The build assistant carries the source; tools and packages still download on first build. The website shows every file it loaded came from itself, plays the app's own tool lookup order with the cable out, a missing copy or an override, and checks a download's SHA-256 on the Everything bundled page; the lookups use sample paths.

## Settings

Open Tools, then Everything bundled, works offline.

## When it goes wrong

The website cannot look inside your installed app, so the tool lookups are played with sample paths. A build on a new PC still downloads its tools once.

## Privacy

Nothing is sent. The file you pick for the SHA-256 check is read in the tab and not kept.

## How it was checked

Tests check each tool's lookup order against the app's own code, the override variable, every missing copy and its message, the slicing engine falling back to the small slicer, the first build with the network on, off and kept, and matching a file by SHA-256. A scripted run found all 18 page files from this website, 3 of 3 tools with the cable out, every build step stopped offline and passing when kept, and the camera message when the video decoder was missing.

## Related

- [Fetching what a build needs](dependency-fetcher.md): One step fetches the tools and libraries that a build needs.
- [Open in your editor](external-editor.md): Finds the code editors you have and opens a project or a file in the one you choose.
- [File converter](file-converter.md): A converter that works on your device, tells the file type by looking inside the file, and names what each conversion needs.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/bundled-dependencies.html) · [Every feature](README.md)
