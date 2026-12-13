<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Games that shorten a wait

Safety and locks · **Works here**. It works on this website.

## What it is

After wrong tries there is a wait. Small games can clear the wait, but never the lock itself.

## On this website

After five wrong tries on a lock there is a 30-second wait, counted down on the unlock dialog. Three small games clear it at once: ten easy sums, whack-a-mole (8 hits) and the clock (3 times right in a row). A game clears the wait only; the lock stays shut.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/settings.html#parts)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. While a lock waits after five wrong tries, its prompt offers Play to shorten the wait. The ladder has four rungs: name a dish from its picture (har gow, siu mai, char siu bao or egg tart), ten easy sums, hit three moles in a 30 second round, or wait out the clock. A wrong answer moves down a rung for the rest of that wait. Winning ends the wait and leaves one try: the PIN, password or code is still needed, used tries are not given back, and the waits keep doubling. The app's background service makes and grades every challenge, each used once and good for two minutes; the ladder can be used three times in any rolling hour. School mode leaves the dish rung out.

## Settings

Lock any part from its menu, then give a wrong PIN five times to see the wait and the games.

## When it goes wrong

A wrong answer in a game starts that game again. The wait also clears by itself.

## Privacy

The games and the wait run in the open tab. Nothing about them is kept or sent.

## How it was checked

Tests check the three games are on the unlock dialog. Captures of the wait with whack-a-mole and with the clock were looked at in dark and light.

## Related

- [Locks on any element](element-locks.md): Any element can be locked behind a PIN, a password, a one-time code, or a mix of them.
- [School mode](school-mode.md): One switch, which you can rename, that keeps playful extras out of the way while it is on.
- [Dim sum surprise](dim-sum.md): One start in ten shows a single dim sum dish with its English and Cantonese names and its picture, then goes away by itself.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/unlock-ladder.html) · [Every feature](README.md)
