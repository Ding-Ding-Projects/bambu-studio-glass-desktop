# Slice destination boards

Claude Design boards for slice destinations: the places a slice can run besides this computer. The app sends the model and the settings to the destination, waits while it slices there with the same engine, and downloads the sliced file back, so a slice looks the same wherever it runs. Six boards on three pages; `canvas.json` is the canvas index with the frames and the sticky notes. They are drawn before the build.

## The destinations

| Destination | How the app reaches it |
| --- | --- |
| This computer | The full engine that comes with the app. Nothing is sent anywhere. |
| GitHub Actions | A public slicing repository the app creates in your GitHub account after the assisted sign-in with GitHub CLI. Files are encrypted on this computer with a secret made there, uploaded to a draft release, sliced by a workflow, and the encrypted sliced file is downloaded and decrypted. The release is removed after the download. |
| AWS | Your own instance, through the AWS CLI profile you are signed in to. |
| Docker slice service | A container on your network that wraps the engine, reached by its address and an access key. It also serves its own web page: drop models, see the sliced files list, search it, download. |
| Windows 11 virtual machine | The engine package installed in the machine, reached over SSH. |
| Docker host over SSH | A machine that runs Docker, reached over SSH; a fresh container is started for each slice. |

## Rules the boards follow

- Material Design 3 with glass surfaces over a drifting colour glow, heavy motion, and a dramatic animation where it carries meaning (a slice that finishes, a destination that stops answering, a sign-in that succeeds, a drumroll before the account that GitHub disabled is revealed). Every board has a reduced-motion path: with motion off everything is in its final place.
- The main button of a view has a glow and a moving sheen. Buttons carry a Material icon.
- Every dropdown opens with a filter field and its own regex builder toggle. Every list has its own search.
- The person signs in on GitHub or with their own AWS CLI or SSH key. The app never asks for, shows or stores a password, a token or a key; an access key for the Docker slice service is never shown again after it is saved.
- Removing a destination uses the two-key confirmation: turn both keys, then slide the whole way. Nothing is typed. The motion grows as the slide goes further.
- AMS is shown as "Ink Dispenser" and filament as "Ink".

## What was and was not checked

- Checked by script: every board parses, every value a board shows is supplied in light and dark and after each control is pressed, no frame or note overlaps another, and no board uses a plain `<select>`.
- Not checked: how the boards look in the canvas viewer. They could not be rendered where they were made, so fit and clipping were judged by arithmetic.
- The boards load the Inter and Manrope fonts from Google Fonts. The built app does not: it ships its fonts with the app.
- The account, repository, addresses, host names, the one-time code and the sizes on the boards are sample data.

## Pages and boards

### 1. Pick a destination and slice (`slice`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Main.dc.html`: Where to slice: the destination picker in Prepare | `slice-destinations` | normal: panels slide in, the plate objects float, the dashes between the three steps march, the main button glows with a moving sheen | accent, theme, motion | The picker beside the Slice button. It lists this computer and the five places a slice can run: GitHub Actions, AWS, a Docker slice service, a Windows 11 virtual machine and a Docker host over SSH. For GitHub Actions the app creates a public slicing repository and encrypts every file on this computer before it leaves. Pick a row and the main button and the three steps below the plate follow it. Try the search, the switch and the menu button. Sample data only; the list comes from the destinations the person has set up. |
| `DestSlicing.dc.html`: Slicing somewhere else: send, slice there, download | `slice-destinations` | dramatic: flowing progress and a pulsing halo on the active step; done bursts rings and drops confetti; a problem shakes the card and turns the middle step red | accent, theme, motion | What the person sees while a slice runs at a destination: the same progress as a slice on this computer, in three steps. Use the five buttons at the top right to step through sending, slicing, downloading, done and a problem. Try again and Slice on this computer instead both work on the board. Sample data; real progress comes from the engine's own progress lines. |
| `DestDisabled.dc.html`: GitHub Actions is disabled for an account: drumroll, then the reveal | `slice-destinations` | dramatic: two drumsticks roll on a drum for about two and a half seconds, question marks spin away, the account name slams in with burst rings, then the explanation and the buttons fade in | accent, theme, motion | Shown when GitHub refuses to start a slice because Actions is disabled for an account or a repository (GitHub answers HTTP 422 and says so). A full drumroll plays, then the account that got disabled is revealed, with the usual choices: Try again, Slice on this computer, or pick another destination. Only the account or repository name is shown, never a token. Any other HTTP 422 stays an ordinary problem on the slicing board. Use the three buttons to see the drumroll alone and the reveal alone. With motion off the name is shown at once. Sample account. |

### 2. Sign in and set up (`setup`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `DestSignIn.dc.html`: Assisted GitHub sign-in with GitHub CLI | `assisted-github-sign-in` | dramatic: the dialog rises in, the current step spins, and signing in bursts rings and drops confetti | accent, theme, motion | The guided sign-in that slicing on GitHub Actions needs once. Four steps: find GitHub CLI (or fetch it), show the one-time code with a copy button, open GitHub's own device page, and confirm the account. The person signs in on GitHub; the app only starts GitHub CLI and waits. Press the button in each step to walk through it. Sample code and account name. |
| `DestSetup.dc.html`: Set up slice destinations | `slice-destinations` | normal: cards rise in, the dropdowns pop open, check marks zoom in after a test; Remove is dramatic, with turned-key glow, an ARMED stamp, and glow, shake and sparks that grow with the slide | accent, theme, motion | Where each destination is set up and tested. Pick a destination on the left; the right side shows what it needs, two choices every destination shares, and four checks. Test this destination runs the checks on the board (the Windows 11 virtual machine is shown offline so a failed check can be seen). Remove opens a two-key confirmation above it: turn both keys, then slide the whole way. Nothing is typed. Emergency exit, Escape or Back cancel. No password, token or key is ever shown. Sample values. |

### 3. Slice service web page (`web`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SliceWeb.dc.html`: Slice service web page: drop models, download sliced files | `slice-service-web-page` | dramatic: the drop zone glows and its arrow floats while a file is dragged over it, progress bars flow, and a finished file zooms into the list with burst rings, confetti and a toast | accent, theme, motion | The web page the Docker slice service serves by itself, for slicing without the desktop app. Drop models on the left (or choose files), pick the printer, process and Ink presets, and watch them slice. Sliced files land in the list on the right, each with a Download button, and the search bar filters the list. Use the three buttons in the top bar to see a file being dragged in and a slice that has just finished. The desktop app keeps sending slices to the same service by itself; this page is an addition. Sample data. |
