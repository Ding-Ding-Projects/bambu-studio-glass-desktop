# Screen map and required-feature boards

These are Claude Design boards for the move of Bambu Studio to this desktop app: 15 screens of the app and one board for each of the 136 required features. They are designs only. Nothing on a board is built, verified or shipped because it is drawn here, and controls that do nothing are labelled "Static preview" on the board.

The four boards one folder up (`Main`, `Preview`, `Settings`, `BuildAssistant`) are the earlier boards and are unchanged.

## How the boards are organised

- 151 boards in 7 canvases, one folder per canvas. Each folder holds its `canvas.json` (pages, frames, notes) and one `.dc.html` file per board.
- The feature boards are split over six canvases with one board per page, so a page opens quickly. Each feature page is named for its tool. A link from one board to a board on another canvas is switched off and says so in its tooltip.
- Every page name is numbered and says what the page holds: a feature page carries the name of its one tool, and its label note says which feature category it belongs to. A label note to the left of each page repeats its number, its name and its boards, and the first page of each canvas lists every page of that canvas. Screen pages with more than one board also carry a title note above the row.
- Every board has Tweaks for the accent colour, the theme (dark or light) and motion (full or reduced), and its own sticky note to the right of the frame. The sticky note text is repeated in the tables below.
- Motion is marked per board as dramatic (a full-screen moment on success or failure) or normal. Every board has a reduced-motion path.

## Rules the boards follow

- Material Design 3 with glass surfaces, heavy motion, and a dramatic animation where a task succeeds or fails.
- Wording: the AMS is always shown as "Ink Dispenser" and filament is always shown as "Ink". Setting keys such as `filament_density` keep their real names because profile files use them.
- The main button of a view has a glow and a moving sheen (the "shiny highlight"). The owner asked to keep it. 124 of the 151 boards use it.
- Every dropdown opens with a filter field. Every filter field and search bar carries its own regex builder toggle inside the field, at its trailing end, as a flush round icon button with no box around it. Every list or panel has its own search.
- Buttons carry a Material icon before the label: 3155 of the 3232 buttons and button-styled links on the boards. The 77 without one are colour swatches, single-character keys (regex tokens, plate and step numbers, day letters) and list rows, picture tiles and cards with their own inner layout. Segmented choices and dropdown options show a check on the picked one, and each right-click menu item has a leading icon.
- Controls are flush: no boxed outline on icon buttons, steppers or single-character keys.
- Right-click menus on elements, including "Edit appearance" and "Lock this element". Frameless window with a custom title bar, tabs docked on the left, a command palette on `Ctrl+Shift+F`, an accessibility entry, two-key confirmation for destructive actions, toasts.
- Two-key confirmation never asks the user to type anything: two separate turn keys arm it, then a full-range slide confirms, with Emergency exit, Escape or Back always there. The motion grows with the slide: glow, tremor, sparks and a red edge rise in four steps, and a reduced-motion preview shows the calm version.

## What was and was not checked

- Checked by script: every board parses, uses only the shared kit's animation names, and no frame overlaps another on its canvas. Board files on disk match the frames listed in each `canvas.json`.
- Not checked: how the boards look. They could not be rendered where they were made, so fit, clipping and motion were judged from the source and by arithmetic only. "Ink Dispenser" is longer than the label it replaced and may crowd small chips. The icons were added to the buttons by a script pass that trims the side padding, so a button grows by about 4 to 11 pixels; whether every row still fits was not checked board by board.
- The motion follows the principles of the Stageshow skill's motion reference, which was read but not installed.
- Each board was written by a separate drafting pass and then checked and assembled; the wording change to Ink Dispenser and Ink was applied to all boards afterwards by script.
- The `Melodies` and `MelodyCreator` boards were added after the others, from the source fork's user guides and its melody picker design note. The fork's code was not read for them.

## Known gaps to fix before building from a board

- All sample data is invented: printers, jobs, file names, times, versions, device codes and the like.
- The kit loads fonts from Google Fonts, while the landing-site and vendored-fonts boards say the site uses no hosted fonts. The built app and site must bundle their fonts.
- Some boards on GitHub Pages and links show an invented repository owner and address (`studio-glass/bambu-studio-glass`, `glass.example.org`). Use the real ones when building.
- The release boards' note says it is unknown whether the repository is private. It is public.
- The Cantonese copy on the language boards has not been reviewed by a speaker.
- `setup.bat` on the interactive-setup board is an invented script name; this repository's entry points are `build.bat` and `build-installer.bat`.
- The focus-modes board carries one note marked "Proposed" that is the drafter's own idea, not a requirement.
- The dim sum roll sequence on the code-name boards is sample data.
- `FeatDiscussionRecords` and `FeatProjectBoard` have no right-click menu. A few small fixed diagrams have no local search.
- `FeatRegexSearch` and `FeatRichTextEditor` use a `<textarea>`; `FeatUpdateComingSoon` and `Problems` use CSS `color-mix()`; `FeatMaterialDesign`, `FeatLiveCharts` and `Calibration` use loop and condition tags inside `<svg>`. None of these was proved in the canvas viewer.
- `Melodies` shows that the picks are kept for the next project and offers Import, Export and Undo import for them. The owner asked for all of that; it is not in the source fork. The file name `melody-picks.json`, its format and where the picks are stored are not decided.
- `Melodies` shows 38 tunes and nine print stages as a sample. The source fork's own pages give two different totals: 283 tunes across 18 stages in its README, and 312 across 19 in its catalogue page. `MelodyCreator` shows at most six steps where the fork allows 256, and its G-code block is a fixed sample from a stock start tune.
- The regex strip may spill past some narrow cards. A few buttons in `Project` are not wired. `Preferences` leaves out "Clear saved printer access codes". `Parameters` shows at most 8 rows per section. `FeatCleanMessReminder` shows the catalogue's two sentences as written.

## Canvases, pages and boards

### Bambu Studio Glass desktop: full screen map

Folder: `screens/`. 107 links to boards on other canvases are switched off.

#### 1. Move map (`map`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Main.dc.html`: The move in eight stages | `Main` | dramatic: the route draws itself in, stage nodes pop in one after another, a glowing marker travels the route, the picked stage pulses and the catalogue bars grow | accent, theme, motion | The map of the move from the native fork to the desktop web app: eight stages on one route, smallest first, each with its size, what it takes, when it is done and the boards that cover it. Pick a node or use the arrows. Stage 7 now counts the shared catalogue of 136 required features the new app owes, almost none of which exist in the new shell yet. Status lines describe the plan, not finished work. |

#### 2. Home (`home`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Home.dc.html`: Home | `Home` | dramatic: tiles rise in a stagger, project models float, the print and build bars flow, and publishing the update zooms in a check with burst rings, a glow and a toast | accent, theme, motion | The first screen with no project open: recent projects as rich tiles with their printer, time, weight and ink, quick starts, the printers on the network and an update notice with its build stages. Try the project search, the All, Pinned and This week views, the update tabs and Show the published state. All data is sample data; nothing here is built yet. |

#### 3. Prepare and Parameters (`prepare`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Prepare.dc.html`: Prepare workspace | `Prepare` | dramatic: models float over the plate, the selection outline marches, the Properties dock widens smoothly for All process settings while its rows rise in one after another, and Slice plate runs a flowing progress bar, a scanning layer line and ticking steps, then a success burst with confetti and the time, grams and layers | accent, theme, motion | The main workspace: the object list with its search, the build plate with floating models and glass toolbars, and a Properties dock beside the 3D view. The dock shows the printer, ink and process presets with the key settings; All process settings opens every process setting inside the dock, with its own search, while the 3D view stays in view and simply narrows. The separate Parameters page stays for the full editor. Try Slice plate for the slicing moment, change layer height, infill, walls or supports and slice again to see the result follow, switch the dock to All process settings and search it, pick objects and plates, and open the right-click menu. The 3D stage is a drawing; no engine or WebGL scene behind it is built yet. |
| `Parameters.dc.html`: Process parameter editor | `Parameters` | normal: rows rise in a stagger, changed markers pop and pulse, difference chips slide in, estimate bars grow and the saved toast slides in | accent, theme, motion | The full parameter editor for process, ink and printer presets: sections with their own filter, one search across every parameter, and each setting as a slider, stepper, switch or dropdown with a one-line explanation and where its default comes from. Change a value to see its changed marker and reset button, then compare against another preset in the strip below. Values and estimates are sample data; the editor is not built yet. |

#### 4. Preview (`preview`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Preview.dc.html`: Preview: sliced layer view | `Preview` | dramatic: Play print stacks every layer in order with a rising scan plane and a filling slider, then a completion chip zooms in; legend rows rise in turn, chart bars grow, nozzle glow pulses, travel moves march | accent, theme, motion | The sliced result of plate 1 as a layer view that builds up as you drag the vertical layer slider; the move slider walks the nozzle along the current layer. Try Colour by, the line type switches and their search, Only the current layer, and Play print. Design only: the drawing and the numbers are sample data, and none of this is built yet. |

#### 5. Device and Send print (`device`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Device.dc.html`: Device: live printer control | `Device` | dramatic: Simulate failure shakes the board, pulses a red border three times and drops in the alarm with recovery actions; otherwise the toolhead sweeps at the chosen speed, a scan line crosses the camera, live dots pulse, progress and the feeding slot flow, sparklines draw in, the fan spins with its setting; Stop opens a two-key panel whose keys twist and glow while turned and whose slide throbs, sparks, trembles and reddens more the further it goes, then flashes and opens the lock; reduced motion keeps the same states still | accent, theme, motion | Live control of one printer: camera, job progress, temperatures with targets and short history, speed, part fan, Ink Dispenser slots and the chamber light. Try the printer dropdown, the steppers, Pause, Stop (turn both keys in the panel above Stop, then slide the whole way) and Simulate failure for the alarm state. Design only: the camera is a drawing and every reading is sample data; nothing talks to a printer yet. |
| `SendPrint.dc.html`: Send print job | `SendPrint` | dramatic: Send shows an upload bar, then burst rings, confetti and a zooming check with Sent to the printer, and a toast slides in; the dialog rises in, route dashes march, the plate preview floats, a blocked Send nudges the status line | accent, theme, motion | The send dialog over a dimmed Prepare screen: pick the printer and connection route, map each ink to an Ink Dispenser slot, set the pre-print checks, then Send. Try a slot that does not match, turning off the Ink Dispenser, the offline A1 mini, and Send for the sending and success moment. Design only: nothing is sent and the sizes and times are sample data. |

#### 6. Melodies and Melody creator (`melodies`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Melodies.dc.html`: Print melodies in Send print job | `Melodies` | normal: the previewing tune shows moving level bars, a changed stage gets a pulsing dot, Slice again brings a zooming check and a toast; cards rise in and the main button carries the sheen | accent, theme, motion | The tune list from the source fork's Send print job: search, filter by print stage and collection, preview a tune on the computer, and choose it for its own stage. Changes wait on the right until Slice again applies them together. The picks are kept on the computer, so a new project starts with them, and Import and Export move the picks through a file; the owner asked for both, and they are not taken from the fork. Try the play button, Use for, the Silent button on a stage, a seasonal theme, Import with Undo import, Export and Slice again. Design only: the 38 tunes and nine stages are a sample of the fork's catalogue, no sound plays, no file is read or written, and nothing is sliced. |
| `MelodyCreator.dc.html`: Melody creator | `MelodyCreator` | dramatic: bars redraw as steps change, a playhead sweeps the melody during preview, a refused action nudges the status line, a toast slides in after Play on printer; in Stage melodies a set stage's tick spins in and its row flashes, the progress bar springs to the new count, Random rows carry a moving sheen and a turning icon, and Preview next slice spins the dice icons while each new tune drops into place | accent, theme, motion | The source fork's Melody creator as one workspace: name a tune, start from a preset, edit each step's three voices, type quick notation, preview it and play it on a printer. Beside the steps, Stage melodies is a checklist of the nine print stages: a tick shows which stages have a melody and which tune, Set a melody puts the open melody on that stage in one press, and Random gives that stage a different tune at every slice; the owner asked for the checklist, the quick button and Random, and they are not taken from the fork. Try ticking and unticking a stage, Set a melody, Random and Preview next slice, the stage search, then the note and duration steppers, the volume slider, Quick notation with Replace steps, the step buttons, and Play on printer with each printer. Design only: no sound plays, nothing is sent, the G-code block is a fixed sample from a stock start tune, and the meaning of the M1006 parameters is not confirmed on a printer. The stage picks and random tunes are sample data and nothing is sliced. |

#### 7. Multi-device (`multi`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `MultiDevice.dc.html`: Multi-device: printer farm | `Multi-device` | dramatic: staggered tile entrance, parts grow and heads sweep, flowing bars and pulsing live dots; Play finish bursts rings, a zooming check and confetti on Farm 02; Simulate jam shakes Farm 04 with a red alarm pulse | accent, theme, motion | The printer farm as live glass tiles: state, job, flowing progress, time left and a moving print head per printer, with a tiles or list view, search, state and model filters, bulk pause, resume and send on the selected printers, and the queue of waiting jobs. Try ticking tiles, the bulk buttons, the filters, then Play finish and Simulate jam in the queue panel. Design only: no printer is contacted and nothing here is built. |

