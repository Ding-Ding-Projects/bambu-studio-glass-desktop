# Website boards

Claude Design boards for the project website (GitHub Pages). The website in `site/` is built from these boards. Twenty-one boards on ten pages, one category per page and at most four boards on a page; `canvas.json` is the canvas index with the frames and the sticky notes.

## Rules the boards follow

- Material Design 3 with glass surfaces over a drifting colour glow, heavy motion, and a dramatic animation where it carries meaning (a release that passed its checks, a failed check, a missing page). Every board has a reduced-motion path: with motion off everything is in its final place.
- The main button of a view has a glow and a moving sheen.
- The site's own navigation is a tab rail docked on the left; on a phone it becomes a bottom bar with a More sheet.
- Every dropdown opens with a filter field and its own regex builder button. Every search field is one pill with the round regex builder button flush inside it. Every page that lists things has its own search.
- Every button, every button-like link, every dropdown option, every segment and every menu item carries an icon. The icons are Material Symbols Rounded (weight 400, Apache-2.0). Numbered markers (the stages on the route, the level steps) keep their number as their mark.
- Wording: the AMS is shown as "Ink Dispenser" and filament as "Ink".
- The download button appears only when the newest release passes its checks. Otherwise the page has no button and no link to a file.
- The nine boards on the last five pages draw the required features as the website carries them: the features list and a feature article, the tools, the right-click menu with the appearance editor, locks and the two-key confirmation, notifications with history, language, modes and the tab strip, the Workspace with its dockable panels, notes and G-code editors, and the phone-size PDF of the docs. Rows, accounts, codes and the QR pattern on those boards are samples.
- Numbers and text come from the repository: the roadmap tally from `ROADMAP.md`, the stages from `docs/move-map.md`, the articles from `docs/`, the pictures from `docs/screenshots/`.

## What was and was not checked

- Checked by script: every board parses, every value a board shows is supplied in every state its controls can reach, no frame or note overlaps another, and no board uses a plain `<select>`.
- Not checked: how the boards look in the canvas viewer. They could not be rendered where they were made, so fit and clipping were judged by arithmetic.
- The boards load the Inter and Manrope fonts from Google Fonts. The built website does not: it ships its fonts with the site.
- The boards show the release that was newest when they were drawn (0.1.0, build 10). The built website reads the newest release each time it is built.

## Pages and boards

### 1. Home page: desktop and phone (`home`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Main.dc.html`: Home | `landing-site` | dramatic: the headline shimmers, an aurora drifts behind the hero, the two captures tilt and float in 3D under a scan line, the floating chips bob, the main button glows with a moving sheen, the proof numbers shimmer, showcase rows rise as they scroll in, and the reason icons pulse | accent, theme, motion | The first page of the project website, written to sell the app honestly: a bold promise, real captures stacked in 3D, four proof numbers read from the repository, four showcase rows (slice, preview, printer farm, melodies) each with its honest state, three reasons to pick it, and a closing call to action. The download button shows only when the newest release passes its checks. Scroll the page to see every section. |
| `SiteHomePhone.dc.html`: Home on a phone | `mobile-site` | normal: the bar drops in, cards rise, the capture floats under a scan line, the main button glows, and the More sheet springs up from the bottom | accent, theme, motion | The same Home page at phone width, scrolling: the side rail becomes a bottom bar with four tabs and a More button; the promise, the tilted capture stack, the four proof numbers, the four showcase cards and the closing call to action stack in one column, and every target is at least 44 pixels. Press More to see the sheet with all seven sections. |

### 2. Screens, Roadmap and Move map pages (`pages`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteScreens.dc.html`: Screens | `product-evidence` | dramatic: tiles rise in a stagger and lift on hover, and a pressed capture zooms in full size over a blurred scrim | accent, theme, motion | A gallery of the real captures the repository holds, with its own search (the regex builder sits inside the field) and a surface dropdown that opens with a filter field. Press a capture to open it full size. Workspaces with no current capture get an honest gap card, never a drawing. |
| `SiteRoadmap.dc.html`: Roadmap | `roadmap-checklist` | normal: cards rise in a stagger and every bar grows from the left, the overall bar keeps flowing | accent, theme, motion | The roadmap as a page: one card per section with its tally and bar, read from ROADMAP.md when the website is built. Try the search and the dropdown that shows everything, only built and checked items, or only what is not done. The board shows four items per section; the built page lists them all. |
| `SiteMoveMap.dc.html`: Move map | `move-map` | dramatic: the route draws itself in, dashes march along it, stops are staged in, and the picked stop pulses with a halo and glow | accent, theme, motion | The 11 stages of the move as a route you can walk: press a numbered stop, or use Earlier and Later, to read what the stage is, how big it is and what it needs first. The stages are read from docs/move-map.md. Stage 3 is this website. |

