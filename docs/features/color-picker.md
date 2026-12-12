<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Colour picker and translator

Look and layout · **Works here**. It works on this website.

## What it is

A picker with a continuous colour field and number entry, which also translates between colour notations.

## On this website

The restyle panel and the own accent colour use a picker with a colour square, hue and see-through sliders, eight quick hues, hex and number fields that work from the keyboard, the same colour in HSL, OKLCH and HWB, and its contrast on the theme. Tools has a colour translator that reads hex, RGB, HSL, HWB, OKLCH, OKLab, CMYK and colour names, writes it back in each, checks contrast, and can make it the accent. Beside the four accents and your own sits Rainbow, which walks the accent round the colour wheel: its panel sets the speed (one lap a minute to one every two seconds), the way round (forward, backward or back and forth), every colour, warm, cool or a range of your own, saturation, brightness and smooth or eight held steps. It holds its first colour when motion is reduced or off, pauses while the tab is hidden, and the setup guide and Settings on a schedule offer it too.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. A Colour picker page (tab menu, or double-click an Ink slot in Prepare) sets an Ink slot's colour: a colour field and hue, saturation, brightness and see-through sliders in sRGB or OKLCH (OKLCH shows where sRGB ends), before and after, recent colours, an animated rainbow that holds when motion is reduced, and a translator that reads and writes hex, RGB, HSL, HWB, Lab, OKLCH, CMYK and colour names, checks contrast and finds the nearest Ink. The accent colour is still a list of choices, and the slot colour is not yet saved in the project.

## Settings

What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.

## When it goes wrong

Nothing is recorded as going wrong with it on this website.

## Privacy

This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.

## How it was checked

Tests check that a colour written in each notation reads back as the same colour, and that the rainbow walks the wheel each way, never jumps on a part of the wheel, holds eight steps when stepped and stays readable in both themes; the rainbow was seen moving in Chromium at 1440 and 390 pixels wide. Captures of the menu, the restyle panel, the lock dialogs, the folded filters and the Settings card were looked at in dark and light at 1440, 390 and 320 pixels wide. Firefox and Safari were not checked.

## Related

- [Appearance editor for any element](appearance-editor.md): Any element can be restyled from its right-click menu: text, fill, shape and motion, with undo and reset.
- [Motion and the reduced-motion path](motion.md): Animation follows Material motion, and anyone who asks for less motion gets less.
- [Changing the logo](logo-customization.md): A few logo choices plus your own picture, kept on your device.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/color-picker.html) · [Every feature](README.md)
