<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Signing only where it is required

Build and install · **Partly here**. Part of it works on this website.

## What it is

Files are self-signed only where a format demands a signature.

## On this website

Tools has a Signing only where it is required page. Signing status lists every kind of output with whether its format or runtime refuses it unsigned, with search and a Show filter; nothing in today's release needs a signature, so nothing is signed, and a browser extension package, an MSIX or an Android package are listed as examples that would be. Project key makes a real RSA 4096 key in the tab that cannot be read out of it, shows its SHA-256 fingerprint and saves the public key, says where the private key would be kept for a real release, and lists what is never used: a public certificate authority, a paid certificate, a signing service or a timestamp service. Sign and check a CRX3 package signs a real browser extension package with that key and checks it the way a browser does, and a switch changes one byte so the check fails; a .crx of your own can be checked too. Key material scan reads sample files or a folder of your own in the tab and names any file and line holding a private key without showing the key.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/signing.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Signing only where it is required page lists each release output and whether its format needs a signature, makes an RSA 4096 project key in the window that never leaves it, signs a real CRX3 example package with it and checks it as a browser would, checks a CRX file from disk, saves the public key only, and scans a folder for private key material. No release output needs a signature yet, so nothing is signed in a release.

## Settings

Open Tools, then Signing only where it is required.

## When it goes wrong

The app's release has no output that needs a signature yet, so signing here applies to an example package. The key lives only in the tab, so a new key is made each visit and a real release would keep its own key elsewhere.

## Privacy

The private key never leaves the tab and cannot be read out of it. Files you check or scan are read in the tab only, and no key found is shown. Nothing is uploaded.

## How it was checked

Tests sign a CRX3 package, check it with the page's rules and again by hand with Node's own crypto, see a changed byte, a wrong start and a missing signature fail, and check the scan on clean files, a leaked PEM key, a .pfx name and a JSON Web Key. A scripted run made an RSA 4096 key, signed and checked the package, changed a byte and saw it refused, and added a leaked file to the scan; captures at desktop in dark and at 320 pixels in light with larger text.

## Related

- [Windows installer](squirrel-installer.md): The app is packaged as a Squirrel.Windows installer with its release files.
- [Automatic updates](auto-updates.md): The app updates itself and shows a banner when an update is ready.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/self-signing.html) · [Every feature](README.md)
