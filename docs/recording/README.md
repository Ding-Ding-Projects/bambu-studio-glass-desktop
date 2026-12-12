# Recording

`app-tour.webm` is a film of the desktop app, made by `node tools/recording/record.mjs` on Linux.

- **What it shows:** first start, Home and Preview before a project, a project with its plates, Prepare with its settings and Process settings, Ink slots, Melodies, slicing and the slice places (one fails on purpose), Preview with line types and speeds, and Device with a printer connected.
- **How:** the script builds the small engine, starts a virtual screen, runs the app from `app/` with the walk-through in `tools/screenshots/plan-recording.cjs`, and films the screen with ffmpeg at 15 frames a second (VP9, 960 by 600, no sound). The printer, the cloud and GitHub are stand-ins that answer like the real ones.
- **Not the installer:** the Windows installer is not used, so the window frame and fonts can differ a little from Windows.
- **Record:** `recording.json` names the commit it was made at, when, how long it runs and its size. The website reads it and says whether `app/`, `engine/` or `tools/screenshots/` have changed since that commit.

To make it again, run `node tools/recording/record.mjs` from the repository root. It needs Linux with Xvfb, ffmpeg, CMake, a C++ compiler and the app's packages installed (`npm ci` in `app/`).
