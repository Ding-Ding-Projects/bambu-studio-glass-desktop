<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Move map for Bambu Studio Glass

Use this map to check what you can do in Glass, which steps still need a physical printer, and where the original Bambu Studio tools have no equivalent yet. The comparison started on 2026-12-11 with Glass `1e23845` and [BambuStudio](https://github.com/Ding-Ding-Projects/BambuStudio) `c97a7f6`. The source sizes below refer to that comparison. The current status includes the Glass changes through `fe220d6`.

## Where this app stands

Nine stages had implementation work in the earlier handoff, numbered 1 to 5, 7 to 9 and 11. Those nine stages still have gaps. Stages 6 and 10 also have working features. A stage counts as complete only after the work and checks named in the [roadmap](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/ROADMAP.md) are complete.

| Task | Available in Glass | Remaining checks or work |
| --- | --- | --- |
| [Arrange a project](Workspace-tabs) | Workspace tabs and a separate tab per open document. Prepare shows up to 36 plates with names, side controls and a focused view. | Full project round trips, painted face data in slices, angled cuts, connectors and splitting objects. |
| [Choose a printer](H2C-and-Quick-add) | The H2C presets use a rectangular plate and tool-specific reach. Quick add is beside the printer selector in Send print job. | Automatic LAN discovery, a live device test and complete Ink Dispenser synchronization. |
| [Set up a print](Plate-settings) | The full engine slices separate placed objects, uses the selected plate overrides and offers Normal, Express and Super Express on supported profiles. | More reviewed startup templates, Lubricate mode and complete sliced project output with thumbnails. |
| [Find a model](Discover) | Online Models and MakerLab are in Discover and under Home's recent files. Import review precedes Prepare. | External services may limit embedding, sign-in or downloads. Use the official page when offered. |
| [Use a Bambu account](Bambu-account) | Desktop verifies the seven official files individually on download and before loading a saved copy. | Real account sign-in, cloud printer listing and cloud printing. |
| [Run Glass on a network](Deploy-Glass) | A separate authenticated workspace runs in Docker with its own files and a Linux slicer. The portable deployment tool carries the matching source. | Check the exact release for matching [appliance media](Appliance). Hardware, hypervisor import, tailnet sign-in and paid deployments require separate verification. |
| [Build on Windows](Building) | Both root scripts ran on Windows. The installer and update files were downloaded and checked. A published update was applied to an existing installation. | Fresh installation, removal and update cancellation are separate checks. |
| [Review the wider catalogue](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/docs/app-features.md) | 38 built entries, 39 partial, 40 unbuilt, 14 for the website and 8 inapplicable, out of 139. | 79 desktop entries are still partial or unbuilt. This inventory counts features, not stages. |

The [screen map](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/design/screen-map/README.md) is the earlier design inventory. Compare it with the [current captures](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/README.md) for actual behavior.

## What the source app has

| Part | Size |
| --- | --- |
| Interface | About 2,100 source files and 302 screen classes, written with wxWidgets and OpenGL. |
| 3D tools | About 21 tools on the plate (move, rotate, scale, cut, paint supports, paint seams, colour painting, measure, text, and more). |
| Engine | `libslic3r`: the full slicer with infill, surfaces, supports, multi-colour, arrangement and project files. Glass now uses it in the full slicing engine. |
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
| Home | Recent files, guides, account | Recent files and opt-in Online Models and MakerLab rows | `Home` |
| Prepare | Plate, object list, presets, 3D tools | Multi-plate overview, placement, transforms, settings, editing and full slicing | `Prepare` |
| Parameters | Process, material and printer options | Preset pickers, overrides, comparisons and user presets. Complete editing is still open. | `Parameters` |
| Preview | G-code in different colour schemes | Layer controls, line type, speed, time and Ink estimates. Sliced project support remains incomplete. | `Preview` |
| Device | Status, camera, controls, Ink Dispenser | LAN controls, compatible camera feeds and tray reports. Physical verification remains open. | `Device` |
| Send print | Plate checks, mapping and print options | Quick add, mapping, preparation review and the door monitor queue | `SendPrint` |
| Multi-device | Farm view and queue | Device tiles, list, filters and group actions. Real fleet checks remain open. | `MultiDevice` |
| Project | Notes, files and model information | Inspect 3MF files, versions and plates. Full project editing remains open. | `Project` |
| Calibration | Flow and pressure calibration | Guided workflows still need real hardware checks | `Calibration` |
| Preferences | Application settings | Language, appearance, comfort, plugin and region controls. Some settings are incomplete. | `Preferences` |
| First start | Region, terms, printer choice, plugin | Setup includes H2C. Saving a local setup needs no cloud account. | `FirstStart` |
| Problem states | Offline, runout and print failures | Recovery actions exist for several conditions. Complete device fault coverage remains open. | `Problems` |

Wording rule for every screen: the AMS is shown as "Ink Dispenser" and filament as "Ink".

## Dependencies that matter for the move

- The Windows package pins a separate `libslic3r` build and its profile resources. The legacy interface still uses wxWidgets. Glass draws the plate in WebGL.
- The desktop and hosted editions check the plate protocol before passing positions, materials and startup choices to the engine.
- The desktop network plugin runs inside `bsg-cloud` after consent and verification.
- The toolchain versions and hashes are in `build.manifest.json`.

## How slicing works

1. Choose a full printer preset in Prepare. The installed profile supplies the build area, nozzle, compatible Ink and processes. The H2C bed is 330 × 320 mm. Each tool has its own reach inside it.
2. Activate a plate. Use its pencil to rename it and the side strip to remove, orient, arrange, lock, customize or assign Ink groups. At narrow widths open **Plate actions**. Choose a print sequence, surface and supported layer ordering before slicing.
3. Slice the active plate. Glass sends the geometry, placements and options to `bsg-slicer`, built from the source project's `libslic3r`. It produces G-code with walls, infill, surfaces and the selected preparation. Glass also has a small engine for inspecting meshes, reading G-code and making walls-only slices.
4. Check the result in Preview. Each project keeps its own result. Changing preparation invalidates the previous output. Imported G-code has no trusted preparation selection.
5. Open Send print job and review the printer, Ink mapping and options. Saving a new LAN printer selects it without sending a job.

Normal is the default. Super Express on the reviewed A1 0.4 mm preset retains heating and waits, homing, Ink loading and flushing, and mandatory protection. It skips separate priming and optional sounds. H2C supports Express. Its combined nozzle initialization prevents independently removing the prime line. Only an explicitly saved process preset keeps a faster choice.

## Print melodies and the fork's other own features

The source fork adds features of its own on top of Bambu Studio. Its README names three language modes, automatic updates, local project history, a command palette, a pattern builder on every search, Home Assistant handover, Express print mode and the Melody creator; its roadmap also holds Lubricate mode, door chimes and a door monitor, cool down after a print and a quick printer switcher. The first version of this map and the boards in `design/screen-map` left the printer-side ones out. The melody list and the Melody creator are drawn there now (`Melodies` and `MelodyCreator`); the others are not. The comparison below separates the original description from what now works.

Print melodies, as the fork's guides describe them (its code was not read for this map):

- **Send print job, Melodies**: a catalogue of tunes for each print stage, with a set for each season and a children's collection. The fork's own pages disagree on its size: its README says 283 tunes across 18 stages, and its catalogue page says 313 across 19. The choices take effect together when the plate is sliced again.
- **Melody creator**: composes a three-voice tune, previews it on the computer, plays it on a connected printer, copies its G-code, puts it into the printer preset's start or end G-code and keeps it as a file.
- **How the printer plays it**: `M1006` lines in the G-code, one line per time step. The fork's guide says the meaning of the parameters and the tick length were read off the stock tunes and have not been confirmed on a physical printer.
- The melody model in the fork (`src/slic3r/GUI/Melody/MelodyModel.hpp`) does not depend on wxWidgets.

What is available in Glass:

- The Melodies workspace contains 313 tunes for 19 stages. Homing plays the whole Westminster chime by default, and Westminster chimes (Short Version) is there to pick. Choose a tune or Random, keep the choices, and import or export the selection. Re-slice to update the output.
- Melody creator offers three voices, seven presets, preview, notation, JSON files and start or end G-code. Live playback and physical print timing still require testing.
- Custom startup instructions require Normal. Follow the [preparation guide](Plate-settings) for compatible modes. Lubricate remains an open item.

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

Glass implementation and remaining checks (stage 11)

- The door monitor comes into this repository as `door-monitor/`, with every feature it has today and its tests, and its page redrawn in this app's glass look. Nothing is dropped.
- A **deployment assistant** (`door-monitor/assistant/`), a small desktop app like the build assistant: choose this computer or a Docker host over SSH, check Docker, build the image from the source the assistant carries or pull a published one, start it, wait for the health check, check the page from this computer and open it signed in. It also updates, stops and removes the monitor and shows its logs.
- The Door chime card and its Door monitor section belong to the Device page, and the Queue button to Send print (stage 6). The controls still need a physical printer check.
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
| 10 | The 139 entries in the required feature catalogue | XL | Cross-cutting work, see the linked desktop inventory |
| 11 | The door monitor web app in Docker (`door-monitor/`) with its deployment assistant; the Door chime card on the Device page and the Queue button in Send print | M | The web app and the assistant need nothing else; the card and the button need 6 |

## Verification boundaries

- The desktop and hosted workspace share the interface. The hosted edition has its own owner account. Bambu's proprietary sign-in plugin runs on Windows. See the [deployment guide](Deploy-Glass) before choosing a host.
- Local slices and simulated device responses do not establish a successful physical print. Preserve the hardware checks in the roadmap.
- The source project's counts and the original boards describe the comparison at the time they were made. The current catalogue and the working screens can change independently.
- For installed builds, download and check the exact release. A container tag, an appliance boot and a physical LAN connection are separate results.
