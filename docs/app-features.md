<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Required features in the desktop app

Stage 10 of `docs/move-map.md`: every feature board in `design/screen-map/features-*`, and what the desktop app does about it. The website keeps its own list in `site/src/features.json`; this one is about the app only. Change a row when the app changes, and only to Built when it was tried.

States: **Built** works in the app. **Part** does some of it, and the note says what is missing. **Not yet** is not built in the app. **Website** is a feature of the website, not the app. **Not for this app** has nothing to build here, and the note says why.

Counts: Built 45, Part 51, Not yet 21, Website 14, Not for this app 8, 139 in all.

## Language and voice

| Feature | In the app | Note |
| --- | --- | --- |
| A label for employment documents (`job-experience-document-label`) | Not for this app | Nothing in the app handles job documents. |
| Three language modes (`language`) | Part | Preferences, Language and region picks English, Cantonese (廣東話) or both, with the Cantonese under, beside or on hover. The wording is in `app/ui/i18n/yue-HK.json`, apart from the code, and Check wording shows how much of a screen has Cantonese. About 340 texts have Cantonese so far; the rest shows its English text. |
| Playful levels and the emoji switch (`funny-emoji`) | Part | Preferences, Comfort and focus: English and Cantonese levels 1 to 5, set apart, and one face beside dialog titles and notices that screen readers skip (`app/ui/lib/comfort.js`, `app/ui/comfort.js`). 13 notices have a voice at each level so far; the rest keep their one text. |
| Your own words file (`personal-vocabulary`) | Built | Comfort and focus: choose a JSON words file (schema version 1, at most 256 KiB and 5000 words). It is checked in full before anything changes, shown in a searchable list, kept on this computer, cleared with the two keys, and Undo puts the old file back. Tried: Objects became Things and Slice plate became Cook Tray on Prepare. |
| Drop a words file onto the window (`vocabulary-drop-apply`) | Part | A .json file dragged anywhere on the window shows a drop card and goes through the same checks; other files go on to the screen below. The card was pictured; a real drop by hand has not been tried. |
| School mode (`school-mode`) | Part | Comfort and focus: English only, playful level 1, no words file and the shipped name while it is on, with its own name; its rows are hidden in Preferences. Turning it off asks for a PIN or password set when it was turned on (kept as a salted PBKDF2 digest, a comfort lock only). Turning it on was pictured; turning it off by hand has not been tried. The website (13 December 2026) also takes a security key or passkey as the lock, checked in the browser with Web Crypto (`site/src/seckey-core.js`), lists what it leaves out with a search, and sends a ripple down every other open tab when it changes. |
| Spoken narrator (`narration`) | Part | Preferences, Sound and voice: on or off, speed, pitch and a test line; reads every notice, one at a time, problems first (`app/ui/voice.js`). No voice picker, no Cantonese voice and no queue list yet. |
| Action sounds (`action-sound-effects`) | Part | Preferences, Sound and voice: on or off, volume, quiet hours and a cue check; six cues played by the app, each with a visible signal (`app/ui/lib/voice.js`). The cues are made in the app, not recordings, and there is no cue map screen yet. |
| Settings on a schedule (`scheduled-settings`) | Built | Comfort and focus, Schedule rules: up to 50 rules for theme, accent, glass, motion or language, on chosen days and hours of the 24-hour clock (past midnight too), with a week chart and a Now mark. Saved settings never change; Preferences says what is in force and why. Tried: a light-all-day rule turned the window light. The website's Settings page has the same week chart, rule numbers and in-force line. |
| Renaming the app (`display-name`) | Part | Preferences, General, Display name: the title bar, the taskbar title and the Preferences preview follow it; crash reports and the door monitor keep the shipped name. No rename history yet, and the app sends no system notifications to rename. |
| Five focus modes (`adhd-modes`) | Part | Comfort and focus: Focus, Low stimulation, Time awareness, One thing at a time and Momentum, each on its own and off at first, each also in the command palette; not a medical tool. Focus, Time awareness and One thing at a time were pictured on Prepare; Low stimulation and Momentum were not. |
| Dim sum surprise (`dim-sum`) | Built | At about one start in ten, never the first, a card at the bottom right names one dish the releases are named after, in English and Cantonese with its jyutping, description and photo, and closes by itself in 8 seconds without taking focus. It is held back while School mode is on, a blocking problem or the Problems page shows, or a dialog, the first-start guide or a slice is running. The Preferences switch springs back on with a note. The Dim sum surprise page (New tab on the rail) lists the dishes, simulates starts with the conditions and keeps a log of real starts. School mode leaves out the card, the rows and the page. |
| Where dim sum pictures come from (`dim-sum-photo-source`) | Part | The surprise takes pictures only from the public catalogue's release assets that the release notes link, the same rule as the website, and keeps them small in the app data folder. A dish with no reachable photo shows by name and says so; no picture is ever made up. The board's page that names the catalogue revision is not built. |

