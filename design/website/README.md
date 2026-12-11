# Website boards

Claude Design boards for the project website (GitHub Pages). The website in `site/` is built from these boards. Ten boards on five pages, one category per page; `canvas.json` is the canvas index with the frames and the sticky notes.

## Rules the boards follow

- Material Design 3 with glass surfaces over a drifting colour glow, heavy motion, and a dramatic animation where it carries meaning (a release that passed its checks, a failed check, a missing page). Every board has a reduced-motion path: with motion off everything is in its final place.
- The main button of a view has a glow and a moving sheen.
- The site's own navigation is a tab rail docked on the left; on a phone it becomes a bottom bar with a More sheet.
- Every dropdown opens with a filter field and its own regex builder button. Every search field has a regex builder beside it. Every page that lists things has its own search.
- Wording: the AMS is shown as "Ink Dispenser" and filament as "Ink".
- The download button appears only when the newest release passes its checks. Otherwise the page has no button and no link to a file.
- Numbers and text come from the repository: the roadmap tally from `ROADMAP.md`, the stages from `docs/move-map.md`, the articles from `docs/`, the pictures from `docs/screenshots/`.

## What was and was not checked

- Checked by script: every board parses, every value a board shows is supplied in every state its controls can reach, no frame or note overlaps another, and no board uses a plain `<select>`.
- Not checked: how the boards look in the canvas viewer. They could not be rendered where they were made, so fit and clipping were judged by arithmetic.
- The boards load the Inter and Manrope fonts from Google Fonts. The built website does not: it ships its fonts with the site.
- The boards show the release that was newest when they were drawn (0.1.0, build 10). The built website reads the newest release each time it is built.

## Pages and boards

### Home (`home`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Main.dc.html`: Home | `landing-site` | dramatic: the headline shimmers, the capture floats under a scan line, the main button glows with a moving sheen, tiles rise in a stagger, the roadmap bar grows and flows, stage 3 pulses, and the download button zooms in when a release is checked | accent, theme, motion | The first page of the project website: what the app is, a real capture of it, the four parts with their honest state, and where the roadmap and the move stand. The download button shows only when the newest release passes its checks, and is absent otherwise; use the Design preview switch to see both states. The roadmap count is read from ROADMAP.md. |
| `SiteHomePhone.dc.html`: Home on a phone | `mobile-site` | normal: the bar drops in, cards rise, the capture floats under a scan line, the main button glows, and the More sheet springs up from the bottom | accent, theme, motion | The same Home page at phone width: the side rail becomes a bottom bar with four tabs and a More button, the headline and the capture stack, and every target is at least 44 pixels. Press More to see the sheet with all seven sections. |

### Screens, roadmap and move map (`pages`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteScreens.dc.html`: Screens | `product-evidence` | dramatic: tiles rise in a stagger and lift on hover, and a pressed capture zooms in full size over a blurred scrim | accent, theme, motion | A gallery of the real captures the repository holds, with its own search (regex builder beside it) and a surface dropdown that opens with a filter field. Press a capture to open it full size. Workspaces with no current capture get an honest gap card, never a drawing. |
| `SiteRoadmap.dc.html`: Roadmap | `roadmap-checklist` | normal: cards rise in a stagger and every bar grows from the left, the overall bar keeps flowing | accent, theme, motion | The roadmap as a page: one card per section with its tally and bar, read from ROADMAP.md when the website is built. Try the search and the dropdown that shows everything, only built and checked items, or only what is not done. The board shows four items per section; the built page lists them all. |
| `SiteMoveMap.dc.html`: Move map | `move-map` | dramatic: the route draws itself in, dashes march along it, stops are staged in, and the picked stop pulses with a halo and glow | accent, theme, motion | The ten stages of the move as a route you can walk: press a numbered stop, or use Earlier and Later, to read what the stage is, how big it is and what it needs first. The stages are read from docs/move-map.md. Stage 3 is this website. |

### Docs and download (`docs`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteDocs.dc.html`: Docs | `feature-articles` | normal: the list and the reader rise in, the article title swaps in when another one is picked, and the Read next button carries the moving sheen | accent, theme, motion | The repository's five articles as pages of the website: a searchable list on the left (regex builder beside the field), the reader on the right, and Read next buttons so no article is a dead end. The text is read from the docs folder when the website is built. Pick another article or press Read next. |
| `SiteDownload.dc.html`: Download | `installer-download-button` | dramatic: when a release is checked a ring bursts around a zooming tick and the download button glows with a moving sheen; a failed check shakes; the empty state floats quietly | accent, theme, motion | The download page in its three states: the newest release passed its checks (one clear button with file name, size and what was checked), no release exists (no button, no link), or the checks failed (the button stays hidden and the page says why). Use the Design preview switch to see each. The link is the release's own fixed asset address. |

### Settings and search (`settings`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteSettings.dc.html`: Settings | `appearance-settings` | normal: rows and the preview rise in, segmented buttons glide, the preview's glow drifts and its button carries the moving sheen until Motion is set to Reduced or Off, and the reset confirmation shakes once | accent, theme, motion | The website's own settings: theme, accent colour, motion, glass strength and text size, each with a one-line explanation and its default. Every control changes the live preview on the right. Search filters the rows. Reset asks a second time before it puts everything back. Choices are kept in the visitor's browser only. |
| `SitePalette.dc.html`: Search | `command-palette` | dramatic: the page behind blurs and dims while the search dialog springs up from below with an overshoot | accent, theme, motion | Search for the whole website, opened from the pill in the top bar or with Ctrl+Shift+F. It floats over the page it was opened from and lists pages and articles as you type; the regex builder sits beside the field. Type in the field to filter the results. |

### Problem states (`problems`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteNotFound.dc.html`: Page not found | `problem-states` | dramatic: the 404 shakes once as it lands while a ring bursts behind it, then the shimmer keeps running on the number and the Home button glows | accent, theme, motion | What a visitor sees at an address that does not exist: a plain explanation, a search over the pages with its regex builder, a link to every page and one clear way home. The rail and the top bar stay, so the visitor is never stranded. |
