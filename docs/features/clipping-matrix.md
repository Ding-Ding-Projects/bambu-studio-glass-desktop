<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Nothing cut off at any size

Proof and captures · **Works here**. It works on this website.

## What it is

Every screen is checked for cut-off text and overflow across sizes, themes and text scales.

## On this website

Every main page of this website is checked at 1440, 390 and 320 pixels wide, in the dark and light themes, with regular, large and larger text: 288 mixes in all. The check looks for sideways scrolling, labels cut off without an ellipsis and parts that reach past the screen. The table below shows its latest result, and a test fails when a page is missing or a mix has a fault.

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Every screen looked at in both themes at 1440 by 900 and 1040 by 700 (tools/screenshots/review.cjs); not at every text size.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

Nothing is recorded as going wrong with it on this website.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

The check ran on every main page at all 288 mixes with reduced motion and found no faults after the fixes it led to: the Tools tabs, the Roadmap entries, the Docs search and the Move map buttons. A test reads its result and fails on a missing page or a fault.

## Related

- [Accessibility tools and sizing](accessibility-sizing.md): Keyboard reach, visible focus, contrast, reduced motion and text that is never cut off are treated as must-haves.
- [Works on a phone](mobile-site.md): The website works from about 320 pixels wide, with no sideways scroll and controls big enough to touch.
- [Built to match the design](design-reference-parity.md): What is built is compared with its design boards, screen by screen.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/clipping-matrix.html) · [Every feature](README.md)
