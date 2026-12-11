# Bambu Studio Glass Desktop

A port of Bambu Studio to a Windows desktop app with a glass HTML interface and a C++ engine.

![Prepare, with a model on the plate](docs/screenshots/prepare.png)

| Home | Preview | Device | Preferences |
| --- | --- | --- | --- |
| ![Home](docs/screenshots/home.png) | ![Preview](docs/screenshots/preview.png) | ![Device](docs/screenshots/device.png) | ![Preferences](docs/screenshots/preferences.png) |

More pictures, all taken from the running app by `npm run shots`, are in [docs/screenshots](docs/screenshots).

- **Interface (`app/`):** HTML and CSS in an Electron window, styled with the Bambu Studio Glass design kit (Material Design 3 with glass surfaces). Home lists recent files and printers, Prepare shows the model on the plate, Preview shows the sliced G-code layer by layer, Device talks to your printers, and Preferences holds every setting with a search. [More](docs/interface/README.md)
- **Engine (`engine/`):** a C++17 program with no outside dependencies. It reads STL and OBJ, slices into layers, writes G-code (walls only for now) and reads G-code back for the preview.
- **Printers on your network:** live status, pause, resume, stop, light, and sending a file to print, over the printer's own LAN protocol. [More](docs/printers/README.md)
- **Bambu account:** sign-in and cloud features through Bambu Lab's official network plugin, which the app downloads from Bambu Lab after you agree to the terms on first start. The app sends no usage statistics. [More](docs/bambu-account/README.md)
- **Build assistant (`tools/build-assistant/`):** a small app with Build, Build and run, and Build installer buttons. [More](tools/build-assistant/README.md)

## Build it

On Windows, from a fresh machine:

```
.\build.bat --run
```

That installs what is missing (pinned versions, checked by SHA-256), builds the engine and the app, and starts it. `.\build-installer.bat` makes the Squirrel.Windows installer and publishes a GitHub release. See [Building](docs/building/README.md) for every flag.

By hand, with CMake 3.16+, a C++17 compiler and Node.js 22:

```
cmake -S engine -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
ctest --test-dir build -C Release

cd app
npm ci
npm test
npm start
```

`npm ci` also downloads the desktop runtime binary, and `npm start` and every `npm run dist:*` first check that every package is fully installed and install whatever is missing (`scripts/ensure-deps.cjs`).

## Releases

Every push builds on GitHub Actions and publishes a normal release with the installer (`Setup.exe`, `RELEASES`, `.nupkg`), the portable app, the build assistant and `SHA256SUMS.txt`. Nothing is signed, so Windows may warn about an unknown publisher. Actions runs no tests; they are run locally before each push.

## Status

Work in progress. See [ROADMAP.md](ROADMAP.md) for what is done and what is not, and [docs/](docs/README.md) for each feature. LAN mode has been tested against a simulated printer, not a real one yet.

## License

GNU Affero General Public License, version 3. See `LICENSE` and `NOTICE.md`. Bambu Lab's network plugin is Bambu Lab's own closed software under Bambu Lab's terms; it is downloaded from Bambu Lab, never included here.
