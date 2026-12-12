<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Local model manager

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Manages AI models that run on your own PC through Ollama.

## On this website

The Models tab on the Tools page plans a model for Ollama: the model it starts from, an optional adapter, the settings you turn on, a system message, an example conversation, a template and a licence. It checks them, writes the Modelfile and lists the ollama commands to make, run, inspect and remove the model. It also reads a Modelfile you open and names any line it could not use. The website makes no network calls, so it cannot list, pull or run your models; the app will.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#models)

## In the desktop app

From the app's record, docs/app-features.md: Not built in the app yet. The website's Tools page writes and reads Modelfiles; managing models through Ollama stays in the app.

## Settings

Open Tools, choose Models and press Start from an example, or open a Modelfile you have. Change what you need, press Write the Modelfile, save it, then run the commands under it where Ollama is installed.

## When it goes wrong

If Write the Modelfile stays off, the list above it says what to fix, and pressing a line takes you there. If ollama create refuses the file, check that the model you start from is installed or spelled as the Ollama library spells it.

## Privacy

Everything stays in this browser. A Modelfile you open is read here and never sent, and the page cannot reach Ollama or any other server.

## How it was checked

Tests write the example and harder texts out and read them back unchanged, read a hand-written Modelfile with comments and lower case, name the lines they cannot use, and check that the tab sends nothing. Checked on desktop, phone and light theme.

## Related

- [File converter](file-converter.md): A converter that works on your device, tells the file type by looking inside the file, and names what each conversion needs.
- [Forms that guide you](guided-forms.md): Forms offer real choices and sensible starting values, and check what you type as you type it.
- [Two-key confirmation](super-confirmation.md): Anything destructive needs two separate keys and names exactly what will be lost.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/ollama-suite.html) · [Every feature](README.md)
