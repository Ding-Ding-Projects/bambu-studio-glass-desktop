<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Slicing

The app has two engines. Both are separate programs that the app starts and reads one JSON answer from.

| Engine | Folder | What it does | When the app uses it |
| --- | --- | --- | --- |
| Full engine, `bsg-slicer` | `engine/slicer/` | The source fork's own slicing library: walls, infill, top and bottom surfaces, bridges, supports, the printer's own start and end G-code, and the fork's printer, process and Ink profiles | Whenever it is present beside the app |
| Small engine, `bsg-engine` | `engine/` | Reads STL and OBJ, slices walls only, reads G-code back for Preview | For reading models and G-code always; for slicing only when the full engine is missing |

The answer to a slice says which one ran: `mode` is `full` or `walls-only`.

A slice can also be sent to another place (a slice service, a Docker host or Windows machine over SSH, a Windows server on AWS, or GitHub Actions), sliced there and fetched back. See [Slicing somewhere else](Slicing-elsewhere).

See [Plate settings and startup modes](Plate-settings) for positioned objects, build plate settings, Ink order, and quick startup compatibility.

## Full engine

`bsg-slicer` is a small driver over the slicing library of [Ding-Ding-Projects/BambuStudio](https://github.com/Ding-Ding-Projects/BambuStudio), built at the commit pinned in `engine/slicer/fork.json`. The fork's own command-line program cannot be built without the fork's old interface, so the driver links the slicing library alone. Its commands, its build and its license are in [`engine/slicer/README.md`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/engine/slicer/README.md).

```
bsg-slicer version
bsg-slicer profiles --resources <dir> [--printer "<printer preset>"]
bsg-slicer slice <model> --out <file.gcode> --resources <dir> --printer "<printer preset>"
                 [--process "<process preset>"] [--filament "<Ink preset>"]... [--set key=value]...
```

The app side is `app/slicer.cjs`. The window reaches it through `window.bsg.slicer`:

| Call | Answer |
| --- | --- |
| `state()` | Whether the full engine is present, its version, the fork commit, the plate protocol version, and the presets chosen so far |
| `profiles({ printer })` | The printers; with a printer named, also the process and Ink presets that fit it, plus supported build plates, tool count and startup modes |
| `select({ printer, process, inks })` | Remembers the choice in the user's settings folder. A new printer clears the process and the Inks, because they belong to the old one |
| `onProgress(fn)` | Progress while slicing, as `{ percent, text }` |

Slicing itself is the same call as before, `window.bsg.slice(path, opts)`. With the full engine, `opts.presets` picks presets for one slice and `opts.overrides` changes single settings by the library's own names, for example `{ layer_height: 0.12 }`. With nothing chosen, the printer is the Bambu Lab A1 with a 0.4 nozzle and its default process and Ink.

A 20 mm cube sliced by the full engine through the window's own Slice button, shown in Preview half way up and at the top layer:

![Preview of a cube sliced by the full engine, layer 50, with infill inside the walls](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/full-engine-preview-infill.png)

![Preview of the same cube at the top layer](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/full-engine-preview-top.png)

Both pictures were taken on Linux under a virtual display with software drawing.

### What is checked and what is not

Checked on Linux, with a developer build of the fork's library:

- 64 Bambu Lab printers listed, with their process and Ink presets.
- The cube sliced for 11 printer presets (A1 0.4 and 0.8 nozzle, A1 mini, P1S, X1 Carbon, X1E, P2S, H2S, H2D, H2C, A2L). For the A1: 100 layers, about 20 minutes, with outer and inner walls, sparse and solid infill, top and bottom surfaces and a bridge.
- Chosen process and Ink presets, two and three Inks, and single settings changed on top.
- Clear errors for an unknown printer, a process that does not fit the printer, an unknown setting, a bad value and a missing model.
- The app's own tests with the real program (`BSG_SLICER` set), and one run of the real window.

Not checked: the Windows build and the packaged Windows program, any print on a real printer, printers with two nozzles beyond a successful slice, other vendors' profiles. Not built: `.gcode.3mf` output, thumbnails, multi-plate projects, and the preset pickers in the window.

### In releases

The Windows program is built by `.github/workflows/slicer.yml`, which packages it with its libraries and profiles into one zip and publishes that zip as a prerelease named `bsg-slicer-<fork commit>-r<run>`. It is a build input, not the app; the app's own releases have tags that start with `v`.

`build.manifest.json` can pin one such zip under `slicer` (address and SHA-256). When it does, `download-dependencies.bat` fetches and verifies it like any other tool, `build.bat` and `build-installer.bat` copy it to `app\resources\engine\slicer`, the packaging puts it beside the app, and `build.bat` starts it from inside the packaged app and slices the test cube before it calls the build good. With no `slicer` entry the scripts skip all of that and the app ships with the small engine only. The pinned package is `bsg-slicer-c97a7f6e-r18`, built by the Slicer workflow from the driver at commit 93b5978, which adds parts, modifiers, cut connectors and extra volumes. The GitHub Actions place (see [Slicing somewhere else](Slicing-elsewhere)) slices with the same package, named in `app/destinations/engine-release.json`.

## Small engine

`engine/` is a C++17 program with no outside dependencies.

```
bsg-engine version
bsg-engine info model.stl [--mesh] [--bed 256]
bsg-engine slice model.stl --out model.gcode [--layer-height 0.2] [--first-layer 0.2]
bsg-engine gcode model.gcode [--no-travel]
```

It reads STL (binary and ASCII) and OBJ, slices into layers and writes G-code with walls only. It also reads G-code back for Preview, including the G-code the full engine writes.
