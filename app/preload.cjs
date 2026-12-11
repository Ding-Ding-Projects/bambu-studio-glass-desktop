// The only bridge between the page and the main process.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('bsg', {
  engineVersion: () => ipcRenderer.invoke('engine:version'),
  pickModel: () => ipcRenderer.invoke('model:pick'),
  pickGcode: () => ipcRenderer.invoke('gcode:pick'),
  dropped: (file) => ipcRenderer.invoke('file:dropped', webUtils.getPathForFile(file)),
  modelInfo: (p, opts) => ipcRenderer.invoke('model:info', p, opts),
  slice: (p, opts) => ipcRenderer.invoke('model:slice', p, opts),
  readGcode: (p) => ipcRenderer.invoke('gcode:read', p),
  exportGcode: (p) => ipcRenderer.invoke('gcode:export', p),
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
  onWindowState: (fn) => ipcRenderer.on('window:state', (_e, s) => fn(s)),
  platform: process.platform,
});
