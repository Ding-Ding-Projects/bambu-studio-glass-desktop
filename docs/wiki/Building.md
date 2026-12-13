<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Building

To host the shared workspace, start with [Glass on your network](Hosted-Glass), [the deployment assistant](Deploy-Glass) or [bootable appliance media](Appliance). Each guide separates the build from the checks for an actual running instance.

## One command

```
.\build.bat
.\build.bat --run
.\build-installer.bat
```

`build.bat` works on a fresh Windows machine. It downloads Node.js, CMake and the GitHub CLI at the versions pinned in `build.manifest.json`, checks each against its SHA-256 and installs them under `%LOCALAPPDATA%\BambuStudioGlass\toolchain`. When the C++ compiler is missing it installs Visual Studio Build Tools through winget (Chocolatey as fallback); Windows asks for permission for that one step. Every tool is fetched on every run, so nothing is left for a later step. After `npm ci` the build checks with `scripts/ensure-deps.cjs` that every package in the lock file is installed and that the desktop runtime binary is downloaded, and stops if anything is missing. Then it builds the engine, packages the app into `app\dist\win-unpacked`, checks the result and writes `app\dist\build-receipt.json`.

The full slicing engine is not compiled by `build.bat`: it is the source fork's library, and its build takes far longer than the rest. `.github/workflows/slicer.yml` builds it and publishes it as one zip. When `build.manifest.json` pins such a zip under `slicer`, the scripts fetch it, verify its SHA-256, put it into the app, and `build.bat` slices a test cube with it from inside the packaged app. With no `slicer` entry the app is built with the small engine only. See [Slicing](Slicing).

| Flag | Effect |
| --- | --- |
| `/s`, `--silent`, `SILENT=1` | No prompts |
| `/run`, `--run`, `RUN_AFTER_BUILD=1` | Start the app after a good build |
| `--allow-dirty` | Build with uncommitted changes |
| `--no-publish` (installer only) | Build the installer but do not publish a release |

`build-installer.bat` builds the Squirrel.Windows installer (`Setup.exe`, `RELEASES`, `.nupkg`), writes `SHA256SUMS.txt`, and publishes a normal GitHub release with `gh`. Before building it refuses when `gh` is not signed in, the checkout has changes, `HEAD` is not the default branch, or the tag already exists. After publishing it reads the release back.

The installer adds a `bambu-studio-glass` command to your PATH (user PATH only, kept in its original form) and removes exactly that entry when uninstalled.

Everything is unsigned. Windows SmartScreen may warn about an unknown publisher.

## Build assistant

`tools/build-assistant` is a window over the same scripts, on the same glass interface kit as the desktop app. It shows the steps of the build as the scripts print them, with the time each one took. See its [README](Build-assistant).

![Build assistant](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/build-assistant-light.png)

## GitHub Actions

Every push runs `.github/workflows/release.yml` on Windows: it calls `build.bat /s` and `build-installer.bat /s --no-publish`, packages the portable app and the build assistant, and publishes one normal release with the installer set, both portable exes and `SHA256SUMS.txt`. Release notes carry the code name, the workflow timing and the hashes. No tests or lint run in Actions; run them locally:

```
cmake -S engine -B build && cmake --build build && ctest --test-dir build
cd app && npm ci && npm test
cd tools/build-assistant && npm ci && npm test
```
