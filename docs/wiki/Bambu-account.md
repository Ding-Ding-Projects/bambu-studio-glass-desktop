<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Bambu account

![The terms for Bambu Lab services](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/plugin-terms.png)

## The terms

First start asks whether to install Bambu Lab's network plugin or to stay on your own network. Nothing is downloaded during setup. If you pick the plugin, the terms are shown when setup ends: the app's own licence (AGPL 3.0, no warranty), and that cloud features use Bambu Lab's closed network plugin under Bambu Lab's Terms of Use and Privacy Policy. **Agree and continue** turns on Bambu Lab services. **Not now, local only** keeps slicing and LAN printers working. The app never answers this for you, and the dialog opens with the focus on **Not now, local only**. The terms can be reviewed later from the Device tab or from Preferences.

## The network plugin

Bambu Lab's sign-in and cloud printing live in Bambu Lab's own closed plugin (`bambu_networking.dll`). This app never ships it. After you agree, the app asks Bambu Lab's server (`api.bambulab.com`, or `api.bambulab.cn` for the China region) which plugin to use and downloads it in the background, showing a small notice when it is ready. It only follows HTTPS links on Bambu Lab domains, unpacks the zip with path checks, and requires Windows Authenticode to verify each DLL. The full seven-DLL package is required. Every file must match the SHA-256 of its reviewed binary and carry a valid embedded signature from its pinned signing certificate: the official package uses Shanghai Lunkuo for the Bambu components and Shanghai Zhaoyan for the Agora components. Extra files, unknown signers, invalid signatures and unsupported verification platforms are rejected. The app verifies the installed files again before loading them.

Settings has **Download Bambu's plugin automatically** (on by default) and the region. With it off, the Device tab offers a download button. Use that action to retry a failed download or verification. If Windows trusts a signature but the app does not recognize the signing certificate or file contents, check for a newer Bambu Studio Glass build. A failed replacement preserves the previous plugin files. If the plugin is already in use, restart the app before replacing it.

## Sign-in

Sign in opens Bambu Lab's own sign-in page in a separate window. When it finishes, the page hands a token to the plugin, which the app runs in `bsg-cloud`, a small C++ host. The app never sees your password.

## Tracking

This app sends no usage statistics and has no user experience program. On start, `bsg-cloud` turns the plugin's tracking off (`track_enable(false)`) and removes its tracking files. The plugin is closed source, so what it does inside cannot be checked.

## Not done yet

Cloud printer list and cloud printing. The official US package version 02.09.02.50 was downloaded to temporary staging and all seven DLLs passed Windows signature verification. This check did not load the official plugin or exercise sign-in.
