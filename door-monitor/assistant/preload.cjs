'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('da', {
  info: () => ipcRenderer.invoke('da:info'),
  saveChoices: (c) => ipcRenderer.invoke('da:save-choices', c),
  check: (o) => ipcRenderer.invoke('da:check', o),
  checkPort: (o) => ipcRenderer.invoke('da:check-port', o),
  status: (o) => ipcRenderer.invoke('da:status', o),
  deploy: (o, handOver) => ipcRenderer.invoke('da:deploy', o, handOver),
  cancel: () => ipcRenderer.invoke('da:cancel'),
  open: (o, how) => ipcRenderer.invoke('da:open', o, how),
  copy: (text) => ipcRenderer.invoke('da:copy', text),
  setPassword: (o, password) => ipcRenderer.invoke('da:set-password', o, password),
  handOver: (o, printer) => ipcRenderer.invoke('da:hand-over', o, printer),
  logs: (o, on) => ipcRenderer.invoke('da:logs', o, on),
  stop: (o) => ipcRenderer.invoke('da:stop', o),
  removeTicket: () => ipcRenderer.invoke('da:remove-ticket'),
  remove: (o, how) => ipcRenderer.invoke('da:remove', o, how),
  window: (what) => ipcRenderer.send('da:window', what),
  onSteps: (fn) => ipcRenderer.on('da:steps', (_e, d) => fn(d)),
  onStep: (fn) => ipcRenderer.on('da:step', (_e, d) => fn(d)),
  onLog: (fn) => ipcRenderer.on('da:log', (_e, d) => fn(d)),
  onLogsEnded: (fn) => ipcRenderer.on('da:logs-ended', () => fn()),
});
