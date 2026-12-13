<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Request collections

Repository records · **Works here**. It works on this website.

## What it is

Projects with a web API keep request collections for it.

## On this website

The door monitor is the one part of this project with a web API. Its 27 requests, in five folders, are kept as a Postman collection (version 2.1, which Insomnia, Bruno and Hoppscotch import too) in door-monitor/api, made from one list in door-monitor/api/collection.mjs. The Door monitor API page shows every request with what it does, whether it needs the password, a search, a folder filter, Copy as curl and a download of the collection. The desktop app itself has no HTTP API.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/api.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. The master index in docs/api links the hosted Glass and door monitor collections. The hosted fixture exercises first registration, sign-in, CSRF handling, files, events and local profile actions. The default run is read-only.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

If a request answers 401, set monitorPassword (or MONITOR\_PASSWORD for curl) to the monitor's password. Provision answers 403 unless it comes from the same computer with the provision key. A job action answers 404 when the job id is not in the queue.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

A test in door-monitor/server/test/api-collection.test.mjs reads every route from the server's source and fails if the collection lacks one or has an extra one, checks that the collection file is current and ships with empty secrets, then starts a real monitor with an empty data folder and sends every request in the collection, expecting a real answer (never not found). The page was looked at in screen captures at 1440, 390 and 320 pixels wide. The collection was not opened in Postman itself.

## Related

- [One Markdown file per feature](feature-docs.md): Each feature of the app has its own Markdown article in the repository.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/postman-collections.html) · [Every feature](README.md)