#### 8. Project (`project`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Project.dc.html`: Project page | `Project` | normal: cover scene floats in, plates float with parts rising onto the plate, staggered rows and cards, a drawing version line, toast on save | accent, theme, motion | The project page for Hinge bracket set.3mf: a live cover, description and provenance line, the print profile with its time and ink, and sub-tabs for plates, the bill of materials, attached files and pictures, and versions, each with its own search. Try the cover switch, the profile dropdown, the sets stepper in the bill of materials, a file's more button and Save as new version. Design only: nothing is read from or written to a real 3MF. |

#### 9. Calibration (`calibration`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Calibration.dc.html`: Guided calibration | `Calibration` | dramatic: pattern strokes draw in row by row, scan line and live dots while printing, flowing step bar, the pick marker springs between lines; Save plays burst rings, a drawing check, a zooming value and confetti | accent, theme, motion | Guided calibration: pick a kind on the left, step through preset, test print, result and save. The test pattern is drawn per kind, and the result step offers a line slider, a fine adjust stepper and a suggested-line switch; history and a K value trend sit on the right, each list with its own search. Try moving the slider, then Next and Save to play the saved moment. Design only: no test print, camera scan or preset write happens. |

#### 10. Preferences (`preferences`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Preferences.dc.html`: Preferences | `Preferences` | normal: rail and cards rise in, rows re-stagger on every category change, the header icon floats, the saved dot pulses, the preview blur and scale ease, toast slides in | accent, theme, motion | Settings as a glass workspace: nine categories on the left with a search across every setting, and rows with real switches, house dropdowns, sliders and segmented choices. Each row explains itself and says where its value came from; once you change it, the row shows the old default instead. Try the Language dropdown, the Motion choice and the Glass blur slider and watch the live preview. Design only: nothing here is built or saved. |

#### 11. First start (`firststart`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FirstStart.dc.html`: First start | `FirstStart` | dramatic: steps slide in with a blur, the stepper line and progress bar grow, current step halo pulses, welcome scene floats and draws, region pin flies, finale has burst rings, a zooming check and falling confetti | accent, theme, motion | The first-run flow as a full-window welcome: six steps on a vertical stepper whose line fills as you go, from welcome through region, terms, printers and the network plug-in choice to a finish. The terms are shown for the owner to read and accept with their own tick; Continue will not pass the terms step without it. Try the region dropdown (the pin flies across the globe), the printer search and tiles, the plug-in cards, and Finish setup for the finale. Design only: nothing is installed, downloaded or saved. |

#### 12. Problem states (`problems`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `Problems.dc.html`: Problem states | `Problems` | dramatic: rows stagger in, status dots and open-edge markers pulse, connection dashes march, the rollback arc draws; the alarm washes the window red, shakes the dialog, pulses an alarm glow and bursts rings; the two keys twist and glow while turned, ARMED stamps in, and the reset slide throbs, sparks, trembles and reddens harder the further it goes, then flashes and opens the lock; reduced motion keeps the same states still | accent, theme, motion | Four problem states in one place: a slicing error, a lost printer connection, a failed upload and an update that failed and rolled back. Each row opens to say what happened, what was kept and how to recover, and the focus panel shows the problem with its own event log. Mild cases answer with toasts; Show full-screen alarm plays the full-window failure with a two-key confirmation (turn both keys, then slide the whole way, nothing to type) before Discard and reset. Design only: the errors, files and recovery actions are sample data, nothing is built. |

### Bambu Studio Glass required features 1: language and look

Folder: `features-1-language-look/`. 354 links to boards on other canvases are switched off.

#### 1. Resume label (out of scope) (`req-language-job-experience-document-label`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatJobExperienceDocumentLabel.dc.html`: Employment resume label: out of scope here | `job-experience-document-label` | normal: orbiting badge ring, label swaps rise in, scan line sweeps the workspace list, the result stamp lands with burst rings | accent, theme, motion | This rule renames Resume to employment resume in job-related apps only. Bambu Studio Glass has no job workflow, so the board shows the rule in an example job app and states plainly why it does not apply. Try the wording switch, the language dropdown and the scope check button. Nothing here is built or verified; the scope check is an illustration. |

#### 2. Language modes (`req-language-language`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatLanguage.dc.html`: Language modes: English, Cantonese, bilingual | `language` | normal: rows re-enter in a stagger on every mode change, the preview width eases, live dot pulses, the slice button glows | accent, theme, motion | The language setting with its three modes and a live preview of the Prepare settings panel. Switch modes, pick a bilingual layout, and drag the preview width below 520 px to see the narrow fallback. The string table shows separate wording files and the English fallback for a missing translation. Design only; the Cantonese wording is sample copy, not reviewed. |

#### 3. Funny levels and emoji (`req-language-funny-emoji`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatFunnyEmoji.dc.html`: Funny levels and the dialog emoji switch | `funny-emoji` | normal: dialogs rise in with a spring and replay on demand, body text swaps in, faces bob gently | accent, theme, motion | Two independent funny-level sliders (English and Cantonese, 1 to 5, shipping at 5) and the switch that adds one drawn face beside a dialog title. Pick a message category, move each slider and watch the voice change while the highlighted facts stay identical. Faces are drawn shapes, never in buttons or labels. Sample copy only; nothing is built. |

#### 4. Personal vocabulary (`req-language-personal-vocabulary`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatPersonalVocabulary.dc.html`: Personal vocabulary upload in settings | `personal-vocabulary` | dramatic: the upload zone glows while a file is applied, a refused file shakes; Clear vocabulary opens a two-key panel beside it whose keys twist and glow while turned and whose slide throbs, sparks, trembles and reddens more the further it goes, then clearing flashes, opens the lock and sweeps the preview back to the original wording with a toast; reduced motion keeps the same states still | accent, theme, motion | The settings control for a local JSON word list that swaps product words for a person's own, with invented sample words such as print shown as bake. Switch between no file, loaded and refused states, search the word list, flip original and applied wording, and clear with two turn keys and a full slide, nothing to type. Design only: no file is read and no validation runs. |

#### 5. Vocabulary file drop (`req-language-vocabulary-drop-apply`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatVocabularyDropApply.dc.html`: Drop a personal-vocabulary file onto the window | `vocabulary-drop-apply` | dramatic: headline zooms in through blur with burst rings and confetti, reduced motion swaps in a calm card, a refused drop pulses the stage red and shakes the toast | accent, theme, motion | Dropping a word-list JSON anywhere on the window applies it at once with a short full-window celebration whose only text is the file's own headline, or Personal wording applied when it gives none. Pick a sample file and press Drop: the valid ones relabel the panel (print becomes bake), the broken one is refused with a red pulse and nothing changes. Try reduced motion and the sound switch. Design only; no drop handling is built. |

#### 6. School mode (`req-language-school-mode`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSchoolMode.dc.html`: School mode, shared across apps | `school-mode` | dramatic: turning it on sends a staggered ripple through each running app, the PIN dialog springs up, rows re-enter in a stagger | accent, theme, motion | One renamable switch kept in a shared local record: on forces English and treats Cantonese, bilingual, funny levels, personal vocabulary and optional extras as not installed. Rename it, search the affected list, flip it off (the PIN dialog appears) and back on to watch the change ripple through three running apps. It says plainly it is a comfort lock, not security. Design only; no record or PIN check exists. |

#### 7. Narrator and voices (`req-language-narration`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatNarration.dc.html`: Spoken narrator and voice pickers | `narration` | normal: equaliser bars pulse while a sample plays and flatten when quiet or yielding, queue rows rise in a stagger | accent, theme, motion | Narration settings: off by default (shown on here), English, Cantonese or both spoken one after another, a voice picker per language with Choose automatically and the voice really in effect beneath it, plus rate and pitch. Try the network-only Cantonese voice, the screen reader switch and the queue search, which shows debounce, rate limits and problems that are never skipped. Voice names are examples; nothing is built. |

#### 8. Action sounds (`req-language-action-sound-effects`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatActionSoundEffects.dc.html`: Action sounds with a Settings switch | `action-sound-effects` | normal: staged entrance, waveform bars pulse on the previewed cue, level meter rises, rows sweep in during the cue check, speaker shakes when audio is missing | accent, theme, motion | Shows the Settings surface for short action cues: one switch that turns every cue off, volume, quiet-hours handling and the cue map with a visible signal for each sound. Sound is drawn as waveforms and level meters; nothing plays. Try Preview on a row, the main switch, the cue style, Simulate no audio device and Run cue check. Design only: no cue is recorded or wired yet. |

#### 9. Scheduled settings (`req-language-scheduled-settings`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatScheduledSettings.dc.html`: Scheduled and external settings sources | `scheduled-settings` | dramatic: timeline lanes grow in, live now marker pulses, source card shakes and glows red on a simulated failure, warning toast | accent, theme, motion | Shows schedule rules for appearance and language values, a week timeline with cross-midnight rules, and a source per rule: local data, an HTTPS API or a Home Assistant entity. Try picking rules, weekday chips, the time fields, the source switch, the refresh stepper and Simulate source failure, which falls back to the base setting. Design only: no schedule engine, API client or credential storage exists yet. |

#### 10. Rename the app (`req-language-display-name`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDisplayName.dc.html`: Renaming the app | `display-name` | dramatic: the new name blurs and zooms into every surface at once, burst rings on the title bar, the new history entry slides in, toast | accent, theme, motion | Shows the display-name setting with a live preview of every place the app introduces itself, a one-action reset, the append-only history and the identity values a rename never touches. Type a name, Apply it, then Reset to shipped name, and check the Unchanged tab. Design only: no rename, history store or diagnostics path exists yet. |

#### 11. ADHD modes (`req-language-adhd-modes`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatAdhdModes.dc.html`: ADHD modes | `adhd-modes` | normal: staged entrance, plate objects bob until Low stimulation stops them, halo on the one action Focus keeps, step and time chips rise in | accent, theme, motion | Shows five separate modes, each off by default, beside a live preview of the Prepare workspace that changes as each mode is switched. The still frame has Focus and Time awareness on. Try every switch alone and together, the Windows reduced motion switch and the time display dropdown. Design only: the School and Kids mode interplay is a proposal, and none of this is built. |

#### 12. Dim sum surprise (`req-language-dim-sum`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDimSum.dc.html`: Dim sum surprise | `dim-sum` | dramatic: the card flies in with a blur and tilt, burst rings and rising steam, auto-dismiss ring counts down, the roll number pops, the Settings note shakes | accent, theme, motion | Shows the launch surprise: a small card that names one dish in English and Cantonese with its picture, without blocking Home or taking focus. Try Simulate a launch with the condition chips on and off, the launch log filter, and the Settings switch that turns itself back on. The roll sequence is sample data and the pictures are drawn sample art; nothing is built yet. |

#### 13. Dim sum picture source (`req-language-dim-sum-photo-source`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDimSumPhotoSource.dc.html`: Public dim sum picture source | `dim-sum-photo-source` | dramatic: a dot travels the allowed route, connectors march, a missing row pulses red and the unavailable icon shakes, scan line on the repository check, warning toast | accent, theme, motion | Shows the single public route for dim sum pictures, from the catalogue's published release assets to the app data cache, beside the routes that are not allowed. Pick a catalogue entry, change the release, open a row menu, Simulate missing asset to see the unavailable state, and run the repository check. Design only: entries, sizes and check results are sample data, and pictures are drawn sample art. |

#### 14. Material Design 3 (`req-look-material-design`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatMaterialDesign.dc.html`: Material Design 3 conformance | `material-design` | normal: staged entrance, marching outlines around components, label chip pops in, guard card shakes when a stray element appears | accent, theme, motion | The Prepare workspace with an inspect overlay: every part is outlined and listed with the Material 3 primitive behind it, and ink colours on the plate are marked as data, not chrome. Pick a row to outline it, filter the inventory, switch surfaces, and simulate a stray plain button to see the guard turn red. Design only: the inventory and the guard are not built. |

#### 15. Window and workflow navigation (`req-look-workflow-navigation`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatWorkflowNavigation.dc.html`: Workflow navigation and window chrome | `workflow-navigation` | normal: staged entrance, the small window slides and scales between normal, maximized and minimized, destination content slides in on arrival, menus pop in | accent, theme, motion | The Device workspace split into separate destinations instead of one long page, with back, forward and a more-actions menu, above a small model of the frameless window whose minimize, maximize, restore and close (with a save prompt) all work. The checklist on the right fills in as each control is tried. Design only: the real title bar and navigation are not built. |

#### 16. Motion and reduced motion (`req-look-motion`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatMotion.dc.html`: Motion and the reduced-motion path | `motion` | dramatic: sample transitions loop, play once or stay still by setting; install success bursts rings, zooms a check and drops confetti; install issue shakes with a red alarm glow | accent, theme, motion | The Motion page of Preferences: choose Full, Reduced or Follow Windows, add Low stimulation, change speed, and watch the six sample transitions switch to their calm or reduced path, with their state always written in text. The two buttons play the full-screen install success and install issue moments, which appear without movement when motion is reduced. Design only: none of the motion system is built. |

