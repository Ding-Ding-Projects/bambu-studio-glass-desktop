<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Toasts and a notification centre

Records and history · **Works here**. It works on this website.

## What it is

Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.

## On this website

Every message slides into a stack in the corner: done and info messages go away by themselves and pause while you point at them, warnings and problems stay until you close them, and Escape closes the newest. The bell in the top bar counts the unread ones. The Activity page keeps every one, up to the newest 500, with kind chips, search, pages of 25, mark read or unread with Undo, export, and clearing behind the two keys and the slide.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/activity.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. Toasts in a corner; the bell counts problems not seen and lists the newest. The Notices page (bell, tab menu or command search) keeps up to 1000 notices on this computer, also after a restart, grouped by day in Eastern time, with search, a Problems, Warnings or Done filter, Mark all read and Clear all. A notice's own button works again from the list while the window stays open (app/ui/notices.js, app/ui/lib/notices.js).

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

Nothing is recorded as going wrong with it on this website.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

Tests build the bell on every page and keep, mark read, clear and put back notices in a browser stand-in; captures show the centre, a selection and clearing behind the keys.

## Related

- [Select many, act once](bulk-actions.md): Every list lets you tick several rows, or all that match, and act on them together.
- [Free, and never nagging](honest-monetization.md): Free by default. Accessibility, language and export are never sold, and nothing nags.
- [Progress where it started, recovery where it broke](progress-recovery.md): A long job shows its real progress in the window that started it, and a failure offers the fix right there.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/notifications.html) · [Every feature](README.md)
