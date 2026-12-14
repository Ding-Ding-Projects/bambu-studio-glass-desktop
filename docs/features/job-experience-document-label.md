<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# A label for employment documents

Language and voice · **Works here**. It works on this website.

## What it is

A rule about what a job history document is called in apps that handle job applications.

## On this website

Tools has an Employment resume label page. The example job app follows the rule live: its window title, navigation, heading, upload button and the button's screen-reader name say employment resume, while the uploaded file name never changes. The Use employment resume wording toggle is on by default, brings the plain word back when off, and is kept on your next visit. Every string shows before and after with the reason, filtered to all, changed or never renamed. Paste any app's strings as kind: text lines and the same check runs on them, keeping file names, technical names and the verb resume (as in resume the upload) as they are. A scan made when the website is built reads the slicer's eight workspaces and finds 0 carry job wording: every Resume there is the verb.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/job-label.html)

## In the desktop app

From the app's record, docs/app-features.md: Nothing to build in the app. Nothing in the app handles job documents. The website runs the employment resume wording check and its kept toggle on an example job app and on pasted strings on the Employment resume label page, and a build-time scan shows 0 of the app's 8 workspaces carry job wording.

## Settings

Open Tools, then Employment resume label.

## When it goes wrong

This slicer handles no job applications, so the rule runs on the example job app and on strings you paste, not on the slicer's own screens, where Resume means carrying on with something paused.

## Privacy

Nothing is sent. Only the toggle is kept, in this browser.

## How it was checked

Tests check the wording with case and plurals, a CV in owned wording, file names, technical names and the verb staying unchanged, applying twice changing nothing, the toggle bringing the plain word back, and the scan telling the verb from the job document. A scripted run turned the toggle off and on, saw it kept, checked four pasted strings and searched the workspace scan, at 1440, 390 and 320 pixels wide.

## Related

- [Three language modes](language.md): A saved choice between English, playful Hong Kong Cantonese, and both together.
- [Your own words file](personal-vocabulary.md): A setting that loads a JSON file of your own words, keeps it on your device, and uses those words in place of the standard ones.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/job-experience-document-label.html) · [Every feature](README.md)
