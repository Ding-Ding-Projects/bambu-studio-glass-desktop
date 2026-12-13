<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Interface

The Windows and authenticated browser editions share the same glass workspace. The design boards in `design/` document the original screen map. The [current screenshots](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/docs/capture-inventory.json) identify the newer, verified views. Other illustrations in this article show earlier builds.

![Discover offers a network review and local imports](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/discover-offline.png)

[Work with several projects and arrange workspace tabs](Workspace-tabs)

## Screens

- **Home:** quick starts, recent files with a search and All, Pinned and This week, printers, the Bambu account, and what this build can do.
- **[Discover](Discover)** shows MakerWorld staff picks and MakerLab tools, with two preview rows on Home. Review downloaded models before opening them in Prepare.
- **Prepare:** import STL, OBJ or a project layout, choose the profile and arrange the plates. See [plate settings and startup modes](Plate-settings).
- **Preview:** the sliced G-code layer by layer, described below.
- **Device:** printers on your network, with a search, and your Bambu account. Under the printer: the Ink Dispenser card and the Camera card, described below, the Door chime card (a chime on the printer when a door opens or closes, while this app is open) and the Door monitor section (connect to the door monitor web app, open it, copy or set its password, cool down, the queue). Send sliced plate and Choose .gcode or .3mf open Send print, described below. The Queue button beside them hands the sliced plate to the door monitor queue.
- **Multi-device:** every printer you added, side by side, described below.
- **Melodies:** the tune the printer plays at each print stage, picked from the source fork's tunes and kept for the next project, described below.
- **Melody creator:** a page for writing a tune of your own and playing it on a printer, described below.
- **Project:** inspect a 3MF and open its plates in Prepare. **Save project copy** writes a new file and preserves the original.
- **Preferences:** every setting in nine categories, with a search across all of them.
- **First start:** six steps for a new profile, described below.
- **Problems:** everything that went wrong and is still open, described below.

The stages still to build are in [the move map](Move-map).

## The window

- A glass title bar with the project name, the command search, accessibility, Problems, notices, Preferences and the window buttons. The workspaces are in a rail on the left.
- **Command search** (`Ctrl+Shift+F`): type to filter every command and setting category, press Enter to run it. `Ctrl+,` opens Preferences.
- **Notices:** every toast is kept in the list behind the bell for the session.
- **Themes:** dark, light or the same as the system; four accent colours; glass strength; full or reduced motion; interface size from 90% to 150%; compact lists.

![Preferences](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/preferences.png)

## House rules every screen follows

- **Dropdowns:** every dropdown is the house dropdown, with a filter, a regex builder and an "N of M shown" line. A test fails if a screen adds a plain one.
- **Search fields:** every search field has the regex builder button beside it.
- **Right-click:** the menu has a filter and always ends with "Edit appearance" and "Lock this element". A locked panel is dimmed and ignores clicks until it is unlocked the same way.
- **Settings rows:** each row has a help line and a line that says where its value comes from, such as "Default from the installer" or "Changed by you. Default was Green.", with "Use the default" beside a changed value.
- **Destructive actions:** two keys. Type the word shown and press Unlock, then press the action.
- **Wording:** the AMS is shown as "Ink Dispenser" and filament as "Ink".
- **Important buttons:** the important button of a screen or dialog is a filled button, and every filled button carries the shiny highlight: a soft glow and a sheen that moves across it. Slice plate, Next in first start, Add printer, the first action of a dialog or a problem, and Build in the build assistant all shine. Danger buttons never shine. The button that agrees to Bambu Lab's terms does not shine either, so that nothing pulls a person toward agreeing. The highlight stops with the rest of the motion when motion is turned off.

![The house dropdown](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/dropdown.png)

## First start

A new profile opens on six steps: a welcome, the region, the app's own terms, the printers you own, the network choice and a summary. Preferences, General has "Run first start again".

![First start, the printers step](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/first-start-printers.png)

- **Nothing is saved until the last step.** Quitting setup closes the app and setup opens again next time.
- **Terms:** setup cannot go on until you tick "I have read these terms and I accept them". The app never ticks that box, and opening first start again never carries the tick over.
- **Printers:** pick every model you own, or none. The first one with a known plate sets the bed size in Prepare, and Preferences shows that setting as "Chosen by you during first start".
- **Network:** "Install the network plug-in" or "Your network only, no plug-in". Nothing is downloaded during setup. If you pick the plug-in, Bambu Lab's terms are shown when setup ends, with the focus on "Not now, local only", and the download starts only after you agree there.
- A settings file that cannot be read is not treated as a new profile: the alarm about it comes first.

