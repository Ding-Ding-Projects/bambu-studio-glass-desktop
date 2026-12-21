# Printers on your network (LAN mode)

[Set up H2C and add a printer without leaving Send print](h2c-and-quick-add.md)

[How prints start through Bambu's network plugin, as in Bambu Studio](plugin-send-route.md)

![Device tab](../screenshots/device.png)

Add a printer with its IP address, serial number and access code (on the printer: Settings, Network). Newer Bambu Lab firmware only lets other apps connect with **LAN Only Mode** and **Developer Mode** both turned on.

What works: live status (state, job, progress, layer, time left, nozzle and bed temperature), pause, resume, stop (with a confirmation), chamber light, and sending a `.gcode` or `.3mf` file and starting it.

How it connects:

- MQTT over TLS on port 8883, user `bblp`, the access code as password. Status comes from `device/<serial>/report` and is merged, because printers send partial updates.
- When Bambu's network plugin is running, a print starts through it with the same calls as Bambu Studio; see [the plugin route](plugin-send-route.md). Otherwise:
- Files go over FTPS (implicit TLS, port 990) to the SD card, then a `gcode_file` or `project_file` command starts the print.
- Printers use self-signed certificates. The app checks that the certificate names the printer's serial, and remembers its fingerprint the first time. A changed certificate is refused.
- The access code is stored encrypted with the operating system's key store.

Tested against a fake printer in `app/tests/fake-printer.cjs`, not yet against a real printer. Sending a plate sliced by this app's engine is experimental.
