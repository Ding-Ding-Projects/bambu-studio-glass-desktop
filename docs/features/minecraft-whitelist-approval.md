<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Minecraft whitelist approval

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Lets server operators approve players for the whitelist.

## On this website

Tools has a Minecraft rule examples page. On a sample server you turn the whitelist and the visitor page on or off, set the code lifetime, list banned players, and play the visitor flow: a disconnect message with a one-time code and no link, the approval page, the read-back from whitelist.json, then an ordinary reconnect. Reused, expired, wrong-player, wrong-server, banned and too-many-tries codes are all refused. You can import and download a real whitelist.json.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/minecraft.html#whitelist)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Visitor approval page turns the native whitelist and the visitor page on and off per server, sets the code lifetime and the bans. When the server turns a player away, a one-time code for that player and server is made, and the visitor page (a plain form on this computer, only while some server wants it) checks the code, refuses expired, reused, rate-limited, wrong-server, wrong-player and banned tries, then has the server itself whitelist the player and reads whitelist.json back. Putting the code inside the server's own disconnect message needs a server plugin, so the code shows to the operator to pass on. Tried with stand-in servers only.

## Settings

Turn on the visitor page in Operator controls, then press Play the visitor flow.

## When it goes wrong

This app hosts no Minecraft server, so nothing here changes a real server. The ids written are the ones an offline-mode server gives a name; an online-mode server needs each account's id from Mojang, which the website does not ask for.

## Privacy

Player names and codes stay in this tab and are gone when it closes. Nothing is sent anywhere.

## How it was checked

A scripted run played the flow and tried a reused code, the wrong player, the wrong server, a banned player and six quick tries; captures at desktop, phone and 320 pixels.

## Related

- [Minecraft server manager](minecraft-server-manager.md): Creates and runs Minecraft servers on this PC, in Docker or over SSH.
- [Forms that guide you](guided-forms.md): Forms offer real choices and sensible starting values, and check what you type as you type it.
- [Real controls, not printouts](rich-controls.md): Where a value is shown, the real control for it is shown too, wired to the same checks.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/minecraft-whitelist-approval.html) · [Every feature](README.md)
