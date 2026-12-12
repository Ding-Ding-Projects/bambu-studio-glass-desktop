<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Type generator and JSON editor

Tools and hand-off · **Works here**. It works on this website.

## What it is

Turns JSON samples into typed code for many languages, with a JSON editor beside it.

## On this website

The Tools page has a Types tab: a JSON editor with Tree, Code, Split and Table views, a JSONPath filter with the pattern builder, a type picker and value field for the selected node, a shape lock that flags edits that change a type and can change them back, and a history with Undo. It reads JSON, JSON Schema, TypeScript or GraphQL and writes types for TypeScript, Python, Rust, C#, Go, Kotlin, Swift, Java or JSON Schema, with or without code to read and write JSON, from the whole document or the selected node, as you type.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#types)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. The tab menu's Type generator and JSON editor (or the palette): a JSON document edited as a tree (expand, collapse, edit in place, add a key, duplicate, delete, keyboard arrows), as text with the line and column of any error, split, or as a table of a list of objects with cells edited in place. A JSONPath filter, a shape lock that flags and can undo any change of type, a type picker for the selected value, and unlimited undo and redo with a history to jump back to. Types are generated as you type in TypeScript, Python, Rust, C#, Go, Kotlin, Swift, Java, JSON Schema and GraphQL, from the whole document or the selected node, with or without serializers, and every option has its own control with its default. JSON Schema, TypeScript or GraphQL can be the source instead. Copy or save the code. Nothing leaves the computer.

## Settings

Open Tools and press Types. Paste or type a sample, open a .json, .ts or .graphql file, or drop one on the Source card, then pick a language. Copy code or Save as file takes the result.

## When it goes wrong

Text that cannot be read is named with its line and character, marked in the line numbers, and Show me puts the cursor there; the generated code stays from the last text that could be read and is dimmed until it is fixed. With the shape lock on, an edit that changes a type is named and Change it back undoes it.

## Privacy

Everything is read and written in this browser. Nothing you type or open is sent anywhere or kept after the tab closes.

## How it was checked

Tests check the strict JSON reader and its error positions, type inference and merging, names and reserved words in every language, JSON Schema with references, TypeScript and GraphQL reading, and editing by path with the shape lock; the TypeScript guards are run. While it was built, the TypeScript, Python, Go and Rust output was compiled and read back with their own tools, and the Java types-only output compiled. The C#, Kotlin and Swift output has not been compiled here.

## Related

- [File converter](file-converter.md): A converter that works on your device, tells the file type by looking inside the file, and names what each conversion needs.
- [Base64 tools](base64-tools.md): Encode and decode text and files as Base64, with the usual variants and the exact position of any error.
- [Search with patterns](regex-search.md): Every search field takes regular expressions and has a builder that writes them for you.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/quicktype-studio.html) · [Every feature](README.md)
