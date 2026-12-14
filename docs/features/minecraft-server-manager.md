<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Minecraft server manager

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Creates and runs Minecraft servers on this PC, in Docker or over SSH.

## On this website

The Minecraft rule examples page has a Server manager tab: local, Docker and SSH servers in one searchable list. You start and stop a sample server, back up its world, filter its console and send the usual commands (list, say, op, whitelist, time, weather, stop). Creating a server checks every edition, channel, version and server type against each other and names the Java a version needs; a pick with no build is refused with the reason. Each server downloads its real start files: server.properties with compose.yaml, a systemd unit or start.bat.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/minecraft.html#servers)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Game servers page lists every server with its state, makes a new one with edition, channel, version, server type and place checked against each other (and the Java it needs), and writes the start files the website makes into the server's own folder. A server on this PC runs as a java process with the server program the person picked; a Docker one runs with docker compose here or on another machine over SSH. Start, Stop, Back up world (a zip beside the server), online players and the console with commands all work. The EULA stays false until the person turns its switch on. Tried only with a stand-in java and a stand-in docker; a real Minecraft server has not been run. Plain SSH servers only get their start files, and downloading the server program is left to the person.

## Settings

Open Tools, then Minecraft rule examples, then the Server manager tab.

## When it goes wrong

A web page cannot start a process, a container or an SSH session, so the servers in the list are samples and their console answers are what a server prints. The start files are real and run a server on your own machine; the Minecraft EULA in them stays FALSE until you read and accept it yourself.

## Privacy

Server names and console lines stay in this tab and are gone when it closes. Nothing is sent anywhere.

## How it was checked

A scripted run started and stopped a server, sent console commands, filtered the list, refused a version with no build and created Java and Bedrock servers; captures at desktop, phone and 320 pixels.

## Related

- [Forms that guide you](guided-forms.md): Forms offer real choices and sensible starting values, and check what you type as you type it.
- [Real controls, not printouts](rich-controls.md): Where a value is shown, the real control for it is shown too, wired to the same checks.
- [Progress where it started, recovery where it broke](progress-recovery.md): A long job shows its real progress in the window that started it, and a failure offers the fix right there.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/minecraft-server-manager.html) · [Every feature](README.md)
