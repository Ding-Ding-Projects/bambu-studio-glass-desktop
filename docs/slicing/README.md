# Slicing engine

`engine/` is a C++17 program with no outside dependencies. The app runs it as a separate process and reads one JSON answer per command.

```
bsg-engine version
bsg-engine info model.stl [--mesh] [--bed 256]
bsg-engine slice model.stl --out model.gcode [--layer-height 0.2] [--first-layer 0.2]
bsg-engine gcode model.gcode [--no-travel]
```

It reads STL (binary and ASCII) and OBJ, slices into layers and writes G-code with walls only. Infill, top and bottom surfaces and supports are not done yet (see `ROADMAP.md`). It is not Bambu Studio's own slicing engine.