#### 17. Live print charts (`req-look-live-charts`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatLiveCharts.dc.html`: Live print charts | `live-charts` | normal: the line draws in, the newest segment and live dot pulse at the right edge, the progress bar flows; reduced motion snaps the line and stops the pulse | accent, theme, motion | The Device workspace while Hinge bracket set.3mf prints: a large live chart for nozzle, bed, flow, speed or fan with a gradient fill, a pulsing live edge, a value badge and a scrub crosshair, plus small live cards for every series. Change the series, the time window, scrub with the slider, and step through the honest loading, paused, stale and empty states. Readings are sample data; nothing is connected to a printer and the chart is not built. |

#### 18. Clean-up reminder (`req-look-clean-mess-reminder`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatCleanMessReminder.dc.html`: Clean-up reminder every 3 hours | `clean-mess-reminder` | normal: the notice rises in softly after the workspace, its bell rings twice and settles, a toast slides in after each action | accent, theme, motion | The Prepare workspace with the clean-up reminder as a small notice in the corner, carrying the exact two sentences the catalogue asks for, beside its settings: on or off, how often (never more than every 3 hours), quiet hours, sound, and a log of today's reminders across two windows and a restart. Try Done, Remind me in 1 hour and Turn off. Design only: no reminder timer exists yet. |

#### 19. Update coming soon (`req-look-update-coming-soon`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatUpdateComingSoon.dc.html`: Update coming soon | `update-coming-soon` | dramatic: running bars flow, the spinner turns, log lines slide in with a blinking caret; Simulate publish bursts rings, zooms the rocket and drops confetti | accent, theme, motion | The Update coming soon page while build 1187 is made: build facts, a segmented whole-run bar, every GitHub Actions job with its steps, state chips and bars, what the build will contain, and a live log of the running step. Switch to the failed, offline and unknown states, expand jobs, and press Simulate publish for the update landed moment, which offers to install only when you close the app. Sample data; nothing watches a real build and nothing installs. |

#### 20. Appearance editor (`req-look-appearance-editor`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatAppearanceEditor.dc.html`: Per-element appearance editor | `appearance-editor` | normal: the editor and its pointer glide to the picked element, a marching connector links them, the element replays its transition on Play | accent, theme, motion | A small Prepare preview with the non-modal appearance editor anchored beside the picked element. Pick an element, change its colour, corner radius, size, density, font, weight, easing and duration per interaction state, then undo, redo, reset or copy the style; Right-click it shows the menu whose Edit appearance item opens the editor, and closing returns focus. Design only: the editor, its capability matrix and persistence are not built. |

#### 21. Colour picker (`req-look-color-picker`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatColorPicker.dc.html`: Colour picker and translator | `color-picker` | normal: staged entrances, marker and swatches glide with the sliders, optional animated rainbow preview, burst rings on the slot when a colour is applied, toast | accent, theme, motion | The infinite colour picker as it opens for an Ink Dispenser ink slot in Prepare: a saturation and brightness field, hue, saturation, brightness and opacity sliders, a translator that accepts hex, rgb(), hsl() or a name and shows HEX, HEX8, RGB, HSL, HWB, LAB, OKLCH and CMYK, contrast, the nearest catalogue inks and recent colours. Try the sliders, type a value, pick a match, then Apply. The colour maths runs in the board; gamut warnings for wide spaces, preset export and import are not shown, and nothing here is built. |

#### 22. App logo (`req-look-logo-customization`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatLogoCustomization.dc.html`: App logo customization | `logo-customization` | dramatic: applying the logo zooms the title bar logo in with burst rings and a toast; the rejected file shakes; staged tiles, a flowing decode bar and a bobbing upload icon | accent, theme, motion | The Appearance page for the logo shown inside the app: six presets, your own image with its empty, loading, rejected and converted states, and an editor for fit, zoom, focal point, safe area and background, previewed at 16 to 96 px and in the title bar. Try a preset, step through the upload states, move the sliders, then Apply logo. The upload states are a static preview: no file is read, decoded or converted, and the installed app icon is never meant to change. |

#### 23. Overlay panels (`req-look-overlay-panels`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatOverlayPanels.dc.html`: Overlays and panels over the 3D stage | `overlay-panels` | normal: panel resizes with an eased width and height and a dashed outline, popover and dropdown pop in, floating model, marching plate outline, scan line | accent, theme, motion | Prepare with every kind of overlay at once: a resizable floating object panel, a tooltip, the Plate settings popover anchored below its button, and the ink dropdown opening upward because there is no room below. Try the width and height steppers, the short window choice (the popover keeps its surface and scrolls inside), the tooltip switch and Reset layout. Pointer drag, real persistence and viewport measuring are not built; the sizes come from the steppers. |

#### 24. Collapsible filters (`req-look-collapse-filters`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatCollapseFilters.dc.html`: Collapsible filters and statistics | `collapse-filters` | normal: sections unfold with a rise, chevrons turn, history rows stagger in, statistic bars grow, the hidden-filter chip slides in | accent, theme, motion | Print history with its search, filters and statistics as collapsible sections. Filters start collapsed with a printer filter active, and both the section header and the list header say so, with a Clear button; statistics start collapsed because they only describe the list. Try expanding each section, changing the printer, ink or result, searching, sorting and paging. Persistence across a restart is described, not built; the keyboard focus ring is shown on the last header used. |

#### 25. Accessibility and sizing (`req-look-accessibility-sizing`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatAccessibilitySizing.dc.html`: Accessibility tools and sizing | `accessibility-sizing` | dramatic: Check every scale sweeps a light across the sample and flashes it as it grows to the largest size; text and controls ease between sizes, sample spinner, read-aloud level bars | accent, theme, motion | The accessibility tools panel that the title bar button opens, beside a live sample of Prepare that resizes as you move text size, control size, spacing and contrast, with reduced motion, visible focus, read aloud and keyboard help. Check every scale jumps to 200% text and 150% controls with a sweep; the fit badge is an estimate computed from the sample's own sizes, not a measured clipping check. Hiding the button asks first with Cancel focused. Nothing here is built. |

#### 26. Truthful empty states (`req-look-functional-ui`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatFunctionalUi.dc.html`: Functional UI and truthful empty states | `functional-ui` | normal: empty-state drawings bob, the radar sweeps while searching, rows and badges rise in, a scan line passes when labelling is on, toasts slide in | accent, theme, motion | Three honest empty states side by side, each with its real next action: an empty print queue (queue a plate or open a project), no printers found (search again or add by IP address, with input checking), and a preset search with no match (clear it or create that preset). The camera thumbnail is labelled a static preview, Pause all is disabled with its reason, and a closed-without-saving entry from local history can be restored. Try Label live and static to tag the live controls. No network search, queueing or file restore actually runs. |

### Bambu Studio Glass required features 2: navigation and safety

Folder: `features-2-navigation-safety/`. 214 links to boards on other canvases are switched off.

#### 1. First-run setup wizard (`req-navigation-onboarding-wizard`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatOnboardingWizard.dc.html`: First-run setup wizard | `onboarding-wizard` | dramatic: steps and log rows rise in, scanning radar spins, progress bar grows; Finish brings confetti, burst rings and a drawn check | accent, theme, motion | The first-start wizard that does real setup work (create the data folder, scan for printers, queue ink presets) and logs each result on the right. Try Back, Next, Skip, the language dropdown (it translates the frame and buttons), the printer switches, Save and finish later, and Finish on the last step for the arrival moment. Design only: nothing here scans, writes or installs, and the translations are samples. |

#### 2. Extensions manager (`req-navigation-extension-support`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatExtensionSupport.dc.html`: Extensions manager and consent | `extension-support` | dramatic: cards rise in, the header tile floats, the consent warning blinks, log lines rise; Install from file shakes in a red refusal with a burst ring | accent, theme, motion | The searchable extensions manager: built-in and added extensions, each running as its own process over a versioned protocol with declared permissions, call time and answer size limits, and a fixed list of values never sent to extensions. Spool inventory sync has an update that asks for a new permission, so it waits for Allow; try Run now before and after, the permission switches, the limit sliders, and Install from file for a refused manifest. Design only: no extension host, protocol or sample extensions exist yet. |

#### 3. Tabs (`req-navigation-tabs`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatTabs.dc.html`: Browser-style tabs: pin, reorder, dock, overflow | `tabs` | normal: tab rows rise in order, the layout preview glides the strip to the chosen edge, overflow menu pops, toast slides in | accent, theme, motion | The tab behaviours behind the workspace strip, which docks left by default: pin and unpin, move up and down, close, the overflow list, Open every tab, a dock-edge picker whose small layout preview moves the strip, and Close tabs by text with a preview that never runs on an empty query or invalid pattern and skips pinned tabs. Try them all. Design only: tab persistence, grouping and drag reorder are not built. |

#### 4. Regex builder (`req-navigation-regex-search`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRegexSearch.dc.html`: Regex builder workbench | `regex-search` | normal: panels slide in from both sides, a scan line sweeps the test text, explain rows rise in order, an invalid pattern shakes | accent, theme, motion | The full builder that opens from the small regex button beside every search field, here the Objects search in Prepare. Plain text is the default; this field has been switched to regex. Type a pattern, flip flags, insert tokens, edit the test text, or break the pattern to see the error; matches are computed live and the Objects list filters with the same pattern. Design only: replacement, debugging, benchmarking and engine comparison from the full parity list are not shown or built. |

#### 5. Command palette (`req-navigation-command-palette`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatCommandPalette.dc.html`: Command palette (Ctrl+Shift+F) | `command-palette` | dramatic: the palette rises out of a blur over the dimmed workspace; picking a row closes it and flies a glowing ring onto the target with ripples | accent, theme, motion | The palette that Ctrl+Shift+F opens over Prepare: one search (with its own regex builder) across commands, settings, pages, articles and printers, grouped, with shortcuts as keycaps. Settings rows are live controls on the same values as the Print settings panel behind. Type to filter, switch Card or Full window, change a setting in place, pick a row to jump to its element with a highlight, or pick the locked access code to see the lock prompt. Design only: the command index and jumping are not built. |

#### 6. Right-click menus (`req-navigation-context-menus`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatContextMenus.dc.html`: Context menus on every element | `context-menus` | normal: stage fades in, the targeted element glows, menus and the submenu pop in from the element, the object floats | accent, theme, motion | Right-click menus on five kinds of element in Prepare: an object, a small plate tab, an ink slot, a disabled button and a live status chip. Each menu has its own filter and regex builder, shortcuts on the right, and ends with Edit appearance and Lock this element. The object's settings submenu holds live controls (switch, segmented, slider, stepper) that change the values shown on the right without closing. Pick a target above or click the element itself. Design only: no real menu system is built. |

#### 7. Menu shortcuts (`req-navigation-menu-shortcuts`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatMenuShortcuts.dc.html`: Menu shortcuts from one registry | `menu-shortcuts` | dramatic: cards rise, the menu pops, the preview floats; Simulate a drift shakes the warning and pulses the check card red | accent, theme, motion | Right-click menus show each item's working shortcut on the right, read from the same registry that binds the key, in the platform's own notation. Change a key in a row's dropdown and the live menu redraws; pick clashing keys to see the warning; switch Windows, macOS or Linux; switch the menu context. Simulate a drift to see the release check block a menu whose keycap no longer matches its key. Design only: no registry or release check exists yet. |

#### 8. Rich controls (`req-navigation-rich-controls`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRichControls.dc.html`: Rich controls in a long object table | `rich-controls` | normal: table card rises and the panel slides in, dropdowns pop, switches slide, the agreement dot pulses | accent, theme, motion | A table of 1,240 objects where every value is its real control: an ink dropdown, a layer height stepper, an infill slider and a supports switch, all writing the same value as the object settings panel on the right, so the two never disagree. The time column is a read-only estimate with its reason named and Slice one step away. Try a row's controls, pick a row to load the panel, change it there, search, sort, and drag the row slider. Design only: virtualization and slicing estimates are not built. |

#### 9. Guided forms (`req-navigation-guided-forms`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatGuidedForms.dc.html`: Guided forms: adding a printer | `guided-forms` | dramatic: staged entrance, halo on the bound box, info buttons ring twice; a failed add shakes the form with a red pulse, a successful add zooms in a check with burst rings | accent, theme, motion | The Add printer form in Device, with suggested values instead of blank boxes, inline validation, a clear button on every editable box, and a beginner quality level whose Custom state never overwrites advanced values. Every box has an info button that binds the guided steps panel to it, each step with a worked example and a session-only playground; switch to Direct form to see that both routes run the same checks. Try a wrong address, then Add printer. Design only: no printer is contacted and nothing here is built. |

#### 10. Info buttons (`req-navigation-info-icon-guidance`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatInfoIconGuidance.dc.html`: Info buttons above every process control | `info-icon-guidance` | normal: staged entrance, info buttons ring twice, popover pops in beside its control, model bobs with a scan line, layer bands restack | accent, theme, motion | The Prepare process panel, where each control (layer height, first layer, wall loops, seam, ironing) has its own small info button directly above it. Pressing one opens a panel bound to that control with its own explanation, default, worked example, guided steps and a playground that never touches the project. Try the info buttons, the Guided steps tab, the playground slider and Reset, and the real layer height slider, which restacks the model. Design only, not built. |

