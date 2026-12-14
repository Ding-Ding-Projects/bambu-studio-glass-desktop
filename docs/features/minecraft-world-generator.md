<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Minecraft world generator

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Generates Minecraft worlds with typed settings and a chosen size.

## On this website

Tools has a World generator on the Minecraft rule examples page: server version, size in chunks, square or circle, seed, level type and world options. It draws a map from the seed with the world border and spawn, and makes a real server.properties with a plan of chunks, region files and disk size. The EULA box is yours to tick; the example never writes eula.txt.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/minecraft.html#worldgen)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The World generator page sets the next world of a stopped server: seed with a land and water preview, world type, game mode, difficulty, structures, spawn protection and its size as a world border, written into the server's own server.properties. An old world moves into the backups first, behind two keys. The settings can be saved as a folder or a ZIP. Pre-making the chunks before anyone plays needs a server plugin and is not done.

## Settings

Open the World generator tab, pick the size and seed, then press Generate the world plan.

## When it goes wrong

This app hosts no Minecraft server, so no world is generated here. The map is drawn from the seed to show size and shape; the server draws its own land from the same seed on its first start.

## Privacy

Seeds and settings stay in this tab. Nothing is sent anywhere.

## How it was checked

A scripted run changed size, shape and level type and made the plan; captures at desktop, phone and 320 pixels.

## Related

- [Minecraft server manager](minecraft-server-manager.md): Creates and runs Minecraft servers on this PC, in Docker or over SSH.
- [Real controls, not printouts](rich-controls.md): Where a value is shown, the real control for it is shown too, wired to the same checks.
- [Forms that guide you](guided-forms.md): Forms offer real choices and sensible starting values, and check what you type as you type it.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/minecraft-world-generator.html) · [Every feature](README.md)
