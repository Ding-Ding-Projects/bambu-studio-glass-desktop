<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Hosted workspace service

The hosted service serves the shared Glass browser workspace. The public entry is
the sign-in and first-owner setup UI. The workspace, uploads, downloads, preferences,
and event stream require an authenticated session. A fresh instance atomically accepts
one owner. After setup, use that account to sign in.

## Runtime

Run the packaged service with its deployment command. For loopback development, use
`node hosted/server.cjs` after building the engines and including the sign-in UI
under `hosted/ui/`. The service defaults to `127.0.0.1:8080`. Its health endpoint
is `/healthz` and returns an independent service response without user data.

| Variable | Use |
| --- | --- |
| `BSG_HOST`, `BSG_PORT` | Listening address and port. |
| `BSG_DATA_DIR` | Dedicated persistent directory for this instance. |
| `BSG_MESH_ENGINE` | Mesh engine executable for model previews and compatible walls-only slicing. |
| `BSG_ENGINE`, `BSG_RESOURCES` | Full slicing executable and directory containing its bundled profiles. |
| `BSG_TLS_CERT`, `BSG_TLS_KEY` | Certificate and key files for a native HTTPS listener. |
| `BSG_PUBLIC_ORIGIN` | Exact external origin, without a trailing slash, for a trusted TLS proxy. |
| `BSG_INTERNAL_PROXY`, `BSG_SECURE_COOKIE` | Both set to `1` for a protected HTTP listener behind that HTTPS proxy. |
| `BSG_PRINTER_HOSTS` | Comma-separated allowed IPv4 printer addresses. Defaults to none. |
| `BSG_MONITOR_URLS` | Comma-separated allowed door monitor origins. Defaults to none. |

Restrict access to the intended owner during first setup. When using a trusted TLS
proxy, restrict the HTTP listener to that proxy. Native HTTPS is required for other
non-loopback bindings. Serve through a certificate trusted by the browser to preserve
the normal security and accessibility of browser features.

Use a separate writable data volume for each instance. Keep the volume and its backups
owner-only. It holds the password digest and salt, encrypted printer and monitor settings,
the local encryption key used for those settings, workspace preferences and uploaded
files. Sessions are stored in the process and expire after twelve hours or at restart.
Session cookies are HTTP-only, strict SameSite and marked Secure on HTTPS. Same-origin
and CSRF checks apply to state changes. The printer and monitor allowlists constrain only
this service. Network configuration must still restrict access to the intended devices.
Uploaded files use scoped references and are attached when downloaded; they are never
served as executable workspace content.

The hosted service supports local and full slicing, Prepare and Preview, 3MF reading
and export, user presets, calibration, notes, Base64, supported headless file conversions,
print history, allowlisted LAN printer operations and configured door monitor operations.
The file library limits each item to 64 MiB, with an aggregate item cap of 256 per volume.
File conversions limit input to 12 MiB. Native folder selection, desktop update installation,
native print-to-PDF, native raster conversions and device sign-in plug-ins require the
desktop edition. An action that cannot run in the hosted edition returns a reason.

## Continue on a Windows computer

Open **Device → More → Bambu account → Continue on desktop**. You can also search for
**Continue on desktop** in the command palette. Check the active project name before
downloading a copy.

- For an editable layout, use **Download 3MF layout**. Open the downloaded project in
  desktop Glass and choose **Open in Prepare**. Review the printer, Ink and plate
  settings against the available local profiles. The undo history stays in the browser.
- For the finished toolpaths, use **Download G-code**. Open that file in Preview.
  It cannot restore editable geometry. Changing preparation requires a new slice.
- If the selected project is slicing, **Queue G-code download** adds the download
  behind that exact slice. The control shows its position and lets you cancel the
  download while the slice continues. A failed slice can be retried. Editing the
  project, switching tabs or skipping that slice cancels the pending download.

Preview and Continue on desktop share one job queue. A second request for the
same project, plate and revision opens the queue so you can manage the existing
download. A browser download request does not confirm that a file reached disk.
Check the browser's downloads before opening the copy.

For an authenticated client, read the preview through `gcode:read`. Keep the
returned `exportId` with that exact file reference. Submit the same reference
and identifier through `gcode:export` and use the returned download ticket only
while the same preview is selected. If it expires or the file changes, read
and inspect the preview again. Never put a ticket in a shared link or log.

These actions use the signed-in workspace. **Get Glass for Windows** opens the
official releases page separately. The download does not transfer a login, printer
access code or Bambu account. Review any service terms on the desktop computer.
No file is sent to a printer by opening or exporting it.

## Verification

Run `node --test hosted/tests/hosted.test.cjs` for loopback authentication, authorization
and file library checks. Set `BSG_HOST_TEST_MESH_ENGINE` to a built mesh engine to run the
model fixture through upload, preview and slicing. Set `BSG_ENGINE` and `BSG_RESOURCES`
alongside it to exercise the full engine. The tests use temporary instance data and
do not contact any printers or account providers.

## Container deployment

