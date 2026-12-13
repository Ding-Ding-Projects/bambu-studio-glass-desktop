<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Plate settings and startup modes

Choose a plate in Prepare before slicing. The full slicing engine receives its object layout, process settings and material choices. A positioned slice keeps the objects separate, preserving their names, selected Ink slots and coordinates on the selected build plate.

## Choose settings for one plate

| Setting | Effect on the slice |
| --- | --- |
| Name | Labels this slice and supplies the suggested export filename. |
| Lock | Prevents editing in Prepare. A locked plate can still be sliced. |
| Build plate | Uses the selected printer's temperature settings for that surface. Leave it inherited to use the current process and printer defaults. |
| Print sequence | Slices the selected plate by layer or by object. The full engine checks the latter against the printer's clearance requirements. |
| Spiral mode | Overrides the process setting for this plate. The full engine applies its vase geometry and material checks. |
| First-layer Ink order | Supplies a permutation of the configured Ink slots. |
| Other-layer Ink order | Supplies a permutation per inclusive layer range. Ranges start at layer 2, may have gaps and cannot overlap. Use By layer printing for custom ranges. |
| Ink grouping | Maps each configured Ink slot to a physical tool position on the selected printer. Several Ink slots may share a tool. The result still requires the correct physical material mapping when sending. |

An empty Ink order or grouping uses the slicing engine's automatic behavior. A printer may refuse a material, bed or object placement. Fix the named setting or choose a compatible preset before slicing again.

## Choose startup preparation

Normal is the default. It uses the printer's regular preparation. The two faster modes are available only when the full slicing engine recognizes the exact, reviewed stock startup template. They are meant for a calibrated machine and a repeat print with the same build plate.

| Mode | Preparation |
| --- | --- |
| Express | Uses the stock Express preparation and keeps the separate purge line. Available for the reviewed 0.4 mm A1, A1 mini, P1S, X1 Carbon and H2C presets. |
| Super Express | Also skips the separate purge line and startup sounds. Required heating and waits, homing, Ink load and flush, and protective checks remain. Available for the reviewed A1 0.4 mm preset. |

H2C Express keeps the Vortek and waste-bin anti-collision checks, build-plate and foreign-object detection, hotend identification and the conditional under-bed obstacle check. H2C's separate load line is combined with nozzle initialization, position compensation and machine-state recording. Super Express for H2C remains unavailable until that sequence can be separated with verification.

Custom start G-code and Lubricate mode require Normal. The startup choice belongs to the slice. Changing the mode after slicing requires a new export before sending. For an Express export used outside the app, the printer's optional calibration choices may still add preparation.

## Verify a slice and its destination

Modern positioned plates and startup modes require a slicing engine that reports plate protocol 1. When a destination has an older engine, update it or choose a current destination. The app confirms the destination applied the requested mode, plate name and positioned geometry before accepting its output. Older STL and OBJ jobs still use their existing protocol when no new settings are supplied.

The command-line entry points are `bsg-slicer version`, `profiles` and `slice`. A printer-specific profile query lists `bed_types`, `tool_count` and `startup_modes`. The slice accepts `--plate-name`, `--plate-settings` and `--startup-mode`. The desktop writer sends a versioned `.bsgp` container with one indexed mesh per positioned object. The geometry file is temporary and the printable export is G-code.

The r8 Windows engine and the Linux container both passed the 16 slicer checks, including two separate H2C tools, invalid right-tool X and left-tool height, profile mismatch and A1 preparation. A manual assignment of 1 and 2 produced distinct tool paths. Validation stopped out-of-range output before export. A 20 mm A1 cube test estimated 20 min 30 s in Normal, 15 min 40 s in Express and 14 min 11 s in Super Express. Those values describe that file and profile only. No physical print was run.
