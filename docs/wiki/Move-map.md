<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Move map: Bambu Studio to this desktop app

This page maps what it takes to move Bambu Studio into this app. It was written on 2026-12-11 from this repository at commit `1e23845` and from the source fork `Ding-Ding-Projects/BambuStudio` at commit `c97a7f6`, both read without building or running either. Counts for the source app come from its file tree on that day.

The screens are drawn in [`design/screen-map`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/design/screen-map/README.md): 15 screens and one board for each of the 136 required features. Those are designs only.

## Where this app stands

| Part | Today |
| --- | --- |
| Window and interface | An Electron window with HTML and CSS in `app/ui`, no framework. Three of the seven workspaces exist (Prepare, Preview, Device), plus Settings and the first-start terms. |
| Engine | A small C++17 engine in `engine/src` (8 files). It reads STL and OBJ, slices walls only and writes G-code. It is not Bambu Studio's engine. |
| Printers | LAN mode over MQTT/TLS and FTPS, tested against the fake printer in `app/tests` only. |
| Bambu account | Sign-in through Bambu Lab's network plugin in a C++ host, tested with a fake plugin and server only. |
| Build | `build.bat`, `build-installer.bat`, `download-dependencies.bat` and the build assistant. Not yet run on a Windows machine. |
| GitHub Actions | "Engine on Windows" and "App on Windows" pass on `main`. The release workflow has not succeeded yet: its run on `1e23845` failed in `build.bat`, where CMake found no C++ compiler. A fix that pins CMake 4.5.1 and gives the installer an icon link is on `main` (`bb108fb`, `a03540e`); its release run had not finished when this line was written. Since then releases have been published: `v0.1.0-ci.11` on 11 December 2026 carries the installer and `SHA256SUMS.txt`, and GitHub's own hash of the installer matched that list when the website build checked it. |
| Website | The site files are in `site/` and `.github/workflows/pages.yml` builds and publishes them on every push to `main` (stage 3). It was built and looked at on a development machine at three screen sizes, in one browser engine. The published address was opened on 11 December 2026: Home and Download loaded from commit `d220a84` and offered the checked release `v0.1.0-ci.15`. The other pages were not opened there. |
| Design | Four boards in `design/` before this map; 151 more in `design/screen-map`. |

## What the source app has

| Part | Size |
| --- | --- |
| Interface | About 2,100 source files and 302 screen classes, written with wxWidgets and OpenGL. |
| 3D tools | About 21 tools on the plate (move, rotate, scale, cut, paint supports, paint seams, colour painting, measure, text, and more). |
| Engine | `libslic3r`: the full slicer with infill, surfaces, supports, multi-colour, arrangement and project files. This app does not use it yet. |
| Profiles | 4,202 printer, material and process profile files. |
| Third-party libraries | 31 built by `deps/CMakeLists.txt`: Assimp, Blosc, Boost, CGAL, CURL, Cereal, EXPAT, FFMPEG, FreeType, GLEW, GLFW, GMP, JPEG, MPFR, NLopt, OCCT, OpenCSG, OpenCV, OpenEXR, OpenMeshCraft, OpenSSL, OpenVDB, PNG, Qhull, TBB, TIFF, ZLIB, libgit2, libharu, libnoise, wxWidgets. |

Pieces in the fork that can be reused instead of rewritten:

- `ui-md3/app`: a web concept of 9 screens with its own dialogs, search field and translations.
- `ui-md3/desktop`: an earlier desktop wrapper around that concept.
- About 1,220 web resource files (guides, device pages, images) that the source app already shows in embedded web views.
- The Glass design kit, and the command-line slicer, which can run the real engine without the wxWidgets interface.

## Screens that matter

| Screen | In the source app | In this app today | Board |
| --- | --- | --- | --- |
| Home | Recent files, guides, account | Not built | `Home` |
| Prepare | Plate, object list, presets, all 3D tools | Built for one model and walls-only slicing | `Prepare` |
| Parameters | Every process, material and printer option | A small set of process settings in Prepare | `Parameters` |
| Preview | G-code view by line type, speed, layer and more | Built, layer by layer | `Preview` |
| Device | Status, camera, controls, Ink Dispenser | Built for LAN status and controls; no camera, no Ink Dispenser | `Device` |
| Send print | Plate check, Ink Dispenser mapping, options | A simple send in Device | `SendPrint` |
| Multi-device | Farm view and queue | Not built | `MultiDevice` |
| Project | Notes, files and model information | Not built | `Project` |
| Calibration | Flow, pressure advance and other calibrations | Not built | `Calibration` |
| Preferences | All application settings | Settings covers theme, glass, motion, plugin download and region | `Preferences` |
| First start | Region, terms, printer choice, plugin | Terms only | `FirstStart` |
| Problem states | Errors, offline, runout, failed print | Not designed before this map | `Problems` |

Wording rule for every screen: the AMS is shown as "Ink Dispenser" and filament as "Ink".

## Dependencies that matter for the move