![First start, the network step](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/first-start-network.png)

## Problems

The shield button in the title bar opens the Problems screen and shows how many problems are open. Each problem is a card with three parts: what happened, what was kept, and how to recover, followed by its actions and a code such as `BSG-SET-01`.

![The Problems screen](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/problems.png)

- **Severity:** Blocking, Needs you or Information. The list shows the most serious first, with a search and a filter by severity.
- **Alarm:** a blocking problem opens as a full-screen alarm, with the safe action first and the destructive one last. "Not now" closes the alarm and leaves the problem open; "Show full-screen alarm" brings it back.
- **Damaged settings:** "Restore settings from the backup" when a backup exists, or "Discard and reset", which takes two keys. The unreadable file is never deleted.
- **Printer fault:** a print that stops with a fault raises an alarm with the job, the percentage and the printer's fault code.
- **Where problems come from:** a file that cannot be opened, a model larger than the bed, a failed slice, open contours, a missing engine, a 3D view that cannot start, a printer that refuses the connection, goes offline or reports a fault, a failed send, a failed plug-in download and a failed sign-in.
- **In focus and the event log:** the side panel shows the chosen problem with "Copy report", and a searchable log of this session. The log is not saved.

![The alarm for a print that stopped with a fault](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/problem-printer-fault.png)

Not built: Ink runout and other Ink Dispenser problems, which the app does not read yet.

## Prepare

Prepare is built to the board `design/screen-map/screens/Prepare.dc.html`. Objects on the left, the plate in the middle, print settings on the right.

![Prepare with four named H2C plates](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-h2c-overview.png)

