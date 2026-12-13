<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Locks on any element

Safety and locks · **Works here**. It works on this website.

## What it is

Any element can be locked behind a PIN, a password, a one-time code, or a mix of them.

## On this website

Lock in the menu of any part opens a two-step wizard. Step 1 picks one of six mixes from the house dropdown (PIN; password; PIN and password; password and one-time code; PIN and one-time code; password, PIN and one-time code) and takes the PIN or password. Step 2 asks for it again and, for a one-time code, shows a QR code and the key to add to an authenticator app. Every chosen way is asked to open it. Five wrong tries mean a 30-second wait, which three small games can clear, never the lock itself. A help desk form on the same dialog gives the way out. Settings lists the locked parts.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Every workspace tab, and every card or panel marked as lockable, can be locked from its right-click menu or the Locks page with one of six mixes of PIN, password and authenticator code. A locked element stays visible but does nothing (no clicks, keys, shortcuts or command palette jumps) until its own prompt is passed: five wrong tries, then a wait of one minute that doubles with each lockout, up to eight minutes. PINs and passwords are kept only as salted hashes in their own file, the authenticator secret sealed by the system, and the profile history leaves that file out. Just for fun, never security: deleting the app data folder removes every lock. Tab groups and appearance values cannot be locked yet.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

These locks keep a part out of sight, but they are not security: clearing the site data of this browser removes them.

## Privacy

Locks are kept in this browser only. A PIN or password is kept only as a salted, stretched check value, and locks never go into the change history or an export.

## How it was checked

Tests check that a lock opens only when every chosen way is right, that the one-time codes match the published test values, and that no PIN or secret shows in the list. Captures of the menu, the restyle panel, the two lock wizard steps, the QR code, the help desk form, the folded filters and the Settings card were looked at in dark and light at 1440, 390 and 320 pixels wide. Firefox and Safari were not checked.

## Related

- [Help desk for lockouts](support-tickets.md): Someone who is locked out can reach a small help desk that shows where the data is kept.
- [Games that shorten a wait](unlock-ladder.md): After wrong tries there is a wait. Small games can clear the wait, but never the lock itself.
- [Built-in authenticator](authenticator.md): A place to keep one-time code secrets and read the current six-digit codes.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/element-locks.html) · [Every feature](README.md)
