// Problems: what went wrong, what was kept, and how to recover.
// One catalogue of the problems this app can really run into, and the list that tracks them.
// Shared by the window and the tests.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgProblems = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SEVERITIES = [
    { id: 'blocking', label: 'Blocking', tone: 'danger' },
    { id: 'needs', label: 'Needs you', tone: 'warn' },
    { id: 'info', label: 'Information', tone: 'ok' },
  ];
  const RANK = { blocking: 0, needs: 1, info: 2 };
  const severity = (id) => SEVERITIES.find((s) => s.id === id) || SEVERITIES[2];

  const say = (v, fallback) => {
    const t = String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
    return t ? t.slice(0, 300) : fallback;
  };
  // A sentence taken from an error message ends with one full stop.
  const stop = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);
  const mm = (n) => String(Math.round(Number(n) * 10) / 10);
  // A network error code such as ECONNREFUSED says nothing to most people. The short line says what
  // it means; the code itself stays in what happened, for anyone who wants it.
  const NET = [
    [/not authori[sz]ed|bad user ?name or password|access code/i, 'The printer did not accept the access code'],
    [/ECONNREFUSED|connection refused/i, 'The printer refused the connection'],
    [/ETIMEDOUT|timed? ?out/i, 'The printer did not answer in time'],
    [/EHOSTUNREACH|ENETUNREACH|EHOSTDOWN/i, 'The printer cannot be reached on this network'],
    [/ENOTFOUND|EAI_AGAIN/i, 'The printer address was not found'],
    [/ECONNRESET|socket hang up/i, 'The printer closed the connection'],
  ];
  const netWords = (v, fallback) => {
    const t = say(v, '');
    const hit = t && NET.find(([re]) => re.test(t));
    return hit ? hit[1] : say(v, fallback);
  };

  // Bambu printers report a fault as one number; their screens show it as two groups of four hex digits.
  function faultCode(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return '';
    const hex = Math.floor(v).toString(16).toUpperCase().padStart(8, '0');
    return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
  }

  // Every entry answers the same three questions. Action ids are run by the window.
  const KINDS = {
    'settings-damaged': {
      code: 'BSG-SET-01', severity: 'blocking', where: 'Settings', alarm: true,
      title: () => 'The saved settings could not be read',
      summary: () => 'Installer defaults are in use until you choose what to do.',
      happened: () => 'The settings file was unreadable when the app started, so the app started with installer defaults.',
      kept: (d) => `The unreadable file was set aside, not deleted. ${d.hasBackup ? 'A backup of the last good settings is on disk.' : 'There is no backup to restore.'} Recent files and saved printers are not touched.`,
      recover: (d) => (d.hasBackup
        ? 'Restore the backup to get the last good settings back, or reset to start over with installer defaults.'
        : 'Reset to start over with installer defaults. Every setting can be changed again in Preferences.'),
      actions: (d) => (d.hasBackup
        ? [{ id: 'restore-settings', label: 'Restore settings from the backup' }, { id: 'reset-settings', label: 'Discard and reset', danger: true }]
        : [{ id: 'reset-settings', label: 'Discard and reset', danger: true }]),
    },
    'engine-missing': {
      code: 'BSG-ENG-01', severity: 'blocking', where: 'Prepare',
      title: () => 'The slicing engine was not found',
      summary: () => 'Slicing is off until the engine is back.',
      happened: (d) => stop(say(d.error, 'The app could not start its slicing engine')),
      kept: () => 'Opening models and G-code files, the layer preview and printers still work.',
      recover: () => 'Install the app again from the latest release. The engine ships inside the installer.',
      actions: () => [{ id: 'check-engine', label: 'Check again' }],
    },
    'slice-failed': {
      code: 'BSG-SLC-01', severity: 'needs', where: 'Prepare',
      title: () => 'Slicing did not finish',
      summary: (d) => stop(say(d.error, 'The engine stopped without a message')),
      happened: (d) => `The engine stopped before it wrote the G-code. Its message: ${stop(say(d.error, 'none'))}`,
      kept: () => 'The model and every setting on the plate are unchanged. An earlier sliced result, if there was one, is still in Preview.',
      recover: () => 'Change the settings or the model, then slice again.',
      actions: () => [{ id: 'go-prepare', label: 'Open Prepare' }],
    },
    'open-contours': {
      code: 'BSG-SLC-02', severity: 'info', where: 'Preview',
      title: () => 'The model has holes in its surface',
      summary: (d) => `${Number(d.count) || 0} contours did not close.`,
      happened: (d) => `The slicer found ${Number(d.count) || 0} contours that do not close, which means the surface of the model has holes.`,
      kept: () => 'The plate was sliced and the result is in Preview.',
      recover: () => 'Look at the layers in Preview. If walls are missing, repair the model in the program that made it and slice again.',
      actions: () => [{ id: 'go-preview', label: 'Open Preview' }],
    },
    'slice-notes': {
      code: 'BSG-SLC-03', severity: (d) => (d.block ? 'needs' : 'info'), where: 'Preview',
      title: (d) => (d.block ? 'This slice cannot be sent to a printer yet' : 'The slicer left notes on this plate'),
      summary: (d) => say(d.block || ((d.notes || [])[0] || {}).text, 'The slicer found something worth checking.'),
      happened: (d) => (d.notes || []).map((n) => stop(say(n.text, ''))).filter(Boolean).join(' ') || 'The slicer found something worth checking.',
      kept: (d) => (d.block ? 'The plate was sliced and the result is in Preview, but Print plate and Export stay off, as in Bambu Studio.' : 'The plate was sliced and the result is in Preview.'),
      recover: (d) => (d.block ? stop(say(d.block, 'Fix the problems and slice again')) : 'Look at the layers in Preview, then print as usual or change the plate and slice again.'),
      actions: () => [{ id: 'go-preview', label: 'Open Preview' }, { id: 'go-prepare', label: 'Open Prepare' }],
    },
    'file-unreadable': {
      code: 'BSG-FIL-01', severity: 'needs', where: 'Files',
      title: (d) => (d.name ? `${say(d.name)} could not be opened` : 'A file could not be opened'),
      summary: (d) => stop(say(d.error, 'The file could not be read')),
      happened: (d) => `The file was not opened. The message was: ${stop(say(d.error, 'none'))}`,
      kept: () => 'The file on disk is unchanged. Whatever was open before is still open.',
      recover: (d) => (d.fileKind === 'gcode'
        ? 'Check that it is a G-code file and that nothing is still writing it, then open it again.'
        : d.fileKind === 'project'
          ? 'Check that it is a 3MF project file and that nothing is still writing it, then open it again.'
          : 'Check that it is an STL or OBJ file and that nothing is still writing it, then open it again.'),
      actions: (d) => [d.fileKind === 'gcode' ? { id: 'open-gcode', label: 'Open a G-code file' }
        : d.fileKind === 'project' ? { id: 'open-project', label: 'Open a project' }
          : { id: 'open-model', label: 'Open a model' }],
    },
    'model-too-big': {
      code: 'BSG-MDL-01', severity: 'needs', where: 'Prepare',
      title: () => 'The model is bigger than the bed',
      summary: (d) => ([d.x, d.y, d.bed].every((n) => Number.isFinite(Number(n)) && n !== null && n !== '' && n !== undefined)
        ? `${say(d.name, 'The model')} is ${mm(d.x)} x ${mm(d.y)} mm and the bed is ${mm(d.bed)} x ${mm(d.depth || d.bed)} mm.`
        : 'The model does not fit on the chosen bed.'),
      happened: () => 'The model was opened, but it does not fit on the chosen bed.',
      kept: () => 'The model is open and unchanged.',
      recover: () => 'Pick a larger bed in the Printer card, or make the model smaller with the Scale tool on the plate.',
      actions: () => [{ id: 'go-prepare', label: 'Open Prepare' }],
    },
    'off-plate': {
      code: 'BSG-MDL-02', severity: 'needs', where: 'Prepare',
      title: (d) => d.limited ? 'Check the printable area' :
        (Number(d.count) > 1 ? `${d.count} objects are past the edge of the plate` : 'An object is past the edge of the plate'),
      summary: (d) => d.limited
        ? `${say(d.names, 'The selection')} exceeds the printable limits on the ${mm(d.bed || 256)} x ${mm(d.depth || d.bed || 256)} mm plate.`
        : `${say(d.names, 'An object')} ${Number(d.count) > 1 ? 'go' : 'goes'} past the edge of the ${mm(d.bed || 256)} x ${mm(d.depth || d.bed || 256)} mm plate.`,
      happened: (d) => d.limited ? 'A model exceeds the height limit, enters an excluded zone or extends beyond its nozzle reach.' :
        'An object was moved, turned or scaled so part of it is off the plate.',
      kept: () => 'The objects are on the plate as they were left; nothing was sliced.',
      recover: (d) => d.limited ? 'Check the nozzle assignment, move the model away from excluded areas or reduce its height.' :
        'Move it back with the Move tool, make it smaller with the Scale tool, or press Arrange all.',
      actions: () => [{ id: 'go-prepare', label: 'Open Prepare' }],
    },
    'view-3d': {
      code: 'BSG-VIEW-01', severity: 'info', where: 'Prepare',
      title: () => 'The 3D view is off',
      summary: (d) => (d.lost ? 'The 3D view stopped while the app was running.' : 'This computer could not start the 3D view.'),
      happened: (d) => stop(say(d.error, d.lost ? 'The graphics system dropped the 3D view' : 'The graphics system refused to start the 3D view')),
      kept: () => 'Slicing and the layer preview still work. The model stays open.',
      recover: (d) => (d.lost ? 'Restart the app to bring the 3D view back.' : 'Update the graphics driver, then restart the app.'),
      actions: () => [],
    },
    'printer-connect': {
      code: 'BSG-DEV-01', severity: 'needs', where: 'Device',
      title: (d) => `Could not connect to ${say(d.name, 'the printer')}`,
      summary: (d) => stop(netWords(d.error, 'The printer did not answer')),
      happened: (d) => `The printer${d.host ? ` at ${say(d.host)}` : ''} did not accept the connection. The message was: ${stop(say(d.error, 'none'))}`,
      kept: () => 'The saved printer and its access code are unchanged.',
      recover: () => 'Check that the printer is on, on the same network, and in LAN mode with the access code shown on its screen. Then connect again.',
      actions: () => [{ id: 'go-device', label: 'Open Device' }],
    },
    'printer-fault': {
      code: 'BSG-DEV-02', severity: 'blocking', where: 'Device', alarm: true,
      title: (d) => `${say(d.name, 'The printer')} reports a fault`,
      summary: (d) => (d.job ? `The print "${say(d.job)}" stopped at ${Math.round(Number(d.percent) || 0)}%.` : 'The printer stopped.'),
      happened: (d) => `The printer reported that the print failed${faultCode(d.fault) ? ` with fault code ${faultCode(d.fault)}` : ''}.`,
      kept: () => 'The sliced file on this computer is unchanged. The app sent no command to the printer because of the fault.',
      recover: () => 'Look at the printer and its screen first. Clear the fault there, then send the plate again.',
      actions: () => [{ id: 'go-device', label: 'Open Device' }],
    },
    'printer-lost': {
      code: 'BSG-DEV-03', severity: 'needs', where: 'Device',
      title: (d) => `${say(d.name, 'The printer')} went offline`,
      summary: () => 'The connection to the printer closed.',
      happened: () => 'The printer stopped answering, so the app no longer sees its status.',
      kept: () => 'The saved printer is unchanged. Nothing was sent to it when the connection closed.',
      recover: () => 'Check the printer and the network, then connect again.',
      actions: () => [{ id: 'go-device', label: 'Open Device' }],
    },
    'send-failed': {
      code: 'BSG-DEV-04', severity: 'needs', where: 'Device',
      title: (d) => `${say(d.file, 'The file')} was not sent`,
      summary: (d) => stop(say(d.error, 'The upload stopped')),
      happened: (d) => `The upload to ${say(d.name, 'the printer')} did not finish. The message was: ${stop(say(d.error, 'none'))}`,
      kept: () => 'The file on this computer is unchanged.',
      recover: () => 'Check the connection and the free space on the printer storage, then send it again.',
      actions: () => [{ id: 'go-device', label: 'Open Device' }],
    },
    'plugin-failed': {
      code: 'BSG-NET-01', severity: 'needs', where: 'Bambu account',
      title: () => 'The network plug-in could not be installed',
      summary: (d) => stop(say(d.error, 'The download did not finish')),
      happened: (d) => `The download or the check of the Bambu network plug-in failed. The message was: ${stop(say(d.error, 'none'))}`,
      kept: () => 'Printers on your own network work without the plug-in. Nothing was installed.',
      recover: () => 'Try the download again. If it keeps failing, check the internet connection.',
      actions: () => [{ id: 'retry-plugin', label: 'Try again' }],
    },
    'signin-failed': {
      code: 'BSG-NET-02', severity: 'needs', where: 'Bambu account',
      title: () => 'Sign-in did not finish',
      summary: (d) => stop(say(d.error, 'The sign-in window closed')),
      happened: (d) => `Signing in to the Bambu account did not finish. The message was: ${stop(say(d.error, 'none'))}`,
      kept: () => 'You are still signed out. Printers on your own network are not affected.',
      recover: () => 'Open Device and sign in again.',
      actions: () => [{ id: 'go-device', label: 'Open Device' }],
    },
  };

  const idFor = (kind, key) => (key === undefined || key === null || key === '' ? kind : `${kind}:${key}`);

  // Builds the full text of one problem. detail.key tells two problems of one kind apart (a printer id, a file).
  function make(kind, detail) {
    const k = KINDS[kind];
    if (!k) throw new Error(`Unknown problem kind: ${kind}`);
    const d = detail || {};
    return {
      id: idFor(kind, d.key), kind, code: k.code, severity: typeof k.severity === 'function' ? k.severity(d) : k.severity, where: k.where, alarm: !!k.alarm,
      title: k.title(d), summary: k.summary(d), happened: k.happened(d), kept: k.kept(d), recover: k.recover(d),
      actions: k.actions(d).map((a) => ({ ...a })),
      detail: { ...d },
    };
  }

  const searchText = (p) => [p.title, p.summary, p.where, p.code, severity(p.severity).label, p.happened, p.kept, p.recover].join(' ');

  // The open problems and the event log of one session.
  function createList({ logLimit = 300, now = Date.now } = {}) {
    const open = new Map();
    const log = [];
    const listeners = [];
    const emit = () => { for (const fn of listeners) fn(); };
    function note(text, tone = 'ok', at = now()) {
      log.unshift({ at, text: say(text, ''), tone });
      if (log.length > logLimit) log.length = logLimit;
    }
    return {
      // The same problem reported again replaces the earlier report and counts up.
      report(kind, detail, at = now()) {
        const p = make(kind, detail);
        const had = open.get(p.id);
        p.firstAt = had ? had.firstAt : at;
        p.at = at;
        p.times = had ? had.times + 1 : 1;
        open.set(p.id, p);
        note(`${had ? 'Seen again' : 'Reported'}: ${p.title}. Code ${p.code}.`, severity(p.severity).tone, at);
        emit();
        return p;
      },
      resolve(id, how = 'Resolved', at = now()) {
        const p = open.get(id);
        if (!p) return false;
        open.delete(id);
        note(`${how}: ${p.title}. Code ${p.code}.`, 'ok', at);
        emit();
        return true;
      },
      // Resolves every open problem of one kind, such as every failed slice once a slice works.
      resolveKind(kind, how, at) {
        let n = 0;
        for (const p of [...open.values()]) if (p.kind === kind && this.resolve(p.id, how, at)) n += 1;
        return n;
      },
      get: (id) => open.get(id) || null,
      has: (id) => open.has(id),
      // Most serious first, then newest first.
      list: () => [...open.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.at - a.at),
      shown(sev, test) {
        return this.list().filter((p) => (!sev || sev === 'all' || p.severity === sev) && (!test || test(searchText(p))));
      },
      counts() {
        const c = { all: open.size, blocking: 0, needs: 0, info: 0 };
        for (const p of open.values()) c[p.severity] += 1;
        return c;
      },
      note(text, tone, at) { note(text, tone, at); emit(); },
      log: () => log.slice(),
      onChange: (fn) => listeners.push(fn),
    };
  }

  return { SEVERITIES, KINDS, severity, make, idFor, faultCode, searchText, createList };
});
