# Door monitor boards

Claude Design boards for the door monitor web app (`door-monitor/`), its deployment assistant and the door chime and door monitor cards on the Device page of the desktop app. Twelve boards on five pages, one category per page; `canvas.json` is the canvas index with the frames and the sticky notes. They are drawn before the build; see "Door chimes and the door monitor" in [`docs/move-map.md`](../../docs/move-map.md).

The door monitor comes from [`Ding-Ding-Projects/printer-door-monitor`](https://github.com/Ding-Ding-Projects/printer-door-monitor). The boards keep every feature of that app: four doors, a chime per door and movement with Preview, cool down after a print, the door log, the print queue, the history with its Git repository, the first-run setup, the page password and the one-time sign-in link, three language modes and light and dark.

## Rules the boards follow

- Material Design 3 with glass surfaces over a drifting colour glow, heavy motion, and a dramatic animation where it carries meaning (a door that opens, a chime that plays, a deployment that finishes, a deployment that fails). Every board has a reduced-motion path: with motion off everything is in its final place.
- The main button of a view has a glow and a moving sheen.
- The web app's navigation is a tab rail docked on the left; on a phone it becomes a bottom bar.
- Every dropdown opens with a filter field and its own regex builder button. Every search field has a regex builder beside it. Every page that lists things has its own search, and the top bar has a command search (Ctrl+Shift+F).
- The printer's access code is never shown again after it is saved, and no password is ever shown.
- The deployment assistant is a small desktop app. It deploys only where you tell it to, and it removes only after two turned keys and a full slide; nothing is typed.

## What was and was not checked

- Checked by script: every board parses, every value a board shows is supplied in light and dark and after each control is pressed, no frame or note overlaps another, and no board uses a plain `<select>`.
- Not checked: how the boards look in the canvas viewer. They could not be rendered where they were made, so fit and clipping were judged by arithmetic.
- The boards load the Inter and Manrope fonts from Google Fonts. The built web app does not: it ships its fonts with the app.
- The printer name, addresses, jobs and times on the boards are sample data.

## Pages and boards

### Monitor (`monitor`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Main.dc.html`: Monitor | `door-monitor` | dramatic: an open door swings and throws alarm rings, notes float up when a chime plays, the cool down ring sweeps and the fan spins, cards rise in a stagger, the newest event slides in | accent, theme, motion | The main page of the door monitor: the four doors live, the door chime with a chime per door and movement, the cool down after a print, and the last five events. Use the Design preview switch to see a door opening, a print running (the chime waits and the log says so), and the cool down counting. Try a chime dropdown, Preview, and the doors that ring. Design only. |
| `DoorPhone.dc.html`: Monitor on a phone | `mobile-site` | normal: the bar drops in, cards rise, an open door throws rings, the fan spins while cooling | accent, theme, motion | The Monitor page at phone width: the side rail becomes a bottom bar with the five sections, the doors sit two by two, and every target is at least 44 pixels. Press the preview button on the Doors card to open and close the front door. |

### Log, queue and history (`records`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `DoorLog.dc.html`: Door log | `door-log` | normal: the card rises, the newest row is tinted, the regex strip slides in | accent, theme, motion | The door log: time, door, event, how long the door stayed open, what the chime did and what the printer was doing. The search is plain text by default with its own regex builder beside it; type in it to filter the rows and see the count change. Design only. |
| `DoorQueue.dc.html`: Print queue | `print-queue` | dramatic: the progress bar grows and flows, a dot travels along the retry track, the plate banner slides in, the cancel dialog springs up over a dimmed page | accent, theme, motion | The print queue: the job on the printer with its progress, the jobs waiting, a job that is being retried with its reason, the rules, the clear plate question and the finished jobs. Try Pause, The plate is clear, the Wait for a clear plate switch and Cancel, which asks twice before it removes a job. Design only. |
| `DoorHistory.dc.html`: History | `append-only-history` | normal: cards rise in a stagger, the main button glows with a moving sheen, the export toast slides in | accent, theme, motion | Everything the monitor saw, day by day: printer state, errors, doors, the queue, cool down, connection, temperatures and system events. Pick a day, switch kinds on and off, search with plain text or a regex, export a range of days, or download the whole Git repository as one bundle. Design only. |

### Sign in, setup and settings (`setup`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `DoorSignIn.dc.html`: Sign in | `sign-in` | dramatic: the door swings and throws rings, the card springs in, a wrong password shakes the card, the one-time link ends in a zooming check | accent, theme, motion | The page is closed until you type the page password. The board shows the form, a wrong password (the card shakes and says nothing was unlocked), the help for a forgotten password, and arriving through the one-time link that the deployment assistant makes. Use the Design preview switch. Design only. |
| `DoorSetup.dc.html`: First-run setup | `onboarding-wizard` | dramatic: the dialog springs in, each step slides in, the progress bars fill, and the last step ends in a zooming check with rings and confetti | accent, theme, motion | The four steps a new door monitor asks for: a page password, the printer (IP address, serial number, access code), the chimes, and a finish. Use Back and Next to walk through them; Connect shows the live connection line, and the last step celebrates. When the deployment assistant hands the printer over, these steps arrive filled in. Design only. |
| `DoorSettings.dc.html`: Settings | `settings` | normal: cards rise in a stagger, switches and segments slide, the main button glows, a toast confirms a changed password | accent, theme, motion | The settings page: language (English, Cantonese or both side by side), theme, animations, the printer, the page password, and what is running where. The page has its own search, which hides the cards that do not match. Try the language switch and watch the sample line. Design only. |

### Deployment assistant (`assistant`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `DeployAssistant.dc.html`: Deployment assistant | `docker-app-builder` | dramatic: the two panels slide in, a package travels to Docker while it deploys, the working step pulses, the running banner slides in, the main button glows with a moving sheen | accent, theme, motion | A small desktop app that puts the door monitor into Docker for you: on this computer or on another one over SSH, on the port you choose, from an image it builds from the source it carries or from a published one. It hands the printer over, checks that your network can reach the page and opens it signed in. Use the Design preview switch for ready, deploying and running. Remove takes two turned keys and a full slide, with motion that rises as the slide goes further; nothing is typed. Design only. |
| `DeployDone.dc.html`: Deployment done | `docker-app-builder` | dramatic: a full-window celebration, the check zooms in, three rings burst outward, confetti falls, the headline shimmers, the main button glows with a moving sheen | accent, theme, motion | The moment the last step passes: the address to open on any device on your network, a button that opens the page signed in with a one-time link, and what was set up. Copy the address changes its label. Design only: the numbers are examples. |
| `DeployProblem.dc.html`: Deployment problem | `error-page-recovery` | dramatic: the whole panel shakes and pulses with a red alarm glow, the warning mark blinks, Try again glows with a moving sheen | accent, theme, motion | What the assistant shows when a step fails: what went wrong in plain words, what to do about it, which of the seven steps failed, and the exact output. Use the Design preview switch for four problems: Docker not running, the port taken, SSH refused, and no answer from the container. Design only. |

### In the desktop app (`desktop`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `DeviceDoor.dc.html`: Device page: door chime and door monitor | `door-chime` | normal: the two cards rise, the dropdowns pop in, the running banner slides in, the main buttons glow with a moving sheen, a toast confirms each action | accent, theme, motion | What the Device workspace of the desktop app gains: a Door chime card (on or off, a chime for opening and one for closing, Preview) and a Door monitor card that sets the web app up through the deployment assistant, opens it, copies or replaces its password and switches the cool down. The strip at the bottom shows the Queue button that sits beside Send in the Send print dialog. Design only. |