## Look and layout

| Feature | In the app | Note |
| --- | --- | --- |
| Material Design 3 (`material-design`) | Part | The glass kit (`app/ui/kit.css`) has colour roles, a type scale, shapes and motion; not checked against Material Design 3 token by token. |
| Navigation and layout (`workflow-navigation`) | Built | The window opens on Home or the screen picked in Preferences, Open on. |
| Motion and the reduced-motion path (`motion`) | Built | Preferences, Motion, and the system reduced-motion setting; every animation in `app/ui/app.css` has a still path. |
| Live print charts (`live-charts`) | Part | Charts in Preview (time per layer), Calibration (history) and Multi-device; none updates while you watch with a pulsing newest dot. |
| Clean-up reminder (`clean-mess-reminder`) | Part | Preferences, Reminders: on or off, every 3 to 8 hours, quiet hours, Show it now; the card never takes focus and offers Done, Remind me in 1 hour and Turn off. No list of today's reminders yet. |
| Update coming soon (`update-coming-soon`) | Built | The Home update card while a release builds and once it is ready (`app/ui/home.js`). |
| Appearance editor for any element (`appearance-editor`) | Built | Right-click any part and pick Edit appearance. A glass panel opens beside the part with a ring and a line to it, and changes show live. Style tab: colours, edge, corner radius, size, density, see-through and shadow. Type tab: font, weight, size, line height, letter spacing and case. Animation tab: easing and length, with a play button. Each look can be set for default, hover, pressed and focus. Undo and redo, reset one part, copy a style and paste it on another part. Preferences, Appearance lists every restyled part with Edit and Put back, and putting every part back takes the two-key confirmation. Looks are kept in preferences and checked strictly when read. A part is found by its place in the screen, so a later change to a screen can leave a look without its part; the list still shows it so it can be put back. |
| Colour picker and translator (`color-picker`) | Part | A Colour picker page (tab menu, or double-click an Ink slot in Prepare) sets an Ink slot's colour: a colour field and hue, saturation, brightness and see-through sliders in sRGB or OKLCH (OKLCH shows where sRGB ends), before and after, recent colours, an animated rainbow that holds when motion is reduced, and a translator that reads and writes hex, RGB, HSL, HWB, Lab, OKLCH, CMYK and colour names, checks contrast and finds the nearest Ink. The accent colour is still a list of choices, and the slot colour is not yet saved in the project. |
| Changing the logo (`logo-customization`) | Part | A Change logo page (tab menu or command palette) sets the logo in the title bar: the app's own glass printer or six drawn logos, searchable, or your own PNG, JPEG, WebP or SVG, read on this computer, with animated or unknown files refused and detail lost at 16 px measured. Fit, Fill or Circle, zoom, focal point, a safe area guide and six backgrounds or any colour, previewed at 16 to 96 px and in the title bar before Apply logo. Saved with the settings; the installed app icon never changes. Not yet in appearance export or schedule rules. |
| Menus and panels that stay on screen (`overlay-panels`) | Built | Kit popups, menus and dialogs are placed by their size and stay inside the window (`app/ui/kit.js`). |
| Collapsible filters and numbers (`collapse-filters`) | Part | A Print history page (tab menu or command) lists every print a printer connected on the Device page reports, kept on this computer. A file sent from the app keeps its plate, Ink, weight and time estimate; the printer's reports mark it printing, finished, failed or cancelled. Search, Filters (printer, Ink, result, when) and Statistics are cards that fold away, and their open or folded state is kept. While Filters is folded, a chip beside the title says how many filters are still active. The list sorts and pages 10 at a time, and a print can be removed. Other long lists (the Problems list, slice queue) do not fold their filters yet. |
| Accessibility tools and sizing (`accessibility-sizing`) | Part | Interface size, visible focus, the reduced-motion path and the Accessibility menu in the top bar; text cut-off checked at two window sizes only. |
| Nothing fake on screen (`functional-ui`) | Part | Tools that are not built are listed as switched off with the reason; empty and failed states say so. Not checked control by control. |
| Shiny highlight on important buttons (`important-button-shine`) | Built | Every important button carries `data-g="cta"` and its moving shine. |

## Finding your way

