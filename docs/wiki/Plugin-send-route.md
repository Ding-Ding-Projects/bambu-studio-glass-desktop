<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Starting a print through Bambu's network plugin

Bambu Studio does not write the printer's start command itself. When you press Send in
Bambu Studio, its print job (`src/slic3r/GUI/Jobs/PrintJob.cpp` in the source fork) fills a
`PrintParams` structure and hands it to Bambu Lab's closed network plugin, which uploads the
file and sends the start command. Glass now does the same, so the printer receives what
Bambu Studio would send.

## The plugin route

Glass already loads the plugin in its C++ host, `bsg-cloud`, for signing in. The host now also
takes three printing commands (see the comment at the top of `engine/cloud/cloud_host.cpp`):

| Host command | Plugin call | When Bambu Studio makes it |
| --- | --- | --- |
| `connect_printer` | `bambu_network_connect_printer`, answered through `bambu_network_set_on_local_connect_fn` | When a printer on the local network is selected (`MachineObject::connect`) |
| `print` with route `verify` | `bambu_network_start_send_gcode_to_sdcard` with project name `verify_job` | The access check before a local print |
| `print` with route `local` | `bambu_network_start_local_print` | Printing to a printer on the local network |
| `print` with route `record` | `bambu_network_start_local_print_with_record` | Exported, not used by Glass yet |
| `print` with route `cloud` | `bambu_network_start_print` | Printing to a printer bound to the signed-in account |
| `disconnect_printer` | `bambu_network_disconnect_printer` | After the job, so the plugin does not keep a second connection |

What Send print does, in order:

1. Glass checks the saved printer and its verified connection, as before.
2. The file is prepared as a project: a G-code file becomes the engine's `.gcode.3mf` for that
   exact G-code, or a temporary wrapper, because the plugin only ever sends a project file.
3. The host connects the plugin to the printer with user `bblp` and the saved access code, and
   waits for the plugin's connection report.
4. The plugin uploads a small check file (`verify_job`), as Bambu Studio does before a local print.
5. Glass runs its own checks (the print mode check and the checks before upload and before print).
6. The host calls `start_local_print` with the full `PrintParams`. Upload progress comes back as
   `print_progress` lines and drives the existing progress bar.
7. The host disconnects the plugin from the printer.

`PrintParams` is copied field for field from the source fork into
`engine/cloud/print_params.hpp`. The plugin receives it by value across the library boundary, so
its layout must match exactly. Glass fills it in `app/cloud/plugin-print.cjs`
(`buildPrintParams`) the way `PrintJob::process` and `SelectMachineDialog` fill it:

| Field | Value |
| --- | --- |
| `dev_id`, `dev_ip`, `username`, `password` | Serial, address, `bblp`, the saved access code |
| `task_name`, `project_name` | The job name without its extension |
| `preset_name` | `<job>_plate_<n>` |
| `filename`, `config_filename` | The project file (in the Windows ANSI code page, as Bambu Studio passes it) |
| `plate_index` | The plate number |
| `ftp_folder` | `sdcard/` for P1P, P1S, A1 and A1 mini, empty for other models, from Bambu Studio's printer files |
| `ams_mapping`, `ams_mapping2`, `ams_mapping_info` | The Ink Dispenser mapping in Bambu Studio's three forms; empty when the Ink Dispenser is off |
| `nozzle_mapping` | The nozzle mapping when one is given (printers with a hotend rack) |
| `nozzles_info` | `[]` |
| `connection_type`, `print_type` | `lan`, `from_normal` |
| `task_bed_leveling`, `auto_bed_leveling` | Bed levelling on or off (1 or 0) |
| `task_flow_cali`, `auto_flow_cali` | Flow calibration on or off (1 or 0) |
| `task_record_timelapse` | Timelapse |
| `task_use_ams` | Ink Dispenser on or off |
| `task_layer_inspect`, `task_vibration_cali`, `task_bed_type` | `true`, `false`, `auto`, as Bambu Studio sends |
| `auto_offset_cali`, `extruder_cali_manual_mode` | 2 (auto) and 0, Bambu Studio's defaults |
| `use_ssl_for_ftp`, `use_ssl_for_mqtt` | `true` |

The access code goes to the host over its standard input only. It is never logged or written
to a file, and the stand-in plugin used in tests records only whether one was given.

## The fallback

The direct route (Glass's own FTPS upload and `project_file` command in
`app/printer/bambu-lan.cjs`) is still there. Send print uses it when nothing has been sent
through the plugin:

- the plugin is not installed, not downloaded yet, or its host is not running;
- the installed plugin version does not export the calls above;
- the plugin cannot connect to the printer, or the access check fails;
- Upload only (start after upload is off), because the plugin always starts what it sends.

When the plugin may already have uploaded or started something (it stopped answering, or it
reported that the start command could not be sent), Glass reports the failure and does not try
again by the direct route, so a print can never be started twice.

The result of a send says which route ran: `route` is `plugin-lan` or `direct`, and a direct
send after a failed plugin attempt carries the reason in `fallback`. The Send print window is
unchanged. To force the direct route for troubleshooting, start the app with the environment
variable `BSG_PRINT_ROUTE=direct`.

## What is proven and what is not

- Tested with the stand-in plugin (`engine/cloud/fake_plugin.cpp`) loaded by the real
  `bsg-cloud.exe`: the plugin receives exactly the `PrintParams` Glass builds, the calls come in
  Bambu Studio's order, and a refused access code falls back without sending anything
  (`app/tests/plugin-print.test.cjs`; set `BSG_CLOUD` and `BSG_FAKE_PLUGIN_DIR` to run it).
- Not yet tried with Bambu Lab's real plugin or a real printer.
- The cloud route (`start_print`) is in the host but Glass never chooses it: Glass only knows
  printers added with an address and access code, and has no list of printers bound to the
  account yet. Bambu Studio's cloud-to-local fallback is not built for the same reason.
- Cancel during a plugin send is not available: the host answers one command at a time.
