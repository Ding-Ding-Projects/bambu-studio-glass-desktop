// Preload for Bambu's own sign-in page. Bambu Studio's page posts its result to window.wx;
// this hands the same message to the app and exposes nothing else.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('wx', {
  postMessage: (msg) => ipcRenderer.send('cloud:page-message', typeof msg === 'string' ? msg : JSON.stringify(msg)),
});
