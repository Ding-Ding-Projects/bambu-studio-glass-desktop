<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Rich text editor

Records and history · **Works here**. It works on this website.

## What it is

Any field for formatted text uses one bundled rich text editor.

## On this website

The Workspace page has a notes panel with one bundled editor. It formats paragraphs, headings, quotes, bold, italic, underline, lists and links, keeps undo and redo, and saves two seconds after typing stops or at once with Ctrl+S. Anything pasted or dropped in is cleaned first: scripts, styles, pictures and unsafe links are dropped and only the house formatting stays. Notes are searchable, can be exported as HTML or plain text, are deleted with the two-key confirmation, and every save lands in local history, where it can be restored. An outline panel follows the headings.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/workspace.html)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. Project notes, from the Project page or the tab menu: rich text notes kept with each open project on this computer (the project file is never changed), listed newest first with search. Paragraph, heading, subheading and quote styles, bold, italic, underline, bulleted and numbered lists, links (https and mail only, opened in the browser with Ctrl or Cmd), tables, undo and redo, Ctrl+S and Ctrl+K. A word count and the caret's path. Saves two seconds after typing stops, or on demand. A spelling language, a full or minimal toolbar, a plain text label of up to 40 characters for each plate, and Paste from a web page, which keeps only words, headings, lists, tables, marks and safe links (scripts, styles, pictures and other links never come in; every paste does the same). Each note keeps its earlier versions, and one can be put back without losing the text it replaces.

## Settings

Note settings: save as you type on or off, spelling check (your browser language, or off), and a full or minimal toolbar.

## When it goes wrong

It edits notes kept in this browser only. Clearing the browser's site data removes them, so export what you want to keep.

## Privacy

Notes stay in this browser. The editor is part of the page and loads nothing from another site.

## How it was checked

The cleaner was tested on scripts, event handlers, unsafe links, empty tags and pasted web pages. In a browser, notes were written, formatted, linked, searched, saved, restored from history, exported and deleted. Pictures were taken at desk, phone and 320 px sizes, dark and light.

## Related

- [Version history on your device](local-history.md): Changes to what you manage are kept as history on your device, so an earlier state can be brought back.
- [Appearance editor for any element](appearance-editor.md): Any element can be restyled from its right-click menu: text, fill, shape and motion, with undo and reset.
- [Three language modes](language.md): A saved choice between English, playful Hong Kong Cantonese, and both together.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/rich-text-editor.html) · [Every feature](README.md)
