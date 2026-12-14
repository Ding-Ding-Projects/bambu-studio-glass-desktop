<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# API runner

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Sends web requests and keeps them in collections, like a request workbench.

## On this website

The Tools page has a Requests tab: a request workbench that opens the door monitor's collection, or any collection in the Postman 2.0 or 2.1 format (which Insomnia, Bruno and Hoppscotch export too), or reads a pasted curl command. Each request can be edited (name, method, address, headers that can be turned off, a text or file body, and its own sign-in or the collection's), searched, duplicated or deleted, with Undo. Variables fill in {{names}}, and secret-looking values are hidden on screen. The request is written as curl, PowerShell, HTTPie or a raw HTTP message to copy, with secrets hidden unless you turn that off, and the collection can be saved again. It never sends the request: the website makes no network calls by its own build rule, so running it stays in your terminal or in the app.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#requests)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The API runner page keeps request collections (the app's own door monitor and hosted collections are read only, with Make a copy), environments and global values, with secret values sealed by the system's key store and shown as their variable names in responses, commands and exports. It sends a request from this PC, through curl in a throwaway Docker container, or over SSH on another machine, runs pre-request and test scripts in a locked-down process with no file or program access, writes the request as cURL, PowerShell, HTTPie or a raw HTTP message, and runs a whole collection for several rounds with pass and fail counts. Not yet: WebSocket and MQTT requests, file bodies and form uploads. Docker and SSH sending were tried only with a stand-in curl.

## Settings

Open Tools and press Requests. The door monitor's collection opens by itself. Pick a request, fill in the variables on the right, pick curl or PowerShell, and press Copy the command.

## When it goes wrong

A file that is not a collection, or is in the old 1.0 format, is refused with the reason. A curl command with an unclosed quote or no address is refused the same way. Variables with no value are named above the command, and pressing one adds it. An address that is not http or https, or a body marked as JSON that does not read as JSON, is named and Copy waits until it is fixed. Form fields in a curl command, and form-data bodies in a collection, are left out and named.

## Privacy

The collection and every value you type stay in this tab and are forgotten when it closes. Saving the collection leaves passwords, keys and tokens empty.

## How it was checked

Tests in site/tests/requests.test.mjs read the door monitor's whole collection, fill in variables and every kind of sign-in, read curl commands with quotes and shell variables and write them back out the same, write PowerShell, HTTPie and HTTP messages, hide a password even inside a body, save the collection without secrets and read it back, flatten nested folders, refuse wrong files, and check that no script on the page makes a network call. The tab was looked at in screen captures at 1440 in both themes and at 390 and 320 pixels wide. The commands were not run against a live monitor from this tab.

## Related

- [Request collections](postman-collections.md): Projects with a web API keep request collections for it.
- [Search with patterns](regex-search.md): Every search field takes regular expressions and has a builder that writes them for you.
- [Search everything with Ctrl+Shift+F](command-palette.md): One window, opened with Ctrl+Shift+F, that finds every page, article, setting and command.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/api-running-machine.html) · [Every feature](README.md)
