<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# School mode

Language and voice · **Works here**. It works on this website.

## What it is

One switch, which you can rename, that keeps playful extras out of the way while it is on.

## On this website

One switch, renamable, shared by every open tab of this website: turning it on or off in one tab sends a ripple down every other open page at once. While on, Cantonese, both languages, the playful levels, your words file and every dim sum part are left out, not greyed. A searchable list shows each part it leaves out and whether it is left out now. Turning it off asks for its PIN, password or security key.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#school)

## In the desktop app

The desktop app has School mode with a name of its own and a PIN or password to turn it off. Its dialog says it is a comfort lock, not a security boundary.

## Settings

Settings, School mode: the switch, Lock kind (PIN, Password or Security key), Rename it, and the What it leaves out list.

## When it goes wrong

If the security key is not offered, this browser or address cannot use one; pick a PIN or password. If the key is refused, it is not the key that was set. It is a comfort lock: clearing this browser's site data for this website turns it off. The switch is kept per browser, not shared with the desktop app.

## Privacy

The PIN or password is kept only as a salted hash, and a security key only as its public half and id, all in this browser. The key signs a fresh random challenge that is checked here; nothing is sent anywhere.

## How it was checked

Tests check the key's signed answer and refuse a wrong challenge, address, key, signature or a missing touch. In Chromium with a virtual security key, it was turned on with the key, turned off with it, a second open tab followed with its ripple, and a removed key was refused, at 1440, 390 and 320 pixels wide.

## Related

- [Games that shorten a wait](unlock-ladder.md): After wrong tries there is a wait. Small games can clear the wait, but never the lock itself.
- [Dim sum surprise](dim-sum.md): One start in ten shows a single dim sum dish with its English and Cantonese names and its picture, then goes away by itself.
- [Your own words file](personal-vocabulary.md): A setting that loads a JSON file of your own words, keeps it on your device, and uses those words in place of the standard ones.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/school-mode.html) · [Every feature](README.md)