### 3. Docs, Download and Changes pages (`docs`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteDocs.dc.html`: Docs | `feature-articles` | normal: the list and the reader rise in, the article title swaps in when another one is picked, and the Read next button carries the moving sheen | accent, theme, motion | The repository's five articles as pages of the website: a searchable list on the left (regex builder inside the field), the reader on the right, and Read next buttons so no article is a dead end. The text is read from the docs folder when the website is built. Pick another article or press Read next. |
| `SiteDownload.dc.html`: Download | `installer-download-button` | dramatic: when a release is checked a ring bursts around a zooming tick and the download button glows with a moving sheen; a failed check shakes; the empty state floats quietly | accent, theme, motion | The download page in its three states: the newest release passed its checks (one clear button with file name, size and what was checked), no release exists (no button, no link), or the checks failed (the button stays hidden and the page says why). Use the Design preview switch to see each. The link is the release's own fixed asset address. |
| `SiteChanges.dc.html`: Changes | `changelog` | normal: release cards rise in one after another and the newest one carries a soft accent glow | accent, theme, motion | The Changes page: every app release, newest first, with its code name, tag, date, how long it took to build, the commit it was built from and the commits it brought. The newest is marked. Search and the Show list narrow it: every release, releases with their changes listed, or releases whose changes are on GitHub only. Releases are the six newest when the board was drawn. |

### 4. Settings page and site-wide search (`settings`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteSettings.dc.html`: Settings | `appearance-settings` | normal: rows and the preview rise in, segmented buttons glide, the preview's glow drifts and its button carries the moving sheen until Motion is set to Reduced or Off, and on Reset the keys swing round, an Armed stamp pops in, and the stripes, glow and shake grow faster the further the slide goes | accent, theme, motion | The website's own settings: theme, accent colour (four colours or Rainbow, which walks the accent round the colour wheel; its panel sets the speed from a 60-second lap to a 2-second one, the way round, and full, warm or cool colours), motion, glass strength and text size, each with a one-line explanation and its default. Every control changes the live preview on the right. Search filters the rows. Reset opens two keys and a locked slide: turn both keys to arm it, then slide all the way. Nothing is typed. The slide springs back if let go early. Choices are kept in the visitor's browser only. |
| `SitePalette.dc.html`: Search | `command-palette` | dramatic: the page behind blurs and dims while the search dialog springs up from below with an overshoot | accent, theme, motion | Search for the whole website, opened from the pill in the top bar or with Ctrl+Shift+F. It floats over the page it was opened from and lists pages and articles as you type; the regex builder sits inside the field. Type in the field to filter the results. |

### 5. Page not found (`problems`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteNotFound.dc.html`: Page not found | `problem-states` | dramatic: the 404 shakes once as it lands while a ring bursts behind it, then the shimmer keeps running on the number and the Home button glows | accent, theme, motion | What a visitor sees at an address that does not exist: a plain explanation, a search over the pages with its regex builder, a link to every page and one clear way home. The rail and the top bar stay, so the visitor is never stranded. |

### 6. Features list and a feature article (`features`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteFeatures.dc.html`: Features | `landing-site` | normal: the heading and the two cards rise in one after another, the tally bars grow from the left and the large count carries a slow shimmer | accent, theme, motion | The list of every required feature and what the website does about it: works here, partly here, article only, or not built yet. Search and the state dropdown filter the rows; each row opens its own article. The tally on the right counts the states. The rows on the board are a sample of the list; the states on the built website come from a hand-written list in the repository that the build checks. |
| `SiteFeatureArticle.dc.html`: Feature article | `feature-articles` | dramatic: the section text swaps with a rise, the keys light up as they are held, and the slider button gains the glow and the moving sheen only when both keys are held | accent, theme, motion | One article per feature, in five sections picked from the list on the left: what it does here, settings, when it goes wrong, privacy, and how it was checked. Every article ends with suggested articles so no reader reaches a dead end. Where a feature can be tried, a practice card sits on the right: here the two keys and the slider of the two-key confirmation, erasing only a sample note. |

### 7. Tools: Base64, file converter, authenticator (`tools`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteTools.dc.html`: Tools | `base64-tools` | normal: cards rise in, the drop zone floats gently, countdown rings turn, and the Copy button carries the glow and the moving sheen | accent, theme, motion | Three tools behind one segmented switch, all running in the visitor's browser. Base64: text or a file on the left, options in the middle, the result on the right; type in the left box and the result follows. Converter: a drop zone and the list of what can be converted, with the formats that cannot be converted here greyed and naming what is missing. Authenticator: one-time codes with a countdown, and a card to add an account by QR or by typing the secret. The accounts and the QR pattern are samples. |

