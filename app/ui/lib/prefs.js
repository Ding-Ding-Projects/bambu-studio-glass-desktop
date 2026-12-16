// The preference list: every row the Preferences screen shows, its default and where that
// default comes from. The window uses it to draw the rows; the main process uses it to check
// every value before it is saved.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./comfort.js'), require('./logo.js'), require('./restyle-core.js'), require('./wordlock.js'));
  else root.BsgPrefs = factory(root.BsgComfort, root.BsgLogo, root.BsgRestyle, root.BsgWordLock);
})(typeof self !== 'undefined' ? self : this, function (Comfort, Logo, Restyle, WordLock) {
  'use strict';

  const choice = (value, label) => ({ value, label });
  const HOURS = Array.from({ length: 24 }, (_, h) => choice(String(h), `${String(h).padStart(2, '0')}:00`));

  // source: where the default comes from. store: 'prefs' (this app's own file) or 'cloud'
  // (the Bambu account settings, kept by the account code).
  const CATEGORIES = [
    { id: 'general', label: 'General', icon: 'gear', rows: [
      { key: 'displayName', label: 'Display name', help: 'What this app calls itself in the title bar, the taskbar and About. Leave it empty for the shipped name, Bambu Studio Glass. Crash reports and support logs always keep the shipped name.', type: 'text', default: '', max: 40, placeholder: 'Bambu Studio Glass' },
      { key: 'startOn', label: 'Open on', help: 'The screen shown when the app starts.', type: 'choice', default: 'home',
        options: [choice('home', 'Home'), choice('prepare', 'Prepare'), choice('last', 'The screen used last')] },
      { key: 'checkUpdates', label: 'Check for updates', help: 'Asks GitHub for a newer build at start and every half hour. Nothing downloads until you press Restart and update.', type: 'switch', default: true },
      { key: 'homeCommit', label: 'Show the build commit on Home', help: 'The short commit beside the version on Home. Pointing at the version still shows it, and Copy the version line keeps it.', type: 'switch', default: true },
      { key: 'commandLine', label: 'Command line', help: 'The bambu-studio-glass command that setup puts on your PATH, what it takes, and your PATH entries. Nothing here changes PATH.', type: 'action', action: 'commandLine', button: 'Show' },
      { key: 'runFirstStart', label: 'Run first start again', help: 'Walks through region, terms, printers and network again. Nothing changes until you finish.', type: 'action', action: 'runFirstStart', button: 'Start' },
      { key: 'restoreBackup', label: 'Restore settings from the backup', help: 'Puts back the settings as they were before the last change was saved.', type: 'action', action: 'restoreBackup', button: 'Restore' },
      { key: 'resetAll', label: 'Reset every setting', help: 'Puts every row on this screen back to its default. Printers and projects are not touched.', type: 'action', action: 'resetAll', button: 'Reset', danger: true },
    ] },
    { id: 'appearance', label: 'Appearance', icon: 'palette', rows: [
      { key: 'theme', label: 'Theme', help: 'Light, dark, or the same as the system.', type: 'choice', default: 'system',
        options: [choice('system', 'Same as the system'), choice('light', 'Light'), choice('dark', 'Dark')] },
      { key: 'accent', label: 'Accent colour', help: 'The colour of buttons, highlights and the background glow.', type: 'choice', default: 'green',
        options: [choice('green', 'Charge: lime, cyan and pink'), choice('mint', 'Soft green'), choice('violet', 'Violet'), choice('teal', 'Teal'), choice('red', 'Red')] },
      { key: 'glass', label: 'Glass strength', help: 'How much the panels blur what is behind them. Solid turns the blur off.', type: 'choice', default: 'full',
        options: [choice('full', 'Full'), choice('soft', 'Soft'), choice('off', 'Solid, no blur')] },
      { key: 'motion', label: 'Motion', help: 'Reduced stops the entrance, glow and background animations.', type: 'choice', default: 'full',
        options: [choice('full', 'Full'), choice('reduced', 'Reduced')] },
      { key: 'scale', label: 'Interface size', help: 'Makes every text and control larger or smaller.', type: 'choice', default: '100',
        options: [choice('90', '90%'), choice('100', '100%'), choice('110', '110%'), choice('125', '125%'), choice('150', '150%')] },
      { key: 'compact', label: 'Compact lists', help: 'Tighter spacing in side panels and lists.', type: 'switch', default: false },
      { key: 'restyledParts', label: 'Restyled parts', help: 'Every part given its own look from its right-click menu, with a way to put each one back, or all of them.', type: 'action', action: 'restyledParts', button: 'Show' },
    ] },
    { id: 'sound', label: 'Sound and voice', icon: 'music', rows: [
      { key: 'sounds', label: 'Play action sounds', help: 'Short cues when an action finishes, needs a look or goes wrong. Every cue also has a visible signal, and screen readers hear the same notice.', type: 'switch', default: true },
      { key: 'soundVolume', label: 'Cue volume', help: 'In percent. Never louder than the system volume.', type: 'number', default: 60, min: 0, max: 100, step: 5 },
      { key: 'quietSound', label: 'Sounds during quiet hours', help: 'Quiet hours are set under Reminders.', type: 'choice', default: 'off',
        options: [choice('off', 'No sounds'), choice('soft', 'Half volume')] },
      { key: 'soundCheck', label: 'Run the cue check', help: 'Plays every cue once, in order, with the signal you see for each.', type: 'action', action: 'soundCheck', button: 'Play cues' },
      { key: 'narrate', label: 'Spoken narrator', help: 'Reads notices aloud, one at a time, using the voices this computer has. Problems are never skipped. Only you can turn it on.', type: 'switch', default: false },
      { key: 'narrateRate', label: 'Narrator speed', help: '1 is normal speed. From 0.5 to 2.', type: 'number', default: 1, min: 0.5, max: 2, step: 0.1 },
      { key: 'narratePitch', label: 'Narrator pitch', help: '1 is the voice\'s own pitch. From 0.5 to 2.', type: 'number', default: 1, min: 0.5, max: 2, step: 0.1 },
      { key: 'narrateTest', label: 'Hear the narrator', help: 'Says one test line with the speed and pitch above, even when the narrator is off.', type: 'action', action: 'narrateTest', button: 'Say a line' },
    ] },
    { id: 'reminders', label: 'Reminders', icon: 'bell', rows: [
      { key: 'quietStart', label: 'Quiet hours start', help: 'No reminder shows in quiet hours, and sounds follow the choice under Sound and voice.', type: 'choice', default: '22', options: HOURS },
      { key: 'quietEnd', label: 'Quiet hours end', help: 'The first reminder after this waits a full interval.', type: 'choice', default: '7', options: HOURS },
      { key: 'messReminder', label: 'Clean-up reminder', help: 'A small card asks whether the mess is cleaned yet. It never blocks the window and never takes focus.', type: 'switch', default: true },
      { key: 'messEvery', label: 'How often', help: 'Never more than once every 3 hours, across windows and restarts.', type: 'choice', default: '3',
        options: [choice('3', 'Every 3 hours'), choice('4', 'Every 4 hours'), choice('6', 'Every 6 hours'), choice('8', 'Every 8 hours')] },
      { key: 'messNow', label: 'Show the reminder now', help: 'Shows the card once so you can see it. The next one still waits its full interval.', type: 'action', action: 'messNow', button: 'Show it' },
      { key: 'messToday', label: 'Today\'s reminders', help: 'Each reminder shown today, what you chose on it, and when the next one comes. Kept for today and yesterday on this computer.', type: 'info', live: 'messToday' },
      { key: 'dimSum', label: 'Dim sum surprise', help: 'At about one start in ten, never the first, a card names one dish with its picture and closes by itself. It cannot be turned off.', type: 'switch', spring: true },
      { key: 'dimSumNow', label: 'Show a dim sum surprise now', help: 'Shows one card so you can see it. Starts still draw on their own.', type: 'action', action: 'dimSumNow', button: 'Show one now' },
      { key: 'dimSumPage', label: 'Dim sum dishes and launch log', help: 'Every dish the releases are named after, a start simulator and the log of real starts.', type: 'action', action: 'dimSumPage', button: 'Open' },
    ] },
    { id: 'comfort', label: 'Comfort and focus', icon: 'spark', rows: [
      { key: 'playfulEn', label: 'English playful level', help: 'How playful notices sound in English, from 1, fully serious, to 5, most playful. The voice changes; the facts never do.', type: 'number', default: 5, min: 1, max: 5, step: 1 },
      { key: 'playfulYue', label: 'Cantonese playful level', help: 'The same for the Cantonese wording, set on its own. From 1 to 5.', type: 'number', default: 5, min: 1, max: 5, step: 1 },
      { key: 'emoji', label: 'Emoji beside titles and notices', help: 'One face beside a dialog title or a notice. Never in buttons or labels, and screen readers skip it.', type: 'switch', default: true },
      { key: 'wordsInfo', label: 'Your own words file', help: 'A JSON file that puts your own words in place of the app\'s words, in English. Choose one here or drop it anywhere on the window. It is checked in full before anything changes, and it stays on this computer.', type: 'info', live: 'words' },
      { key: 'wordsFile', label: 'Choose a words file', help: 'Schema version 1: {"schemaVersion": 1, "entries": {"the app\'s word": "your word"}}. At most 256 KiB.', type: 'action', action: 'wordsFile', button: 'Choose file' },
      { key: 'wordsList', label: 'Words in the file', help: 'Every word the file changes, with a search.', type: 'action', action: 'wordsList', button: 'Show list' },
      { key: 'wordsClear', label: 'Clear your words file', help: 'Two keys, then a full slide. The app\'s own wording comes back everywhere.', type: 'action', action: 'wordsClear', button: 'Clear', danger: true },
      { key: 'schoolInfo', label: 'School mode', help: 'English only, serious wording, no words file and the shipped name, until it is turned off. Turning it off asks for the PIN or password set when it was turned on. A comfort lock, not a security boundary.', type: 'info', live: 'school' },
      { key: 'school', label: 'Turn School mode on or off', help: 'The rows it leaves out are hidden while it is on, and come back when it is off.', type: 'action', action: 'school', button: 'Turn on or off' },
      { key: 'schoolName', label: 'Name for School mode', help: 'Shown everywhere in its place. Leave it empty for School mode.', type: 'text', default: '', max: 40, placeholder: 'School mode' },
      { key: 'scheduleInfo', label: 'Settings on a schedule', help: 'Rules that change the theme, accent, glass, motion or language at set times. The saved setting stays; a rule only applies while it is on.', type: 'info', live: 'schedule' },
      { key: 'scheduleEdit', label: 'Schedule rules', help: 'Add, switch off or remove rules, and see the week.', type: 'action', action: 'scheduleEdit', button: 'Edit rules' },
      { key: 'focusDim', label: 'Focus', help: 'Dims the rail and the side panels until you point at them, so the work in front of you stands out.', type: 'switch', default: false },
      { key: 'focusLow', label: 'Low stimulation', help: 'Calmer colours, reduced motion, no action sounds and no clean-up reminder while it is on.', type: 'switch', default: false },
      { key: 'focusTime', label: 'Time awareness', help: 'A clock in the title bar with how long the app has been open.', type: 'switch', default: false },
      { key: 'focusOne', label: 'One thing at a time', help: 'In Prepare, hides the side panels and shows one step of the job with the next step named. The panels come back when it is off.', type: 'switch', default: false },
      { key: 'focusMomentum', label: 'Momentum', help: 'Names the next step when the app opens and when you come back to Home. No streaks or scores.', type: 'switch', default: false },
    ] },
    { id: 'region', label: 'Language and region', icon: 'globe', rows: [
      { key: 'language', label: 'Language', help: 'English, Cantonese, or both together. Text with no Cantonese yet shows its English text instead of a blank. Applies at once to every screen.', type: 'choice', default: 'en',
        options: [choice('en', 'English'), choice('yue', 'Cantonese, 廣東話'), choice('both', 'Bilingual, English and 廣東話')] },
      { key: 'languageLayout', label: 'Bilingual layout', help: 'Where the Cantonese goes when both languages show. Under keeps long labels from clipping.', type: 'choice', default: 'under',
        options: [choice('under', 'Cantonese under the English'), choice('beside', 'Cantonese beside, compact'), choice('hover', 'Cantonese on hover or focus')] },
      { key: 'wordingCheck', label: 'Wording on this screen', help: 'Counts how much of the text on screen now has Cantonese, and lists what is still English only.', type: 'action', action: 'wordingCheck', button: 'Check wording' },
      { key: 'cloud.region', label: 'Bambu Lab region', help: 'Which Bambu Lab servers the network plug-in talks to. Applies the next time the plug-in starts.', type: 'choice', default: 'US', store: 'cloud',
        options: [choice('US', 'Global'), choice('CN', 'China mainland')] },
    ] },
    { id: 'files', label: 'Projects and files', icon: 'folder', rows: [
      { key: 'recentsKeep', label: 'Recent files to keep', help: 'How many files the Home screen remembers.', type: 'number', default: 12, min: 0, max: 50, step: 1 },
      { key: 'projectFolder', label: 'Project folder', help: 'Where Open project starts, and where a copy of a file attached to a project is saved first. Leave it empty to start where the system chooses.', type: 'path', kind: 'folder', default: '', max: 1000 },
      { key: 'gcodeFolder', label: 'G-code output folder', help: 'Where Export G-code saves first. Leave it empty to start beside the slice.', type: 'path', kind: 'folder', default: '', max: 1000 },
      { key: 'previewAfterSlice', label: 'Show Preview after slicing', help: 'Switch to the Preview screen when a slice finishes.', type: 'switch', default: true },
      { key: 'clearRecents', label: 'Clear the recent files list', help: 'Removes the list only. The files stay where they are.', type: 'action', action: 'clearRecents', button: 'Clear' },
    ] },
    { id: 'view', label: '3D view', icon: 'cube', rows: [
      { key: 'previewColour', label: 'Colour Preview by', help: 'What the lines in Preview are coloured by. Changing it in Preview changes it here too.', type: 'choice', default: 'feature',
        options: [choice('feature', 'Line type'), choice('speed', 'Speed'), choice('height', 'Layer height'), choice('width', 'Line width'), choice('flow', 'Flow'),
          choice('fan', 'Fan speed'), choice('temp', 'Nozzle temperature'), choice('layertime', 'Layer time'), choice('tool', 'Ink')] },
      { key: 'travelDefault', label: 'Show travel moves in Preview', help: 'Whether new previews start with travel moves drawn.', type: 'switch', default: false },
      { key: 'invertZoom', label: 'Invert the zoom direction', help: 'Scrolling up zooms out instead of in.', type: 'switch', default: false },
    ] },
    { id: 'printing', label: 'Printing defaults', icon: 'printer', rows: [
      { key: 'bed', label: 'Bed size', help: 'The plate drawn in Prepare when the app starts.', type: 'choice', default: '256', source: 'printer',
        options: [choice('256', '256 x 256 mm (X1, P1, A1)'), choice('180', '180 x 180 mm (A1 mini)'), choice('330', '330 x 320 mm (H2C)'), choice('350', '350 x 320 mm (H2D)')] },
      { key: 'nozzle', label: 'Nozzle', help: 'The nozzle diameter used for slicing.', type: 'choice', default: '0.4', source: 'printer',
        options: [choice('0.2', '0.2 mm'), choice('0.4', '0.4 mm'), choice('0.6', '0.6 mm'), choice('0.8', '0.8 mm')] },
      { key: 'layerHeight', label: 'Layer height', help: 'The layer height picked when the app starts.', type: 'choice', default: '0.2', source: 'printer',
        options: [choice('0.08', '0.08 mm'), choice('0.12', '0.12 mm'), choice('0.16', '0.16 mm'), choice('0.2', '0.20 mm'), choice('0.28', '0.28 mm')] },
      { key: 'firstLayer', label: 'First layer height', help: 'In millimetres.', type: 'number', default: 0.2, min: 0.04, max: 1, step: 0.01, source: 'printer' },
      { key: 'speed', label: 'Print speed', help: 'In millimetres per second.', type: 'number', default: 60, min: 5, max: 1000, step: 5, source: 'printer' },
      { key: 'nozzleTemp', label: 'Nozzle temperature', help: 'In degrees Celsius.', type: 'number', default: 220, min: 0, max: 350, step: 5, source: 'printer' },
      { key: 'bedTemp', label: 'Bed temperature', help: 'In degrees Celsius.', type: 'number', default: 55, min: 0, max: 130, step: 5, source: 'printer' },
    ] },
    { id: 'network', label: 'Network and account', icon: 'cloud', rows: [
      { key: 'cloud.autoPlugin', label: 'Download the Bambu network plug-in automatically', help: 'Only after the terms are accepted. The plug-in is closed source and comes from Bambu Lab.', type: 'switch', default: true, store: 'cloud' },
      { key: 'pluginInfo', label: 'Bambu network plug-in', help: 'The version on this computer and what it is doing now.', type: 'info', live: 'plugin' },
      { key: 'reviewTerms', label: 'Terms for Bambu Lab services', help: 'Read the terms again and change your answer.', type: 'action', action: 'reviewTerms', button: 'Review' },
      { key: 'forgetPrinters', label: 'Remove all saved printers and access codes', help: 'Every printer added on the local network is removed from this computer.', type: 'action', action: 'forgetPrinters', button: 'Remove all', danger: true },
    ] },
    { id: 'privacy', label: 'Privacy', icon: 'shield', rows: [
      { key: 'privacyNote', label: 'Usage statistics', help: 'This app sends no usage statistics and has no tracking. The Bambu network plug-in is closed source, so what it does inside cannot be checked.', type: 'info', value: 'Never sent' },
    ] },
    { id: 'developer', label: 'Developer', icon: 'code', rows: [
      { key: 'engineInfo', label: 'Slicing engine', help: 'The engine program this window talks to.', type: 'info', live: 'engine' },
      { key: 'dataFolder', label: 'Settings folder', help: 'Where settings, printers and the plug-in are kept on this computer.', type: 'info', live: 'folder' },
      { key: 'appVersion', label: 'App version', help: 'The version of this build.', type: 'info', live: 'version' },
    ] },
  ];

  // Kept in the same file but never shown as rows.
  const HIDDEN = {
    firstStartDone: { default: false, check: (v) => typeof v === 'boolean' },
    lastWorkspace: { default: 'home', check: (v) => typeof v === 'string' && /^[a-z]{2,20}$/.test(v) },
    locked: { default: [], check: (v) => Array.isArray(v) && v.length <= 200 && v.every((s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(s)) },
    ownedPrinters: { default: [], check: (v) => Array.isArray(v) && v.length <= 20 && v.every((s) => typeof s === 'string' && /^[a-z0-9]{1,20}$/.test(s)) },
    messLast: { default: 0, check: (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 },
    // Today's clean-up reminders and what was chosen on each (lib/voice.js logShown, logAnswer).
    messLog: { default: [], check: (v) => Array.isArray(v) && v.length <= 40 && v.every((e) => e && typeof e === 'object' && Number.isFinite(e.t) && e.t >= 0
      && ['shown', 'done', 'later', 'off', 'closed'].includes(e.a) && (e.back === undefined || Number.isFinite(e.back)) && (e.test === undefined || e.test === true)
      && Object.keys(e).every((k) => ['t', 'a', 'back', 'test'].includes(k))) },
    chosenAtFirstStart: { default: [], check: (v) => Array.isArray(v) && v.length <= 50 && v.every((s) => typeof s === 'string' && s.length <= 40) },
    wordsEntries: { default: null, check: (v) => v === null || Comfort.entriesOk(v) },
    wordsFileName: { default: '', check: (v) => typeof v === 'string' && v.length <= 200 && !/[\u0000-\u001f<>]/.test(v) },
    wordsBytes: { default: 0, check: (v) => Number.isInteger(v) && v >= 0 && v <= Comfort.LIMIT.bytes },
    // Words behind a lock (lib/wordlock.js): the words file sealed with a PIN or password. While it
    // is set, wordsEntries stays empty and the words live only in this sealed box.
    wordsLock: { default: null, check: (v) => v === null || WordLock.lockOk(v) },
    // Status in Discord (hub.js): the folder the Status Hub reads, and whether the session view is
    // written again whenever a session changes.
    hubFolder: { default: '', check: (v) => typeof v === 'string' && v.length <= 1000 && !/[\u0000-\u001f]/.test(v) },
    hubAuto: { default: false, check: (v) => typeof v === 'boolean' },
    school: { default: { on: false, lock: null }, check: (v) => Comfort.schoolOk(v) },
    rules: { default: [], check: (v) => Comfort.rulesOk(v) },
    // The logo inside the app (lib/logo.js): the choice, and the user's own picture as a square PNG.
    logo: { default: { ...Logo.DEFAULT }, check: (v) => Logo.settingsOk(v) },
    logoImage: { default: '', check: (v) => Logo.imageOk(v) },
    logoImageName: { default: '', check: (v) => Logo.nameOk(v) },
    // Parts restyled from their right-click menu (lib/restyle-core.js): each look is read strictly.
    restyles: { default: [], check: (v) => Restyle.looksOk(v) },
    // The Melody creator's default theme for Fill silent stages: one of the catalogue's tune sets.
    melodyFillTheme: { default: 'classic', check: (v) => ['classic', 'spring', 'summer', 'autumn', 'winter'].includes(v) },
    // Where your data lives: the choice to back the profile history up to a private remote. Secret
    // files can only be included for a Git server on the local network.
    profileBackup: { default: { on: false, host: 'github', secrets: false }, check: (v) => !!v && typeof v === 'object' && !Array.isArray(v)
      && Object.keys(v).length === 3 && typeof v.on === 'boolean' && ['github', 'local', 'other'].includes(v.host)
      && typeof v.secrets === 'boolean' && (!v.secrets || v.host === 'local') },
  };

  const allRows = () => CATEGORIES.flatMap((c) => c.rows.map((r) => ({ ...r, category: c.id })));
  const savedRows = () => allRows().filter((r) => r.default !== undefined && r.store !== 'cloud');
  const rowFor = (key) => allRows().find((r) => r.key === key) || null;

  function defaults() {
    const out = {};
    for (const r of savedRows()) out[r.key] = r.default;
    for (const [k, h] of Object.entries(HIDDEN)) out[k] = h.default && typeof h.default === 'object' ? JSON.parse(JSON.stringify(h.default)) : h.default;
    return out;
  }

  // Returns { ok, value } with the value in its stored form, or { ok: false, error }.
  function validate(key, value) {
    if (HIDDEN[key]) return HIDDEN[key].check(value) ? { ok: true, value } : { ok: false, error: `That value does not fit ${key}.` };
    const row = rowFor(key);
    if (!row || row.default === undefined) return { ok: false, error: `There is no setting called ${key}.` };
    if (row.type === 'switch') return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: `${row.label} is on or off.` };
    if (row.type === 'choice') {
      const v = String(value);
      return row.options.some((o) => o.value === v) ? { ok: true, value: v } : { ok: false, error: `${row.label} does not have that choice.` };
    }
    if (row.type === 'text') {
      if (typeof value !== 'string') return { ok: false, error: `${row.label} must be text.` };
      const v = value.replace(/\s+/g, ' ').trim();
      if (v.length > row.max) return { ok: false, error: `${row.label} can be at most ${row.max} characters.` };
      if (/[<>{}\\`\u0000-\u001f\u007f]/.test(v)) return { ok: false, error: `${row.label} cannot hold < > { } \\ or \` characters.` };
      return { ok: true, value: v };
    }
    if (row.type === 'path') {
      // The main process checks that the folder is there and writable; here only its form is checked.
      if (typeof value !== 'string') return { ok: false, error: `${row.label} must be a path.` };
      const v = value.trim();
      if (!v) return { ok: true, value: '' };
      if (v.length > row.max) return { ok: false, error: `${row.label} can be at most ${row.max} characters.` };
      if (/[\u0000-\u001f\u007f]/.test(v)) return { ok: false, error: `${row.label} cannot hold a line break.` };
      if (!/^(\/|[A-Za-z]:[\\/]|\\\\[^\\])/.test(v)) return { ok: false, error: 'Use a full path, starting at a drive or at /.' };
      return { ok: true, value: v };
    }
    if (row.type === 'number') {
      const n = typeof value === 'number' ? value : Number(String(value).trim());
      if (String(value).trim() === '' || !Number.isFinite(n)) return { ok: false, error: `${row.label} needs a number.` };
      if (n < row.min || n > row.max) return { ok: false, error: `${row.label} goes from ${row.min} to ${row.max}.` };
      return { ok: true, value: n };
    }
    return { ok: false, error: `${row.label} cannot be saved.` };
  }

  // Keeps only known keys with valid values; everything else falls back to its default.
  function sanitize(input) {
    const out = defaults();
    if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
    for (const key of Object.keys(out)) {
      if (!(key in input)) continue;
      const r = validate(key, input[key]);
      if (r.ok) out[key] = r.value;
    }
    return out;
  }

  function show(row, value) {
    if (row.type === 'switch') return value ? 'On' : 'Off';
    if (row.type === 'text') return value ? String(value) : (row.placeholder || 'empty');
    if (row.type === 'path') return value ? String(value) : 'empty';
    if (row.type === 'choice') { const o = row.options.find((x) => x.value === String(value)); return o ? o.label : String(value); }
    return String(value);
  }

  // The line under each row that says where its value comes from.
  function provenance(row, value, chosenAtFirstStart) {
    if (row.default === undefined) return '';
    const base = row.source === 'printer' ? 'Default from the printer profile' : 'Default from the installer';
    const same = row.type === 'number' ? Number(value) === Number(row.default) : String(value) === String(row.default);
    if ((chosenAtFirstStart || []).includes(row.key)) return same ? 'Chosen by you during first start' : `Chosen by you during first start. Default was ${show(row, row.default)}.`;
    return same ? base : `Changed by you. Default was ${show(row, row.default)}.`;
  }

  const GLASS_BLUR = { full: '26px', soft: '12px', off: '0px' };

  return { CATEGORIES, HIDDEN, allRows, savedRows, rowFor, defaults, validate, sanitize, show, provenance, GLASS_BLUR };
});
