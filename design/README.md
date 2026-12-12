# Design boards

These are the Claude Design boards for the desktop app and the build assistant. They were drawn before the build and the code matches them. Every board has Tweaks for the accent colour, the theme and motion, and a sticky note that explains it.

| Page | Board | What it shows |
| --- | --- | --- |
| Prepare | `Main.dc.html` | Open or drop a model, set the process, slice |
| Preview | `Preview.dc.html` | Layer-by-layer G-code view, legend, readings, slider |
| Settings | `Settings.dc.html` | Theme, glass, motion and density switches |
| Build assistant | `BuildAssistant.dc.html` | Build, Build and run, Build installer over the root scripts, on the glass kit; a State tweak shows ready, running, finished and failed |

`canvas.json` is the canvas index: pages, frames and notes. The colours come from the Bambu Studio Glass design system (Material Design 3 tokens with glass surfaces).

## Screen map and required-feature boards

[`screen-map/`](screen-map/README.md) holds the boards for the move of Bambu Studio to this app: 15 screens and one board for each of the 136 required features, 151 boards in 7 canvases (one folder each, with its own `canvas.json`). They are modern glass Material Design 3 with heavy motion. They are designs only; the code does not match them yet. On every board the AMS is shown as "Ink Dispenser" and filament as "Ink". Every canvas page is numbered and labelled with what it holds, the regex builder toggle sits flush inside each search field, and buttons carry a Material icon.

## Website boards

[`website/`](website/README.md) holds the boards for the project website: Home (desktop and phone), Screens, Roadmap, Move map, Docs, Download, Settings, Search, Page not found, and seven boards for the required features as the website carries them. The website in `site/` is built from them.

## Door monitor boards

[`door-monitor/`](door-monitor/README.md) holds the twelve boards for the door monitor web app, its deployment assistant and the door cards on the Device page: Monitor (desktop and phone), Door log, Print queue, History, Sign in, First-run setup, Settings, Deployment assistant, Deployment done, Deployment problem and the Device page. They are designs only until `door-monitor/` is built.

## Slice destination boards

[`slice-destinations/`](slice-destinations/README.md) holds the six boards for slicing somewhere other than this computer: the destination picker in Prepare, a slice in progress at a destination (send, slice there, download), the drumroll and reveal when GitHub Actions is disabled for an account, the assisted GitHub sign-in with GitHub CLI, destination setup, and the slice service's own web page. The destinations are GitHub Actions, AWS, a Docker slice service, a Windows 11 virtual machine and a Docker host over SSH. They are designs only until the picker is built in the app.
