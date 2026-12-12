<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Door monitor

A small web app that runs in Docker on your own network. It watches the four doors of a Bambu Lab printer (front door, top cover, left door, right door) over the printer's LAN link, keeps a log, can ring a chime on the printer when a door opens or closes, cools the printer down after a print, and holds a print queue for jobs sent while the printer is busy.

It comes from [`Ding-Ding-Projects/printer-door-monitor`](https://github.com/Ding-Ding-Projects/printer-door-monitor) (version 1.4.0, commit `e610591`), brought into this repository so the desktop app and the web app live in one place. The server in `server/src` is that project's server. The page in `server/public` keeps every feature of that project's page and wears this repository's glass look.

![The Monitor page](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/door-monitor/monitor-dark.png)

## What it does

- **Doors.** Live state of the four doors, with the time each one last changed.
- **Door chime.** A switch, a chime for opening and one for closing, a different chime per door if you want one, Preview, and a choice of which doors ring. A chime waits while the printer is printing.
- **Cool down.** After a print ends it runs all fans until the bed and the chamber are at or under 40 °C, for at most five minutes.
- **Door log.** Every opening and closing, with how long the door was open, whether the chime played and the print state. Search with plain text or a regular expression.
- **Print queue.** Jobs sent while the printer is busy wait in line. Pause and resume, move up and down, retry, cancel, and wait for the plate to be cleared.
- **History.** Everything the monitor sees, kept in a Git repository inside its data volume. Filter by kind, search, export a date range, download the repository.
- **Setup.** A first-run setup in four steps (password, printer, chimes, done), a page password, a one-time sign-in link, and a way for another app on the same computer to hand over the printer.
- **Settings.** English, Cantonese or both; light, dark or the system's theme; animations on or off; the printer connection; the password.

## The glass look

The page uses the same interface kit as the desktop app (`app/ui/kit.css`, `app/ui/kit.js`, `app/ui/lib/match.js` and the fonts). There is one kit, not two: run from this repository, the server reads those files straight from `app/ui`; the container image gets a copy when it is built. No copy is committed.

- Glass cards over a drifting colour glow, a tab rail on the left that becomes a bottom bar on a phone.
- The main button of a view has a glow and a moving sheen.
- Every dropdown is the house dropdown: it opens with a filter field and its own regex builder.
- Every search that can use a regular expression has a regex builder beside it.
- A command search in the top bar (Ctrl+Shift+F) lists every page and every action on the current page.
- Motion where it carries meaning: an opening door flashes the page, throws rings from its tile and names the door; notes float up when a chime plays; the cool down ring bursts when the printer is cool; setup ends with confetti; a wrong password shakes the card. Animations can be switched off in Settings and stop when the system asks for reduced motion.
- No font or script is loaded from the internet.

### What changed from the source page

`server/public/styles.css` is the source's style sheet with its colour tokens mapped onto the kit's tokens. `glass.css` and `glass.js` are new and sit on top. `index.html` has the rail and the top bar. In `app.js` and `i18n.js` only these lines changed:

- The theme is also set on `<body>` for the kit, and follows the system when it changes.
- Settings has an Animations switch.
- A door event and a finished or failed job tell the effects layer.
- The command search button gets its text in the chosen language.
- The History tab no longer throws an error when you leave it while it is loading.
- The queue rules say "Ink mapping".
- The page names this app, Bambu Studio Glass, as the sender of queued jobs and as the place for the Door chime card, and says a lost password can also be set with the deployment assistant.
- The search status line "Regular expression on" is kept for screen readers only, because the regex builder below the search field already shows "Regex on".
- New texts for the kit's own words, in English and Cantonese.

Nothing was removed. `server/test/page.test.mjs` checks that every text, every element and every server call of the source page is still there.

## Run it without Docker

Node.js 22 or newer.

```
cd door-monitor/server
npm ci
npm start
```

Then open `http://127.0.0.1:8790`. The data is kept in `server/data` (set `DATA_DIR` to change it, `PORT` to change the port).

## Run it with Docker

From the repository root, so the build can copy the interface kit from `app/ui`:

```
docker compose -f door-monitor/compose.yaml up -d --build
```

The page answers on `http://<this computer's address>:8790/` and the container reports its health from `/healthz`. Settings, the door log, the queue and the history are kept in the `bsg-door-monitor-data` volume, so updating or removing the container keeps them; `docker compose -f door-monitor/compose.yaml down -v` deletes them too.

| Variable | Default | What it sets |
| --- | --- | --- |
| `DOOR_MONITOR_PORT` | `8790` | The port on this computer |
| `DOOR_MONITOR_IMAGE` | `bsg-door-monitor` | The image name, to pull a published image instead of building |
| `DOOR_MONITOR_TAG` | `local` | The image version |
| `DOOR_MONITOR_VERSION` | `1.4.0-glass` | The version the page shows |
| `DOOR_MONITOR_BASE_IMAGE` | `node:22-alpine` | The Node base image the build starts from |

Hand the printer over and set the password without typing them into a shell history:

```
docker exec -i bsg-door-monitor node src/provision-cli.mjs < settings.json
```

`settings.json` holds `{"password": "...", "printer": {"host": "...", "serial": "...", "accessCode": "..."}}`. An empty object `{}` asks for a fresh sign-in link, which works once, for five minutes. The reply is one line of JSON.

## Host it from Windows

`host.bat` builds and starts the monitor in Docker on this computer, or on another Docker host over SSH, from a menu or from the command line:

```
host.bat                                  menu: pick the target and what to do
host.bat --detached                       build and start in the background
host.bat --logs                           build and start, then watch status and logs
host.bat --stop                           stop the monitor (its data is kept)
host.bat --set-password                   set a new page password (typed, never shown)
host.bat --remote user@host               any of the above on a Docker host over SSH
host.bat --port 8790                      host port
host.bat --image name --tag 1.0.0         pull this image and version instead of building
host.bat --skip-pull                      use an image already on the host
```

It runs `scripts/host.ps1` with Windows PowerShell.

## The deployment assistant

`assistant` is a window in the same glass look that does the same job without a terminal. It is the source project's setup wizard, with every one of its steps kept, plus what was only in the host script:

- Where it runs: this computer, or a Docker host over SSH (`user@host`).
- A Docker check that says what is wrong and how to fix it.
- Where the image comes from: built from the source the assistant carries, a published image pulled by name and version, or one already on the host.
- Port, start, health check, the page's address on your network, and opening it signed in with a link that works once.
- Handing the printer over: the IP address, serial number and access code go straight into the container and are never written to a log or saved.
- Once it runs: set a new password, hand over the printer again, show the logs, update, stop, and remove (turn two keys, then slide all the way; nothing is typed, and the window only removes with a one-time ticket the dialog asked for. Deleting the data volume is a separate switch, off by default).

```
cd door-monitor/assistant
npm ci
npm start
```

`npm run dist` builds one portable `.exe` for Windows. The package carries the interface kit from `app/ui` and the door monitor's source, so it can build the image anywhere Docker runs. `npm test` runs its tests. `dev/capture.cjs` drives the real window against the Docker engine on the computer it runs on, deploys for real, takes a capture of every state and reports anything cut off or without an icon; the captures in [`docs/screenshots/door-monitor/assistant`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/tree/main/docs/screenshots/door-monitor/assistant) were taken with it.

## Its web API

Everything the monitor's page does goes through a small web API, and scripts can use it too. Signed-in requests send the password in the `x-monitor-password` header. [`api/door-monitor.postman_collection.json`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/door-monitor/api/door-monitor.postman_collection.json) holds all of its requests as a Postman collection (version 2.1, which Insomnia, Bruno and Hoppscotch import too); set `baseUrl` and `monitorPassword` after importing. The website's Door monitor API page lists the same requests, each ready to copy for curl.

The collection is made from [`api/collection.mjs`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/door-monitor/api/collection.mjs): change that file, then run `node door-monitor/api/collection.mjs`. `server/test/api-collection.test.mjs` fails when the server has a route the collection lacks, and sends every request to a real monitor.

## Tests

```
cd door-monitor/server && npm ci && npm test
cd door-monitor/assistant && npm ci && npm test
```

## Try it without a printer

`server/dev/stand-in-printer.mjs` is a stand-in printer for development. It accepts any access code, so only run it on your own computer.

```
cd door-monitor/server
node dev/stand-in-printer.mjs &
PORT=8791 DATA_DIR=$(mktemp -d) npm start &
```

In setup enter host `127.0.0.1`, any serial number and any access code. Then open and close doors from another terminal:

```
curl 'http://127.0.0.1:8884/door?id=front&open=1'
curl 'http://127.0.0.1:8884/state?gcode=FINISH'
curl 'http://127.0.0.1:8884/temp?bed=58&chamber=44'
```

## Screen captures

`server/dev/capture.cjs` drives a fresh monitor through setup with the stand-in printer, takes a capture of every screen (dark, light, three language modes, phone width) and reports anything that overflows or is cut off. The captures in [`docs/screenshots/door-monitor`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/tree/main/docs/screenshots/door-monitor) were taken with it. How to run it is at the top of the file.

## What was and was not checked

- Checked: the server's tests, the page's tests, and every screen opened in a real browser engine with the stand-in printer.
- Checked: the image built from `Dockerfile` and started with `compose.yaml`, healthy, with the page answering on the network address. The build machine could not reach the Alpine package host, so the image there was built from a stand-in base that already had Git (`DOOR_MONITOR_BASE_IMAGE`); with the default `node:22-alpine` the build adds Git itself.
- Checked: the deployment assistant on Linux against a local Docker engine: Docker check, refused inputs, the port problem, building, starting, the health check, handing over a stand-in printer, opening signed in (the link worked once), a new password, logs, stop, and deploying again from the image already there. Its package was built for Linux and carried the kit and the source.
- Not checked: `host.bat` and `scripts/host.ps1` (no PowerShell was available), the assistant on Windows, the portable `.exe`, a Docker host over SSH, pulling a published image, and a real printer. The door sensor reading, the chime, the cool down fans and sending a queued job have only run against the stand-in, which does not play sound or print.

## Licence

AGPL-3.0, like the rest of this repository. See [`NOTICE.md`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/NOTICE.md) for the parts that come from other projects.