The published image reference is
`ghcr.io/ding-ding-projects/bambu-studio-glass-desktop:sha-<40-character-source-commit>`.
Use the full revision tag or the registry digest from the corresponding release.
The image contains both native engines, the full engine profiles, the browser
workspace and the licenses. It listens on container port 8080 as UID/GID 10001.
Each Compose project owns its own `glass_data` volume and can use its own
published port. The service binds to the one private IPv4 address you select.

From the repository on Windows, double-click `host.bat` to select a mode or
run one of these commands:

```bat
host.bat --detached --bind 192.168.42.7 --port 8080
host.bat --logs --bind 192.168.42.7 --port 8080
host.bat --check --bind 192.168.42.7 --port 8080
host.bat --stop --bind 192.168.42.7 --port 8080
```

The same commands can target a trusted Linux host on the LAN. Use a previously
verified SSH host and an account with permission to use its container engine.
For example, to host on one computer and register from another, run

```bat
host.bat --detached --ssh operator@192.168.42.7 --port 8080 --setup-from 192.168.42.10
```

The SSH option selects a per-command Docker endpoint without changing your
default context. The host key must already be trusted. Use the same SSH target
and project name to check, update or stop it. The optional `--setup-from`
address limits **first registration only** to the specified computer. Leave
it out on a network where all clients can be trusted to register first.
Sign-in works normally from other clients after registration. Direct Compose
users can set `GLASS_SETUP_CLIENT`. Glass verifies the direct peer and ignores
forwarded client headers. Do not use this option behind a proxy or on a network
that hides every client behind the same address. On such a network, restrict
initial reachability at the network boundary until the owner has registered.

Use an IPv4 address assigned to the host. Omitting the address selects it
automatically when one private address is available. The interactive mode lets you
choose when more than one exists. `--project NAME` selects a separate instance.
Use the same name, address and port to check or stop that instance. The detached
mode returns after verifying HTTPS and the certificate fingerprint against the
running container. The log viewer shows live status, supports follow or pause,
refresh and scrollback size, and leaves the service active on exit. The stop mode
retains the data volume. `--plan` renders the effective Compose configuration
without pulling or starting anything. Set `GLASS_IMAGE` or use `--image` to pin
a particular release. Otherwise the launcher uses the current source commit if
running from the repository. PowerShell 7 is preferred when installed.

On startup Glass preserves an operator-supplied certificate and key if configured.
With no operator certificate, it makes a separate self-signed certificate for
the instance under `/data/tls`. The generated certificate covers the selected
host address and lasts one year. Use a certificate trusted by connecting clients
for routine browser use. Keep private keys in the volume or a protected read-only
mount. The launcher prints the live certificate fingerprint, which you may
compare with the certificate shown by your browser before establishing trust.
The launcher and container health check pin the certificate without changing
the host’s browser or trust settings. Open the verified address from the client
network and finish first-owner setup before granting that network access widely.

Release builders use the reviewed source tree as the context, pass the full
`VCS_REF` and release `VERSION`, and publish the multi-architecture image with
its exact source tag. For example, run the command below from an isolated checkout
of the intended commit. The `BUILD_JOBS` argument defaults to two per architecture.

```text
docker buildx build --platform linux/amd64,linux/arm64 -f hosted/Dockerfile --build-arg VCS_REF=<full-sha> --build-arg VERSION=<version> -t ghcr.io/ding-ding-projects/bambu-studio-glass-desktop:sha-<full-sha> --push .
```

An operator can preconfigure printer IPv4 addresses through `BSG_PRINTER_HOSTS`
and monitor origins through `BSG_MONITOR_URLS`. Hosted monitor origins must
use HTTPS with a certificate the service trusts for the exact address. Use a
trusted certificate or give Node the operator’s approved CA certificate. Monitor
requests never follow redirects and a failed TLS connection leaves the monitor
unlinked. Raw HTTP remains a desktop-only route.

Deployments that explicitly set `BSG_ALLOW_OWNER_TARGETS=1` let the signed-in owner
approve individual devices from **Approved devices** on Device. Confirm the exact
private IPv4 address and, for a monitor, the HTTPS port. Approval saves only that
address, does not test the network, and does not provide access credentials.
Connect to the device separately with its real credentials. Operator entries are
read-only. Disconnect an active printer or forget the linked monitor before
withdrawing address approval. Printer codes and monitor passwords continue to
use the instance’s encrypted device settings.

Hosted print upload requires an explicit choice between upload only and start.
It checks the trusted printer’s recent idle state and verifies the print file
before transferring it. A 3MF needs an actual sliced plate selection. Automatic
start requires identifiable printer-model metadata. Known model and nozzle
mismatches stop the send, and the printer is checked again immediately before
starting after upload. G-code runs with its saved preparation sequence. To
change a startup mode, slice again. The monitor queue accepts a verified print
file only when it names the model of the printer reported by the linked monitor.

On one hostname, separate instances use different session cookie names derived
from a randomly created identity in each persistent data directory. Keep each
instance in its own volume. Browsers send same-host cookies across ports, so
services sharing the hostname still belong to the same trust boundary. The
appliance owner check forwards the complete Cookie header to Glass, which
matches only its own cookie name. Legacy session cookie names cannot authorize
requests, and existing account credentials still work after signing in again.
