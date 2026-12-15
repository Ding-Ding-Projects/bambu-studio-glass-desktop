<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Publishing to GitHub from the app

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

The app can publish a repository under an account you choose, with tokens kept in the credential store of the system.

## On this website

Tools has a Publishing to a forge page. Accounts lists sample accounts on GitHub, GitLab and Codeberg signed in at once, with search, Set active and Sign out, and names the Windows Credential Manager entry each token is kept under; Add account shows how the app signs in on each forge. Publish to a forge picks the account, the owner and a repository name checked by that forge's rules, offers only the visibility that owner can have, and decides the route: Fork when the forge holds the profile library and a fork can carry the visibility, otherwise Copy and push, always with the reason. What it sends shows the forge's own API calls and the git commands, to copy. The repository lists the real profile files with search and saves them as a zip you can push yourself.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/forge.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Publish to a forge page (New tab, or the command search) signs in to several GitHub, GitLab and Codeberg or Forgejo accounts with a personal access token that is checked with the forge and sealed in the Windows key store (DPAPI through Electron safeStorage), never in settings or an export. It builds Bambu user presets for this project's printer, changed process settings and Ink (app/forge.cjs), checks the repository name live, and publishes as Private or Public (Public asks first) by Fork or Copy and push, showing each step and the route taken; the publish history is the only list Open will follow. Tried only against stand-in forge servers in app/tests/forge.test.cjs and the screenshots; no real forge has been called yet. The website decides the route with its reason, shows each forge's real calls and git commands, and saves the profile repository as a zip on the Publishing to a forge page; the accounts there are samples.

## Settings

Open Tools, then Publishing to a forge.

## When it goes wrong

The accounts are samples. Signing in and pushing need the app and your own account, so the website shows the calls without sending them. The desktop app's Publish to a forge page signs in and publishes for real; it has been tried against sample forge servers only.

## Privacy

No token is asked for or kept here, and nothing is sent. The zip is made in the tab.

## How it was checked

Tests check names on each forge, a taken name, visibility per owner, every route decision and its reason, the API calls of each forge for both routes, that no line carries a token, and that the files are valid JSON listed in the README. A scripted run forked, asked for private and got a copy with the reason, tried a taken name, switched to GitLab, signed an account out and back, and opened Add account; captures at desktop in dark, at 320 pixels in light with larger text and at 390 pixels in dark.

## Related

- [Progress where it started, recovery where it broke](progress-recovery.md): A long job shows its real progress in the window that started it, and a failure offers the fix right there.
- [Markdown shown as it should look](rendered-provider-text.md): Release notes and other Markdown text are drawn as formatted text by one safe renderer.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/forge-publishing.html) · [Every feature](README.md)