| Feature | In the app | Note |
| --- | --- | --- |
| First-run setup (`onboarding-wizard`) | Built | First start in six steps, run again from Preferences (`app/ui/firststart.js`). |
| Extensions (`extension-support`) | Not yet |  The website runs six sample extensions on the Extension examples page in a locked-down worker, with real permission, secret, time limit and answer size rules, and checks a picked package without running it. |
| Queue an action behind a running job (`queue-instead-of-wait`) | Part | Prepare queues slices and comparisons per project, with cancellation, ordering and recovery. Import can defer a project switch. Other waits and restart persistence are unfinished. The website's Tools page queues downloads to check behind the one being read, says what each waits for and lets any be cancelled. |
| Browser-style tabs (`tabs`) | Built | Workspace and project strips have search, keyboard navigation, pinning, grouping, close and reopen actions. A restored wide layout keeps the current language and all compact tab choices. Reopen saved files from Home after a restart. |
| Search with patterns (`regex-search`) | Built | Search fields made by `Kit.search` take regular expressions and have a pattern builder. |
| Search everything with Ctrl+Shift+F (`command-palette`) | Built | Ctrl+Shift+F finds screens, settings and commands (`ui.addCommand`). |
| Right-click menus (`context-menus`) | Part | Right-click menus on the plate, objects and lists; not on every element. |
| Shortcuts shown in menus (`menu-shortcuts`) | Part | Menu items made by `Kit.menu` show their key; not every menu has keys. |
| Real controls, not printouts (`rich-controls`) | Part | Process settings in the Prepare dock open their real control in place. |
| Forms that guide you (`guided-forms`) | Part | Number fields with limits and steps, presets as choices; not every form checks as you type. |
| An info button above every control (`info-icon-guidance`) | Part | Every process setting, on the Process settings page, in the Properties dock and on Prepare's process card, has an info button with Explain, Guided steps and a playground that never touches the project. Other screens do not have it yet. |
| Settings that explain themselves (`settings-explanations`) | Built | Every Preferences row says what it does and where its value comes from (`app/ui/lib/prefs.js`). |
| Fix it right where it is mentioned (`settings-quick-add`) | Part | Turning off the clean-up reminder, leaving One thing at a time and switching the theme from a menu each show a notice that carries that setting's own control, Save and All settings, through the same checks as Preferences. Pointers inside other screens, such as a printer's access code from its camera card, are not built yet. |
| Choosing where data is kept (`data-folder-choice`) | Part | The Where your data lives page checks a typed or browsed folder before anything moves (refusing protected, non-empty, too-small and invalid paths, warning on network and synced ones), then moves, copies or starts the profile folder fresh with every file and the history verified, and switches at the next start with Undo; the old folder is kept. The profile folder keeps a Git history of the app's own files with a .gitignore, committed in the background. The save folder can change and take its projects along. Pushing the history to a private remote is chosen and saved but not built yet. The website keeps its profile folder as a real Git repository in a folder you choose, moves it with a checked, verified dialog, lists and restores its history, and keeps the Tools save folder between visits (Settings, Where your data lives). |
| Drop a file to fill a path (`path-drop-helper`) | Part | Preferences, Projects and files has two folder boxes, Project folder (where Open project starts and attached files are saved first) and G-code output folder (where Export G-code saves first). Each has a clear button, Browse and a spot beside it: drop a folder, or a file to use its folder, or press it to browse. The main process checks that the folder is there and writable before it is kept, and the line under the box says In use, Not set or what is wrong. Other path boxes in the app (Convert's result folder) do not have the spot yet. |
| Starting points for an empty editor (`blank-editors`) | Part | A Machine G-code page (tab menu or command) lists the printer preset's G-code fields with line counts and search. An empty field offers starting points built only from the presets: the printer default (the same lines Reset to defaults writes), the same field from another printer, a pause at a layer template for per layer fields, and a plain comment. It has Undo (Ctrl+Z), Reset to defaults, Clear editor and a local history. Edits are kept per printer on this computer and go with every slice on that printer. A field longer than 2000 characters cannot go with a slice yet, and the page says so; other editors (notes, JSON) do not have starting points yet. |

## Safety and locks

| Feature | In the app | Note |
| --- | --- | --- |
| Two-key confirmation (`super-confirmation`) | Built | Two keys and a full slide, nothing typed (`Kit.confirmTwoKey`), on every reset and remove. |
| Locks on any element (`element-locks`) | Part | Every workspace tab, and every card or panel marked as lockable, can be locked from its right-click menu or the Locks page with one of six mixes of PIN, password and authenticator code. A locked element stays visible but does nothing (no clicks, keys, shortcuts or command palette jumps) until its own prompt is passed: five wrong tries, then a wait of one minute that doubles with each lockout, up to eight minutes. PINs and passwords are kept only as salted hashes in their own file, the authenticator secret sealed by the system, and the profile history leaves that file out. Just for fun, never security: deleting the app data folder removes every lock. Tab groups and appearance values cannot be locked yet. |
| Help desk for lockouts (`support-tickets`) | Part | Support Tickets is a pretend help desk on this computer. A ticket opens from a locked element's prompt, from the Locks page, or from Help and the command palette; each lock keeps one open ticket. The desk answers plainly or playfully (your pick) with the same way back in: removing the app data folder clears every lock. It shows that folder's exact path with Copy path, where the folder sits on Windows, macOS and Linux, and opens it in the file manager, which marks the ticket resolved. Tickets can be searched, selected, closed in bulk and exported as CSV. The desk never deletes anything and nothing is sent anywhere. Not built yet: deleting the folder from inside the app through the two-key confirmation. |
| Games that shorten a wait (`unlock-ladder`) | Built | While a lock waits after five wrong tries, its prompt offers Play to shorten the wait. The ladder has four rungs: name a dish from its picture (har gow, siu mai, char siu bao or egg tart), ten easy sums, hit three moles in a 30 second round, or wait out the clock. A wrong answer moves down a rung for the rest of that wait. Winning ends the wait and leaves one try: the PIN, password or code is still needed, used tries are not given back, and the waits keep doubling. The app's background service makes and grades every challenge, each used once and good for two minutes; the ladder can be used three times in any rolling hour. School mode leaves the dish rung out. |
| Built-in authenticator (`authenticator`) | Part | The Authenticator page keeps time-based codes (RFC 6238; SHA-1, SHA-256 or SHA-512, 6 to 8 digits, any period from 10 to 300 seconds) for any account, added from a pasted otpauth link or a typed base32 secret. It has search, groups, move up, rename, the code in large flipping digits with a countdown ring, Copy (the clipboard clears after 30 seconds), a peek at the next code and a check of this computer's clock that warns when it is 15 seconds or more off. Secrets are sealed by the system store and never reach the window. The list exports without secrets, or with them after the two-key confirmation; removing an entry asks for it too. Reading a QR picture, the clipboard picture or the camera is not built yet. |
| QR code for pairing (`qr-pairing`) | Built | Pairing an authenticator for a lock shows its setup address as a QR code drawn on this computer (the same QR maker as the website), blurred until Reveal, with the secret as grouped text, a copy that clears the clipboard after 30 seconds, and the algorithm, digits and period. The factor arms only after one current code is typed back. |
| Free, and never nagging (`honest-monetization`) | Built | Free, with nothing for sale and no nags. |
| The first account is the owner (`first-account-owner`) | Not for this app | Windows uses the local operating-system account. Hosted Glass creates one owner atomically on its first registration. Each installed instance has its own session name and data volume. The website runs a sample print-farm server on the First account owner example page, with real checks, PBKDF2 password hashing and a browser lock that lets exactly one of two registrations win. |

## Records and history

| Feature | In the app | Note |
| --- | --- | --- |
| Version history on your device (`local-history`) | Part | Settings keep a backup of the last saved state, and projects show their versions; no history of every change. |
| Export in every format (`exports`) | Part | G-code export, the melody picks file and the Melody creator file; lists do not export. |
| Select many, act once (`bulk-actions`) | Part | Multi-device selects all shown printers and pauses, resumes or sends to them; other lists do not. |
| Changelog (`changelog`) | Built | Help, What is new: every release made from the repository's history when the app is built (newest first, with a Latest badge), filter with the regex builder, change-type chips and a date range, Copy this view and Export this view as Markdown, and each change's commit opens in your browser. |
| Help that works offline (`offline-docs`) | Built | Help carries the repository's articles inside the app (147 today), grouped, searchable by title and text, with a breadcrumb, On this page, Related and three text sizes. Links between articles open in Help; web links open in your browser. Press F1. |
| Markdown shown as it should look (`rendered-provider-text`) | Built | One safe Markdown reader (app/ui/lib/markdown.js) draws Help and release notes as text nodes only: raw HTML stays visible as text, only https links stay links, pictures are named, not loaded, and a list shows what was not drawn as written. An empty note says so and nothing is made up. Emoji shortcodes and the blocked list each have a switch. |
| Toasts and a notification centre (`notifications`) | Part | Toasts in a corner and the bell in the top bar with an unread count; no centre that keeps every notice. |
| Dockable panels (`dockview-workspace`) | Built | Glass uses a pinned, locally bundled dockview for workspace panes. Drag or use the tab menu to split, float, group, dock or restore views. File tabs keep their own plate, camera and slice state. |
| Rich text editor (`rich-text-editor`) | Built | Project notes, from the Project page or the tab menu: rich text notes kept with each open project on this computer (the project file is never changed), listed newest first with search. Paragraph, heading, subheading and quote styles, bold, italic, underline, bulleted and numbered lists, links (https and mail only, opened in the browser with Ctrl or Cmd), tables, undo and redo, Ctrl+S and Ctrl+K. A word count and the caret's path. Saves two seconds after typing stops, or on demand. A spelling language, a full or minimal toolbar, a plain text label of up to 40 characters for each plate, and Paste from a web page, which keeps only words, headings, lists, tables, marks and safe links (scripts, styles, pictures and other links never come in; every paste does the same). Each note keeps its earlier versions, and one can be put back without losing the text it replaces. |

## Tools and hand-off

| Feature | In the app | Note |
| --- | --- | --- |
| File converter (`file-converter`) | Part | The tab menu's File converter (or the palette). Drop or pick a file: its type is read from its bytes (the first 4 KB and a ZIP directory), never its name, and the source is never changed. Converters by kind, each marked Ready or with the library it is missing. Working now: a 3MF project to STL (one file or one per object), OBJ, PLY or AMF; STL and OBJ repair (repeated and flat triangles dropped); Markdown and web pages to PDF with scripts and web requests off; PNG and JPEG, full or half size; ZIP pack and unpack; gzip; JSON and CSV both ways; the first sheet of an XLSX to CSV; text encodings with lost characters counted; line ends; Base64 and hex. What each result loses is shown before it runs, the output gets a new name instead of overwriting, every result is written to a temporary file, reopened and checked, then swapped in. A queue of two at a time with pause, cancel, search, filters and Show in folder, and a free space check first. Not here yet, shown as missing: STEP (OpenCascade), PDF split and merge, Word and OpenDocument (LibreOffice), WebP, HEIC and AVIF (libvips), audio and video (FFmpeg), RAR and 7z (7-Zip). |
| Base64 tools (`base64-tools`) | Built | The Base64 toolkit (plus menu, or the command Base64 toolkit): encode or decode text with the standard, URL-safe or MIME variant, padding, line length, strict decoding with the exact offset or lenient decoding that skips and counts, and UTF-8, UTF-16 LE, Latin-1 or Windows-1252 text. Import from a file or the clipboard; copy, save, copy as a data: URL or as a JSON record; check the round trip by SHA-256. A dropped file is streamed beside itself in pieces, with pause, cancel and undo, and never replaces a file. A history lists each step, with undo. Nothing leaves the computer. |
| Type generator and JSON editor (`quicktype-studio`) | Built | The tab menu's Type generator and JSON editor (or the palette): a JSON document edited as a tree (expand, collapse, edit in place, add a key, duplicate, delete, keyboard arrows), as text with the line and column of any error, split, or as a table of a list of objects with cells edited in place. A JSONPath filter, a shape lock that flags and can undo any change of type, a type picker for the selected value, and unlimited undo and redo with a history to jump back to. Types are generated as you type in TypeScript, Python, Rust, C#, Go, Kotlin, Swift, Java, JSON Schema and GraphQL, from the whole document or the selected node, with or without serializers, and every option has its own control with its default. JSON Schema, TypeScript or GraphQL can be the source instead. Copy or save the code. Nothing leaves the computer. |
| Virtual disk manager (`virtual-disk-manager`) | Part | Virtual disks page: lists VHD, VHDX and ISO files with their differencing chain and usage ring, creates new disks, converts VHD and VHDX by copying used blocks and comparing each one, and shows the diskpart lines for each action. Quick pack makes a VHDX from dropped files or folders (up to 256 GB, files under 4 GB, FAT32), reads it back and checks every file by SHA-256, and Express mode packs the moment files are dropped. Attach, detach, compact, resize and merge run diskpart with administrator rights on Windows only and have not been tried on Windows yet; no outside disk tool has opened the files made here. |
| Packing on a hosted machine (`remote-quick-pack`) | Not yet |  The website runs its pipeline on the On a hosted machine tab of the Virtual disk examples page, with real encryption, splitting and part checks and the hosted machine played in the browser tab. |
| Throwaway test machines (`test-vm-manager`) | Not yet |  The website shows it on sample machines on its Test machine examples page, and writes the real scripts that make a machine on VirtualBox or VMware Workstation and set up a lab domain controller. |
| Visual installer builder (`installer-builder`) | Not yet | The website's Tools page writes Inno Setup, NSIS and WiX scripts from a plan; building the installer stays in the app. |
| Web app builder (`docker-app-builder`) | Not yet | The deployment assistant can host Glass itself. Building unrelated web apps visually is a separate, unfinished workspace. |
| Minecraft server manager (`minecraft-server-manager`) | Not yet |  The website shows the manager working on sample servers on its Minecraft rule examples page and makes real start files; this app hosts no game server. |
| Minecraft whitelist approval (`minecraft-whitelist-approval`) | Not yet |  The website shows the rule working on a sample server on its Minecraft rule examples page; this app hosts no game server. |
| Minecraft world generator (`minecraft-world-generator`) | Not yet |  The website makes a real server.properties and a world plan from these settings on its Minecraft rule examples page; this app hosts no game server. |
| Local model manager (`ollama-suite`) | Not yet | The website's Tools page writes and reads Modelfiles; managing models through Ollama stays in the app. |
| API runner (`api-running-machine`) | Not yet | The hosted request examples can run in Postman. The desktop does not provide a general-purpose request workbench, scripts or a collection runner. |
| Open in your editor (`external-editor`) | Part | The Open in your editor page finds editors on PATH and in the usual install places, lets you add one, remembers the choice, and opens the project folder, the current file or the last G-code export, also with Ctrl+Alt+E. Checked on Linux with a stand-in editor; not yet tried with real editors on Windows or macOS, and the hosted app cannot start an editor. |
| Downloads handed to the browser (`download-handoff`) | Part | The Home update card names the release and its file before anything downloads. |
| Publishing to GitHub from the app (`forge-publishing`) | Not yet |  |
| Progress where it started, recovery where it broke (`progress-recovery`) | Part | The job queue shows active slices, waiting projects and retry or cancel actions. A failed slice pauses work behind it. Other operations do not all support recovery yet. |
| Drawing on pictures (`drawesome-drawing`) | Built | The Draw on pictures page (New tab on the rail, or Draw on the plate view in the command palette) draws on a picture you open, paste or drop, a capture of the plate view, or a blank board. Seven pens, line, arrow, box and ring, and an eraser that takes only the part it touches, each on a key; seven colours or any colour, width and opacity, Shift lock, a named stroke list you can search, rename and remove, Undo and Redo, three toolbar shapes, export to SVG or PNG at 1x to 3x, and Clear behind two keys and a full slide. It uses the website's drawing core, so both draw the same. Pictures and strokes stay in the window. Pen pressure was not tried with a real stylus. |

## Proof and captures

| Feature | In the app | Note |
| --- | --- | --- |
| A full list, checked by the build (`completeness-parity`) | Built | This list; `app/tests/app-features.test.cjs` fails when a feature board is missing from it. |
| Version and date on the first screen (`front-provenance`) | Part | Home shows the version, the time this copy was updated (the release build's stamp, or the newest commit in a checkout) with seconds and a named time zone, and the build commit, with What is new beside them. It says unknown rather than guess. Not yet: a switch to hide the commit. |
| Real captures, never mockups (`product-evidence`) | Part | Seven current Windows views have source and hash records in `docs/capture-inventory.json`. The historical archive identifies older examples. Other views still need new captures. |
| A recording of the built app (`screen-recording`) | Website | `tools/recording/record.mjs` films the app at a known commit on Linux; the film is in `docs/recording`, shown in the README and on the website's Recording page. |
| Built to match the design (`design-reference-parity`) | Part | Every built screen was compared with its board on 12 December 2026; gaps are listed in HANDOFF.md. |
| Design files in the repository (`design-folder`) | Built | Every board is in `design/`. |
| Nothing cut off at any size (`clipping-matrix`) | Part | Every screen looked at in both themes at 1440 by 900 and 1040 by 700 (`tools/screenshots/review.cjs`); not at every text size. |
| Public gallery of captures (`public-screenshot-gallery`) | Website | The website Screens page shows the app captures. |

## This website and links

| Feature | In the app | Note |
| --- | --- | --- |
| This website (`landing-site`) | Website |  |
| Works on a phone (`mobile-site`) | Website |  |
| Download button for a checked installer (`installer-download-button`) | Website |  |
| An article for every feature (`feature-articles`) | Website | Each feature has an article in `docs/features`, made from the website list and this file, with all five parts. |
| Fonts that ship with the website (`vendored-fonts`) | Built | The fonts are in `app/ui/fonts`; nothing loads from a font service. |
| A real picture when a link is shared (`shared-link-embed`) | Website |  |
| Website linked from the repository (`homepage-link`) | Website |  |
| Personal words stay behind sign-in (`vocabulary-unlock-boundary`) | Not yet |  The website locks a words file per tab with a PIN, password or security key, and its release gate scans every signed-out page for the words only you use (Settings, Words behind a lock). |
| Website as a desktop app for private repositories (`private-pages-app`) | Not for this app | The repository is public, so its website is hosted. |
| PDF edition for phones (`pages-pdf-edition`) | Website |  |

## Status reporting

| Feature | In the app | Note |
| --- | --- | --- |
| Status Hub (`status-hub`) | Website | The website publishes the project's status report as status.json with a Status page; the shared Status Hub is a separate project. |
| Status in Discord (`discord-status-bridge`) | Not yet | The website's Tools page builds the Discord message from the published status.json and checks it against Discord's limits; the bridge in the Status Hub posts. |
| Alarm messages (`panic-webhooks`) | Not yet | The website's Tools page builds the fixed alarm message, runs the fail-closed guards on your destinations and simulates the dispatch order; the Status Hub sends. |
| Status on a Tidbyt display (`tidbyt-displays`) | Not yet | The website's Tools page draws the 64 by 32 status frames, plays them and saves them as a looping GIF it checks against the size limit; frames stay suspended. |

## Build and install

| Feature | In the app | Note |
| --- | --- | --- |
| Build scripts (`build-entrypoints`) | Built | `build.bat` and `build-installer.bat` at the top of the repository. The website's Tools page plans the command and its steps; it runs nothing. |
| One command to build and run (`fresh-build-run-command`) | Built | The build assistant installs what is missing, builds and starts the app (`tools/build-assistant`). |
| Setup wizard in the terminal (`interactive-setup`) | Part | The build assistant is a guided window, not a terminal setup. The website's Tools page asks the same questions and gives the command. |
| Fetching what a build needs (`dependency-fetcher`) | Built | `download-dependencies.bat`, and the build assistant fetches its tools. The website's Tools page checks a download or receipt against the pins. |
| Everything bundled, works offline (`bundled-dependencies`) | Part | The build assistant carries the source; tools and packages still download on first build. |
| Windows installer (`squirrel-installer`) | Built | The release packages a Squirrel.Windows setup (`.github/workflows/release.yml`). The website runs the release checks with real hashes on a sample release or your own release files on the Windows installer release check page. |
| A command on PATH after installing (`install-on-path`) | Part | Windows setup adds one bambu-studio-glass launcher to the user PATH and uninstalling removes only that entry (`app/squirrel.cjs`). The command opens 3MF, STL, OBJ and G-code files, `--plate N` shows that plate of a project, `--printer NAME` picks a saved printer, and `--version` and `--help` print and quit. A second start hands its files to the window already open. Preferences, General, Command line shows the command, an example to copy and the PATH entries with the one setup added marked; it never changes PATH. Checked on Linux: `--version`, `--help`, a wrong option and the hand-over to a running window. Not yet tried on a Windows install, so the PATH edit and the console output there are unchecked. The website runs the same PATH and argument rules on a sample PATH with a sample terminal on the Command on PATH example page. |
| A local build can publish a release (`local-installer-release`) | Part | The installer script prepares a source-bound release with checksums and publication controls. The local verification used --no-publish to avoid duplicating the automatic release. Full publication from the local script remains unverified. |
| Signing only where it is required (`self-signing`) | Not yet |  |
| Automatic updates (`auto-updates`) | Part | A running installed copy can offer a newer build and verify its installer. The upgrade from 0.1.186 to 0.1.244 used the installed updater with a verified package. Background installation and independent rollback tests remain open. The website keeps each new build by itself when Read offline is on and shows a ready banner with Reload to use it and Later. |
| App icon (`app-icon`) | Built | The emerald printer icon ships in ten sizes in the Windows installer, launcher and program. Installed shortcuts select the updated launcher. The browser manifest includes its own size variants. The website's Tools page shows every frame of the shipped icon and packs a picture into an icon in the browser. |

## Releases

| Feature | In the app | Note |
| --- | --- | --- |
| A release on every push (`release-workflow`) | Built | Every push to main builds and publishes a release when its checks pass. The website's Tools page shows what each push or run by hand starts, read from the workflow files. |
| Build times in release notes (`release-timing`) | Part | Help, Notes shows each kept release's build time from its release notes: how long it took, when it started and finished, and a bar against the longest kept build. The list and What is new say "built in" beside each release. How long each part of the build took is not shown, because the release notes give the total only. |
| Line counts in releases (`release-line-counts`) | Website | The website counts lines of code at each release commit with git and shows them on Changes and Download; `scripts/release-lines.mjs` writes the count into the release notes, first seen on v0.1.171-ci.171. |
| A dim sum photo in each release (`release-dim-sum-photo`) | Built | Help, Notes opens each kept release with its dish photo, taken only from the public dim sum catalogue named in its release notes and kept on this computer after the first time, with a small photo beside each release in the list. A release with no photo shows No picture and the reason, never a made-up one. School mode leaves the photos out. |
| Dim sum code names (`dim-sum-code-names`) | Built | Help, Notes names each kept release by its dish in English and Cantonese, with jyutping once the catalogue is kept, and What is new puts the dish beside each version. Home shows this copy's code name when its release notes are kept, and a press opens them. The dim sum surprise draws from the same dishes. School mode shows the plain version name. |
| Build machines that set themselves up (`ci-bootstrap`) | Part | The release machines install what they need; the release publishes only after its start check passes. The website's Tools page lists what each job installs first and its steps. |
| Choosing a build machine (`runner-selection`) | Not yet | The website's Tools page lists the fixed machine each job asks for. |
| Encrypted builds on public machines (`encrypted-public-builder`) | Not yet |  |
| A drumroll when the build service is turned off (`ci-disabled-drumroll`) | Website |  |

## Repository records

| Feature | In the app | Note |
| --- | --- | --- |
| A README with tabs (`tabbed-readme`) | Website | The README starts with a row of links to its sections, kept current by `node site/readme-tabs.mjs`; the website shows the same sections as real tabs. |
| How long a person would have taken (`human-time-estimate`) | Website | Release cards on the website show a basic COCOMO estimate from the line counts; `scripts/release-lines.mjs` writes it into the release notes, first seen on v0.1.171-ci.171. |
| A clean copy of the instructions (`sanitized-instruction-copy`) | Not yet |  The website shows the sanitized instruction mirror: an invented private source beside its generalized copy, the real AGENTS.md and README.md, the wording rules lock checked in the browser and a leak scan with a simulated missed detail (Instruction mirror page). |
| Wording rules in AGENTS.md (`agents-md-vocabulary-block`) | Built | AGENTS.md says which words may appear in public files. |
| A lock on the wording rules (`vocabulary-hash-lock`) | Built | `wording-rules.lock.json` locks the wording rules section of AGENTS.md; `scripts/wording-lock.mjs` checks it in the Release workflow, the website build and the optional pre-push hook. |
| The roadmap is a real checklist (`roadmap-checklist`) | Built | ROADMAP.md is ticked only for checked work. |
| One Markdown file per feature (`feature-docs`) | Built | `docs/features`, one article per feature. |
| Request collections (`postman-collections`) | Built | The master index in `docs/api` links the hosted Glass and door monitor collections. The hosted fixture exercises first registration, sign-in, CSRF handling, files, events and local profile actions. The default run is read-only. |
| Wiki and website kept current (`wiki-pages-sync`) | Part | The website is rebuilt from the repository on every push, and the wiki pages in `docs/wiki` are made from the same files by `site/wiki.mjs`; GitHub's own Wiki tab is turned off for this repository. |
| Hand-off record (`handoff-record`) | Built | HANDOFF.md. |
| Closeout prompt (`closeout-prompt`) | Built | CLOSEOUT_PROMPT.md. |
| Discussions as a running record (`discussion-records`) | Not yet |  The website keeps the running record itself on its Discussion records page, rebuilt from git each build: an announcement per release, a progress record per roadmap section and one record per feature found by its id. GitHub Discussions are not turned on. |
| Project board (`project-board`) | Not yet |  The website shows the roadmap as a project board linked to the repository: To do, In progress and Done, each done card with the commit that ticked it (Project board page). |
| Repository operations card (`operational-skill`) | Built | `docs/operations.md`, one page on how to work in this repository. |

## Shared rules and other projects

| Feature | In the app | Note |
| --- | --- | --- |
| README prompt banner (`readme-prompt-banner`) | Not for this app | A rule for the shared rule book, not this app. |
| Single-file editions (`single-file-editions`) | Not for this app | A rule for the shared rule book, not this app. The website makes this project's docs as one Markdown file and one self-contained web page, beside the phone PDF, on the Docs page; the shared rule book itself is not here. |
| Project memory folders (`project-profile`) | Not for this app | A rule for where a project keeps notes, not a feature of this app. |
| Roblox model catalogue (`roblox-model-catalogue`) | Not for this app | For Roblox games. |
| Roblox visual realism (`roblox-visual-realism`) | Not for this app | For Roblox games. |
