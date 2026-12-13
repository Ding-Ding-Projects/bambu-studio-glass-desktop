<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Help desk for lockouts

Safety and locks · **Works here**. It works on this website.

## What it is

Someone who is locked out can reach a small help desk that shows where the data is kept.

## On this website

Locked out? Open the help desk on the unlock dialog. Its form asks what happened (a forgotten PIN or password, a lost one-time code app, a wait that is too long, something else) and answers with steps for that lock, what opens it, when it was made, and exactly where it is kept in this browser, with the way to clear it. The steps can be copied.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#parts)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Support Tickets is a pretend help desk on this computer. A ticket opens from a locked element's prompt, from the Locks page, or from Help and the command palette; each lock keeps one open ticket. The desk answers plainly or playfully (your pick) with the same way back in: removing the app data folder clears every lock. It shows that folder's exact path with Copy path, where the folder sits on Windows, macOS and Linux, and opens it in the file manager, which marks the ticket resolved. Tickets can be searched, selected, closed in bulk and exported as CSV. The desk never deletes anything and nothing is sent anywhere. Not built yet: deleting the folder from inside the app through the two-key confirmation.

## Settings

Pick what happened, add a note if you like, and press Get help.

## When it goes wrong

The help desk cannot open a lock. It says so, and names the one way out: clearing this website's data in the browser.

## Privacy

The help desk is part of the page. Nothing is sent anywhere, nobody is reading, and the note is not kept.

## How it was checked

Tests check the help desk form and its questions are on the unlock dialog. A capture of the answered form was looked at in dark; it shows the lock's name, ways, date and where it is kept, and no PIN or key.

## Related

- [Locks on any element](element-locks.md): Any element can be locked behind a PIN, a password, a one-time code, or a mix of them.
- [Two-key confirmation](super-confirmation.md): Anything destructive needs two separate keys and names exactly what will be lost.
- [Games that shorten a wait](unlock-ladder.md): After wrong tries there is a wait. Small games can clear the wait, but never the lock itself.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/support-tickets.html) · [Every feature](README.md)