- The real engine. Everything in Prepare and Preview beyond walls depends on `libslic3r`, and `libslic3r` pulls in most of the 31 libraries above (Boost, TBB, CGAL, OpenVDB, OCCT, NLopt and others). Building those on Windows is the largest single cost. wxWidgets, GLEW and GLFW are only needed by the old interface and can be left behind.
- A way to call the engine from the window: the command-line slicer as a child process first, a native module or a local service later if speed needs it.
- A 3D view in the window. The source app draws with OpenGL inside wxWidgets; this app needs a WebGL scene for the plate and the 3D tools.
- The 4,202 profiles and the code that inherits and merges them.
- Bambu Lab's network plugin, already hosted here by `bsg-cloud`, for cloud printing and the printer list.
- The build toolchain pinned in `build.manifest.json` (Node 22.12.0, CMake 4.5.1, the GitHub CLI, a Microsoft C++ compiler) and Electron 45.7.0 with electron-builder 26.18.0.

## How slicing works

Today:

- The window starts the engine as a separate program (`app/engine.cjs` runs `bsg-engine slice <model> --out <file>`) and reads the one JSON object it prints.
- Seven settings go in: layer height, first layer height, bed size, nozzle size, speed, nozzle temperature and bed temperature.
- The engine reads one STL or OBJ model, cuts it into layers and writes one wall loop along every outline. There is no infill, no top or bottom surface, no support, no second wall, no profile and no Bambu Lab start G-code: the file starts with the two temperatures and a home command.
- Preview reads the G-code back with `bsg-engine gcode`. That reader also takes G-code from Bambu Studio, Orca Slicer and PrusaSlicer.

Planned (stage 7, nothing built yet):

- Keep the same shape: the window hands a model and settings to a separate program and reads back the result. The program becomes Bambu Studio's own engine, `libslic3r`, built on Windows with the libraries it needs.
- First route: the source app's command-line slicer as that program, with the 4,202 profiles loaded, writing a sliced project file. A native module or a local service comes later only if speed needs it.
- Preview keeps reading the G-code that comes out, so it gains line types, speeds and Ink use per plate (stage 5) once the real engine writes them.
- Prepare then grows plates, the object list, every parameter and arrangement on top of it (stage 8).

## Print melodies and the fork's other own features

The source fork adds features of its own on top of Bambu Studio. Its README names three language modes, automatic updates, local project history, a command palette, a pattern builder on every search, Home Assistant handover, Express print mode and the Melody creator; its roadmap also holds Lubricate mode, door chimes and a door monitor, cool down after a print and a quick printer switcher. The first version of this map and the boards in `design/screen-map` left the printer-side ones out. The melody list and the Melody creator are drawn there now (`Melodies` and `MelodyCreator`); the others are not. None of them exists in this app.

Print melodies, as the fork's guides describe them (its code was not read for this map):

- **Send print job, Melodies**: a catalogue of tunes for each print stage, with a set for each season and a children's collection. The fork's own pages disagree on its size: its README says 283 tunes across 18 stages, and its catalogue page says 312 across 19. The choices take effect together when the plate is sliced again.
- **Melody creator**: composes a three-voice tune, previews it on the computer, plays it on a connected printer, copies its G-code, puts it into the printer preset's start or end G-code and keeps it as a file.
- **How the printer plays it**: `M1006` lines in the G-code, one line per time step. The fork's guide says the meaning of the parameters and the tick length were read off the stock tunes and have not been confirmed on a physical printer.
- The melody model in the fork (`src/slic3r/GUI/Melody/MelodyModel.hpp`) does not depend on wxWidgets.

What moving them takes:

- The tunes live in the G-code, so they need the real engine and Bambu Lab's start G-code (stage 7). Today's engine writes neither, so nothing would play.
- The tune list belongs in Send print (stage 6): choose a tune for a stage, then slice again.
- The owner asked for two things the fork's guides do not describe: the chosen tunes are kept, so the next project starts with them and nobody has to choose again, and the choices can be exported to a file and imported from one. That needs the picks saved with the app's settings instead of with one project, a file format for them, and a check of an imported file before it replaces the current picks. The `Melodies` board draws it (kept-picks row, Import, Export, Undo import); the file name and format are not decided.
- The Melody creator is one more dialog. Its model can be reused as it is behind the engine program or rewritten in JavaScript; the preview on the computer can use the window's own audio.
- "Play on printer" needs a live G-code command over the LAN route. This app only starts a G-code file or a project file today. The fork has not observed whether a printer plays `M1006` sent that way.
- Express print mode and Lubricate mode change the start G-code too, so they arrive with stage 7 as well.

## Door chimes and the door monitor

Added on 12 December 2026 from the source fork at commit `c97a7f6` (its guide `docs/features/device/door-chime.md` and the code in `src/slic3r/GUI/DoorChime/`) and from the door monitor's own repository, `Ding-Ding-Projects/printer-door-monitor`, at commit `e610591` (version 1.4.0). Both were read; neither was run for this section.

