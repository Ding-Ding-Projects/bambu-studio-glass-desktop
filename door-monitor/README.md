# Door monitor

A small web app that runs in Docker on your own network. It watches the four doors of a Bambu Lab printer (front door, top cover, left door, right door) over the printer's LAN link, keeps a log, can ring a chime on the printer when a door opens or closes, cools the printer down after a print, and holds a print queue for jobs sent while the printer is busy.

It comes from [`Ding-Ding-Projects/printer-door-monitor`](https://github.com/Ding-Ding-Projects/printer-door-monitor) (version 1.4.0, commit `e610591`), brought into this repository so the desktop app and the web app live in one place. The server in `server/src` is that project's server. The page in `server/public` keeps every feature of that project's page and wears this repository's glass look.

![The Monitor page](../docs/screenshots/door-monitor/monitor-dark.png)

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

## Tests

```
cd door-monitor/server
npm test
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

`server/dev/capture.cjs` drives a fresh monitor through setup with the stand-in printer, takes a capture of every screen (dark, light, three language modes, phone width) and reports anything that overflows or is cut off. The captures in [`docs/screenshots/door-monitor`](../docs/screenshots/door-monitor) were taken with it. How to run it is at the top of the file.

## What was and was not checked

- Checked: the server's tests, the page's tests, and every screen opened in a real browser engine with the stand-in printer.
- Not checked: a real printer. The door sensor reading, the chime, the cool down fans and sending a queued job have only run against the stand-in, which does not play sound or print.

## Licence

AGPL-3.0, like the rest of this repository. See [`NOTICE.md`](../NOTICE.md) for the parts that come from other projects.
