// The only bridge between the page and the main process.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');

contextBridge.exposeInMainWorld('bsg', {
  engineVersion: () => ipcRenderer.invoke('engine:version'),
  pickModel: () => ipcRenderer.invoke('model:pick'),
  pickGcode: () => ipcRenderer.invoke('gcode:pick'),
  dropped: (file) => ipcRenderer.invoke('file:dropped', webUtils.getPathForFile(file)),
  modelInfo: (p, opts) => ipcRenderer.invoke('model:info', p, opts),
  slice: (p, opts) => ipcRenderer.invoke('model:slice', p, opts),
  readGcode: (p) => ipcRenderer.invoke('gcode:read', p),
  exportGcode: (p) => ipcRenderer.invoke('gcode:export', p),
  project: {
    pick: () => ipcRenderer.invoke('project:pick'),
    read: (p) => ipcRenderer.invoke('project:read', p),
    picture: (p, entry) => ipcRenderer.invoke('project:picture', p, entry),
    saveFile: (p, entry) => ipcRenderer.invoke('project:save-file', p, entry),
  },
  slicer: {
    state: () => ipcRenderer.invoke('slicer:state'),
    profiles: (query) => ipcRenderer.invoke('slicer:profiles', query),
    select: (sel) => ipcRenderer.invoke('slicer:select', sel),
    onProgress: (fn) => ipcRenderer.on('slicer:progress', (_e, m) => fn(m)),
  },
  // What a printer, process or Ink preset holds, for Prepare's defaults and its changed marks.
  presets: {
    settings: (query) => ipcRenderer.invoke('presets:settings', query),
  },
  // Places a slice can run besides this computer. Slicing itself stays on
  // slice(path, { destination }); progress keeps coming through slicer.onProgress.
  destinations: {
    list: () => ipcRenderer.invoke('destinations:list'),
    save: (input) => ipcRenderer.invoke('destinations:save', input),
    remove: (id) => ipcRenderer.invoke('destinations:remove', id),
    select: (id) => ipcRenderer.invoke('destinations:select', id),
    options: (o) => ipcRenderer.invoke('destinations:options', o),
    check: (id) => ipcRenderer.invoke('destinations:check', id),
    cancel: () => ipcRenderer.invoke('destinations:cancel'),
    signInState: (kind) => ipcRenderer.invoke('destinations:sign-in-state', kind),
    signIn: (kind) => ipcRenderer.invoke('destinations:sign-in', kind),
    onSignInCode: (fn) => ipcRenderer.on('destinations:sign-in-code', (_e, c) => fn(c)),
    setUp: (id) => ipcRenderer.invoke('destinations:setup', id),
    onSetUpStep: (fn) => ipcRenderer.on('destinations:setup-step', (_e, st) => fn(st)),
  },
  printers: {
    list: () => ipcRenderer.invoke('printer:list'),
    add: (p) => ipcRenderer.invoke('printer:add', p),
    remove: (id) => ipcRenderer.invoke('printer:remove', id),
    connect: (id) => ipcRenderer.invoke('printer:connect', id),
    disconnect: (id) => ipcRenderer.invoke('printer:disconnect', id),
    command: (id, kind, opts) => ipcRenderer.invoke('printer:command', id, kind, opts),
    pickFile: () => ipcRenderer.invoke('printer:pick-file'),
    send: (id, p, opts) => ipcRenderer.invoke('printer:send', id, p, opts),
    onStatus: (fn) => ipcRenderer.on('printer:status', (_e, m) => fn(m)),
    onError: (fn) => ipcRenderer.on('printer:error', (_e, m) => fn(m)),
    onUpload: (fn) => ipcRenderer.on('printer:upload', (_e, m) => fn(m)),
  },
  cloud: {
    state: () => ipcRenderer.invoke('cloud:state'),
    acceptTerms: () => ipcRenderer.invoke('cloud:accept-terms'),
    declineTerms: () => ipcRenderer.invoke('cloud:decline-terms'),
    setAuto: (on) => ipcRenderer.invoke('cloud:set-auto', on),
    setRegion: (r) => ipcRenderer.invoke('cloud:set-region', r),
    downloadNow: () => ipcRenderer.invoke('cloud:download-now'),
    signIn: () => ipcRenderer.invoke('cloud:signin'),
    signOut: () => ipcRenderer.invoke('cloud:signout'),
    onPlugin: (fn) => ipcRenderer.on('cloud:plugin', (_e, m) => fn(m)),
    onAccount: (fn) => ipcRenderer.on('cloud:account', (_e, m) => fn(m)),
    onError: (fn) => ipcRenderer.on('cloud:error', (_e, m) => fn(m)),
  },
  prefs: {
    get: () => ipcRenderer.invoke('prefs:get'),
    set: (key, value) => ipcRenderer.invoke('prefs:set', key, value),
    reset: (keys) => ipcRenderer.invoke('prefs:reset', keys),
    restoreBackup: () => ipcRenderer.invoke('prefs:restore-backup'),
    acknowledgeDamage: () => ipcRenderer.invoke('prefs:acknowledge-damage'),
  },
  recents: {
    list: () => ipcRenderer.invoke('recents:list'),
    add: (p) => ipcRenderer.invoke('recents:add', p),
    pin: (p, on) => ipcRenderer.invoke('recents:pin', p, on),
    remove: (p) => ipcRenderer.invoke('recents:remove', p),
    clear: () => ipcRenderer.invoke('recents:clear'),
    open: (p) => ipcRenderer.invoke('recents:open', p),
  },
  appInfo: () => ipcRenderer.invoke('app:info'),
  // Interface size: the whole page is scaled, between 75% and 200%.
  setZoom: (factor) => { const f = Number(factor); if (Number.isFinite(f)) webFrame.setZoomFactor(Math.min(2, Math.max(0.75, f))); },
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
  onWindowState: (fn) => ipcRenderer.on('window:state', (_e, s) => fn(s)),
  platform: process.platform,
});
