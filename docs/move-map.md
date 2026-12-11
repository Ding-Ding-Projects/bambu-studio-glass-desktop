# Move map: Bambu Studio to this desktop app

This page maps what it takes to move Bambu Studio into this app. It was written on 2026-12-11 from this repository at commit `1e23845` and from the source fork `Ding-Ding-Projects/BambuStudio` at commit `c97a7f6`, both read without building or running either. Counts for the source app come from its file tree on that day.

The screens are drawn in [`design/screen-map`](../design/screen-map/README.md): 13 screens and one board for each of the 136 required features. Those are designs only.

## Where this app stands

| Part | Today |
| --- | --- |
| Window and interface | An Electron window with HTML and CSS in `app/ui`, no framework. Three of the seven workspaces exist (Prepare, Preview, Device), plus Settings and the first-start terms. |
| Engine | A small C++17 engine in `engine/src` (8 files). It reads STL and OBJ, slices walls only and writes G-code. It is not Bambu Studio's engine. |
| Printers | LAN mode over MQTT/TLS and FTPS, tested against the fake printer in `app/tests` only. |
| Bambu account | Sign-in through Bambu Lab's network plugin in a C++ host, tested with a fake plugin and server only. |
| Build | `build.bat`, `build-installer.bat`, `download-dependencies.bat` and the build assistant. Not yet run on a Windows machine. |
| GitHub Actions | "Engine on Windows" and "App on Windows" pass on `main`. The release workflow has not succeeded yet: its last run on `1e23845` failed in `build.bat`, where CMake found no C++ compiler. No release exists. |
| Website | GitHub Pages is switched on and the repository's About link points to the Pages address, but the repository holds no site files and no workflow that builds one. |
| Design | Four boards in `design/` before this map; 149 more in `design/screen-map`. |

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
- The build toolchain pinned in `build.manifest.json` (Node 22.12.0, CMake 3.31.6, the GitHub CLI, a Microsoft C++ compiler) and Electron 45.7.0 with electron-builder 26.18.0.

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

## Things worth knowing before starting

1. This app is a new shell written from scratch, not a port of the source app's code. None of the source app's 302 screens or its engine runs here yet.
2. Nothing here has been proved on Windows, on a real printer or with a real Bambu Lab account.
3. The release workflow runs on every push and has not passed yet, so there is no installer to download.
4. The fork already holds a 9-screen web concept and about 1,220 web resources that fit an HTML interface.
5. The required-feature catalogue has 136 features and none is optional. It is larger than the screen work.
6. The boards in `design/screen-map` were not rendered where they were made, so their look is unchecked.
