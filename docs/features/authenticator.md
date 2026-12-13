<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Built-in authenticator

Safety and locks · **Works here**. It works on this website.

## What it is

A place to keep one-time code secrets and read the current six-digit codes.

## On this website

The Tools page makes time-based one-time codes from a setup address or a base32 secret, with SHA-1, SHA-256 or SHA-512, 6 to 8 digits and any period, each with a countdown ring, the next code on request and a search across accounts. Adding an account draws the QR code of its setup address for a phone to scan, and the account is added only after one current code is typed back. Accounts can be kept in this browser, sealed with a passphrase (AES-256-GCM, key from PBKDF2 with 600,000 rounds), then locked and unlocked again. A setup QR code can be read from a picture, a pasted or dropped picture, or the camera, by the website's own QR reader on this device. The clock is not checked against a server, because the page makes no network calls; a typed-back code one step either side is still accepted.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#authenticator)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Authenticator page keeps time-based codes (RFC 6238; SHA-1, SHA-256 or SHA-512, 6 to 8 digits, any period from 10 to 300 seconds) for any account, added from a pasted otpauth link or a typed base32 secret. It has search, groups, move up, rename, the code in large flipping digits with a countdown ring, Copy (the clipboard clears after 30 seconds), a peek at the next code and a check of this computer's clock that warns when it is 15 seconds or more off. Secrets are sealed by the system store and never reach the window. The list exports without secrets, or with them after the two-key confirmation; removing an entry asks for it too. Reading a QR picture, the clipboard picture or the camera is not built yet.

## Settings

Type a secret or paste an otpauth:// address, or press Read a QR picture or Use the camera to read the code a service shows. Then press Add and check one code, and type the code your phone or the service shows. To keep the accounts, press Keep them and choose a passphrase.

## When it goes wrong

A secret or address that cannot be read is named with the position of the first wrong character. A picture with no code, or a code that is not a setup address, says which. A typed-back code that does not match says so and adds nothing. A wrong passphrase changes nothing. The page can check its own sums against the published test values from RFC 4226 and RFC 6238.

## Privacy

Secrets are never kept in the clear. Pictures and camera frames are read in this browser and never sent or kept. Without Keep them they are forgotten when the tab closes; with it, only the sealed list is kept, and it is left out of history and ordinary exports. Other pages under the same github.io address share this browser's storage, which is why the list is sealed.

## How it was checked

Tests check the codes against every published RFC 4226 and RFC 6238 value, base32 both ways, the setup address read back, typed-back codes one step either side, and that the sealed list holds no secret in the clear and opens only with its passphrase. The QR reader is tested on codes the site's own maker drew at every level and many versions, turned, tilted in perspective, noisy, blurred, light on dark and with modules flipped for the error correction to fix. Captured adding, checking, keeping, unlocking with a wrong passphrase, reading a picture and the camera view.

## Related

- [QR code for pairing](qr-pairing.md): When pairing an authenticator, the secret is made on your device and drawn as a QR code with no online service.
- [Locks on any element](element-locks.md): Any element can be locked behind a PIN, a password, a one-time code, or a mix of them.
- [Version history on your device](local-history.md): Changes to what you manage are kept as history on your device, so an earlier state can be brought back.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/authenticator.html) · [Every feature](README.md)
