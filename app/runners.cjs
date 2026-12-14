// Choosing a build machine: the main-process side. It opens a runner list saved from
// `gh api .../actions/runners` and saves the workflow file that makes the same choice at run time.
// It never calls GitHub itself.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');
const R = require('./ui/lib/runners-core.js');

const MAX = 2 * 1024 * 1024;

/** Reads a saved runner list and checks it parses before the page sees it. */
function readRunners(file) {
  const st = fs.statSync(file);
  if (!st.isFile() || st.size > MAX) throw new Error('That is not a runner list of at most 2 MiB.');
  const text = fs.readFileSync(file, 'utf8');
  R.parse(text);
  return { name: path.basename(file), text };
}

/** Only a workflow this page wrote can be saved. */
function isWorkflow(text) {
  const s = String(text || '');
  return s.length < 64 * 1024 && /^# Choose where [a-z-]+ runs:/.test(s) && /runs-on: \$\{\{ fromJSON\(needs\.pick\.outputs\.runs-on\) \}\}/.test(s);
}

function registerRunnersIpc({ ipcMain, dialog, getWin }) {
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  h('runners:open', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Open a saved runner list', properties: ['openFile'], filters: [{ name: 'Runner list', extensions: ['json', 'txt'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return readRunners(r.filePaths[0]);
  });
  h('runners:saveWorkflow', async (text, job) => {
    if (!isWorkflow(text)) throw new Error('Only the workflow this page wrote can be saved.');
    const base = String(job || 'build').replace(/[^a-z-]/g, '').slice(0, 40) || 'build';
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save the workflow file', defaultPath: `${base}-runner-choice.yml`, filters: [{ name: 'Workflow file', extensions: ['yml', 'yaml'] }] });
    if (r.canceled || !r.filePath) return { saved: false };
    fs.writeFileSync(r.filePath, String(text));
    return { saved: true, name: path.basename(r.filePath) };
  });
}

module.exports = { readRunners, isWorkflow, registerRunnersIpc };
