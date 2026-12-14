<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Status in Discord

Status reporting · **Partly here**. Part of it works on this website.

## What it is

The Status Hub can pass status on to Discord through a bridge.

## On this website

The Discord tab on the Tools page builds the message the Status Hub's bridge would post for this project, made from the status.json this site publishes: the release and its checks, what is building now, and the features and roadmap, each part switched on or off. It shows the message as it would look in the channel, checks it against Discord's limits, makes sure it mentions nobody, and copies it, saves it as JSON or gives a curl command that reads the webhook address from your own computer. A reply typed in the thread shows how it would reach the session inbox. Posting is the bridge's job inside the Status Hub, a separate app, so this page never posts and never holds a Discord token.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#discord)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Status in Discord page (New tab, or the command search) writes this app's sessions (each job queue, each saved printer and the app itself) to one session view file in a Status Hub folder you pick (app/hub.cjs), by hand or again whenever a session changes, and reads answers from that folder's inbox. A paused job asks its question there; an answer that names Try again or Cancel is shown and used only when you press Use the answer. The #print-status preview is the message the bridge would post, built with the website's Discord rules (app/ui/lib/hubview.js, app/ui/lib/statusout-core.js) and checked against Discord's limits. The app never holds a Discord token: the credentials card shows only what the Hub writes about its bridge token, and the shared token warning is a simulation. Tried with sample replies written into the inbox and a stand-in presence file, in app/tests/hub.test.cjs and the screenshots; no Status Hub or Discord was reached. The website's Tools page builds the Discord message from the published status.json and checks it against Discord's limits; the bridge in the Status Hub posts.

## Settings

Open Tools and choose Discord. Switch the parts on or off, then copy the message or the curl command.

## When it goes wrong

If the page says Discord would refuse the message, the part it names is past Discord's limits; switch that part off.

## Privacy

The message is built from the public status.json. Nothing is posted, and a reply you type stays in this page.

## How it was checked

Tests build the message from the published status.json, check it against Discord's limits and that it mentions nobody, cut long titles, and check that the tab sends and keeps nothing. Checked on desktop, phone and light theme.

## Related

- [Status Hub](status-hub.md): A shared place where each project reports its repository, its release channel and the result of its release checks.
- [Alarm messages](panic-webhooks.md): Verified alarm conditions are sent out through destinations that are set in the Status Hub.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/discord-status-bridge.html) · [Every feature](README.md)
