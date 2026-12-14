<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Extensions

Finding your way · **Partly here**. Part of it works on this website.

## What it is

A manager for add-ons that checks what each one asks for and gets your consent first.

## On this website

Tools has an Extension examples page. Six sample extensions sit in a list with search, a Show picker (all, built-in, added by you, needs your review) and on and off switches. Run now really runs the picked sample in a separate locked-down worker with no network, storage or page access: only the data its allowed permissions cover is sent, with printer access codes, serials and passwords removed, changes it may not make are refused, a call over the time limit is stopped and an answer over the size limit is refused whole, all written to a searchable process log. Spool inventory sync 1.0.0 waits for review because it asks for one new permission. Install from file checks a .bsgx package or manifest.json for real and lists it; Try a refused package shows the Install refused dialog with its three reasons; Starter package saves a real package with a manifest and a Python program; Remove takes two keys.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/extensions.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Extensions page: installs a package (zip, folder or a bare manifest) off and with every permission off, so each one is read and allowed one by one; runs each call as a real program in its own process (Python, JavaScript and PowerShell, plus shell and exe where the system has them) with one JSON-RPC line in and out, a minimal environment, a time limit and an answer size limit; removes printer access codes, sign-in tokens, Wi-Fi passwords and serial numbers before anything is sent; holds an update that asks for new permissions until you allow it or keep the old version; refuses bad packages with the reasons; two extensions are built in (Plate label stamper, Ink cost estimator); a Starter package and a Process log. Changes an extension answers with are shown, not written into the project yet; the app cannot block a program's network use; not tried on Windows yet. The website still runs the six samples on its Extension examples page.

## Settings

Open Tools, then Extension examples.

## When it goes wrong

A browser starts no programs, so the samples run as small handlers written for this page instead of their own programs, a package picked from this computer is checked but never run, and the network permission is shown but never used. Nothing is kept: reloading the page brings the six samples back.

## Privacy

Everything happens in this tab. Nothing is uploaded or kept, and the sample printer's codes and serial are taken out before any extension sees the data.

## How it was checked

A scripted run allowed the Spool inventory sync update, ran it, took away a write permission and saw the change refused, stopped a call that never answered at a 1 s limit, refused a 600 KB answer, filtered and searched the list, opened the refused package dialog, saved the starter package, installed a stored and a compressed package through the file picker, removed one with two keys and searched the log; captures at desktop in dark and light, and at 320 pixels.

## Related

- [First-run setup](onboarding-wizard.md): A first-run guide that really sets things up, step by step, and can be skipped or picked up again.
- [Search everything with Ctrl+Shift+F](command-palette.md): One window, opened with Ctrl+Shift+F, that finds every page, article, setting and command.
- [Settings that explain themselves](settings-explanations.md): Each setting says what it does, not just its name, and says where its value came from.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/extension-support.html) · [Every feature](README.md)
