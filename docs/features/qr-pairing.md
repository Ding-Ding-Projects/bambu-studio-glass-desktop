<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# QR code for pairing

Safety and locks · **Works here**. It works on this website.

## What it is

When pairing an authenticator, the secret is made on your device and drawn as a QR code with no online service.

## On this website

When a lock uses a one-time code, step 2 of the lock wizard makes the secret in this browser and draws it as a QR code, beside the key and the setup address to copy. The QR code is made by the website's own code with no online service or library.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#parts)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. Pairing an authenticator for a lock shows its setup address as a QR code drawn on this computer (the same QR maker as the website), blurred until Reveal, with the secret as grouped text, a copy that clears the clipboard after 30 seconds, and the algorithm, digits and period. The factor arms only after one current code is typed back.

## Settings

Choose a mix with a one-time code in the lock wizard and press Next.

## When it goes wrong

If the app cannot scan it, type the key, or copy the setup address.

## Privacy

The secret is made with this browser's random numbers and never leaves it.

## How it was checked

Tests hold the QR maker to the standard: the worked example of its error correction, the capacity and alignment tables, the finder, timing, format and version patterns. Every version from 1 to 40 at every level was also read back with a separate QR reader while building it.

## Related

- [Built-in authenticator](authenticator.md): A place to keep one-time code secrets and read the current six-digit codes.
- [Locks on any element](element-locks.md): Any element can be locked behind a PIN, a password, a one-time code, or a mix of them.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/qr-pairing.html) · [Every feature](README.md)
