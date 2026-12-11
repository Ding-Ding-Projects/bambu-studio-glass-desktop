'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('ba', {
  info: () => ipcRenderer.invoke('ba:info'),
  pickFolder: () => ipcRenderer.invoke('ba:pick-folder'),
  checkFolder: (dir) => ipcRenderer.invoke('ba:check-folder', dir),
  useBundle: () => ipcRenderer.invoke('ba:use-bundle'),
  tools: (dir) => ipcRenderer.invoke('ba:tools', dir),
  start: (opts) => ipcRenderer.invoke('ba:start', opts),
  stop: () => ipcRenderer.invoke('ba:stop'),
  copy: (text) => ipcRenderer.invoke('ba:copy', text),
  openOutput: (dir) => ipcRenderer.invoke('ba:open-output', dir),
  window: (what) => ipcRenderer.send('ba:window', what),
  pathOf: (file) => webUtils.getPathForFile(file),
  onLog: (fn) => ipcRenderer.on('ba:log', (_e, d) => fn(d)),
  onDone: (fn) => ipcRenderer.on('ba:done', (_e, d) => fn(d)),
});
