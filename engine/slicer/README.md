# bsg-slicer: the full slicing engine

`bsg-slicer` is a small command-line driver over the slicing library (`libslic3r`)
of the source fork, [Ding-Ding-Projects/BambuStudio](https://github.com/Ding-Ding-Projects/BambuStudio).
It gives the desktop app the fork's real slicing (walls, infill, top and bottom
surfaces, supports, the printer's own start and end G-code) and the fork's
printer, process and Ink profiles.

The fork's own command line cannot be built without its old interface, so this
driver links the slicing library alone. It is compiled **inside the fork's own
build**, at the commit pinned in [`fork.json`](fork.json), and the fork's files
are not changed.

| File | What it is |
| --- | --- |
| `fork.json` | The fork repository and the exact commit the driver is built against |
| `src/main.cpp` | The driver |
| `inject.cmake` | Passed to the fork's CMake as `CMAKE_PROJECT_BambuStudio_INCLUDE`; it adds the driver once the fork's targets exist |
| `pkg-config-stub.cmd` | Windows only: answers the fork's pkg-config version check when the machine has no real pkg-config; nothing in this build looks a package up with it |
| `driver.cmake` | The `bsg-slicer` target |
| `package.ps1` | Gathers the Windows program, its libraries and the profiles into one folder |
| `fixtures/cube-20mm.stl` | A small model for tests |
| `dev-linux/` | A developer-only stand-in so the fork configures against a Linux system's libgit2 |

## Commands

Every command prints one JSON object on the last line of standard output.
`slice` also reports progress as JSON lines (`{"percent":40,"text":"..."}`) on
standard error.

```
bsg-slicer version
bsg-slicer profiles --resources <dir> [--vendor BBL] [--printer "<printer preset>"]
bsg-slicer slice <model> --out <file.gcode> --resources <dir> --printer "<printer preset>"
                 [--process "<process preset>"] [--filament "<Ink preset>"]...
                 [--set key=value]... [--vendor BBL] [--data-dir <dir>]
bsg-slicer --args-file <file>
```

- `--resources` is the folder that holds `profiles/` (the fork's `resources` folder, or the packaged copy).
- `profiles` without `--printer` lists the printers. With `--printer` it also lists the process and Ink presets that fit that printer, and the defaults.
- `slice` uses the printer's default process and Ink when none are named. `--set` changes one setting on top of the presets, by the slicing library's own setting name, for example `--set layer_height=0.12`.
- A failure prints `{"ok":false,"error":"...","code":"..."}` and exits with a non-zero code.
- `--args-file` reads the whole command from a file: one argument per line in UTF-8, the command first, empty lines skipped. A program that starts the slicer on another machine can keep its own command line to fixed words and put names with spaces or quotes in the file. The file cannot name another arguments file.

A model ending in `.bsgp` is a positioned plate written by the app: every object
already placed in bed coordinates, with its Ink slot. Version 2 (`BSGPLT02`) adds
each object's extra volumes (cut plugs, negative parts, modifiers, support blockers
and enforcers). Version 3 (`BSGPLT03`) adds, after those, the support, seam and
colour painting on the object's first part, one byte per triangle for each painted
kind; `version` and every slice report `plate_paint: 1` when the driver reads it.

Version 4 (`BSGPLT04`) adds, after each object's painting, the settings a Bambu Studio project keeps on that object (`Metadata/model_settings.config`), such as its own infill density, wall loops or layer height: a 32-bit byte count, then that many bytes of JSON text (`0` for none), key to value as text. Only keys of the slicing library's object and region settings are applied; any other key is left out and listed. `version` reports `plate_object_settings: 1`, and each slice reports `object_settings_applied` and `object_settings_skipped`.

The setting names and the command-line words keep the library's own names
(`filament`). The app's interface shows them as Ink.

## How the app uses it

`app/slicer.cjs` looks for the program in `resources/engine/slicer/` beside the
app (or at `BSG_SLICER`, with `BSG_SLICER_RESOURCES` for its resources folder).
When it is there, slicing uses it. When it is not, the app falls back to the
small walls-only `bsg-engine`.

## Build on Windows (the release route)

The workflow [`slicer.yml`](../../.github/workflows/slicer.yml) does this in
GitHub Actions and uploads the packaged folder. By hand, from a Visual Studio
developer prompt, with the fork cloned at the pinned commit to a short path:

```bat
:: 1. the fork's dependencies (long; once)
cmake -S C:\f\deps -B C:\f\deps\build -A x64 -DDESTDIR=C:\d -DCMAKE_BUILD_TYPE=Release -DDEP_DEBUG=OFF -DDEP_BUILD_WXWIDGETS=OFF
cmake --build C:\f\deps\build --config Release --target deps -- /m

:: 2. the fork without its interface, with the driver added
cmake -S C:\f -B C:\b -G Ninja -DCMAKE_BUILD_TYPE=Release -DSLIC3R_GUI=OFF -DSLIC3R_BUILD_TESTS=OFF ^
  -DCMAKE_PREFIX_PATH=C:\d\usr\local ^
  -DCMAKE_PROJECT_BambuStudio_INCLUDE=<this repo>\engine\slicer\inject.cmake
cmake --build C:\b --target bsg-slicer

:: 3. one folder with the program, its libraries and the profiles
powershell -File engine\slicer\package.ps1 -BuildDir C:\b -DepsDir C:\d -ForkDir C:\f -OutDir out\bsg-slicer
```

## Build on Linux (for development only)

The fork's dependency build downloads many source archives. On a workstation
that cannot, the system's own packages work for a developer build (Ubuntu 24.04
names): `libboost-all-dev libtbb-dev libssl-dev libcurl4-openssl-dev
libcereal-dev libnlopt-cxx-dev libopenvdb-dev libnoise-dev libopencv-dev
libocct-*-dev libcgal-dev libgmp-dev libmpfr-dev libglew-dev libglfw3-dev
libpng-dev libexpat1-dev libgit2-dev libeigen3-dev libdbus-1-dev`.

```sh
cmake -S <fork> -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DSLIC3R_GUI=OFF -DSLIC3R_STATIC=OFF -DSLIC3R_PCH=OFF -DSLIC3R_ALLOW_MCUT_BOOLEAN=ON -DFLATPAK=ON \
  -DLIBNOISE_INCLUDE_DIR=/usr/include/libnoise -DLIBNOISE_LIBRARY=/usr/lib/libnoise.so \
  -DCMAKE_PREFIX_PATH=<this repo>/engine/slicer/dev-linux \
  -DBSG_SLICER_OPENCV_MODULES=ON \
  -DCMAKE_PROJECT_BambuStudio_INCLUDE=<this repo>/engine/slicer/inject.cmake
cmake --build build --target bsg-slicer

BSG_SLICER=build/bsg-slicer/bsg-slicer BSG_SLICER_RESOURCES=<fork>/resources \
  node --test app/tests/slicer.test.cjs
```

`-DFLATPAK=ON` only skips a copy step for video libraries the driver does not
use. `-DSLIC3R_ALLOW_MCUT_BOOLEAN=ON` is needed because the system has no
OpenMeshCraft. `BSG_SLICER_OPENCV_MODULES=ON` stands in for the single OpenCV
library the fork's own dependency build makes.

## License

The driver links `libslic3r`, which is AGPL-3.0. This repository is
AGPL-3.0-only, and the packaged folder carries the fork's license text.