#### 11. Settings explanations (`req-navigation-settings-explanations`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSettingsExplanations.dc.html`: Ink settings that explain themselves | `settings-explanations` | normal: panels slide in, rows rise, coverage ring draws, chevrons turn and the explanation panel rises open, toast on save | accent, theme, motion | An ink profile editor where every row says what the setting does in one line, opens a fuller explanation with range, effect, example and a help topic id, and carries a provenance line naming whether the value came from the profile file (with its line) or the built-in default, and what that default is. Try the chevrons, the steppers, Reset (the provenance line changes), the group list, the Changed filter, and searching for words inside explanations. The 20 of 20 coverage ring illustrates the hand-written inventory rule; nothing here is built or checked. |

#### 12. Settings quick add (`req-navigation-settings-quick-add`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSettingsQuickAdd.dc.html`: Quick add beside every Settings pointer | `settings-quick-add` | normal: cards rise, printer floats with a flowing progress bar, saved values tick in with a burst, the mirrored Settings row glows, a refused save shakes its card | accent, theme, motion | Device, where an alerts switch that needs a Discord webhook and a camera that needs an access code each carry the quick entry and Save right where the pointer is. The right column mirrors the Settings rows: saving writes the same stored key, masked and encrypted, and the row lights up. Try Save, Paste a wrong address then Save, Change, and an access code of 8 digits. Design only: nothing is stored or sent. |

#### 13. Data folder choice (`req-navigation-data-folder-choice`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDataFolderChoice.dc.html`: Choosing the profile folder and save folder | `data-folder-choice` | dramatic: staged entrance; the move dialog fills its progress bar and ticks each step in turn, ending in a zoomed badge with a burst ring; a failed move shakes red and keeps the old folder | accent, theme, motion | Preferences, Storage: the profile folder and the save folder each show the folder in use and the default, with Browse, typed paths that share one check, Reset to default, and a choice to move, copy or start fresh. The right panel shows the profile folder as a Git repository with background commits, its .gitignore, and an optional private remote that keeps secret files out unless a local GitLab is chosen. Try Browse (the second pick is refused), Move profile folder, and Simulate a failed move. Design only: no folder is read, moved or pushed. |

#### 14. Path drop helper (`req-navigation-path-drop-helper`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatPathDropHelper.dc.html`: A drop helper beside every path box | `path-drop-helper` | dramatic: staged entrance; while dragging a veil covers the window except the hovered helper, matching helpers float and glow; an accepted drop bursts green, a refused drop shakes the row with a warning toast | accent, theme, motion | Preferences, Files: each folder or file path box has a drop helper beside it, with typing and Browse unchanged. The right panel simulates a drag: pick an item, Start dragging, press a helper once to hover (the window-wide drop target steps aside around it) and again to drop. The right kind fills the box; a wrong kind, wrong extension or two items is refused with the reason and the box keeps its value. Design only: no real drag and drop is wired. |

#### 15. Blank editor presets (`req-navigation-blank-editors`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatBlankEditors.dc.html`: Presets for an empty G-code editor | `blank-editors` | normal: panels slide in, preset tiles pop, applied lines cascade in one by one, the history entry rises in, undo toast | accent, theme, motion | Printer settings, Machine G-code: the Layer change editor is empty, so it offers presets built only from the printer defaults and templates, each saying exactly how many lines it creates and what else it sets. Apply one and the lines cascade in, with a local history entry and Undo; Reset to defaults writes the same lines as the Printer default preset. Try other editors, Apply, Undo, Clear editor and the history search. Design only: the code view is a static preview and nothing is saved. |

#### 16. Two-key confirmation (`req-safety-super-confirmation`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSuperConfirmation.dc.html`: Two-key super confirmation | `super-confirmation` | dramatic and rising: each key twists past 90 degrees with a spring and, while it stays turned, its dashed ring orbits, its pins pulse and its face glows; one key alone makes the beam blink toward the missing key; both keys stamp ARMED with a shockwave and the beam charges; while sliding, the trail throbs faster, sparks pour off the thumb, the thumb swells, the glow widens, the colour runs from accent through amber to red, a red vignette closes in and the block trembles harder the further it goes; the end flashes white, rings burst and the lock springs open into a check. Reduced motion (Calm motion switch, the board's Motion setting, or the system setting) keeps every state as still colour, the turned key angle, the beam fill and the percentage, with nothing moving. | accent, theme, motion | Deleting finished jobs from print history with the two-key confirmation anchored beside the Delete button: it names the exact action and data, needs two separate turn keys before the full-range slider unlocks, with no typing anywhere, and always offers Emergency exit and Escape. Try sliding too early, the Jump to states, both keys then a full slide, Calm motion, and the problem outcome. Design only: nothing is deleted and none of this is built yet. |

#### 17. Element locks (`req-safety-element-locks`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatElementLocks.dc.html`: Locks on every element | `element-locks` | dramatic: the padlock zooms in with burst rings and its shackle snaps shut; wrong PINs shake, credential fields swap in | accent, theme, motion | Any tab, tab group, panel or appearance value can be locked from its own Lock this element command, through an anchored, non-modal wizard with exactly one of six credential mixes. The wizard says plainly that it is just for fun, never security, and names deleting the app data folder as the recovery. Try picking an element and a mix, Lock this element, and the locked Printer settings panel (sample PIN 0000). Design only: no credential is stored and nothing is built yet. |

#### 18. Support Tickets (`req-safety-support-tickets`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSupportTickets.dc.html`: Support Tickets recovery desk | `support-tickets` | dramatic: messages rise in turn, the live ticket dot pulses, Open slams a Resolved stamp onto the ticket and a toast slides in | accent, theme, motion | The local ticket desk a locked-out person reaches from the unlock prompt, the lock setting or Help. Its resolution opens the app data folder with the exact path shown and copyable; the desk never deletes, and the plain line about nothing being sent stays the same at both funny levels. Try the entry route and funny level, the ticket search and bulk select, the platform dropdown, Copy path and Open. Design only: no folder is opened and nothing is built yet. |

#### 19. Unlock ladder (`req-safety-unlock-ladder`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatUnlockLadder.dc.html`: The unlock ladder | `unlock-ladder` | dramatic: steam rises from the dish, sums flip in, moles pop up, the clock hand turns; winning a rung brings confetti and a zooming check, losing shakes | accent, theme, motion | After a lockout the person can play their way out of the wait: name a dish, ten easy sums, hit three moles, or wait out the clock. Winning clears only the waiting; the PIN is still needed, used tries are not refunded, the doubling waits stay, and uses are capped per hour. Try each rung (a wrong answer moves you down), School mode, and winning a rung. Design only: no grading service exists yet. |

#### 20. Authenticator (`req-safety-authenticator`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatAuthenticator.dc.html`: Built-in authenticator | `authenticator` | normal: code digits flip in one by one, a rollover replays the flip with burst rings around the countdown, the skew warning shakes in | accent, theme, motion | The authenticator as an ordinary searchable destination: entries for any account, a large code with copy, a readable countdown, a next-code peek, a plain warning for a skewed clock, five ways to add an entry, and exports that leave secrets out unless the two-key confirmation is passed. All codes shown are obvious samples (000 000 and the like). Try search, group, move up, peek, skewed clock and Show a rollover. Design only: no code is computed yet. |

#### 21. QR pairing (`req-safety-qr-pairing`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatQrPairing.dc.html`: QR pairing for an authenticator | `qr-pairing` | dramatic: a scan beam sweeps the revealed QR, a wrong code shakes, the right one brings confetti and a zooming check | accent, theme, motion | Pairing an authenticator for a lock: the secret is revealed only on request, drawn as a QR on a white plate with its quiet zone kept in both themes, beside the grouped secret, algorithm, digits and period. The factor arms only after one current code is typed back. The QR and secret are obvious sample art that encode nothing; the sample code is 000 000. Try Reveal, a wrong code, then 000 000. Design only: no secret is generated. |

#### 22. Free, never nagging (`req-safety-honest-monetization`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatHonestMonetization.dc.html`: Free by default, never nagging | `honest-monetization` | dramatic: the price shimmers, a refusal shakes in red with burst rings, the audit sweeps a scan line and lands on a zooming check | accent, theme, motion | The price and support page: the app is free, six categories can never sit behind a payment, every flow is audited for unasked prompts, donations point at the projects this app is built on, and any future purchase screen would have to show exact price, stock and licence limits. Try putting a protected category behind a payment, the flow search and Run the nag audit. Design only: the audit result is sample data and nothing is sold. |

#### 23. First account owner (`req-safety-first-account-owner`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatFirstAccountOwner.dc.html`: The first account becomes the owner | `first-account-owner` | dramatic: two lanes race, the transaction lock pulses, the winner zooms in with a check while the loser shakes; Create brings confetti | accent, theme, motion | Out of scope for the desktop slicer today: it has no sign-in accounts. The board shows how the rule would look on a hypothetical hosted print-farm server: a setup form with no setup code, two people racing to register where one transaction picks a single owner and the other is refused with a pointer to sign in, every surface that states the rule, and a startup log that removes old setup-code files. Try the race, Arrives first and Create. |

### Bambu Studio Glass required features 3: records and tools

Folder: `features-3-records-tools/`. 367 links to boards on other canvases are switched off.

#### 1. Local history (`req-records-local-history`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatLocalHistory.dc.html`: Local version history of a project | `local-history` | dramatic: revision rows rise in sequence, bars grow, and Restore sweeps the action bar with a ringing check and a new row arriving at the top | accent, theme, motion | Shows the project's own history kept beside the app data folder: revisions labelled by what changed, a date range, action filters with counts and a search that compose, and a field-by-field diff. Try the filters, pick a revision, then Restore this revision: it adds a new revision on top instead of rewriting anything. Design only: no history store exists yet, and the encryption and recovery behaviour shown is the intended rule, not something tested. |

#### 2. Exports (`req-records-exports`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatExports.dc.html`: Export print history in every format | `exports` | dramatic: format tiles pop in, a scan line runs over the preview, and Export lands a zooming check with burst rings over the right column | accent, theme, motion | Shows exporting the printer job history in nine formats, chosen per job, with what a format cannot carry stated before the export runs. Pick a format tile to see its losses, encoding and line endings or its archive options (7z can encrypt file names), and the preview of the first lines. Export plays the finished moment; Re-import to compare stands for the round-trip check. Design only: no exporter exists and no file is written. |

#### 3. Bulk actions (`req-records-bulk-actions`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatBulkActions.dc.html`: Bulk actions on print jobs | `bulk-actions` | dramatic: running a batch flashes each changed row and zooms in the result bar; the delete confirmation pulses red with a halo, each turned key twists, orbits and glows, both keys stamp ARMED, and the slide throbs, sparks, trembles and reddens more the further it goes before a white flash and an opening lock; reduced motion keeps the same states still | accent, theme, motion | Shows multi-select over the farm's print jobs: select this page, invert, clear, and an honestly worded select-all of every matching job across pages. The panel on the right previews the exact count and every skipped job with its reason before anything runs; Delete asks for two turn keys and a full slide, with nothing to type. Try Re-queue, Move to the A1 mini, then Delete. Design only: no queue is changed and the undo route is the intended behaviour. |

#### 4. Changelog (`req-records-changelog`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatChangelog.dc.html`: Changelog viewer with dates and commit references | `changelog` | normal: release cards rise in order, the Latest badge shimmers, the open release turns its chevron and full references slide in | accent, theme, motion | Shows the changelog reached from Help or About: every release with its date, changes grouped as added, changed or fixed, and each change's commit as a short reference that expands to the full one. Type a date (try 2026-11 or a word) to see the inline problem that keeps your text, pick two days in the calendar, search, and copy or export exactly the filtered view. The releases and commit references here are sample data for the design, and nothing is checked against a repository yet. |

#### 5. Offline help (`req-records-offline-docs`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatOfflineDocs.dc.html`: Offline help browser | `offline-docs` | normal: article rows rise in order, the title shimmers, the reading bar grows, and the offline dot pulses | accent, theme, motion | Shows Help as a full documentation browser bundled into the app: an article list with its own search across titles and text (matches show the sentence that hit), the rendered article, links between articles that open inside Help, and an outline. Try searching for PETG or lidar, follow a Related link, and switch the text size. Design only: the eight articles are sample content and the bundle count and build check describe the intended rule. |

#### 6. Release notes in Markdown (`req-records-rendered-provider-text`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRenderedProviderText.dc.html`: Release notes and reports drawn as Markdown | `rendered-provider-text` | dramatic: blocks rise in reading order; Show what was blocked shakes in a red notice while the text area pulses with a red glow | accent, theme, motion | Shows firmware release notes, the app's own release notes, a GitHub problem report and a pull request drawn as real Markdown in an isolated view, with a switch to the raw source. The network plugin entry shows the honest empty state. Try Show what was blocked on the firmware notes, the emoji switch, and Markdown source. Design only: the renderer and its sandbox are not built, and the texts are sample data. |

#### 7. Toasts and notifications (`req-records-notifications`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatNotifications.dc.html`: Non-blocking toasts and the notification centre | `notifications` | dramatic: the success toast counts down, the upload flows, and a simulated failure shakes in with a red glow around the screen | accent, theme, motion | Shows the Device screen with the notification centre open: search, filters, select-all and bulk dismiss, and a Dismissed view that keeps old messages reviewable. Toasts stack in the bottom right without covering each other: success closes on its own, progress stays while it runs, warnings and failures stay until dismissed. Press Simulate a print failure for the failure toast; no dialog interrupts. Design only: no printer is connected and nothing is announced yet. |