What the fork has:

- **Door chime card** on the Device page: one switch (off until turned on), a chime for the door opening and one for it closing (seven tunes and Silent in each list), Preview beside each list, and a line that says what will happen now. The app reads the door of the selected printer twice a second, rings on a change, stays quiet for the first reading, and never rings while the printer is printing, paused, preparing or slicing, because the tune turns the motors on and off (`M17`, `M400 S1`, `M1006` notes, `M18`).
- **Door monitor section** in that card: sets up the door monitor web app in one click, on this computer or on a Docker host over SSH. It checks Docker, pulls the image, starts it with Docker Compose, waits for the health check, hands over the selected printer (IP address, serial number, LAN access code), the two chimes and the cool down, checks the page from this computer and opens it signed in. Open, Copy password and Set password work on a monitor that is already set up.
- **Queue button** in Send print job: when the printer is busy, the sliced file goes to the monitor's print queue instead.

What the door monitor web app is (its own repository, not the fork):

- A small Node server in a Docker container, with one package (`mqtt`). It keeps watching while every computer with the slicer is closed.
- Four doors (front door, top cover, left and right doors) read from the printer's LAN status reports, a log of every opening and closing with how long the door stayed open, and chimes for each door and movement (19 tunes and Silent in each list).
- Cool down after a print, a print queue that sends the next job when the printer is idle and the plate is clear, and a history of every state change kept in a Git repository inside the data volume.
- A page password, first-run setup, English, Cantonese and both together, light and dark themes.
- Three ways to run it: a portable setup wizard, `host.bat`, and Docker Compose. Setup from another app goes through `docker exec` and answers with a one-time sign-in link.
- Its own roadmap says the door readings, the chimes, the cool down and the queue have not been confirmed on a physical printer.

How it moves here (stage 11):

- The door monitor comes into this repository as `door-monitor/`, with every feature it has today and its tests, and its page redrawn in this app's glass look. Nothing is dropped.
- A **deployment assistant** (`door-monitor/assistant/`), a small desktop app like the build assistant: choose this computer or a Docker host over SSH, check Docker, build the image from the source the assistant carries or pull a published one, start it, wait for the health check, check the page from this computer and open it signed in. It also updates, stops and removes the monitor and shows its logs.
- The Door chime card and its Door monitor section belong to the Device page, and the Queue button to Send print (stage 6). The card needs a live G-code command over the LAN route, which this app does not have yet.
- The boards are in [`design/door-monitor`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/design/door-monitor/README.md).

## Stages, smallest first

Sizes are rough: S is days, M is a week or two, L is several weeks, XL is months. "Needs" names the stage that has to land first.

| # | Stage | Size | Needs |
| --- | --- | --- | --- |
| 1 | Make the release workflow pass and publish the first release; run the build scripts on a real Windows machine | S | |
| 2 | Use the Ink Dispenser and Ink wording everywhere in the shipped interface and its documents | S | |
| 3 | Build the project website on GitHub Pages from the landing-site boards | S | 1 for the download button |
| 4 | Other workspaces without the engine: Home, Project, Preferences, First start, Problem states | M | |
| 5 | Preview parity: line type, speed and the other colour schemes, time and Ink per plate | M | 7 |
| 6 | Device and sending: camera, Ink Dispenser status and mapping, cloud printer list, Multi-device | L | A real printer and a real account to test against |
| 7 | The real engine behind the window: build `libslic3r` and its libraries on Windows, load the profiles, call it from the app | XL | 1 |
| 8 | Prepare parity: plates, object list, every parameter, arrangement, project files | L | 7 |
| 9 | The 3D tools on a WebGL plate | XL | 8 |
| 10 | The 136 required features | XL | Spread across all stages; almost none exists in the app yet |
| 11 | The door monitor web app in Docker (`door-monitor/`) with its deployment assistant; the Door chime card on the Device page and the Queue button in Send print | M | The web app and the assistant need nothing else; the card and the button need 6 |

## Things worth knowing before starting

1. This app is a new shell written from scratch, not a port of the source app's code. None of the source app's 302 screens or its engine runs here yet.
2. Nothing here has been proved on Windows, on a real printer or with a real Bambu Lab account.
3. The release workflow runs on every push. Its first passing run published the first release, `v0.1.0-ci.9`. Nothing in that release was tried on a machine for this map.
4. The fork already holds a 9-screen web concept and about 1,220 web resources that fit an HTML interface.
5. The required-feature catalogue has 136 features and none is optional. It is larger than the screen work.
6. The boards in `design/screen-map` were not rendered where they were made, so their look is unchecked.
7. The source fork's own printer-side features (print melodies, the Melody creator, Express print mode, Lubricate mode, door chimes) are not in the stage table. Of these, only the melody list and the Melody creator have boards. They sit on top of stages 6 and 7.
8. Since 12 December 2026 door chimes and the door monitor are in the stage table as stage 11 and have boards in `design/door-monitor`. Point 7 still holds for the other features it names.
