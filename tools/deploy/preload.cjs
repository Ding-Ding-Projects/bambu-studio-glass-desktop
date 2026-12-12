'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const {contextBridge,ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('deploy',{
  invoke:(action,raw) => ipcRenderer.invoke('deploy',action,raw),
  progress:fn => ipcRenderer.on('progress',(_event,state) => fn(state))
});