#### 8. Dockable panels (`req-records-dockview-workspace`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDockviewWorkspace.dc.html`: Dockable panels around the 3D stage | `dockview-workspace` | dramatic: groups resize smoothly between layouts, dock targets march and pulse, and Reset layout flashes the default group outlines into place | accent, theme, motion | Shows the Prepare workspace built from docked groups: named, coloured groups with tabs that carry a text Close button, a pinned tab and a locked tab, a floating Measure group, dock targets over the stage, saved layouts and Reset layout. Try closing tabs, switching layouts, searching tabs, the tab menu, and Narrow window for the one-group collapse. Design only: the docking library is planned as a pinned dependency and nothing here is wired to it. |

#### 9. Rich text editor (`req-records-rich-text-editor`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRichTextEditor.dc.html`: Rich text editor for project notes | `rich-text-editor` | dramatic: notes rise in order, the caret blinks, toolbar toggles ease, and a paste sends a scan line over the note with the cleaning report rising in | accent, theme, motion | Shows project notes in the planned bundled rich text editor, themed like the rest of the app: block format dropdown, bold, italic, underline, lists, links, undo and redo acting on the selected words, autosave and a spelling language. The plate label beside it stays a plain text box. Paste from a web page shows the cleaning step that strips scripts and foreign styles. Design only: the editor is drawn, not running, and the cleaning report is sample text. |

#### 10. File converter (`req-tools-file-converter`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatFileConverter.dc.html`: Universal file converter | `file-converter` | dramatic: success takeover with burst rings and confetti, a shake for the blocked STEP export, flowing queue bars, floating model in the drop zone | accent, theme, motion | The built-in converter with Hinge bracket set.3mf loaded: categories with search, converters that lack a library shown greyed with the missing library named, a lossy-change warning per format, a never-overwrite output name and a streaming queue. Try the format dropdown (STEP shows the blocked path), Pause, the queue filter and Convert. Design only: no converter, library check or queue exists yet. |

#### 11. Base64 toolkit (`req-tools-base64-tools`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatBase64Tools.dc.html`: Base64 toolkit | `base64-tools` | dramatic: round-trip success takeover with burst rings, shake on a strict decoding error, typed-in output lines, flowing file progress | accent, theme, motion | A working Base64 encoder and decoder on the board: type in the field, switch Encode and Decode, Standard, URL-safe and MIME, padding, line length and text encoding. Decode mode starts with a bad character so strict decoding shows its exact offset; lenient skips it. The file drop strip, history and round trip check show the planned flow. Design only: file streaming, hashing and history are not built. |

#### 12. Type generator and JSON (`req-tools-quicktype-studio`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatQuicktypeStudio.dc.html`: Type generator and JSON editor | `quicktype-studio` | dramatic: shake and pulsing alarm when the shape lock catches a type change, code lines stream in on every change, tree rows press and slide | accent, theme, motion | A print job record open in the JSON editor beside live generated types. Switch the view (Tree, Code, Split, Table), filter by JSONPath, collapse nodes, pick a value and change its type: the code and the inferred types follow. Turn on the shape lock, then change a type to see the validation alarm. Six target languages are drawn; the real generator, every engine option and file open and save are not built. |

#### 13. Virtual disk manager (`req-tools-virtual-disk-manager`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatVirtualDiskManager.dc.html`: Virtual disk manager and Quick pack | `virtual-disk-manager` | dramatic: Quick pack success with burst rings, confetti and a bar that grows past its planned size; usage ring draws in; Merge opens a two-key panel whose keys twist and glow while turned and whose slide throbs, sparks, trembles and reddens more the further it goes, and sliding before both keys shakes a warning; reduced motion keeps the same states still | accent, theme, motion | A Microsoft Windows tool for VHD, VHDX, VHD Set and ISO files: pick a disk, attach or detach, resize, compact or convert, and read the equivalent diskpart script for each action. Merge needs two turn keys and a full slide, with nothing to type. Quick pack on the right shows the automatic growth and SHA-256 check. On macOS and Linux the panel only states the Windows requirement. Design only: nothing here touches a disk yet. |

#### 14. Remote Quick pack (`req-tools-remote-quick-pack`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRemoteQuickPack.dc.html`: Quick pack on a hosted runner | `remote-quick-pack` | dramatic: success takeover with burst rings and confetti, a red wash and shake for the tampered part; flowing pipeline links, pulsing current stage, streaming log lines | accent, theme, motion | Quick pack sent to a public GitHub Actions Windows runner: the eight-stage pipeline (step through it with the stage buttons), encrypted parts of at most 1.5 GB, the limit checks, the GitHub CLI device sign-in and a public log without file names. Try Run sample job and Simulate a tampered part. Microsoft Windows only. Design only: no repository, runner, encryption or sign-in exists, and the device code is a sample. |

#### 15. Test machine manager (`req-tools-test-vm-manager`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatTestVmManager.dc.html`: Throwaway test machine manager | `test-vm-manager` | dramatic: boot takeover with a zooming screen, filling bar and confetti; pulsing running dots, staggered dependency and health rows | accent, theme, motion | Creates and manages throwaway test guests on a Microsoft Windows host, with VMware Workstation or VirtualBox. Try the machine search, the group dropdown and pins, then change the provider and guest to see what the setup needs. The right panel is the guided domain controller run. Create machine plays the boot and ready moment. Design only: no machine, download or provider hand-off exists, and other hosts only see the Windows requirement. |

#### 16. Installer studio (`req-tools-installer-builder`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatInstallerBuilder.dc.html`: Visual installer studio | `installer-builder` | dramatic: build takeover with a rocket burst, confetti and output bars filling one after another; marching flow line, floating page preview | accent, theme, motion | The installer studio with this app's own payload: a searchable payload explorer that opens as a virtual disk, the setup flow with a live page preview, and pinned toolchains for Inno Setup, NSIS, WiX MSI, Squirrel, 7-Zip and portable zip (MSIX shown as unavailable with its reason). Try the build location, signing, page switches and Build. Microsoft Windows hosts only. Design only: nothing is built, converted or signed. |

#### 17. Docker app builder (`req-tools-docker-app-builder`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDockerAppBuilder.dc.html`: Docker-hosted web app builder | `docker-app-builder` | dramatic: deployment takeover with rocket burst and confetti; canvas frame resizes between breakpoints, new elements pop in, live printer dots and flowing progress | accent, theme, motion | The builder studio with a print farm status page: element palette with search, layers, a live canvas and an inspector. Switch Desktop, Tablet and Phone, change the columns, radius and colour for the selected card grid, edit the heading, add an element, open the element menu, pick a deployment target and press Deploy. Design only: no project, image, Git history or deployment exists. |

#### 18. Minecraft server manager (`req-tools-minecraft-server-manager`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatMinecraftServerManager.dc.html`: Minecraft server creator and manager | `minecraft-server-manager` | dramatic: start takeover with burst rings and confetti; pulsing running dots, console lines slide in, staggered card entrances | accent, theme, motion | The shared feature list asks every app for this tool, so it appears here beside the slicer. Pick Java or Bedrock, a channel, a version and a flavour: the runtime line and the honest gap line follow (try Forge on a snapshot, or NeoForge on 1.12.2). Settings are typed per version. The console has search, commands and Start or Stop. Design only: no server, runtime, Docker or SSH target exists. |

#### 19. Minecraft whitelist (out of scope) (`req-tools-minecraft-whitelist-approval`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatMinecraftWhitelistApproval.dc.html`: Minecraft whitelist approval (out of scope) | `minecraft-whitelist-approval` | dramatic: steps light in sequence with a burst and confetti on approval, the flow shakes red on a reused code | accent, theme, motion | This rule is for apps that host Minecraft servers, so it is out of scope for this slicer, and the board says so. The right side only illustrates the rule: try the switches, the code lifetime slider, Play the visitor flow and Try a reused code. A Minecraft server manager in this app would bring it in scope; none is planned or built. |

#### 20. Minecraft world generator (out of scope) (`req-tools-minecraft-world-generator`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatMinecraftWorldGenerator.dc.html`: Minecraft world generator (out of scope) | `minecraft-world-generator` | normal: scanning line over the chunk grid, outline draws in, batch bands sweep in order on request | accent, theme, motion | The rule asks every Minecraft server tab for a world generator; this slicer has no server tabs, so the board marks it out of scope. The controls illustrate the rule: change the size stepper, switch Square or Drawn area, pick Folder or ZIP, accept the EULA and press Show the batch order. Nothing runs, and a server manager in this app would be needed first. |

#### 21. Local models (Ollama) (`req-tools-ollama-suite`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatOllamaSuite.dc.html`: Local model manager (Ollama) | `ollama-suite` | dramatic: memory bars grow in, queued pulls fill in sequence with a burst and toast, live runtime dot pulses | accent, theme, motion | A built-in panel for running local models through Ollama, to ask about print problems without uploading anything. Change a model's tag and watch its hardware fit verdict change, filter by verdict, search, add to the pull queue and press Pull; Simulate offline shows the stale catalogue state. Chat, installer and troubleshooter surfaces are not drawn here, and none of it is built or measured. |

#### 22. API runner (`req-tools-api-running-machine`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatApiRunningMachine.dc.html`: API runner | `api-running-machine` | dramatic: response slides in on each Send, snippet types in, collection run fills three flowing bars with a burst and confetti | accent, theme, motion | A built-in request runner with collections, environments, variables and code snippets, opened on the app's own example collection. Pick a request in the tree, switch request tabs, environment, run target and snippet language, press Send, and Run collection for the runner result. Secrets show only as variable names. The protocols, imports and the Docker and SSH runs are drawn, not built or tested. |

#### 23. External editor (`req-tools-external-editor`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatExternalEditor.dc.html`: External editor and VS Code hand-off | `external-editor` | normal: staged entrance, the folder flies toward the editor with a burst on Open, toast slides in | accent, theme, motion | Choosing an editor and opening the project folder, the current file or the last export in it. Search and choose an editor, switch what opens, press Open, and turn on Simulate no editor found to see the empty state with its download offer. Detection, launching and the add-editor picker are designed only, not built. |

#### 24. Download hand-off (`req-tools-download-handoff`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDownloadHandoff.dc.html`: Browser download hand-off | `download-handoff` | dramatic: flowing progress and connection bars, live dot while receiving, completion burst and toast | accent, theme, motion | The three app-side surfaces a browser extension hand-off would open: Start download, Downloading and Download complete. Press Start download, Pause or Resume, Skip to the end, then Open in Prepare, or jump with the stage buttons. This needs a companion browser extension that this design set does not include, and nothing here is built. |

#### 25. Forge publishing (`req-tools-forge-publishing`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatForgePublishing.dc.html`: Publishing to a forge | `forge-publishing` | dramatic: steps check off in sequence, route report rises with a burst, refresh icon spins | accent, theme, motion | Publishing a project's profiles as a repository, with several forge accounts signed in at once. Search and select accounts, Set active, Sign out, choose the publishing account and owner, then pick a route: the self-hosted sample has no fork support, so only Copy and push is offered. Publish shows the reported route. Account names and the credential key are invented samples; nothing is built. |

#### 26. Progress and recovery (`req-tools-progress-recovery`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatProgressRecovery.dc.html`: Progress where it started, recovery where it broke | `progress-recovery` | dramatic: flowing progress, the dialog shakes with a red edge glow on failure, confetti and toast after recovery | accent, theme, motion | A publish dialog that shows its own progress, ignores a second submit while running and offers a slow optional phase that says what declining leaves undone. Press the submit button twice, then Simulate failure: recovery appears beside the failed step, with sign in again and a hand-off brief that forbids force-pushing, rewriting commits and switching branches. Pull, then push again shows the recovery. Design only. |

#### 27. Drawing and annotation (`req-tools-drawesome-drawing`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDrawesomeDrawing.dc.html`: Drawing and annotation | `drawesome-drawing` | normal for drawing: strokes draw themselves in, toolbar changes shape, toasts slide in on export; dramatic for Clear: a two-key panel whose keys twist and glow while turned and whose slide throbs, sparks, trembles and reddens more the further it goes, then flashes and opens the lock; reduced motion keeps the same states still | accent, theme, motion | Drawing on a Preview capture to mark a print problem: seven pens with their own width behaviour plus a partial eraser, each with its shortcut in the label and tooltip. Pick pens and colours, switch the toolbar to sliders or a minimised disc, turn on Shift lock, undo and redo, export SVG or PNG at 1x to 3x, and clear with two turn keys and a full slide, nothing to type. Pointer drawing, persistence and exports are not built. |

### Bambu Studio Glass required features 4: evidence, GitHub Pages, Status Hub

Folder: `features-4-evidence-pages-status/`. 100 links to boards on other canvases are switched off.

#### 1. Completeness and parity (`req-evidence-completeness-parity`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatCompletenessParity.dc.html`: Completeness inventory and parity | `completeness-parity` | dramatic: rows rise in sequence, removed cell blinks, the gate card shakes with a red glow, then bursts and zooms to green on restore | accent, theme, motion | A per-surface inventory: one hand-written row per catalogue feature, with a link to its implementation, docs article, localized copy, persistence, release gate, interaction proof and screen capture. Switch surface, search, show gaps only, pick a row, and run the removal check to see the gate go red and then green. Every status is sample data; no inventory or gate exists yet. |