- **Objects:** the list with a search, each object's size and an eye to hide it in the 3D view. The Selected card gives the size, volume, triangles, Ink slot and plate, with Object actions: Change Ink, hide or show, and look from the top. Centre on plate, Duplicate and Delete work; Split to parts, Add modifier and Export as STL are listed and switched off for now.
- **The plate:** the toolbar over the plate opens a model, adds another model beside the ones already there (up to 64 objects), arranges them all in rows (Arrange all), and undoes or redoes the last 100 changes. Click an object to pick it; drag it to move it. A rail on the left of the plate holds the Move, Rotate and Scale tools (keys M, R and S). Move takes where the object's middle goes in millimetres, with Centre on plate. Rotate takes an angle for each axis, with Turn 90° and Upright again, and the object rests on the plate again afterwards. Scale takes a percentage or a size in millimetres for each axis, with Keep proportions and Back to 100%. Lay on face (key F) puts the face you click flat on the plate; its Auto orient button puts the object's biggest flat side down (faces facing the same way within about 3 degrees count as one side; it does not weigh overhangs as Bambu Studio's own Auto orient does). Measure (key U) takes two clicked points on the objects or the plate and gives the distance and how far apart they are along X, Y and Z. Both keep the object's place on the plate. Cut (key C) cuts the picked object flat at a height you type or slide to, shown as a frame round the object; each part is closed again with a flat face where the cut went, holes in the model stay holes, you can keep one part or both, and the top part is turned over onto its cut face unless you switch that off. Undo brings the whole object back. Paint (key P) paints the picked object with a round brush from 0.5 to 40 mm: Supports here or No supports, Seam here or No seam, or an Ink slot for each face; hold Shift to rub out, and Clear this painting takes it all off (with Undo). Support and seam painting shows while you paint it; colour painting always shows. Painting stays with each part after a Cut. The painting is kept with the plate but the slicing engines do not use it yet, and the panel says so. Text (key T) adds a word or line of up to 60 characters as its own object, in a font, size and depth you pick, bold or italic; pick a text object and open Text again to change it.
- **Plates:** select a grid or a numbered button. The active plate is prominent and the others stay visible. Add up to 36 plates. **Home** fits the entire layout, **End** focuses the active plate, and **Move to plate** changes the destination of a selected object. **Slice plate** processes the active plate.
- **Right edge:** choose Delete, Auto orient, Arrange, Lock, Customize or Group Ink. Use the pencil above the plate to rename it. When space is tight, look for an active-plate panel or **Plate actions** in the toolbar. Unlock before editing. Delete preserves at least one plate. Use **Ctrl+Z** and **Ctrl+Y** for undo and redo.
- **Position and export:** the full engine receives separate objects and Ink assignments in plate coordinates. Save a new 3MF from **Save project copy** or **Ctrl+S**. Glass can reopen names, empty plates, lock state, plate settings and editable object transforms. Keep the source 3MF for information outside this layout. A saved copy does not replace the open document.
- **Profiles:** [H2C](H2C-and-Quick-add) has a 330 × 320 mm bed. Individual nozzle limits still apply. [Choose preparation](Plate-settings) before slicing, then check the actual mode in Send print job.
- **Printer:** the printer preset, the plate type, and the bed size and nozzle the preset gives. The chip says which engine slices: the full slicing engine or the walls-only engine.
- **Ink:** up to four slots. Pick a slot, then the Ink preset loaded in it. "Sync from Ink Dispenser" says that no connected printer has reported its Ink Dispenser yet: the app does not read that report so far.
- **Process:** the process preset, layer height (the layer heights the printer's presets offer), first layer, sparse infill density, wall loops, supports, nozzle and bed temperature. Under each one a line says where the value comes from: "Default from the process preset", "Default from the Ink preset", or "Changed. Preset value 15%" in the warning colour. "All process settings" lists 24 settings in six groups with a filter; pick one to change it or to go back to the preset value.
- **Slicing:** "Slice plate" covers the plate with a card that names the four steps as the engine reports them, then the print time, Ink, length and layers, with Open preview, Print plate and Back. With "Show Preview after slicing" on, Preview opens on its own after a moment.

![Two objects on the plate](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-plate.png)

![The Scale tool](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-scale.png)

![Measure](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-measure.png)

![Cut](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-cut.png)

![After a cut](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-cut-done.png)

![Painting supports on an object](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-paint.png)

![Painting an Ink slot on an object](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-paint-colour.png)

![Text added to the plate](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-text.png)

![Compact plate controls](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-compact-tools.png)

![Plate actions on a narrow screen](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-phone-tools.png)

![A changed setting says what the preset value was](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-changed.png)

The preset values come from the preset files themselves, read in the main process by `app/profiles.cjs` (inherited presets followed, only the settings Prepare shows sent to the window). Only changed settings go to the engine, as `--set key=value`; the nozzle and bed temperatures of several Ink slots go as one list. With only the walls-only engine, the panel keeps that engine's own fields (bed size, nozzle, layer height, first layer, speed, temperatures) and says what it leaves out.

The pictures use a stand-in for the full engine (`app/tests/stand-in-slicer.cjs`) and a small copy of Bambu Lab's presets (`app/tests/fixtures/slicer-resources`), so the sliced numbers in them are from a sample file. Settings sent to the real engine were checked to arrive as `--set`; how the real engine takes a list of temperatures for several Inks was not tried here.

![Slicing](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-slicing.png)

### Where to slice

The round button beside Print plate says where the next slice goes, and opens Where to slice: a searchable list of this computer and every saved place, each marked Ready, Not set up or Chosen. When a place other than this computer is chosen, the slice button says "Slice on" and the place's name, and the slice card shows sending, slicing there and downloading, with Stop this slice. Built in `app/ui/destinations.js` on `window.bsg.destinations`, from the boards in `design/slice-destinations`.

![Where to slice](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-where.png)

Slice places lists the saved places with a search and Add a place. Each place has its name and the settings its kind needs (GitHub Actions, a Windows server on AWS, a slice service, a Windows machine over SSH, a Docker host over SSH), and Save, Test this place and Remove, which asks for the two-key confirmation: hold to turn both keys, then slide all the way, with nothing typed. A GitHub place adds Sign in to GitHub, which shows the code to type at GitHub with a copy button, and Set up the repository, which first says the repository will be public and that only sealed files go there. The bottom of the window holds how long to wait for a far slice and what to do when one fails.

![Slice places](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-places.png)

When a far slice fails, the slice card names the place and the step, and offers Slice on this computer, Try again where the place allows it, and Pick another place. When GitHub answers that Actions is turned off for the account, the card plays a short drumroll and names the account.

![A place that could not slice](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-place-failed.png)

![GitHub Actions turned off](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-drumroll.png)

The failure picture is a real failure: the picture machine has no `ssh`. The drumroll picture uses a sample answer. No slice was sent to a real place from these screens, and the GitHub sign-in and set up were not run from them.

Not built: several objects on one plate, moving, turning and scaling objects, the 3D tools in Object actions, more than one plate, reading the Ink Dispenser from a printer.

## Preview

Preview shows a sliced plate or an opened G-code file from the top, layer by layer. The main process reads the file (`app/gcode-reader.cjs`): line types from the slicer's comments (Bambu Studio, Orca, PrusaSlicer and Cura names), layer changes from the slicer's marks or from new printing heights, arcs as short straight pieces, and for every move its speed, line width (from the file, or worked out from the flow), flow, fan, nozzle temperature and Ink slot. Times, Ink length, weight and cost come from the totals the slicer wrote into the file when it wrote them; the time is then spread over the layers and line types by the moves. Without a stated total the time comes from the moves, without acceleration, and the page says so. Files over 1.5 million moves keep their totals and draw the first 1.5 million moves.

- **Left panel:** Colour by (line type, speed, layer height, line width, flow, fan speed, nozzle temperature, layer time or Ink, kept as the Colour Preview by preference), a scale from the lowest to the highest value or a key of the Ink slots, the line type list with a search, each type's time and a switch to hide it, and switches for only the current layer, the nozzle mark and travel moves.
- **Stage:** the layer number, height, layer time and speed of the current move; Play the build, which builds the print layer by layer; a layer slider with one-layer steps; a moves slider with one-move steps; fit. Scroll to zoom, drag to move, double-click to fit. Keys: arrows up and down for layers, left and right for moves, Space to play, plus and minus to zoom, 0 to fit.
- **Right panel:** inspect time, Ink, length, cost and colour changes. Select a time bar to jump to its layers. **Print plate** opens the review dialog for the current output.

![Review the calibration cube and layer times](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/preview-native-cube.png)

The view fits the printed parts and leaves out the purge line a printer draws at the plate edge. Line type colours follow Bambu Studio's.

## Send print

Send print opens from Print plate in Prepare and Preview, from the two send buttons on the Device page, and from the command search (Send print job). It is built to the board `design/screen-map/screens/SendPrint.dc.html`, in `app/ui/sendprint.js` with its rules in `app/ui/lib/sendprint.js`.

![Review the preparation mode and the LAN destination](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/send-super-express.png)

- **The job:** the plates of a `.3mf` that hold a sliced plate, the job name (the file gets this name on the printer), print time, Ink, the kind of file and the plate name.
- **Printer:** use the saved selector or **Quick add printer**. Complete the LAN form here. Saving selects the new device without starting a transfer. Cancel returns to the untouched job. The saved profile and preparation mode are checked before sending. A signed-in cloud relay is not available in the hosted service.

![Quick add inside the print job](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/send-quick-add.png)
- **Ink to Ink Dispenser slot:** for a `.3mf`, each Ink of the plate gets a slot of the Ink Dispenser the printer reports, guessed by Ink type and colour, with a search. A G-code file uses the slots it names itself.
- **Before the print starts:** bed levelling, flow calibration, timelapse, use the Ink Dispenser (for a `.3mf`), and start printing after upload.
- **Banner:** stops a send to a printer that is printing, or one with an Ink that has no slot; warns about a nozzle that differs from the one the plate was sliced for and about G-code from the walls-only engine.
- **Queue:** beside Send when the door monitor is set up, for G-code files.
- **Melodies:** at the left of the buttons, how many stage tunes are picked, and Change, which closes Send print and opens the Melodies window. The tunes are already in the sliced file, so a change needs a new slice.

![Choosing a slot](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/send-print-slot.png)

After Send, the window shows the upload as it goes, then what was sent and Watch on Device. A failed send is reported on the Problems page too.

![Sent](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/send-print-sent.png)

The pictures use the stand-in printer in `app/tests/fake-printer.cjs`. Nothing was sent to a real printer, so the print options and the Ink mapping are as Bambu Lab's printers are known to take them, not as one was seen to take them.

## Ink Dispenser on Device

A connected printer's Device page shows its Ink Dispenser: one tile per slot with the Ink, its colour, a bar for the amount left (the printer's own guess, or Amount unknown), empty slots, and the outside spool. The chip counts the loaded slots. The humidity line comes from printers that report it in per cent, and says dry, fine or damp; a printer that only reports a level gets "does not report the humidity inside". With five tiles or more there is a slot search.

![Ink Dispenser on Device](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/device-ink.png)

![Searching the slots](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/device-ink-search.png)

The rules are `dispenser()` in `app/ui/lib/sendprint.js`, and the trays and humidity are read in `app/printer/bambu-lan.cjs`. The pictures use the stand-in printer; the per cent humidity field was not seen from a real printer.

## Camera on Device

Start camera shows the chamber camera of a connected printer. P1 and A1 printers send JPEG pictures over TLS on port 6000 after a sign-in with the access code; the app checks that the printer's certificate names its serial, shows each picture as it comes (at most five a second), and says the picture size and how often pictures arrive. Full screen and Save picture work on the newest picture. When the camera stops sending, the card says Camera offline with the reason and keeps the last picture, dimmed.

X1 and H2 printers send video over RTSPS instead, which the app cannot show yet. For them the card gives the stream address to open in a video player, with the user name bblp and the access code as the password; the address itself never holds the code.

![Camera on Device](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/device-camera.png)

The picture is a drawn stand-in (`app/tests/fixtures/stand-in-camera-*.jpg`) sent by the stand-in camera in `app/tests/fake-printer.cjs`. The camera code is `app/printer/camera.cjs`, the card `app/ui/camera.js`.

## Multi-device

The Multi-device tab shows every printer added on Device at once, as tiles or as a list. Each one shows its state (Printing, Preparing, Paused, Idle, Finished, Needs attention or Not connected), its model (read from the first characters of its serial number), the job, how far it is, the time left and the temperatures. A printer that is not connected shows a Connect button. The summary line counts the states, and the search, the State filter and the Model filter narrow the list.

Tick printers, or use Select all shown, to act on several at once. Pause selected asks first and then pauses each printing one; Resume selected resumes each paused one. Send plate to N sends the sliced plate from Prepare to each selected printer that is free, one at a time, and starts it; it connects to a printer first if needed, skips a printer that turns out to be busy, and puts a failed send in Problems. The Queue card shows the door monitor queue, or how to set it up.

![Multi-device as tiles](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/farm.png)

![Three printers selected](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/farm-selected.png)

![Multi-device as a list](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/farm-list.png)

The rules are in `app/ui/lib/farm.js` and the page in `app/ui/farm.js`. The pictures use the stand-in printer with two more printers added that cannot be reached.

## Melodies

A Bambu printer can play a short tune at each stage of a print: print start, homing, bed heating, Ink loading and the rest, 19 stages in all. The Melodies card at the end of Prepare's settings says what is picked and opens the Melodies window; Send print and the command search open it too.

![The Melodies card on Prepare](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/prepare-melodies.png)

Pick a stage with the Stage list, or with a row under Stage tunes, and the list on the left shows the tunes for it. The Collection list narrows them to Year-round or one season, Children's songs only keeps the 30 children's songs, and the search finds tunes by name, other titles and stage. The play button previews a tune on this computer as a square wave, one at a time; the printer's buzzer sounds different. Use for picks the tune. Under Stage tunes each stage shows the tune it will play, with a preview, a button that makes it silent and one that puts back its usual tune. Picks that are not kept yet carry a dot and are counted in the Waiting chip.

![Choosing a tune for Bed heating](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/melodies.png)

![A tune picked and one playing](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/melodies-picked.png)

A seasonal theme picks that season's tune for every stage at once, and Usual tunes everywhere clears every pick. Keep picks saves the picks with the app's settings, so new projects start with them. Export writes them to a small JSON file and Import reads one back, leaving out any pick it does not know; Undo import puts back what was there before the import. Keep and slice again keeps the picks and slices the plate, because the tunes go into the G-code when it is sliced.

![The winter theme applied, not kept yet](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/melodies-theme.png)

The tunes are read from the source fork by `tools/melodies/build-catalog.mjs` into `app/ui/lib/melody-catalog.js`; the rules are in `app/ui/lib/melodies.js`, the window in `app/ui/melodies.js` and the saved file in `app/melodies.cjs`. The picks go to the full engine as the `phase_melodies` setting. The walls-only engine writes no tunes, and the card says so. The pictures use the stand-in slicer; no printer has played the picks yet.

## Melody creator

The Melody creator button at the foot of the Melodies window, or Open the Melody creator in the command search, opens a page for writing a tune of your own. A tune is a list of steps, up to 256. Each step gives each of three voices a note, a length in ticks and a volume, the same as the source fork's creator. Start from loads one of the fork's seven presets, or an empty tune, and asks first when it would replace steps. The table shows every step; pick one and the side card edits it voice by voice, with the note as a name such as E4, buttons a semitone lower and higher, the length and the volume. Add step, Duplicate, Move up, Move down and Remove step work on the picked step, and Undo remove puts the last removed step back. The search finds steps by note.

![The Melody creator with the C major scale](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/melody-creator.png)

Preview plays the tune on this computer as square waves and lights each row as it plays; the printer's buzzer sounds different, and the tick length is only for the preview. Play on printer sends the tune to a connected printer that is not printing. Save writes the tune to the fork's JSON file and Open reads one back. Quick notation turns a line such as `c4 e4/5 g4/20 r c5` into steps for voice 1. The G-code card shows the block the printer would run, with Copy G-code. The draft is kept between runs.

![Previewing a tune](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/melody-creator-playing.png)

![Steps from quick notation, voice 2 picked](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/melody-creator-quick.png)

On a narrow window the cards stack under the table.

![The Melody creator on a narrow window](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/melody-creator-narrow.png)

The rules are in `app/ui/lib/melody-model.js`, the page in `app/ui/melodycreator.js`, the saved draft and the file dialogs in `app/melodies.cjs`, and Play on printer in `app/printer/ipc.cjs`. Not built: the fork's buttons that add the tune to the start or end G-code of the printer preset, because this app has no preset editor yet. Tried with the stand-in printer only.

## Project

Open a `.3mf` project from the Project tab, from Home, from the recent files list, or by dropping it on the window. The screen shows what is saved in the file.

![The Project screen](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/project.png)

- **Cover and description:** the title, description, license and designer from the file. The large picture can be any plate picture or any picture stored in the project; the choice is for this session only.
- **Print profile:** the printer, the process, the layer height and each Ink with its colour, as saved in the file, with the print time and Ink used added up from the sliced plates.
- **Plates:** a searchable list with each plate's picture, name, parts, print time and Ink. A plate that was not sliced says "Not sliced" and is left out of the totals, and the card says how many were left out.
- **Bill of materials:** printed parts by plate and Ink by slot, multiplied by "Sets to make" (1 to 999), with "Copy as CSV". Cells that a spreadsheet would run as a formula are written as text.
- **Files and pictures:** everything stored in the project's `Auxiliaries` folder, with a search, "Show" for pictures and "Save a copy" for any file.

![The bill of materials and the stored files](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/project-parts.png)

The file is read in the main process by `app/project.cjs`, entry by entry, with size limits and a check of each entry it reads; the window only gets text, numbers and pictures. A file that is not a 3MF project opens a problem on the Problems screen with "Open a project". A part of the project that cannot be read becomes a note on the screen and the rest still opens.

Use **Open in Prepare** for the layout, **Open plate** for one plate or **Add a plate** for a new work area. Save a new project copy in Prepare. Round-tripping every source attachment, cover, title and embedded print file remains unfinished.

## Settings on disk

Settings are saved in `prefs.json` in the app's data folder (shown under Preferences, Developer). Each save is written to a temporary file and renamed, and the copy from before the change is kept as `prefs.json.bak`; "Restore settings from the backup" brings it back. A file that cannot be read is set aside as `prefs.damaged.json` and the defaults are used. An alarm at start says so and offers the backup when there is one, or a reset; the problem stays open on the Problems screen until one of the two is chosen. Recent files are in `recents.json`; the page can only ask to reopen a path that is already in that list.

## Pictures

`npm run shots` in `app/` starts the real app with a throwaway profile, a sample model and a stand-in printer, walks through the screens in `tools/screenshots/plan.cjs` and saves a picture of each one to `docs/screenshots/`. Set `BSG_SHOTS_PLAN=plan-damaged.cjs` for the pictures of the Problems screen and the damaged-settings alarm, which start from a settings file that cannot be read. The runner prints `pictures done: N` when every picture is saved; with software drawing the window can still crash while closing after that line. On Linux without a display, run it under `xvfb-run -a` with `--no-sandbox`.

## Safety

The window uses `contextIsolation` and `sandbox`; the page reaches the app only through `window.bsg` in `app/preload.cjs`. The page loads nothing from the network: scripts, styles and fonts are in the package, and the content rules allow only the app's own files.
