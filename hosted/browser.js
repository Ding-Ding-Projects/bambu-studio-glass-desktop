// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';

  let sessionRequest;
  const reviewedGcode = new Map();
  const ready = () => {
    if (!sessionRequest) sessionRequest = fetch('/api/session').then((r) => r.json()).catch((error) => {
      sessionRequest = null;
      throw error;
    });
    return sessionRequest;
  };

  async function stateOrSignIn() {
    const state = await ready();
    if (!state.authenticated) location.replace('/sign-in');
    return state;
  }

  async function post(url, payload, headers = {}) {
    try {
      const state = await stateOrSignIn();
      if (!state.authenticated) return { ok: false, error: 'Sign in to continue.' };
      const response = await fetch(url, { method: 'POST', body: payload, headers: { ...headers, 'X-CSRF-Token': state.csrf } });
      if (response.status === 401) location.replace('/sign-in');
      if (response.status === 204) return { ok: true };
      const data = await response.json();
      return response.ok ? data : { ok: false, error: data.error || 'The service could not complete the action.' };
    } catch {
      return { ok: false, error: 'The hosted service did not answer.' };
    }
  }

  const call = async (action, ...values) => {
    const args = values.map((value) => ArrayBuffer.isView(value) ? Array.from(value) : value);
    const data = JSON.stringify({ action, args }, (_key, value) => ArrayBuffer.isView(value) ? Array.from(value) : value);
    const answer = await post('/api/actions', data, { 'Content-Type': 'application/json' });
    return answer.ok === false ? answer : answer.result;
  };

  let stream;
  const callbacks = new Map();
  function listen(channel, fn) {
    if (!callbacks.has(channel)) callbacks.set(channel, new Set());
    callbacks.get(channel).add(fn);
    if (!stream) {
      stream = new EventSource('/api/events');
      stream.onmessage = (event) => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.payload?.encoding === 'base64' && message.channel === 'printer:camera-frame') {
          message.payload.jpeg = Uint8Array.from(atob(message.payload.jpeg), (c) => c.charCodeAt(0));
        }
        for (const callback of callbacks.get(message.channel) || []) callback(message.payload);
      };
      stream.onerror = () => {
        if (stream.readyState !== EventSource.CLOSED) return;
        sessionRequest = null;
        stateOrSignIn().catch(() => {});
      };
    }
    return () => callbacks.get(channel)?.delete(fn);
  }

  function pick(accept) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.addEventListener('change', () => resolve(input.files?.[0] || null), { once: true });
      input.addEventListener('cancel', () => resolve(null), { once: true });
      input.click();
    });
  }

  const upload = (file) => file ? post('/api/files?name=' + encodeURIComponent(file.name), file) : Promise.resolve(null);
  async function pickUpload(accept) { return (await upload(await pick(accept)))?.path || null; }
  async function fileText(accept, max = 256 * 1024) {
    const file = await pick(accept);
    if (!file) return null;
    if (file.size > max) throw new Error('The file is too large.');
    return file.text();
  }

  function saveLink(url, filename) {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
  }

  function downloadResult(result) {
    if (result?.ok && result.path) saveLink('/api/files/' + encodeURIComponent(result.path), result.name || '');
    return result;
  }

  async function downloadCall(action, ...args) {
    return downloadResult(await call(action, ...args));
  }

  function saveContent(data, name, mime = 'text/plain') {
    const url = URL.createObjectURL(new Blob([data], { type: mime }));
    saveLink(url, String(name || 'download.txt'));
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: true, name, path: name };
  }

  function openTrusted(url, origins) {
    try {
      const address = new URL(url);
      if (address.username || address.password || !origins.includes(address.origin)) return false;
      window.open(address.href, '_blank', 'noopener,noreferrer');
      return true;
    } catch { return false; }
  }

  const api = {

  engineVersion: () => call('engine:version'),
  pickModel: () => call('model:pick'),
  pickGcode: () => call('gcode:pick'),
  modelInfo: (p, opts) => call('model:info', p, opts),
  slice: (p, opts) => call('model:slice', p, opts),
    readGcode: async (ref) => {
      const request = {};
      reviewedGcode.set(ref, request);
      if (reviewedGcode.size > 512) reviewedGcode.delete(reviewedGcode.keys().next().value);
      const result = await call('gcode:read', ref);
      if (reviewedGcode.get(ref) === request) {
        if (result?.ok && result.exportId) reviewedGcode.set(ref, result.exportId);
        else reviewedGcode.delete(ref);
      }
      return result;
    },
  melodies: {
    get: () => call('melodies:get'),
    set: (picks) => call('melodies:set', picks),
    randomGet: () => call('melodies:random-get'),
    randomSet: (r) => call('melodies:random-set', r),
    exportFile: (picks) => call('melodies:export', picks),
    importFile: () => call('melodies:import'),
    draftGet: () => call('melody:draft-get'),
    draftSet: (melody) => call('melody:draft-set', melody),
    saveTune: (melody) => call('melody:save', melody),
    openTune: () => call('melody:open'),
    printerGet: () => call('printer-melodies:get'),
    printerSet: (printer, side, melody) => call('printer-melodies:set', printer, side, melody),
  },
  project: {
    pick: () => call('project:pick'),
    read: (p) => call('project:read', p),
    picture: (p, entry) => call('project:picture', p, entry),
    saveFile: (p, entry) => call('project:save-file', p, entry),
    versions: (p) => call('projectHistory:list', p),
    toPrepare: (p, bed) => call('project:to-prepare', p, bed),
    saveVersion: (p, n) => call('projectHistory:save', p, n),
  },
  slicer: {
    state: () => call('slicer:state'),
    profiles: (query) => call('slicer:profiles', query),
    select: (sel) => call('slicer:select', sel),
    onProgress: (fn) => listen('slicer:progress', fn),
    onEstimate: (fn) => listen('slicer:estimate', fn),
  },
  // What a printer, process or Ink preset holds, for Prepare's defaults and its changed marks.
  presets: {
    settings: (query) => call('presets:settings', query),
    mine: () => call('userPresets:list'),
    saveMine: (q) => call('userPresets:save', q),
    removeMine: (q) => call('userPresets:remove', q),
    selectMine: (q) => call('userPresets:select', q),
  },
  // Calibration values of your own, from the Calibration workspace, and the ones Prepare slices with.
  calibration: {
    list: () => call('calibration:list'),
    save: (q) => call('calibration:save', q),
    forget: (q) => call('calibration:forget', q),
  },
  // Help: the articles carried inside the app, the changelog, this copy's version and release notes.
  tools: {
    b64Pick: () => call('tools:b64-pick'),
    b64File: (id, p, opts) => call('tools:b64-file', id, p, opts),
    b64Pause: (id, on) => call('tools:b64-pause', id, on),
    b64Cancel: (id) => call('tools:b64-cancel', id),
    b64Undo: (p) => call('tools:b64-undo', p),
    b64Save: (data, name) => call('tools:b64-save', data, name),
    textOpen: () => call('tools:text-open'),
    textSave: (text, name) => call('tools:b64-save', { text: String(text) }, name),
    onB64Progress: (fn) => listen('tools:b64-progress', fn),
  },
  // Project notes: rich text kept with each project on this computer, plain plate labels, and settings.
  notes: {
    list: (p) => call('notes:list', p),
    get: (p, id) => call('notes:get', p, id),
    create: (p, doc) => call('notes:create', p, doc),
    save: (p, id, doc) => call('notes:save', p, id, doc),
    history: (p, id) => call('notes:history', p, id),
    restore: (p, id, at) => call('notes:restore', p, id, at),
    remove: (p, id) => call('notes:remove', p, id),
    label: (p, plate, text) => call('notes:label', p, plate, text),
    settings: (over) => call('notes:settings', over),
    clipboard: () => call('notes:clipboard'),
  },
  // The file converter: what a file is, the converters for it and the queue.
  convert: {
    catalog: () => call('convert:catalog'),
    pick: () => call('convert:pick'),
    plan: (p, cid, tid, dir) => call('convert:plan', p, cid, tid, dir),
    folder: () => call('convert:folder'),
    add: (p, cid, tid, dir) => call('convert:add', p, cid, tid, dir),
    cancel: (id) => call('convert:cancel', id),
    pause: (on) => call('convert:pause', on),
    clear: () => call('convert:clear'),
    list: () => call('convert:list'),
    storage: (dir) => call('convert:storage', dir),
    show: (id) => call('convert:show', id),
    onQueue: (fn) => listen('convert:queue', fn),
  },
  help: {
    list: () => call('help:list'),
    get: (id) => call('help:get', id),
    changelog: () => call('help:changelog'),
    about: () => call('help:about'),
    notes: (q) => call('help:notes', q),
  },
  // Places a slice can run besides this computer. Slicing itself stays on
  // slice(path, { destination }); progress keeps coming through slicer.onProgress.
  destinations: {
    list: () => call('destinations:list'),
    save: (input) => call('destinations:save', input),
    remove: (id) => call('destinations:remove', id),
    select: (id) => call('destinations:select', id),
    options: (o) => call('destinations:options', o),
    check: (id) => call('destinations:check', id),
    cancel: () => call('destinations:cancel'),
    signInState: (kind) => call('destinations:sign-in-state', kind),
    signIn: (kind) => call('destinations:sign-in', kind),
    onSignInCode: (fn) => listen('destinations:sign-in-code', fn),
    setUp: (id) => call('destinations:setup', id),
    onSetUpStep: (fn) => listen('destinations:setup-step', fn),
  },
  history: {
    list: () => call('history:list'),
    remove: (id) => call('history:remove', id),
    clear: () => call('history:clear'),
    onChange: (fn) => listen('history:changed', fn),
  },
  printers: {
    list: () => call('printer:list'),
    add: (p) => call('printer:add', p),
    remove: (id) => call('printer:remove', id),
    connect: (id, binding) => binding === undefined ? call('printer:connect', id) : call('printer:connect', id, binding),
    disconnect: (id) => call('printer:disconnect', id),
    command: (id, kind, opts) => call('printer:command', id, kind, opts),
    playMelody: (id, melody) => call('printer:melody-play', id, melody),
    pickFile: () => call('printer:pick-file'),
    send: (id, p, opts) => call('printer:send', id, p, opts),
    onStatus: (fn) => listen('printer:status', fn),
    onError: (fn) => listen('printer:error', fn),
    onUpload: (fn) => listen('printer:upload', fn),
    onDoor: (fn) => listen('printer:door', fn),
    onMoved: (fn) => listen('printer:moved', fn),
    onSearching: (fn) => listen('printer:searching', fn),
    camera: {
      start: (id) => call('printer:camera-start', id),
      stop: (id) => call('printer:camera-stop', id),
      save: (id) => call('printer:camera-save', id),
      onFrame: (fn) => listen('printer:camera-frame', fn),
      onState: (fn) => listen('printer:camera-state', fn),
    },
  },
  door: {
    chime: () => call('door:chime-get'),
    setChime: (patch) => call('door:chime-set', patch),
    preview: (id, open, chimeId) => call('door:chime-preview', id, open, chimeId),
  },
  monitor: {
    info: () => call('monitor:info'),
    connect: (input) => call('monitor:connect', input),
    forget: () => call('monitor:forget'),
    state: () => call('monitor:state'),
    setPassword: (next) => call('monitor:set-password', next),
    cooldown: (on) => call('monitor:cooldown', on),
    queue: (p, opts) => call('monitor:queue', p, opts),
    open: () => call('monitor:open'),
    guide: () => call('monitor:guide'),
    copyPassword: () => call('monitor:copy-password'),
  },
  cloud: {
    state: () => call('cloud:state'),
    acceptTerms: () => call('cloud:accept-terms'),
    declineTerms: () => call('cloud:decline-terms'),
    setAuto: (on) => call('cloud:set-auto', on),
    setRegion: (r) => call('cloud:set-region', r),
    downloadNow: () => call('cloud:download-now'),
    signIn: () => call('cloud:signin'),
    signOut: () => call('cloud:signout'),
    onPlugin: (fn) => listen('cloud:plugin', fn),
    onAccount: (fn) => listen('cloud:account', fn),
    onError: (fn) => listen('cloud:error', fn),
  },
  // Path boxes in settings: a dropped file gives its path here, and the main process checks it.
  paths: {
    check: (p, opts) => call('paths:check', p, opts),
    browse: (opts) => call('paths:browse', opts),
  },
  prefs: {
    get: () => call('prefs:get'),
    set: (key, value) => call('prefs:set', key, value),
    reset: (keys) => call('prefs:reset', keys),
    restoreBackup: () => call('prefs:restore-backup'),
    acknowledgeDamage: () => call('prefs:acknowledge-damage'),
  },
  recents: {
    list: () => call('recents:list'),
    add: (p) => call('recents:add', p),
    pin: (p, on) => call('recents:pin', p, on),
    remove: (p) => call('recents:remove', p),
    clear: () => call('recents:clear'),
    open: (p) => call('recents:open', p),
  },
  appInfo: () => call('app:info'),
  wording: () => call('wording:get'),
  updates: {
    state: () => call('updates:state'),
    check: () => call('updates:check'),
    later: () => call('updates:later'),
    install: () => call('updates:install'),
    page: () => call('updates:page'),
    onChange: (fn) => listen('updates:changed', fn),
  },
  // Interface size: the whole page is scaled, between 75% and 200%.
  onWindowState: (fn) => listen('window:state', fn),
  };
  Object.assign(api, {
    hosted: true,
    targets: { list: () => call('targets:list'), save: (input) => call('targets:save', input), remove: (input) => call('targets:remove', input) },
    platform: 'browser',
    pickModel: () => pickUpload('.stl,.obj'),
    pickGcode: () => pickUpload('.gcode,.gco,.g'),
    dropped: async (file) => {
      if (!/\.(stl|obj|3mf|gcode|gco|g)$/i.test(file?.name || '')) return { kind: 'unsupported', path: null };
      return upload(file);
    },
    exportGcode: async (ref, review, stillCurrent) => {
      if (typeof review === 'function') { stillCurrent = review; review = null; }
      const exportId = review ?? reviewedGcode.get(ref);
      const current = () => reviewedGcode.get(ref) === exportId && (!stillCurrent || stillCurrent());
      const stale = () => ({ ok: false, stale: true });
      if (typeof exportId !== 'string' || !current()) return stale();
      const result = await call('gcode:export', ref, exportId);
      if (!current()) return stale();
      if (!result?.ok) return result;
      if (result.path !== ref || !/^[0-9a-f-]{36}$/.test(result.ticket)) return stale();
      try {
        const response = await fetch('/api/gcode-download/' + encodeURIComponent(result.ticket), { cache: 'no-store' });
        if (response.status === 401) location.replace('/sign-in');
        if (!response.ok) return { ok: false, error: 'The reviewed G-code is unavailable. Open the preview again.' };
        const bytes = await response.blob();
        if (!current()) return stale();
        const url = URL.createObjectURL(bytes);
        saveLink(url, result.name);
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        return { ok: true, path: ref, name: result.name };
      } catch { return { ok: false, error: 'The reviewed G-code download was interrupted.' }; }
    },
    setZoom: (value) => { const n = Number(value); if (Number.isFinite(n)) document.documentElement.style.zoom = String(Math.max(.75, Math.min(2, n))); },
    minimize: () => {},
    toggleMaximize: () => {},
    onWindowState: () => {},
    close: () => {},
    discoverList: (options) => call('discover:list', options),
    discoverOpen: (url) => Promise.resolve(openTrusted(url, ['https://makerworld.com', 'https://makerworld.com.cn'])),
    onDiscoverImport: () => {},
    logout: async () => {
      const result = await post('/api/logout');
      if (result.ok) { stream?.close(); location.replace('/sign-in'); }
      return result;
    },
  });
  Object.assign(api.project, {
    saveLayout: (layout) => downloadCall('project:save-layout', layout),
    pick: () => pickUpload('.3mf'),
    saveFile: (ref, entry) => downloadCall('project:save-file', ref, entry),
    saveVersion: (ref, revision) => downloadCall('projectHistory:save', ref, revision),
  });
  api.printers.pickFile = () => pickUpload('.gcode,.3mf');
  api.printers.camera.save = (id) => downloadCall('printer:camera-save', id);
  api.paths.forDrop = () => '';
  api.monitor.open = async () => {
    const info = await call('monitor:info');
    try {
      const u = new URL(info.url);
      return { ok: /^https?:$/.test(u.protocol) && openTrusted(info.url, [u.origin]) };
    } catch { return { ok: false, error: 'No door monitor is configured.' }; }
  };
  api.monitor.guide = () => ({ ok: openTrusted('https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/tree/main/door-monitor#readme', ['https://github.com']) });
  api.monitor.copyPassword = () => Promise.resolve({ ok: false, error: 'Saved monitor passwords cannot be copied from the hosted edition.' });
  api.notes.clipboard = async () => {
    try { return { text: await navigator.clipboard.readText(), html: '' }; }
    catch { return { text: '', html: '' }; }
  };
  api.melodies.importFile = async () => {
    try { const text = await fileText('.json'); return text === null ? { canceled: true } : call('melodies:import', text); }
    catch (error) { return { ok: false, error: error.message }; }
  };
  api.melodies.openTune = async () => {
    try { const text = await fileText('.json'); return text === null ? { canceled: true } : call('melody:open', text); }
    catch (error) { return { ok: false, error: error.message }; }
  };
  const saveTextCall = async (action, args) => {
    const result = await call(action, ...args);
    return result?.ok ? saveContent(result.text, result.name, 'application/json') : result;
  };
  api.melodies.saveTune = (tune) => saveTextCall('melody:save', [tune]);
  api.melodies.exportFile = (picks) => saveTextCall('melodies:export', [picks]);
  api.tools.textOpen = async () => {
    try {
      const file = await pick('text/*,.json,.csv,.md,.gcode');
      if (!file) return { canceled: true };
      if (file.size > 4 * 1024 * 1024) return { ok: false, error: 'The file is too large for the text tools.' };
      return { ok: true, name: file.name, text: await file.text() };
    } catch { return { ok: false, error: 'The file could not be read.' }; }
  };
  api.tools.textSave = (text, name) => Promise.resolve(saveContent(String(text), name));
  api.tools.b64Save = (data, name) => Promise.resolve(saveContent(data?.base64 == null ? data?.text || '' : Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0)), name, 'application/octet-stream'));
  api.tools.b64File = async (id, ref, options) => {
    const result = await call('tools:b64-file', id, ref, options);
    if (result?.ok) saveLink('/api/files/' + encodeURIComponent(result.out), result.name);
    return result;
  };
  api.tools.b64Pick = async () => api.tools.b64Dropped(await pick(''));
  api.tools.b64Dropped = async (file) => {
    const result = await upload(file);
    return result?.path ? { ...result, ok: true, size: file.size } : result;
  };
  api.convert.pick = async () => { const path = await pickUpload(''); return path ? call('convert:detect', path) : null; };
  api.convert.dropped = async (file) => { const result = await upload(file); return result?.path ? call('convert:detect', result.path) : result; };
  api.convert.folder = () => Promise.resolve(null);
  api.convert.show = (id) => downloadCall('convert:show', id);

  window.bsg = api;
  document.addEventListener('DOMContentLoaded', () => {
    const titlebar = document.getElementById('titlebar');
    for (const button of titlebar?.querySelectorAll('.g-winctl') || []) button.hidden = true;
    if (!titlebar) return;
    const button = document.createElement('button');
    button.id = 'btn-sign-out';
    button.className = 'g-btn is-tonal';
    button.type = 'button';
    const label = document.createElement('span');
    button.append(window.Kit.icon('x', 18), label);
    const updateLabel = () => {
      const lang = document.body.dataset.lang;
      label.textContent = lang === 'yue' ? '登出' : lang === 'both' ? 'Sign out / 登出' : 'Sign out';
    };
    updateLabel();
    new MutationObserver(updateLabel).observe(document.body, { attributes: true, attributeFilter: ['data-lang'] });
    button.addEventListener('click', async () => {
      const result = await api.logout();
      if (!result.ok) window.bsgUi?.problems?.report('sign-out', result);
    });
    titlebar.append(button);
  }, { once: true });
})();