#### 2. Version provenance (`req-evidence-front-provenance`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatFrontProvenance.dc.html`: Front-screen version provenance | `front-provenance` | dramatic: card entrances, ticking seconds, flowing provenance chain, live dot; the version card shakes with a warning edge when provenance is missing | accent, theme, motion | The Home screen shows the running version and its updated-at date and time, with seconds and a labelled time zone, before any navigation. The panel on the right explains where the values come from and what is never used. Switch the provenance state to Missing or Mismatched to see the honest unavailable state; change the zone label and the commit switch. Design only, with sample values. |

#### 3. README screen captures (`req-evidence-product-evidence`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatProductEvidence.dc.html`: Screen captures in the README | `product-evidence` | dramatic: thumbnails rise in turn, the diagram draws itself, a scan sweeps the gallery, the stale card shakes, then zooms green after the refresh | accent, theme, motion | The repository README with screen captures of every surface, grouped under collapsible headings with alt text, a capture record per picture (commit, viewport, scale, theme, method, privacy) and a top-to-bottom workflow diagram. Expand groups, search alt text, switch theme, and run the stale check, then the refresh. All pictures are drawn placeholders and every record is sample data. |

#### 4. Screen recording (`req-evidence-screen-recording`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatScreenRecording.dc.html`: Screen recording of the built app | `screen-recording` | dramatic: a pointer travels the drawn window, a red recording ring pulses and the progress fills while recording, chapters highlight as you scrub | accent, theme, motion | A release console view for recording a real end-to-end path through the built app on an off-screen desktop, never the monitor. Pick the source and the path, change frame rate and the large-file switch, scrub the chapters, then record and stop. The player shows a drawn placeholder and the build, size and folder are sample values; nothing is recorded or committed. |

#### 5. Design reference parity (`req-evidence-design-reference-parity`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDesignReferenceParity.dc.html`: Design reference parity | `design-reference-parity` | dramatic: marching outlines around differences, wipe follows the slider, a sweep crosses the stage and burst rings mark the gate run | accent, theme, motion | Compares a checked-in design reference with the built app under one identical capture tuple: drag the wipe, toggle the difference outlines, change screen and viewport, and browse the per-screen inventory. Running the gate shows a sample result with one reviewed deviation. Both screens are drawn placeholders and every status is sample data; neither the reference viewer nor the gate exists yet. |

#### 6. Design folder (`req-evidence-design-folder`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDesignFolder.dc.html`: Design files in the repository | `design-folder` | dramatic: preview swaps with a rise, a scan band sweeps the file list, the shield ring spins, then zooms green with burst rings | accent, theme, motion | A repository file view of the design/ folder: canvas index, artboards, linked assets and the handoff note, each committed with the change that made it. Pick files to preview them, switch branch, search, open the file menu, and run the leak scan. Previews are drawn placeholders and the commit and scan result are sample data; nothing here is pushed or scanned. |

#### 7. Clipping matrix (`req-evidence-clipping-matrix`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatClippingMatrix.dc.html`: Clipping matrix | `clipping-matrix` | dramatic: the 48 cells ripple in as a staggered wave, replayable from the header, the detail card swaps with a rise on each pick | accent, theme, motion | The layout check for every built surface: normal and minimum viewport, English, Cantonese and both together, light and dark, 100 to 200% scale, bound to one source commit and output hash. Pick a cell to read its receipt, blocker and next safe action, filter to findings, switch to the landing site, search findings and replay the matrix. Every result is sample data; no capture or probe has run. |

#### 8. Screen capture gallery (`req-evidence-public-screenshot-gallery`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatPublicScreenshotGallery.dc.html`: Public screen capture gallery | `public-screenshot-gallery` | dramatic: tiles pop in, the preview dialog zooms up from the scrim, check marks pop in turn with burst rings behind the button | accent, theme, motion | The public gallery site that carries reviewed, publishable captures while the source repository stays private, with a review panel listing withheld pictures and their reasons and separate visibility checks. Search captions, filter by workspace, open a picture in the preview, and run the checks. Every picture is a drawn placeholder and every check result is sample data; nothing is published. |

#### 9. Landing site (`req-site-landing-site`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatLandingSite.dc.html`: Landing site | `landing-site` | dramatic: staged entrance and tile pop-in, flowing check bar; Simulate a missing page shakes the frame with a red alarm glow and opens a failure dialog with burst rings; Reset my settings opens a two-key panel whose keys twist and glow while turned and whose slide throbs, sparks, trembles and reddens more the further it goes, then flashes and opens the lock; reduced motion keeps the same states still | accent, theme, motion | The product's GitHub Pages home, drawn in a browser frame: a visible notice that it is the landing, documentation and download site and not the app, the feature catalogue with search and category filter, per-visitor settings, and the docs build check that fails when a feature has no page. Try the page tabs, search, Simulate a missing page, and the two-key settings reset. Design only: the site, its build check and the version shown are samples and nothing here is built. |

#### 10. Mobile site (`req-site-mobile-site`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatMobileSite.dc.html`: Mobile site | `mobile-site` | normal: staged entrance, the phone frame eases between widths, the menu drawer slides in, touch target badges pulse | accent, theme, motion | The same landing site page at desktop width and at phone width side by side. Try the phone widths from 320 to 430 px, the larger text size, Show touch targets, the phone menu button (the vertical tabs fold into a drawer), and the two separate searches. Design only: the widths, sizes and targets are design goals, not measurements of a built site. |

#### 11. Installer download button (`req-site-installer-download-button`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatInstallerDownloadButton.dc.html`: Installer download button | `installer-download-button` | dramatic: staged entrance; the check marks pop in one by one, and in the verified state the button zooms in from a blur with burst rings around its check | accent, theme, motion | The site's Home page and the rule for its download button: it appears only after the release is published and verified for the chosen platform, and is absent otherwise. Pick None, Candidate or Verified on the left, choose a platform, then Run the release check. No release exists yet: the version, file name, digest and checks are samples, the button is a static preview, and nothing is built. |

#### 12. Feature articles (`req-site-feature-articles`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatFeatureArticles.dc.html`: Feature articles | `feature-articles` | normal: staged entrance, section and title swap with a soft rise, reading progress bar eases, Read next cards pop in | accent, theme, motion | One documentation article per feature on the site: an article index with search and category, five navigable sections (behaviour, configuration, problem modes, security, verification), three language modes, and Read next cards so no page is a dead end. Pick articles and sections, switch language, and open the article actions menu. Design only: the article text, version and change id are samples and no article is written yet. |

#### 13. Vendored fonts (`req-site-vendored-fonts`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatVendoredFonts.dc.html`: Vendored fonts | `vendored-fonts` | dramatic: console lines type in one by one with a scan line; a full run ends in burst rings, a partial download shakes the console with a red alarm glow; check results pop in | accent, theme, motion | How fonts get into the site, the app and the repository: a committed script fetches the exact font request, keeps every file with its weight and unicode range, records a SHA-256 per file, and stops loudly on a partial set; the built site then checks each weight with document.fonts.check. Try Run the script, Simulate a partial download, the manifest search and family filter, the specimen weight slider and Run checks. Design only: the script, digests and check results are samples and nothing is built. |

#### 14. Shared link picture (`req-site-shared-link-embed`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSharedLinkEmbed.dc.html`: Real picture when a link is shared | `shared-link-embed` | dramatic: the preview card unfolds from a blur with burst rings and a zooming badge; flowing check bar, pulsing status dots, staged entrances | accent, theme, motion | Shows what a pasted link to the site would look like in a chat app: a large picture of the app, a title and a description, all from tags the server sends. Try the page dropdown, the Without tags comparison, Paste the link, Run checks and the owner switch. The web address, the picture and every check result are sample data; nothing here is built or verified. |

#### 15. Repository homepage link (`req-site-homepage-link`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatHomepageLink.dc.html`: Site linked from the repository | `homepage-link` | dramatic: live page success with burst rings and a zooming check, or a shaking red 404 card; pulsing website links, rising rows, staged entrances | accent, theme, motion | Shows the repository page with its About website field and the README link both pointing at the deployed site, plus the base path that keeps a project-path site from breaking. Try the hosting choice, the base path switch, editing the address, Set website and Open live page (turn the base path off first to see the 404). The repository, address and results are sample data; nothing is set or checked. |

#### 16. Personal words behind sign-in (`req-site-vocabulary-unlock-boundary`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatVocabularyUnlockBoundary.dc.html`: Personal words stay behind sign-in | `vocabulary-unlock-boundary` | dramatic: a simulated leak shakes the release gate and pulses the page red; scan line sweeps the page, chips pop in, words swap with a blur | accent, theme, motion | Shows a docs page of the site in ordinary words for a signed-out visitor, and the same page with a person's own word list after sign-in. Try Signed out and Signed in, the word list search, Run leak scan and Simulate a leak to see the release gate block. The words are invented samples and the scan results are mock data; no scan or sign-in exists yet. |

#### 17. Private site app (`req-site-private-pages-app`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatPrivatePagesApp.dc.html`: Site as a desktop app for private repositories | `private-pages-app` | dramatic: launching opens a dialog with burst rings and a zooming rocket; marching connectors between steps, steps and pages swap with a blur, floating book | accent, theme, motion | States plainly that this rule is out of scope today: the Bambu Studio Glass repository is public, so its site is hosted on GitHub Pages. Switch to Private, what-if to see the packaged desktop app route, its offline preview and the build steps; try Home, Article and Wiki, the content search and the launch button. It would come into scope only if the repository became private; nothing here is built. |

#### 18. PDF edition of the site (`req-site-pages-pdf-edition`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatPagesPdfEdition.dc.html`: Phone-size PDF edition of the site | `pages-pdf-edition` | dramatic: building fans the pages out with confetti and a flowing progress bar, the new asset pulses; contents swap with a blur, floating cube | accent, theme, motion | Shows the phone-size PDF of the docs and wiki as a three-page spread, with the release it would be attached to. Tap a contents entry or a See also link, change the page size and repository visibility, search the assets, then Build the PDF. The page counts, sizes and check results are sample data; no PDF is generated and nothing is attached. |

#### 19. Status Hub (`req-status-status-hub`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatStatusHub.dc.html`: Status Hub registration and status surface | `status-hub` | dramatic: staged entrance, floating waiting face with a breathing glow, spinner while the answer waits, then a zooming check with burst rings and a toast when the inbox confirms it | accent, theme, motion | The app's own status surface: what it registers with the shared Status Hub (repository, default branch, release channel, stable link), the release gates with the evidence behind each, and a Hub question whose answer only counts once polling finds it in the session inbox. Try the gate search and Evidence rows, the channel dropdown, Send answer then Poll the inbox again, and the row menu. Design only: nothing is registered and no gate has run, so every verdict reads as waiting. |

#### 20. Discord status bridge (`req-status-discord-status-bridge`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDiscordStatusBridge.dc.html`: Discord status bridge (in the Status Hub app) | `discord-status-bridge` | dramatic: marching dashes along both paths, pulsing session dots, the answer path lighting up on reply, and a red wash with a shaking startup-denied dialog for the shared token | accent, theme, motion | Out of scope for the slicer itself: the bridge lives in the separate Status Hub app, and Bambu Studio Glass only publishes status and reads one inbox, never a Discord token. The board shows the shared session view, the read and answer paths, presence-only credentials and the rules Discord cannot carry with their equivalents. Try Reply in Discord to light the answer path, the two searches, and Simulate a shared token to see the Hub refuse to start. Design only, sample data, nothing connected. |

#### 21. Panic dispatch (`req-status-panic-webhooks`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatPanicWebhooks.dc.html`: Verified panic dispatch (as the Status Hub reports it) | `panic-webhooks` | dramatic: on a verified dispatch the rail grows across the order, each destination flashes red in turn, the pipeline shakes and a red wash and danger toast land | accent, theme, motion | Out of scope for the slicer: panic destinations are registered by the owner in the separate Status Hub app, and Bambu Studio Glass would only show this read-only view. The board shows the fixed order (Home Assistant, Discord bridge, generic webhooks), per-destination results, the fail-closed guards and the fixed schema. Pick a condition, switch Verified and Suspected, and press Simulate dispatch; suspected conditions are held. Addresses are invented samples and nothing is sent. |

#### 22. Tidbyt displays (suspended) (`req-status-tidbyt-displays`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatTidbytDisplays.dc.html`: Tidbyt status frames (suspended) | `tidbyt-displays` | normal: the display floats, the marquee scrolls, the idle word pulses, the progress bar flows, and a warning toast slides in after a send attempt | accent, theme, motion | The contract is suspended since 29 Oct 2026 until the owner reinstates it, and frames would come from the separate Status Hub app, so this is out of scope for the slicer. The board previews the dormant design: a scrolling 64 by 32 frame with a factual progress bar, the animated idle frame, batching and the 32 KiB size cap. Try the event dropdown, Idle frame, the progress slider, Batch events, and Try a send with the Hub on or off; it always reports honestly that nothing was sent. |

### Bambu Studio Glass required features 5: build and release

Folder: `features-5-build-release/`. 78 links to boards on other canvases are switched off.

