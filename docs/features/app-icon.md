<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# App icon

Build and install · **Works here**. It works on this website.

## What it is

The app has an original logo of its own, packaged as its icon.

## On this website

The App icon tab on the Tools page shows the app's own mark and every frame of the glass.ico that ships with it, read from app/ui/brand/glass.ico when the site is built. The frames are shown at real size on a light, dark or wallpaper desktop, the 16 pixel frame can be zoomed pixel by pixel, a release gate checks the sizes Windows asks for, and a list shows every line of the project that uses the icon. Pack app.ico draws the app's mark, or a picture you drop, into the same sizes as scripts/package-icons.ps1, packs them into an icon in the same layout, reads it back to check it, and saves app.ico or a ZIP of the PNG sizes.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#icon)

## In the desktop app

From the app's record, docs/app-features.md: Built in the app. The emerald printer icon ships in ten sizes in the Windows installer, launcher and program. Installed shortcuts select the updated launcher. The browser manifest includes its own size variants. The website's Tools page shows every frame of the shipped icon and packs a picture into an icon in the browser.

## Settings

Open Tools and choose App icon. Pick a desktop background for the sheet, move Zoom for the pixel check, or drop a picture and press Pack app.ico, then Save app.ico.

## When it goes wrong

A picture that is not PNG, JPEG, WebP or SVG, or is over 20 MB, is turned away. The browser's own scaling is used, so a packed icon can differ by a few pixels from one a Windows build makes; the release build still uses the packaging script.

## Privacy

A picture you drop is drawn in this browser and never sent. Nothing is kept after you leave the page.

## How it was checked

Tests check that the sizes match scripts/package-icons.ps1, that the shipped glass.ico reads back and repacks to the very same bytes, that broken icons and wrong frames are refused, and that the tab sends and keeps nothing. The app's mark and a dropped picture were packed on the built page. Checked on desktop, phone and light theme.

## Related

- [Changing the logo](logo-customization.md): A few logo choices plus your own picture, kept on your device.
- [A real picture when a link is shared](shared-link-embed.md): A shared link shows a large picture of the real product, not a generic card.
- [Windows installer](squirrel-installer.md): The app is packaged as a Squirrel.Windows installer with its release files.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/app-icon.html) · [Every feature](README.md)
