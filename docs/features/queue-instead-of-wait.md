<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Queue an action behind a running job

Finding your way · **Works here**. It works on this website.

## What it is

A queued action can start after its blocking job finishes. The person can see what it is waiting for and cancel it.

## On this website

The website has a job queue of its own, used by the Downloads tab on the Tools page. Drop several downloads at once, or add one while another is being read, and they wait their turn: one file is read at a time, each waiting file says what it is waiting for and how many are ahead of it, and any file can be cancelled, waiting or running. A cancelled or failed file never stops the next one, and finished files show what was found. Queuing a slice or a comparison behind a running slice is the desktop app's, because the website cannot run the slicing engine.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#deps)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Prepare queues slices and comparisons per project, with cancellation, ordering and recovery. Import can defer a project switch. Other waits and restart persistence are unfinished. The website's Tools page queues downloads to check behind the one being read, says what each waits for and lets any be cancelled.

## Settings

Open Tools and choose Downloads. Drop several files on Check a file, or add another while one is being read. Press the cross beside a file to cancel it, or Cancel every file.

## When it goes wrong

If a file shows Could not read, the browser could not open it; the next file still goes on. Add it again to retry.

## Privacy

Files are read in this browser and never sent. The queue is kept only until you leave the page.

## How it was checked

Tests check that one job runs at a time in the order added, that a waiting job names what it waits for and how many are ahead, that cancelling a waiting job means it never starts, that cancelling the running one lets the next go, that a failing job never stops the next, and that the queue sends and keeps nothing. Three 40 MB files were dropped at once on the built page and checked in turn. Checked on desktop, phone and light theme.

## Related

- [Browser-style tabs](tabs.md): Content opens in tabs that can be pinned, reordered, grouped and docked to any edge.
- [Progress where it started, recovery where it broke](progress-recovery.md): A long job shows its real progress in the window that started it, and a failure offers the fix right there.
- [Toasts and a notification centre](notifications.md): Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/queue-instead-of-wait.html) · [Every feature](README.md)
