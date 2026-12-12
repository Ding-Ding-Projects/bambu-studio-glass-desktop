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

## Verification

Run `node --test hosted/tests/hosted.test.cjs` for loopback authentication, authorization
and file library checks. Set `BSG_HOST_TEST_MESH_ENGINE` to a built mesh engine to run the
model fixture through upload, preview and slicing. Set `BSG_ENGINE` and `BSG_RESOURCES`
alongside it to exercise the full engine. The tests use temporary instance data and
do not contact any printers or account providers.