#### 1. Build console (`req-build-build-entrypoints`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatBuildEntrypoints.dc.html`: Build console for build.bat and build-installer.bat | `build-entrypoints` | dramatic: flowing progress on the running phase, live output lines slide in, success bursts with confetti, failure shakes the window with a red pulse | accent, theme, motion | The dedicated build console that runs the root build.bat and build-installer.bat scripts, phase by phase, with silent mode, cancel and the real exit code. Try the entrypoint buttons, Silent mode, the phase search, Simulate failure and Finish sample run. Every phase, path, digest and exit code here is sample data for a design board; nothing is built or verified. |

#### 2. Fresh build and run (`req-build-fresh-build-run-command`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatFreshBuildRunCommand.dc.html`: One fresh Windows build and run command | `fresh-build-run-command` | dramatic: transcript lines stream in one after another, the launched app window zooms out of the terminal with a ring, the blocked launch shakes, manifest lines march | accent, theme, motion | The README's single build and run command beside the terminal where its result shows, the shared manifest and the launch gate. Try Fresh or Warm machine, Play sample run, Interrupt activation to see journal recovery, and the Source edited switch, which blocks the launch. The transcript, digests and commit are sample data for a design board; no command has been run. |

#### 3. Setup wizard (`req-build-interactive-setup`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatInteractiveSetup.dc.html`: One-command setup with a terminal wizard | `interactive-setup` | dramatic: steps swap in with a rise, the progress bar flows, a bad value shakes, finishing bursts a check with confetti, plain prompts type in line by line | accent, theme, motion | The one setup command and the full-screen terminal wizard it opens: data folder, printer address, access code, cloud region and a review screen, plus plain prompts and a flags-only path. Type a bad address and press Next, jump between steps, then Write and start for the finish. Values and output are sample data for a design board; no setup script exists yet. |

#### 4. Dependency fetcher (`req-build-dependency-fetcher`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDependencyFetcher.dc.html`: One-click dependency fetcher | `dependency-fetcher` | dramatic: the active row's bar flows, the ring draws to the count, a digest mismatch shakes its row and pulses the summary red, a finished fetch bursts rings | accent, theme, motion | The download-dependencies script's progress as a list: pinned versions, canonical sources, sizes and per-file digest checks. Switch Cold or Warm run, the platform dropdown and Silent, search the list, then Simulate mismatch or Finish fetch. Versions, sizes and results are sample data for a design board; nothing is fetched or checked. |

#### 5. Bundled tools (`req-build-bundled-dependencies`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatBundledDependencies.dc.html`: Every tool bundled, works offline | `bundled-dependencies` | dramatic: tool tiles float around the glowing bundle, the cable dashes march or fall loose, a missing copy shakes its row and pulses the status red | accent, theme, motion | Shows how the app names the copy of each tool it uses and keeps working with the network unplugged, with the one licence-restricted plug-in fetched and checked instead of linked. Flip the Network cable switch, open a row to see where it looked, change the resolution order, then Simulate a missing copy. Sizes, versions and paths are sample data for a design board; none of it is built. |

#### 6. Squirrel installer (`req-build-squirrel-installer`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSquirrelInstaller.dc.html`: Squirrel.Windows installer and release assets | `squirrel-installer` | dramatic: the logo turns and the install bar flows, rings march round the stage, finishing bursts a check with confetti, a packaging failure shakes the stage and pulses red | accent, theme, motion | The installer a person runs and the release assets beside it: Setup.exe, RELEASES, the full and delta packages, the removed routes and the plain unsigned warning. Step through Warning, Installing and Installed, switch Full or Delta, search the assets, then Run sample install or Simulate packaging problem, which blocks the release. Every asset, size and path is sample data for a design board; nothing is packaged or published. |

#### 7. Command on PATH (`req-build-install-on-path`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatInstallOnPath.dc.html`: Installing puts the command on PATH | `install-on-path` | normal: steps slide in, the app's PATH entry sweeps into place, terminal lines type in and replay, success check zooms in with rings after Install | accent, theme, motion | The installer's command line page: every installed form adds one bambu-glass launcher to PATH with no extra step, and a portable copy changes nothing. Switch the install type, flip the PATH view between install, update and uninstall, search the entries, open a new terminal to replay the sample session, and press Install. Design only: no installer exists yet and every path, version and terminal line is sample data. |

#### 8. Local release publish (`req-build-local-installer-release`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatLocalInstallerRelease.dc.html`: Local build publishes a GitHub release | `local-installer-release` | dramatic: gate rows and log lines rise in order, a clean run lands with a zooming result and burst rings, a refusal shakes with a red pulse | accent, theme, motion | The console and release folder a maintainer sees after running build-installer.bat: gates for uncommitted changes, an unpushed HEAD, an existing tag and a missing artifact refuse before anything is uploaded, and a clean run publishes through gh and reads the release back. Pick a start state, press Run, search the release files. Design only: the script, the run, the hashes and the release are all sample data. |

#### 9. Self-signing (`req-build-self-signing`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSelfSigning.dc.html`: Self-signing only where a format requires it | `self-signing` | dramatic: verification tiles rise in sequence along a marching line, success zooms a check with burst rings, a changed byte shakes the card with a red pulse | accent, theme, motion | A release signing status panel: the installer, update package, portable copy and feed stay unsigned because their formats do not require it, and a CRX3 browser extension package is shown as an example only, signed with a project-owned self-signed key. Filter the outputs, switch where the key is kept, press Verify signature, then Simulate a changed byte. Design only: the key, fingerprint, package and scan results are invented samples, and nothing is signed or verified. |

#### 10. Automatic updates (`req-build-auto-updates`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatAutoUpdates.dc.html`: Automatic updates with a ready banner | `auto-updates` | dramatic: the ready banner drops in with a blur, light sweep, burst rings and sparks around the icon and a popping version chip; a hash failure shakes the banner with a red alarm glow; the download bar flows | accent, theme, motion | The Prepare workspace with the persistent, non-blocking update banner: exact version, release notes, an unsigned-build warning, Restart to install update and Later, plus update settings with a visible state and a manual Check for updates. Press Update ready for the arrival moment, Hash failure for the failure state, Later, Restart (which asks to save the open project first), and the settings controls. Design only: no updater, feed or version 0.5.0 exists, and every version, size and date is sample data. |

#### 11. App icon (`req-build-app-icon`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatAppIcon.dc.html`: Original logo and packaged icon | `app-icon` | dramatic: the master mark floats over a breathing glow, size tiles scale in, .ico frames fly into line when packed, a default icon shakes the gate and turns it red | accent, theme, motion | An icon sheet for release review: the original master mark, generated sizes from 128 down to 16 px on sample desktop backgrounds, a pixel check of the 16 px frame, the app.ico frames, and every place the icon is wired (title bar, executable, installer, update metadata, shortcuts). Switch backgrounds, zoom the pixel check, search placements, press Pack app.ico, and Simulate a default icon to see the gate block. Design only: the mark is a proposal and no icon file has been built or inspected. |

#### 12. Release on every push (`req-release-release-workflow`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatReleaseWorkflow.dc.html`: Release on every push | `release-workflow` | dramatic: staged entrance, marching needs: line, pulsing running dot, steps rise in; playing the sample run bursts rings on the publish job and drops confetti, a failure shakes the job graph and pulses red | accent, theme, motion | The Actions run view for the release workflow: five jobs in one needs: chain with no test or lint gate, the steps of a job, the tagged release it would publish, and the order in which the API token is resolved without printing it. Pick a job, search its steps, switch the token secrets, then play a sample run or simulate a failed step. No release exists yet and the workflow has never succeeded: every run, tag, time and size here is sample data. |

#### 13. Release timing (`req-release-release-timing`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatReleaseTiming.dc.html`: Workflow timing in release notes | `release-timing` | dramatic: timing lines rise in, job bars grow along the timeline, caret blinks in raw view; the check zooms a tick with burst rings, or shakes the block red when evidence is missing | accent, theme, motion | The release notes timing block beside the run record it is measured from: start of the first job to the end of the publication step, in UTC ISO 8601 with an HH:mm:ss duration. Switch sample runs (run 12 has a missing start and reports that instead of an estimate), flip to raw Markdown, search jobs, toggle the clock marks and run the check. All runs and times are sample data: this product has no release and its workflow has never succeeded. |

#### 14. Release line counts (`req-release-release-line-counts`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatReleaseLineCounts.dc.html`: Line counts in releases | `release-line-counts` | dramatic: tiles and table rows rise in, share bars and the attribution bar grow; the check zooms a tick with burst rings, a mismatch shakes the result red | accent, theme, motion | The line count table a release would carry: source, tests and styles or markup with total and non-blank lines, generated files counted apart, exclusions, project and grand totals, and who wrote the surviving lines by git blame under a stated rule, with the counting command recorded. Switch total and non-blank, search areas, change the attribution rule, introduce a mismatch and run the agreement check. Every figure is sample data: no release exists yet, so nothing has been counted by the workflow. |

#### 15. Release dim sum photo (`req-release-release-dim-sum-photo`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatReleaseDimSumPhoto.dc.html`: Dim sum photo in releases | `release-dim-sum-photo` | dramatic: steam rises from the drawn basket and it floats gently, assets rise in; publishing bursts rings and drops confetti, checks zoom in one by one, an unavailable catalogue shakes its card | accent, theme, motion | A release page that links its code name photo in the public dim sum catalogue instead of carrying a copy: exact English and Traditional Chinese names, alt text, and an asset list with no photo files. Turn the catalogue off to see the release go out with the version alone, run the repository checks, search the assets and play the publish preview. The release, its assets and the photo are sample data and drawn sample art: this product has no release yet. |

#### 16. Dim sum code names (`req-release-dim-sum-code-names`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDimSumCodeNames.dc.html`: Dim sum code names | `dim-sum-code-names` | dramatic: panels slide in, ledger rows rise, the code name shimmers and the basket floats with rising steam; picking a name zooms the dish in with burst rings and confetti | accent, theme, motion | The About surface with the build's dim sum code name in exact English and Traditional Chinese, plus the ledger that maps every build to one dish, never reused and only from dishes whose photo is published. Move the wording slider (names stay factual), search and filter the ledger, pick the next code name, and turn the catalogue off to see a build go out with its version alone. Versions, picks and the photo are sample data and sample art: no release exists yet. |

#### 17. Workflow bootstrap (`req-release-ci-bootstrap`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatCiBootstrap.dc.html`: Dependency bootstrap and safe outputs | `ci-bootstrap` | dramatic: jobs, tools and log lines rise in turn, flowing progress bar, blinking caret, pulsing missing dots; a missing dependency stops the log in red with an alarm pulse, an unlisted job shakes the guard | accent, theme, motion | A build console for the release workflow: each job's dependency inventory, checked before anything is installed, bootstrapped from its canonical source into a job-local cache, plus the hand-written job list guard and the safe outputs step that always uploads without hiding a failure. Pick a job, search tools, switch to a fresh environment, replay the sample cache miss, simulate NSIS missing, or add an unlisted job. The log and every result are sample data: nothing has been run. |

#### 18. Runner selection (`req-release-runner-selection`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRunnerSelection.dc.html`: Live runner selection | `runner-selection` | normal: runner rows rise in, idle dots pulse, capacity bars grow, the chosen route marches and its tile glows; dispatching bursts rings on the target, a pull_request trigger shakes the reason card | accent, theme, motion | A runner picker for the release workflow: the self-hosted inventory read with gh (state, platform, capacity, labels, access), and the route each job takes, a compatible free self-hosted runner or else the pinned GitHub-hosted image. Switch runners on and off, change the trigger to pull_request, pick another job, search runners and dispatch a sample job. Runners, times and images are sample data and nothing is dispatched. |

#### 19. Encrypted public builder (`req-release-encrypted-public-builder`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatEncryptedPublicBuilder.dc.html`: Encrypted public builder | `encrypted-public-builder` | dramatic: payload dots travel between the flow tiles, files rise in, a scan line sweeps the file list and the result zooms a tick with burst rings; an unavailable builder pulses red and shakes the builder card | accent, theme, motion | How a private repository would build and release: the private side keeps no workflow folder and receives the release, a public builder with a meaningless name holds only encrypted, name-free payloads behind opaque ids. Switch to the public visitor view, search the builder's files, run the leak scan, and simulate the builder being down to see the exact blocker with no unencrypted fallback. Whether this product's repository is private is not stated here; names, ids, sizes and tags are sample data. |

### Bambu Studio Glass required features 6: repository records, canonical deliverables, games

Folder: `features-6-repository/`. 52 links to boards on other canvases are switched off.

#### 1. Tabbed README (`req-repo-tabbed-readme`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatTabbedReadme.dc.html`: A tabbed README, not a scroll | `tabbed-readme` | normal: staged entrance, floating project mark, glowing index card, accordion swaps, scan line and staggered check rows after the first-reader check | accent, theme, motion | Shows the repository page for bambu-studio-glass-desktop: a compact index up top, long reference folded into sections with findable summaries, and the Contributing, License, Security and Conduct files as tabs. Try the tabs, the contents chips, the section search and the first-reader check. All content and the check result are sample data; nothing was read from a real repository. |

