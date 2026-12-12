<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Base64 tools

Tools and hand-off · **Works here**. It works on this website.

## What it is

Encode and decode text and files as Base64, with the usual variants and the exact position of any error.

## On this website

The Tools page encodes and decodes text and files of any size in pieces, with progress, pause and cancel. It knows the standard, URL-safe and MIME forms, padding, lines of 76, strict or lenient reading, UTF-8, UTF-16 and Latin-1, and data: addresses. Each encoding is decoded again and compared by SHA-256. Every finished result goes into a History card, where it can be used again, saved or removed, and Undo puts back what Clear, Swap sides or a removal changed. The history saves as JSON or as a ZIP with each input and result as its own file.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#base64)

## In the desktop app

The desktop app has a Base64 toolkit too: standard, URL-safe and MIME forms, strict decoding that names the offset of a bad character, a file encoded beside itself, and a round trip check by SHA-256.

## Settings

Type or drop on the left card, pick the form under Options, and copy or save the result. Earlier results are in the History card below.

## When it goes wrong

Strict reading stops at the first character that does not belong and names its position, line and column, with a button that skips what does not belong. Lenient reading skips it and says how many were skipped.

## Privacy

Everything happens in this browser. The history stays in the open tab and is forgotten when it closes.

## How it was checked

Tests check the RFC 4648 values, every form in pieces of odd sizes, the error positions, and SHA-256 against a reference. Captured with text, a decoded picture and a history of two results with Undo ready.

## Related

- [File converter](file-converter.md): A converter that works on your device, tells the file type by looking inside the file, and names what each conversion needs.
- [Export in every format](exports.md): Every list and record can be saved to a file, in each format that can carry it.
- [Version history on your device](local-history.md): Changes to what you manage are kept as history on your device, so an earlier state can be brought back.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/base64-tools.html) · [Every feature](README.md)
