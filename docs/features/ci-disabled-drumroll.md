<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A drumroll when the build service is turned off

Releases · **Works here**. It works on this website.

## What it is

When GitHub Actions is disabled for an account, the app plays a full drumroll and then reveals which account it was.

## On this website

When the website is built, it asks GitHub about the repository's Actions runs. If GitHub answers that Actions is disabled, the Download page opens with a drumroll card: the drum shakes harder and the sticks speed up as a bar fills, a cymbal flashes and sparks fly, and the account's name lands. Play the drumroll plays it again with sound, a snare roll that speeds up and a crash made in the browser; Roll it again, quietly runs it with no sound. A plain line says the same in words, and with reduced motion the name shows at once. Any other answer from GitHub shows no drumroll.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/download.html)

## In the desktop app

From the app's record, docs/app-features.md: A feature of the website, not of the app.

## Settings

Nothing to set: it shows by itself only while GitHub says Actions is turned off for the account.

## When it goes wrong

It only reads what GitHub says when the page is built. If Actions was turned back on, the next build of the website drops the card.

## Privacy

The account name is the repository's own, already public. The sound is made in this browser and nothing is sent anywhere.

## How it was checked

With a release record whose Actions answer said disabled, the Download page was opened in a browser: the roll ran by itself with the bar filling, the account's name landed after it, Play the drumroll and Roll it again ran it again, and reduced motion showed the name at once. GitHub's answers were checked in tests, including a strange account name that is never written into the page. Sound was made with no errors but not listened to. Pictures were taken at desk and phone sizes.

## Related

- [A release on every push](release-workflow.md): Every push builds and publishes a new release.
- [Toasts and a notification centre](notifications.md): Small messages appear in a corner without blocking you, and a centre keeps the ones you missed.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/ci-disabled-drumroll.html) · [Every feature](README.md)