#### 2. Human time estimate (`req-repo-human-time-estimate`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatHumanTimeEstimate.dc.html`: How long a human would have taken | `human-time-estimate` | normal: staged entrance, range band grows and slides as inputs change, pulsing midpoint, sweep and number pop on refresh, toast | accent, theme, motion | Shows the README's labelled effort estimate as a range, with its inputs (hand-written lines from the committed counter, rate, multiplier) and one line of arithmetic. Try the rate slider, the multiplier and spread, the release run dropdown and the folder search. Every number is sample data; no counter has run. |

#### 3. Sanitized instruction mirror (`req-repo-sanitized-instruction-copy`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSanitizedInstructionCopy.dc.html`: Sanitized instruction mirror | `sanitized-instruction-copy` | dramatic: scan line over the mirror, burst rings on a clean scan; on a simulated leak the mirror shakes with a red alarm glow | accent, theme, motion | Compares the private shared rules with the labelled public mirror kept in README.md and AGENTS.md: machines, accounts, hosts, paths, addresses and credentials become placeholders, and the private word list is left out. Try the file switch, the highlight switch, both searches, Run leak scan and Simulate a missed detail. All values and scan results are invented sample data. |

#### 4. AGENTS.md vocabulary block (`req-repo-agents-md-vocabulary-block`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatAgentsMdVocabularyBlock.dc.html`: Vocabulary discipline block in AGENTS.md | `agents-md-vocabulary-block` | dramatic: block drops in when added, glow on a byte-exact block, burst rings on a clean scan, amber glow and shake when the push is held | accent, theme, motion | Shows the canonical agent conversation vocabulary block, which names no term, across five sample repositories: byte-exact, differing or missing. Pick a repository, add or refresh the block, switch Rendered and Raw, and run the leak scan before the push. Repository states and scan results are sample data; nothing was read or written. |

#### 5. Vocabulary hash lock (`req-repo-vocabulary-hash-lock`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatVocabularyHashLock.dc.html`: Vocabulary hash lock on builds and pushes | `vocabulary-hash-lock` | dramatic: pipeline nodes light up in sequence, log lines stream in; a current lock ends in a burst, a missing source in an amber glow, a stale lock in a red alarm and shake | accent, theme, motion | Shows the build console where a lock derived at run time from a private word list is compared with the expected value kept beside it. Pick a situation (current, source missing, stale), press Run build, and try the log filter, log search and the pre-push hook switch. The words and both hashes are invented samples; no build has run. |

#### 6. Roadmap checklist (`req-repo-roadmap-checklist`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRoadmapChecklist.dc.html`: ROADMAP.md as a real checklist | `roadmap-checklist` | dramatic: progress rings draw in, ticks pop; completing a phase brings confetti and a zooming check with burst rings | accent, theme, motion | Shows ROADMAP.md rendered as phases with real checkboxes, where a tick is allowed only once an item is implemented, verified and captured, and dropped items move, struck through with a reason, to Deliberately not doing. Turn on Captured for the command palette and tick it to see Phase 1 complete; try the phase rings, search, filter and drop. All items and ticks are sample data, not real progress. |

#### 7. Feature docs (`req-repo-feature-docs`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatFeatureDocs.dc.html`: One Markdown file per feature | `feature-docs` | dramatic: staged entrance, section swaps, health bars grow; creating the missing file brings a popping check with burst rings and a toast | accent, theme, motion | Shows the documentation browser: categories under docs/ indexed by their README.md, and one article per feature with Behaviour, Configuration, Problem modes, Security and Verification. Try the tree search, the section tabs, the index health check with Create the missing file, and the same-task dropdown. Articles, categories and task links are sample data; no file exists or was created. |

#### 8. API collections (`req-repo-postman-collections`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatPostmanCollections.dc.html`: API collections and the master collection | `postman-collections` | dramatic: request rows slide in, the coverage ring draws, and sending lights a sweep, a zooming check with rings and the response lines rising | accent, theme, motion | Shows how the repository's Postman collections would read in a collection browser: one collection per HTTP area, a master collection that covers them all, and the printer LAN area marked not applicable because it is not HTTP. Try the search, open a category, switch Params, Body and Docs, change the environment, and press Send sample request. All requests, hosts and responses are sample data; no collection exists yet. |

#### 9. Wiki and site sync (`req-repo-wiki-pages-sync`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatWikiPagesSync.dc.html`: Wiki and site source kept current | `wiki-pages-sync` | dramatic: marching wires, sync draws accent wires with flowing dashes and ticks each node; the loop simulation shakes the card with a red alarm glow | accent, theme, motion | Shows the repository view that would track the wiki and the site source changing in the same task as the code, and how a public repository gets a hosted landing site while a private one gets a packaged site app. Try Sync wiki and site, Simulate a publishing loop, the visibility switch, the page search and filter. Every page, commit and status is sample data; nothing here is built or published. |

#### 10. Hand-off record (`req-repo-handoff-record`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatHandoffRecord.dc.html`: Hand-off record and its issue section | `handoff-record` | dramatic: the check sends a scan line down the record, flashes the card and shakes the unbacked claim; posted sections rise in with a live dot | accent, theme, motion | Shows HANDOFF.md as a factual record (what changed, evidence, remaining work, outside blockers) beside the titled section the same hand-off would post to a repository issue. Try the claim search, open each group, press Check claims against the tree to see an unbacked claim taken off the success list, pick the next owner and post the section. Everything shown is sample data; neither record exists yet. |

#### 11. Closeout prompt (`req-repo-closeout-prompt`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatCloseoutPrompt.dc.html`: Closeout prompt, pushed and proven | `closeout-prompt` | dramatic: running fills a flowing track, ticks each step in turn, scans the prompt for leaks and lands a zooming check with rings on the remote proof | accent, theme, motion | Shows the closing panel for CLOSEOUT_PROMPT.md: the copy-ready fenced prompt, and the steps that write it, scan it when the repository is public, commit it, push the branch and prove the remote ref with git ls-remote. Try Run the closeout, the visibility switch, the unchanged-prompt and usage-limit switches, Copy the prompt, and the history search. The prompt, commits and output are sample data; nothing runs. |

#### 12. Discussion records (`req-repo-discussion-records`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatDiscussionRecords.dc.html`: Discussions as the running record | `discussion-records` | dramatic: a new build announcement zooms into the list, the list flashes and the detail sweeps in with comments rising; coverage check sweeps its card | accent, theme, motion | Shows the repository Discussions as the project's running record: one announcement per build with its pushes, workflow verdicts and artifacts as comments, one rolling progress discussion per task, and one record per catalogue feature without reposts. Try the categories, search, sort, pick a discussion, Check coverage, and Simulate a new build to see the pin move while the owner's pin stays. All discussions and numbers are sample data, and listing a feature never means it is built. |

#### 13. Project board (`req-repo-project-board`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatProjectBoard.dc.html`: Project board linked to the repository | `project-board` | dramatic: a card moved to Done lands with confetti, a zooming check and a flash on the Done column; a refused move shakes in red | accent, theme, motion | Shows the repository's linked Project as a board: one card per task, In Progress when the work starts, and Done only once completion and remote proof both hold. Try Start on a Todo card, toggle the two proofs, move a card with its arrow (it refuses and shakes without both proofs), search, filter by label, and simulate a Projects limitation. Every card and status is sample data; no Project exists yet. |

#### 14. Operations skill card (`req-repo-operational-skill`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatOperationalSkill.dc.html`: Repository operations skill card | `operational-skill` | dramatic: route tiles and steps rise in, the skill icon floats, and validating ticks each check in a cascade, flashes the card and lands a zooming check with rings | accent, theme, motion | Shows the skill card a review pass would refresh for this repository: eight routes (build, packaging, full interface drive, per-click capture, evidence, verification, release, recovery) with their steps, the private copy beside the sanitized project mirror, and its validation. Try the route search, pick routes, switch the copy to the sanitized mirror, and Validate the skill. Routes, commands and results are sample data; no skill exists yet and nothing runs. |

#### 15. README prompt banner (`req-canon-readme-prompt-banner`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatReadmePromptBanner.dc.html`: README opens with the prompt banner (shared rules) | `readme-prompt-banner` | dramatic: the banner title shimmers, and a refused insertion shakes in above it with a stamped REFUSED badge and a pulsing halo on the banner | accent, theme, motion | Out of scope for Bambu Studio Glass: this rule governs the shared rules repository's README, whose first line is a heading linking the prompt edition, with the managed word list block kept beneath it. Try Rendered and Source, the outline search, Run the apply step, and Try a line above the banner to see it refused. Design only: no repository is read and no check runs here. |

#### 16. Single-file editions (`req-canon-single-file-editions`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatSingleFileEditions.dc.html`: Single-file editions of the shared rules | `single-file-editions` | dramatic: gauges sweep in, a rule change turns them amber, a simulated rebuild ticks each check in sequence with burst rings, confetti and a toast; the cap bar shakes when over | accent, theme, motion | Out of scope for Bambu Studio Glass: the three single-file editions (prompt edition capped at 5,000 characters, full edition under 500,000 bytes, complete uncapped edition with its manifest) are built in the shared rules repository. Try Simulate a rule change, then Rebuild editions, the check search, and the length slider past the cap. Sizes are samples; nothing is built or checked. |

#### 17. Project memory folders (`req-canon-project-profile`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatProjectProfile.dc.html`: Project memory folders (shared rules) | `project-profile` | dramatic: in mirror view the private snapshot card shakes and strikes out, and the layout check ticks its four items in sequence with burst rings | accent, theme, motion | Out of scope for Bambu Studio Glass: project folders live in the shared rules repository, each with a required scoped profile README, optional verified lessons and an optional private snapshot that is never mirrored. The slicer has no folder; its row is a labelled sketch. Try the folder search and rows, the Show files dropdown, Repository versus Public mirror, and Run layout check. Sample folders only; nothing is read or checked. |

#### 18. Roblox model catalogue (`req-games-roblox-model-catalogue`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRobloxModelCatalogue.dc.html`: Shared Roblox model catalogue (video games) | `roblox-model-catalogue` | dramatic: tiles pop in, the mill wheel turns, the boat floats and lamps glow; counting a storage-only copy shakes the ledger with a red wash, a stamped NOT PROOF OF USE and a toast | accent, theme, motion | Out of scope for Bambu Studio Glass, which is a slicer and not a game: the rule says every future video game uses every catalogue model, nested ones included, with restored originals and a ledger row naming its native place, working interaction and evidence; pending and unavailable models stay explicit. Try the model search, the status filter, picking a tile, and Count a storage-only copy as used. The ledger is a sample. |

#### 19. Roblox visual realism (`req-games-roblox-visual-realism`)

| Board | Feature | Motion | Tweaks | Sticky note |
| --- | --- | --- | --- | --- |
| `FeatRobloxVisualRealism.dc.html`: Roblox visual realism (video games) | `roblox-visual-realism` | dramatic: the wheel and saw turn, water flows and the timer needle steps; Inspect sweeps a scan line over the scene while the five checks tick in one by one | accent, theme, motion | Out of scope for Bambu Studio Glass, which is a slicer and not a game: the rule asks games for convincing objects and working machines with support, visible operation and a timer on an in-world instrument, accepted only after inspecting native captures. Drag the compare slider between a block stand-in and the sawmill, pick an inspection focus, search the rejected stand-ins and press Inspect. Sample art only; no game exists. |

## The Charge redesign boards (`charge/`)

The newest boards, from the redesign the owner asked for on 15 December 2026: a bold, moving "Charge" look, Ink first, and a page for each later fix. They are a copy of the shared design canvas "Bambu Studio Glass: Charge redesign, Ink first", kept here so the website's board compare and anyone building a screen can read them from the repository. The older boards above stay as they were.

- `charge/canvas.json` lists the pages and their boards; `charge/glass3.css` is the shared look every board links. Fonts still load from Google Fonts, as in the older boards.
- The sample model on the boards is named "Twisted vase", the same sample the app's screenshots use. All other sample data is invented too.
- Each board was drawn and checked at 1600 by 1000 for clipping before it was published; motion was not checked in this copy.
- When a board changes on the shared canvas, copy it here again in the same commit as the screen it describes.

Pages:

- 1 · Charge and every fix
- 2 · Ink: map, pick, sync, objects
- 3 · Ink: heat, nozzles, edit, purge
- 4 · Home and start
- 5 · Prepare
- 6 · Slice, preview, send
- 7 · Printers
- 8 · Project and settings
- 9 · Two-key confirmation
- 10 · Tools: make
- 11 · Tools: convert and draw
- 12 · Tools: keep safe
- 13 · Tools: build
- 14 · Tools: run
- 15 · Tools: servers
- 16 · Tools: connect
- 17 · Tools: release
- 18 · Bambu Lab services
- 19 · Plainer Prepare, Preview and send
- 20 · Screenshot sweep: nothing cut off
- 21 · Remove an Ink from Process settings
- 22 · Melodies in one place
- 23 · 3D tools: slanted cut, Split, Export STL
- 24 · Every notice kept
- 25 · Parts, modifiers and cut connectors
- 26 · Calibration Save, in one plain line
- 27 · Print history: select many, export
- 28 · Notices: select many, export
- 29 · Right-click a row in a list
- 30 · Live charts on the Device page
- 31 · Every shortcut shown in menus
- 32 · Every settings change, kept
