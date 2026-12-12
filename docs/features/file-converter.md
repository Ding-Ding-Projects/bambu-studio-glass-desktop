<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# File converter

Tools and hand-off · **Works here**. It works on this website.

## What it is

A converter that works on your device, tells the file type by looking inside the file, and names what each conversion needs.

## On this website

The Converter tab on the Tools page tells a file's type from its first bytes, not its name, and lists every conversion with a green dot when it is ready in this browser or a grey one that names what is missing. It turns PNG, JPEG and WebP pictures into each other at a chosen size and quality, JSON, CSV and TSV tables into each other or a Markdown table, binary and text STL models into each other, text into hex, bits, UTF-16 or Latin-1 and back, and packs or unpacks GZIP. It opens ZIP and 3MF archives, lists the files inside and saves or converts each one. PDF, audio, video, 7z and fonts stay listed in grey because their libraries are not bundled.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#converter)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The tab menu's File converter (or the palette). Drop or pick a file: its type is read from its bytes (the first 4 KB and a ZIP directory), never its name, and the source is never changed. Converters by kind, each marked Ready or with the library it is missing. Working now: a 3MF project to STL (one file or one per object), OBJ, PLY or AMF; STL and OBJ repair (repeated and flat triangles dropped); Markdown and web pages to PDF with scripts and web requests off; PNG and JPEG, full or half size; ZIP pack and unpack; gzip; JSON and CSV both ways; the first sheet of an XLSX to CSV; text encodings with lost characters counted; line ends; Base64 and hex. What each result loses is shown before it runs, the output gets a new name instead of overwriting, every result is written to a temporary file, reopened and checked, then swapped in. A queue of two at a time with pause, cancel, search, filters and Show in folder, and a free space check first. Not here yet, shown as missing: STEP (OpenCascade), PDF split and merge, Word and OpenDocument (LibreOffice), WebP, HEIC and AVIF (libvips), audio and video (FFmpeg), RAR and 7z (7-Zip).

## Settings

Drop a file on the left card or press Choose a file, pick a target under Convert to, then press Convert. A result can be saved, copied or converted further.

## When it goes wrong

A file that cannot be converted shows the reason, the line and the character where it went wrong, and the buttons that fix it there, such as reading quotes as plain text or treating the first row as values.

## Privacy

Files are read and converted in this browser. Nothing is sent to a server.

## How it was checked

Tests check type detection, that missing conversions stay listed in grey, table round trips and their errors, hex and bits, STL round trips, and ZIP reading with a damaged-file check. Captured with a CSV of Inks, a broken CSV, a picture and a 3MF project.

## Related

- [Local model manager](ollama-suite.md): Manages AI models that run on your own PC through Ollama.
- [Everything bundled, works offline](bundled-dependencies.md): The app carries every tool it needs, so it works with no connection.
- [Select many, act once](bulk-actions.md): Every list lets you tick several rows, or all that match, and act on them together.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/file-converter.html) · [Every feature](README.md)