### 8. Right-click menu, appearance editor, locks (`controls`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteContextMenu.dc.html`: Right-click menu and appearance editor | `context-menus` | normal: the menu and the panel pop in from their corner; the edited heading changes colour and size with a short transition | accent, theme, motion | Right-click any part of a page (or press the menu key, or press and hold on a phone) to get its menu: a filter field with its regex builder, the actions with the shortcuts that work, then Edit appearance and Lock this element. Edit appearance opens a panel beside the element, not a blocking dialog: a colour field with hue buttons and the same colour in several formats, the contrast it gives, text size, undo and a reset for this element. Pick a hue or change the size and the dashed heading behind the panel changes. |
| `SiteLocks.dc.html`: Locks and confirmation | `element-locks` | dramatic: the wrong-PIN notice shakes once, the keys light as they are held, the bar fills, and the cards rise in one after another | accent, theme, motion | Three cards. Left: the lock wizard opened from Lock this element, with the six ways to open a lock in the house dropdown and the line that says how to remove every lock. Middle: a locked part, its unlock prompt, the wait after a wrong PIN with the three small games that clear the wait (never the lock), and the way to the help desk. Right: the two-key confirmation before the website erases what it saved: press Key A and Key B and the bar fills; only then does the slider wake up. Emergency exit always cancels. |

### 9. Notifications, history, language, modes, tabs, narrator, schedule, reminders (`activity`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteActivity.dc.html`: Activity | `notifications` | normal: cards rise in, the selection bar swaps in, the before and after table opens, and the notification slides in from the right | accent, theme, motion | Left: every notification the website showed, newest first. Kind chips with counts filter it; each row has a tick, a coloured dot for its kind and an unread mark. Ticked rows bring up the selection bar: select the page, invert or select none, then Mark read, Mark unread, Export or Clear selected, which asks for the two keys and the slide. Right: the history of the visitor's own changes, with its own search, date chips and action chips. Each entry opens a before and after table, takes a label and has Restore, which puts the old value back as a new entry. Export the history opens the format dialog; Prune history asks for the two keys. The bell in the top bar counts unread notifications. All rows are samples. |
| `SitePersonal.dc.html`: Language, modes and tabs | `language` | normal: the tab strip drops in, cards rise, switches glide, and the accessibility panel pops in from its corner | accent, theme, motion | Top: the tab strip. Every page starts open as a tab; a tab can be closed, the plus button reopens one from a searchable list, and Open every tab brings them all back. Left card: language (English, Cantonese or both; pick one and the labels on this card change), how playful each language is, on a 1 to 5 slider with Back to 5, the switch for pictures in messages, the visitor's own words file with its no-file and loaded states, and School mode. Right card: the five focus modes, each its own switch, all off at first. Floating at the top right: the accessibility tools opened from the top bar. The Cantonese on this board has not been reviewed by a speaker. |
| `SiteComfort.dc.html`: Narrator, schedule and reminders | `narration` | normal: cards rise in, rules slide in and out of the list, switches glide, and each notice slides in from the right and fades away by itself | accent, theme, motion | Left card: the narrator. A switch, the narrator language (English, Cantonese or both), the voice from this device in the house dropdown, speed and pitch sliders, and Play a test line. Middle card: settings on a schedule. Pick a setting and its value, the two times, every day or chosen days, and an optional name, then Add the rule. Each rule shows Running now, Waiting or Off, has its own switch and a delete button, and Put the rule back undoes the last delete. Right card: the dim sum surprise and Show one now, the clean-up reminder and Show it now, and quiet hours with their two times. Bottom right: the dim sum surprise as it slides in; Show it now swaps in the clean-up reminder. Rules and times are samples. |

### 10. Workspace and the phone-size PDF (`workspace`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `SiteWorkspace.dc.html`: Workspace: dockable panels, notes and G-code editors | `dockview-workspace` | normal: tabs slide their underline, starting point cards rise in, the floating panel lifts out, and the drop targets pulse while a drag is held | accent, theme, motion | Top: Layout in the house dropdown, Save layout with the shine and Reset layout. Below it: Find a panel with its regex builder, Wide or Narrow, the Dock targets switch, and Drag a tab, which shows the five drop targets (left, centre, right, below and float) while a drag is held. The dock: Notes on the left (tab G-code editors lists the seven editors from the printer preset in the house dropdown; Empty ones in amber), the centre with the Note tab (the bundled rich text editor: paragraph style dropdown, bold, italic, underline, lists, link and clear, undo and redo) and the G-code tab, Outline below, and Note settings on the right. Pick Layer change G-code and the empty editor says so and offers four starting points built only from the presets and the pause template; Apply fills it and Undo takes it back. The right group's menu moves it: Float shows it as a floating panel whose dock icon puts it back. Notes, presets and times are samples. |
| `SiteDocsPdf.dc.html`: Docs: the phone-size PDF edition | `pages-pdf-edition` | normal: the three pages and the check rows rise in one after another, and the saved notice slides in | accent, theme, motion | The card that sits at the end of the Docs page. Left: the file's name with its page size, page count and size, and three of its pages drawn from the same text (the contents page, an article page with its Next link, and a feature article page). Right: the six checks the build runs on the finished file, each Passed; a failed check stops the build, so nothing else can show. Download the PDF has the shine and shows a saved notice. Figures are those of the build on 12 December 2026. |
