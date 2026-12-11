# Bambu Studio Glass Desktop

A port of Bambu Studio to a desktop app with an HTML interface and a C++ engine.

- **Interface (`app/`):** HTML and CSS in a desktop window, styled with the Bambu Studio Glass design kit (Material Design 3 with glass surfaces). It has a Prepare workspace with a 3D plate view and a Preview workspace that shows the sliced G-code layer by layer.
- **Engine (`engine/`):** a C++17 program with no outside dependencies. It reads STL and OBJ models, slices them into layers, writes G-code (walls only for now) and reads G-code back for the preview. The interface runs it as a separate process and reads one JSON answer per command.
- **Builds:** GitHub Actions builds and tests the engine on Windows and Linux on every push, and packages the Windows app as one portable `.exe`.

## Build it yourself

You need CMake 3.16+, a C++17 compiler and Node.js 22.

```sh
cmake -S engine -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
ctest --test-dir build -C Release

cd app
npm ci
npm test
npm start
```

`npm start` finds the engine in `build/`. To package the Windows app, copy `bsg-engine.exe` into `app/resources/engine/` and run `npm run dist:win`.

## Engine commands

```sh
bsg-engine version
bsg-engine info model.stl [--mesh] [--bed 256]
bsg-engine slice model.stl --out model.gcode [--layer-height 0.2] [--first-layer 0.2]
bsg-engine gcode model.gcode [--no-travel]
```

## Status

Work in progress. Slicing makes walls only: infill, top and bottom surfaces, supports and printer connections are not done yet.

## License

GNU Affero General Public License, version 3. See `LICENSE` and `NOTICE.md`.
