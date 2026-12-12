# Slice service

A small web service that slices models with the fork's full slicing engine
(`bsg-slicer`, see [`engine/slicer`](../slicer/README.md)). It is one of the
places the desktop app can send a slice to, and it has a web page of its own
for slicing from any browser.

- **From the desktop app:** pick the slice service as the slicing destination.
  The app sends the model, waits while it slices, downloads the sliced file,
  checks its SHA-256 checksum and removes the job from the service. It shows
  the same progress and result as slicing on the computer.
- **From a browser:** open the service's address. Drop `.stl` or `.obj` files
  on the page (or press **Choose files**), pick the printer, process and Ink,
  and each sliced file appears in the **Sliced files** list, ready to download.
  The list has a search bar with a regex builder.

## Run it

With Docker, from the repository root:

```sh
docker build -f engine/slice-service/Dockerfile -t bsg-slice-service .
docker run -d --name bsg-slice-service -p 8791:8791 -v bsg-slices:/data bsg-slice-service
docker exec bsg-slice-service cat /data/access-key
```

Without Docker, with an engine already built:

```sh
BSG_SLICER=/path/to/bsg-slicer BSG_SLICER_RESOURCES=/path/to/resources \
BSG_SERVICE_DATA=/var/lib/bsg-slices node engine/slice-service/server.cjs
```

## The access key

Everything except `GET /v1/health` needs the access key. The service makes one
on first start and keeps it in `<data folder>/access-key` (readable by its own
user only); it is never written to the log. Set `BSG_SERVICE_KEY` to choose it
yourself. The page asks for the key once per browser tab; the desktop app keeps
it with the destination's settings.

Put the service behind HTTPS (a reverse proxy) when it is reached over a
network you do not trust: the key and the models travel in the clear on plain
HTTP.

## Settings

| Variable | Default | What it sets |
| --- | --- | --- |
| `BSG_SLICER` | `bsg-slicer` | The slicing engine program |
| `BSG_SLICER_RESOURCES` | (required) | The folder that holds `profiles/` |
| `BSG_SERVICE_DATA` | `./slice-service-data` | Jobs, models, sliced files and the key |
| `BSG_SERVICE_PORT` | `8791` | Port |
| `BSG_SERVICE_HOST` | `0.0.0.0` | Address to listen on |
| `BSG_SERVICE_KEY` | made on first start | The access key |
| `BSG_SERVICE_PARALLEL` | `2` | Slices that run at the same time |
| `BSG_SERVICE_KEEP_HOURS` | `24` | How long sliced files are kept |
| `BSG_SERVICE_MAX_MB` | `256` | Largest model accepted |

## API

All answers are JSON except the sliced file itself. Send the key as
`Authorization: Bearer <key>`.

| Call | What it does |
| --- | --- |
| `GET /v1/health` | `{ok, name, api}`; no key needed |
| `GET /v1/info` | Engine version, queue, limits |
| `GET /v1/profiles[?printer=<name>]` | Printers, or one printer's process and Ink presets |
| `POST /v1/jobs` | Body: the model. Header `X-Bsg-Job`: base64url of `{name, printer, process, inks, overrides}`. Answers `201 {job}` |
| `GET /v1/jobs` | Every job |
| `GET /v1/jobs/<id>` | One job: `waiting`, `slicing`, `done` or `failed`, with progress, result and error |
| `GET /v1/jobs/<id>/gcode` | The sliced file, with its checksum in `X-Bsg-Sha256` |
| `POST /v1/jobs/<id>/retry` | Slice a failed job again |
| `DELETE /v1/jobs/<id>` | Remove a job and its files |

A slice whose print time is not a believable number is reported as failed
(`bad-result`) instead of being handed over.

## Tests

`app/tests/slice-service.test.cjs` covers the service, the page's calls and the
desktop app's route through it, with a stand-in for the engine. Run it with the
rest of the app's tests: `cd app && npm test`.
