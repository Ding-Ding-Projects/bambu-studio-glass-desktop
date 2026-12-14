// The Test machines page in the main process. It drives VirtualBox through VBoxManage on this PC: it
// lists the machines VirtualBox knows, and starts, shuts down, reverts and deletes only the ones this
// app made (their description carries a mark). A new throwaway machine is made, installed unattended
// from an ISO the person picked and checked, waited on until the network and guest tools answer, and
// snapshotted as clean. VMware Workstation machines are written as a .vmx file and its script, and
// vmrun runs the ones it lists. The domain controller scripts are saved, copied into the machine and
// the health checks run inside it through the guest tools. Passwords are typed for each use, written
// only to a private temporary file for VBoxManage and removed straight after.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

require('./ui/lib/testvm-core.js');
const VM = globalThis.BSG_VM;
const MARK = 'Made by Bambu Studio Glass test machines';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Finding the tools ----------
// A tool is { cmd, pre, env }. A .cjs path (the stand-in used by tests) runs under this program as Node.
function asTool(p) {
  if (!p) return null;
  return /\.c?js$/.test(p) ? { cmd: process.execPath, pre: [p], env: { ELECTRON_RUN_AS_NODE: '1' } } : { cmd: p, pre: [], env: {} };
}
function findTool(kind, env = process.env, platform = process.platform, exists = fs.existsSync) {
  const set = kind === 'vbox' ? env.BSG_VBOX : env.BSG_VMRUN;
  if (set) return asTool(set);
  const pf = env.ProgramFiles || 'C:\\Program Files';
  const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const places = kind === 'vbox'
    ? (platform === 'win32' ? [path.win32.join(pf, 'Oracle', 'VirtualBox', 'VBoxManage.exe')]
      : platform === 'darwin' ? ['/Applications/VirtualBox.app/Contents/MacOS/VBoxManage', '/usr/local/bin/VBoxManage']
        : ['/usr/bin/VBoxManage', '/usr/local/bin/VBoxManage', '/usr/bin/vboxmanage'])
    : (platform === 'win32' ? [path.win32.join(pf86, 'VMware', 'VMware Workstation', 'vmrun.exe'), path.win32.join(pf, 'VMware', 'VMware Workstation', 'vmrun.exe')]
      : platform === 'darwin' ? ['/Applications/VMware Fusion.app/Contents/Library/vmrun'] : ['/usr/bin/vmrun', '/usr/local/bin/vmrun']);
  const hit = places.find((p) => exists(p));
  return hit ? asTool(hit) : null;
}

// Runs a tool. Never throws; gives { code, out, err }.
function run(tool, args, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    if (!tool) { resolve({ code: -1, out: '', err: 'not installed' }); return; }
    let child;
    try { child = spawn(tool.cmd, [...tool.pre, ...args], { windowsHide: true, cwd: tool.cwd || undefined, env: { ...process.env, ...tool.env } }); }
    catch (e) { resolve({ code: -1, out: '', err: e.message }); return; }
    let out = ''; let err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeoutMs);
    child.stdout.on('data', (d) => { out = (out + d).slice(-200000); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}
const why = (r) => (r.err || r.out).split(/\r?\n/).map((l) => l.replace(/^VBoxManage(\.exe)?: error: /, '').trim()).find(Boolean) || 'VBoxManage stopped without saying why.';

// "key=value" lines from --machinereadable, values unquoted.
function parseInfo(text) {
  const o = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^"?([^"=]+)"?=(.*)$/.exec(line);
    if (m) o[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return o;
}
const STATE = { running: 'Running', poweroff: 'Off', saved: 'Saved', aborted: 'Off', paused: 'Paused', starting: 'Starting', stopping: 'Stopping' };

// A private temporary file for one password, removed by the caller.
function secretFile(secret) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-tvm-'));
  const f = path.join(dir, 'pw');
  fs.writeFileSync(f, String(secret), { mode: 0o600 });
  return { file: f, remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
async function sha256File(file, onStep) {
  const h = crypto.createHash('sha256');
  const size = fs.statSync(file).size;
  let got = 0; let last = 0;
  for await (const b of fs.createReadStream(file, { highWaterMark: 4 * 1024 * 1024 })) {
    h.update(b); got += b.length;
    if (onStep && (got - last > 64 * 1024 * 1024 || got === size)) { last = got; onStep(size ? got / size : 1); }
  }
  return h.digest('hex');
}

// ---------- VirtualBox ----------
function makeVbox(tool, { pollMs = 20000, waitMs = 3 * 3600000 } = {}) {
  const vb = (args, o) => run(tool, args, o);
  async function info(id) {
    const r = await vb(['showvminfo', id, '--machinereadable']);
    if (r.code !== 0) return null;
    const i = parseInfo(r.out);
    const snaps = Object.entries(i).filter(([k]) => /^SnapshotName(-\d+)?$/.test(k)).map(([, v]) => v);
    const desc = i.description || '';
    return {
      id: i.UUID || id, name: i.name, provider: 'virtualbox', state: i.VMState, stateText: STATE[i.VMState] || i.VMState,
      os: i.ostype, cpus: Number(i.cpus) || 0, memGb: Math.round((Number(i.memory) || 0) / 102.4) / 10,
      mine: desc.startsWith(MARK), throwaway: desc.startsWith(MARK) && /throwaway/.test(desc), clean: snaps.includes('clean'), cfg: i.CfgFile || '',
    };
  }
  async function list() {
    const r = await vb(['list', 'vms']);
    if (r.code !== 0) throw new Error(why(r));
    const ids = [...r.out.matchAll(/^"(.*)" \{([0-9a-f-]+)\}$/gm)].map((m) => m[2]);
    return (await Promise.all(ids.map(info))).filter(Boolean);
  }
  async function mineOrThrow(id) {
    const m = await info(id);
    if (!m) throw new Error('VirtualBox no longer has this machine.');
    if (!m.mine) throw new Error(`${m.name} was not made by this app, so it is left alone.`);
    return m;
  }
  const must = async (args) => { const r = await vb(args); if (r.code !== 0) throw new Error(why(r)); return r; };
  async function waitState(id, state, ms = 180000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(Math.min(pollMs, 2000))) {
      const m = await info(id);
      if (m && m.state === state) return true;
    }
    return false;
  }
  async function prop(id, key) {
    const r = await vb(['guestproperty', 'get', id, key]);
    const m = /Value: (.*)/.exec(r.out);
    return m ? m[1].trim() : '';
  }
  return {
    tool, info, list,
    async version() { const r = await vb(['--version']); return r.code === 0 ? r.out.trim().replace(/r\d+$/, '') : ''; },
    async start(id, { window = false } = {}) { await mineOrThrow(id); await must(['startvm', id, '--type', window ? 'gui' : 'headless']); return info(id); },
    // A throwaway machine goes back to its clean snapshot once it has stopped.
    async shutdown(id) {
      const m = await mineOrThrow(id);
      if (m.state !== 'running') return m;
      await must(['controlvm', id, 'acpipowerbutton']);
      if (!(await waitState(id, 'poweroff'))) throw new Error(`${m.name} did not shut down within 3 minutes. Shut it down inside the machine, or try again.`);
      if (m.throwaway && m.clean) await must(['snapshot', id, 'restore', 'clean']);
      return info(id);
    },
    async revert(id) {
      const m = await mineOrThrow(id);
      if (!m.clean) throw new Error(`${m.name} has no snapshot named clean.`);
      if (m.state === 'running' || m.state === 'paused') { await must(['controlvm', id, 'poweroff']); await waitState(id, 'poweroff', 30000); }
      await must(['snapshot', id, 'restore', 'clean']);
      return info(id);
    },
    async remove(id) {
      const m = await mineOrThrow(id);
      if (m.state === 'running' || m.state === 'paused') { await must(['controlvm', id, 'poweroff']); await waitState(id, 'poweroff', 30000); }
      await must(['unregistervm', id, '--delete']);
      return { removed: m.name };
    },
    // Makes, installs and snapshots one machine. onStep({ n, state, text }) follows CREATE_STEPS.
    async create({ name, guest, cpu, memGb, diskGb, throwaway, iso, password, folder }, onStep = () => {}, signal) {
      const g = VM.guestOf(guest);
      const step = (n, state, text) => onStep({ n, state, text });
      const dir = path.join(folder, name.replace(/[^A-Za-z0-9._-]+/g, '-'));
      step(0, 'now', 'Making the machine');
      const made = await vb(['createvm', '--name', name, '--ostype', g.vbox, '--basefolder', folder, '--register']);
      if (made.code !== 0) throw new Error(why(made));
      const id = (/UUID: ([0-9a-f-]+)/.exec(made.out) || [])[1] || name;
      const desc = `${MARK}${throwaway ? ', throwaway' : ''}`;
      try {
        await must(['modifyvm', id, '--cpus', String(cpu), '--memory', String(Math.round(memGb * 1024)), '--vram', '128', '--graphicscontroller', 'vboxsvga', '--nic1', 'nat',
          ...(g.os === 'windows' ? ['--firmware', 'efi'] : []), ...(g.tpm ? ['--tpm-type', '2.0'] : [])]);
        await must(['modifyvm', id, '--description', desc]);
        fs.mkdirSync(dir, { recursive: true });
        const disk = path.join(dir, `${name}.vdi`);
        await must(['createmedium', 'disk', '--filename', disk, '--size', String(diskGb * 1024), '--variant', 'Standard']);
        await must(['storagectl', id, '--name', 'SATA', '--add', 'sata', '--controller', 'IntelAhci']);
        await must(['storageattach', id, '--storagectl', 'SATA', '--port', '0', '--device', '0', '--type', 'hdd', '--medium', disk]);
      } catch (e) { await vb(['unregistervm', id, '--delete']); throw e; }
      step(0, 'done', `${cpu} cores, ${memGb} GB`);
      step(1, 'now', 'Installing unattended');
      const pw = secretFile(password);
      try {
        const r = await vb(['unattended', 'install', id, '--iso', iso, '--user', 'tester', '--full-user-name', 'Tester', '--password-file', pw.file, '--install-additions', '--time-zone', 'UTC',
          ...(g.os === 'linux' ? ['--hostname', `${name.toLowerCase().replace(/[^a-z0-9-]/g, '-')}.lab`] : []), '--start-vm=headless'], { timeoutMs: 600000 });
        if (r.code !== 0) throw new Error(why(r));
      } finally { pw.remove(); }
      step(1, 'done', 'Started');
      // The network and the guest tools answer once the install has finished inside the machine.
      step(2, 'now', 'Waiting for an address'); step(3, 'now', 'Waiting');
      let ip = ''; let tools = '';
      for (const end = Date.now() + waitMs; Date.now() < end && !(ip && tools); await sleep(pollMs)) {
        if (signal && signal.aborted) throw new Error('Stopped. The machine is still there; delete it from the list if you do not want it.');
        if (!ip) { ip = await prop(id, '/VirtualBox/GuestInfo/Net/0/V4/IP'); if (ip) step(2, 'done', ip); }
        if (!tools) { tools = await prop(id, '/VirtualBox/GuestAdd/Version'); if (tools) step(3, 'done', `Version ${tools}`); }
      }
      if (!(ip && tools)) throw new Error(`${name} did not answer within ${Math.round(waitMs / 3600000)} hours. It is still there; look at it in VirtualBox.`);
      step(4, 'now', 'Shutting down');
      await must(['controlvm', id, 'acpipowerbutton']);
      if (!(await waitState(id, 'poweroff', 600000))) throw new Error(`${name} did not shut down for its snapshot.`);
      step(4, 'now', 'Taking the snapshot');
      await must(['snapshot', id, 'take', 'clean', '--description', 'Clean install, guest tools answering']);
      step(4, 'done', 'clean');
      return { ...(await info(id)), ip, tools };
    },
    // Copies files into a running machine through the guest tools.
    async copyIn(id, files, { user, password, to }) {
      const pw = secretFile(password);
      try { await must(['guestcontrol', id, 'copyto', '--username', user, '--passwordfile', pw.file, '--target-directory', to, ...files]); } finally { pw.remove(); }
    },
    // Runs a PowerShell script inside a running Windows machine and gives its exit code and output.
    async runPs(id, script, { user, password }) {
      const pw = secretFile(password);
      try {
        const enc = Buffer.from(script, 'utf16le').toString('base64');
        const r = await vb(['guestcontrol', id, 'run', '--username', user, '--passwordfile', pw.file, '--exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '--',
          'powershell.exe', '-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { timeoutMs: 600000 });
        if (r.code !== 0 && /not ready|No credentials|authenticat|password/i.test(r.err)) throw new Error(why(r));
        return { code: r.code, lines: `${r.out}\n${r.err}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) };
      } finally { pw.remove(); }
    },
  };
}
const CREATE_STEPS = ['Make the machine', 'Install the guest', 'Network reachable', 'Guest tools answer', 'Snapshot clean taken'];

// Health checks from dc-health.ps1's lines, in the order of VM.HEALTH.
function healthFrom(code, lines) {
  const has = (re) => lines.some((l) => re.test(l));
  const checks = [/dcdiag found problems/, /(SYSVOL|NETLOGON) share missing/, /DNS records missing/, /Time service not answering/].map((re) => ({ ok: !has(re) }));
  // A run that failed without naming a check counts against dcdiag, the broadest of them.
  if (code !== 0 && checks.every((c) => c.ok)) checks[0].ok = false;
  return checks;
}

// ---------- The list's own settings: groups and pins, and VMware machines this app wrote ----------
function makeStore(file) {
  const read = () => { try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return { marks: j.marks || {}, vmware: Array.isArray(j.vmware) ? j.vmware : [], domain: j.domain || 'lab.local' }; } catch { return { marks: {}, vmware: [], domain: 'lab.local' }; } };
  let st = read();
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(st, null, 1)); };
  return {
    get: () => st,
    mark(id, over) { st.marks[id] = { ...(st.marks[id] || {}), ...over }; save(); return st.marks[id]; },
    forget(id) { delete st.marks[id]; st.vmware = st.vmware.filter((v) => v.id !== id); save(); },
    addVmware(v) { st.vmware.push(v); save(); },
    domain(d) { st.domain = d; save(); },
  };
}
const groupGuess = (m) => (/ubuntu|debian|linux/i.test(m.os || '') ? 'linux' : /20\d\d|server|dc/i.test(`${m.os} ${m.name}`) ? 'domain' : 'release');

function registerTestvmIpc({ ipcMain, dialog, shell, app, getWin, env = process.env, pollMs }) {
  const store = makeStore(path.join(app.getPath('userData'), 'testvm.json'));
  const send = (ch, v) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, v); };
  const vbTool = findTool('vbox', env);
  const vmTool = findTool('vmrun', env);
  const poll = pollMs || Number(env.BSG_TVM_POLL_MS) || 0; // a quicker look for the stand-in in screenshots
  const vbox = makeVbox(vbTool, poll ? { pollMs: poll } : {});
  const folder = () => path.join(env.BSG_TVM_HOME || app.getPath('documents'), 'Test machines');
  const isos = new Map(); // picked ISO files and their SHA-256, by path, so only a picked file is used
  let busy = null;

  async function vmwareList() {
    const running = vmTool ? (await run(vmTool, ['-T', 'ws', 'list'])).out : '';
    return store.get().vmware.map((v) => {
      const made = fs.existsSync(path.join(path.dirname(v.vmx), `${path.basename(v.vmx, '.vmx')}.vmdk`));
      const on = running.split(/\r?\n/).some((l) => l.trim().toLowerCase() === v.vmx.toLowerCase());
      return { id: v.id, name: v.name, provider: 'vmware', state: on ? 'running' : made ? 'poweroff' : 'written', stateText: on ? 'Running' : made ? 'Off' : 'Script written', os: VM.guestOf(v.guest).label, cpus: v.cpu, memGb: v.memGb, mine: true, throwaway: v.throwaway, clean: made, vmx: v.vmx };
    });
  }
  async function state() {
    const providers = {
      virtualbox: { found: !!vbTool, version: vbTool ? await vbox.version() : '' },
      vmware: { found: !!vmTool, version: vmTool ? ((await run(vmTool, [])).out.match(/vmrun version ([\d.]+)/) || [])[1] || 'found' : '' },
    };
    let machines = []; let error = '';
    if (vbTool) { try { machines = await vbox.list(); } catch (e) { error = e.message; } }
    machines = [...machines, ...(await vmwareList())];
    const marks = store.get().marks;
    for (const m of machines) {
      const k = marks[m.id] || {};
      m.group = m.mine ? k.group || groupGuess(m) : 'other';
      m.pinned = !!k.pinned;
      m.label = VM.GUESTS.find((g) => g.id === k.guest)?.label || m.os;
    }
    return { platform: process.platform, providers, machines, error, domain: store.get().domain, folder: folder(), busy: !!busy, materialVbox: !!findMaterial(env) };
  }
  const guard = async (fn) => { try { return { ok: true, ...(await fn()) }; } catch (e) { return { ok: false, error: e.message }; } };
  const vmwareOf = (id) => store.get().vmware.find((v) => v.id === id);

  ipcMain.handle('tvm:state', state);
  ipcMain.handle('tvm:mark', (_e, id, over) => {
    const o = {};
    if (over && typeof over.pinned === 'boolean') o.pinned = over.pinned;
    if (over && VM.GROUPS.some(([g]) => g === over.group)) o.group = over.group;
    return store.mark(String(id), o);
  });
  ipcMain.handle('tvm:action', (_e, id, what) => guard(async () => {
    id = String(id);
    const vw = vmwareOf(id);
    if (vw) {
      if (!vmTool) throw new Error('VMware Workstation is not installed on this PC.');
      const args = { start: ['start', vw.vmx, 'nogui'], shutdown: ['stop', vw.vmx, 'soft'], revert: ['revertToSnapshot', vw.vmx, 'clean'], delete: ['deleteVM', vw.vmx] }[what];
      if (!args) throw new Error('Unknown action.');
      const r = await run(vmTool, ['-T', 'ws', ...args]);
      if (r.code !== 0) throw new Error((r.out || r.err).trim() || 'vmrun stopped without saying why.');
      if (what === 'shutdown' && vw.throwaway) await run(vmTool, ['-T', 'ws', 'revertToSnapshot', vw.vmx, 'clean']);
      if (what === 'delete') store.forget(id);
      return { name: vw.name };
    }
    const m = what === 'start' ? await vbox.start(id) : what === 'window' ? await vbox.start(id, { window: true }) : what === 'shutdown' ? await vbox.shutdown(id)
      : what === 'revert' ? await vbox.revert(id) : what === 'delete' ? await vbox.remove(id) : null;
    if (!m) throw new Error('Unknown action.');
    if (what === 'delete') store.forget(id);
    return { machine: m };
  }));
  ipcMain.handle('tvm:pick-iso', async (_e, given) => {
    let file = given ? String(given) : '';
    if (!file) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Pick the install ISO', properties: ['openFile'], filters: [{ name: 'Disc images', extensions: ['iso'] }, { name: 'All files', extensions: ['*'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    try {
      const size = fs.statSync(file).size;
      const sha256 = await sha256File(file, (f) => send('tvm:hash', { file, f }));
      isos.set(file, sha256);
      return { ok: true, file, name: path.basename(file), size, sha256 };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('tvm:create', (_e, o) => guard(async () => {
    if (busy) throw new Error('A machine is already being made.');
    const opts = { provider: o.provider === 'vmware' ? 'vmware' : 'virtualbox', name: String(o.name || '').trim(), guest: String(o.guest), cpu: Number(o.cpu) | 0, memGb: Number(o.memGb), diskGb: Number(o.diskGb) | 0, throwaway: !!o.throwaway, group: o.group };
    const taken = (await state()).machines.map((m) => m.name);
    const bad = VM.nameCheck(opts.name, taken) || VM.sizeCheck(opts);
    if (bad) throw new Error(bad);
    fs.mkdirSync(folder(), { recursive: true });
    if (opts.provider === 'vmware') {
      const dir = path.join(folder(), opts.name.replace(/[^A-Za-z0-9._-]+/g, '-'));
      fs.mkdirSync(dir, { recursive: true });
      const files = VM.vmwareFiles(opts);
      for (const f of files) fs.writeFileSync(path.join(dir, f.name), f.text, { flag: 'wx' });
      const id = `vmware-${crypto.randomBytes(6).toString('hex')}`;
      store.addVmware({ id, name: opts.name, guest: opts.guest, cpu: opts.cpu, memGb: opts.memGb, throwaway: opts.throwaway, vmx: path.join(dir, files[0].name) });
      store.mark(id, { group: opts.group || groupGuess({ os: VM.guestOf(opts.guest).label, name: opts.name }), guest: opts.guest });
      return { written: files.map((f) => path.join(dir, f.name)), folder: dir, name: opts.name };
    }
    if (!vbTool) throw new Error('VirtualBox is not installed on this PC. Install it from virtualbox.org.');
    const iso = String(o.iso || '');
    if (!isos.has(iso)) throw new Error('Pick the install ISO first, so its SHA-256 can be checked.');
    if (String(o.isoSha || '').toLowerCase() !== isos.get(iso)) throw new Error('The ISO changed since its SHA-256 was shown. Pick it again.');
    if (!o.matched) throw new Error('Compare the ISO\'s SHA-256 with the publisher\'s first.');
    if (!o.password || String(o.password).length < 8) throw new Error('Give the test account a password of at least 8 characters.');
    busy = new AbortController();
    try {
      const m = await vbox.create({ ...opts, iso, password: String(o.password), folder: folder() }, (s) => send('tvm:step', s), busy.signal);
      store.mark(m.id, { group: opts.group || groupGuess(m), guest: opts.guest });
      return { machine: m };
    } finally { busy = null; }
  }));
  ipcMain.handle('tvm:stop-create', () => { if (busy) busy.abort(); return true; });
  ipcMain.handle('tvm:domain', (_e, d) => { const c = VM.domainCheck(d); if (!c.error) store.domain(c.domain); return c; });
  ipcMain.handle('tvm:dc-save', (_e, d) => guard(async () => {
    const s = VM.dcScripts(d);
    if (s.error) throw new Error(s.error);
    const dir = path.join(folder(), `Domain ${s.domain}`);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of s.files) fs.writeFileSync(path.join(dir, f.name), f.text);
    return { folder: dir, files: s.files.map((f) => f.name) };
  }));
  // Puts both scripts on the desktop of the domain controller machine, to run there as administrator.
  ipcMain.handle('tvm:dc-copy', (_e, id, d, cred) => guard(async () => {
    const s = VM.dcScripts(d);
    if (s.error) throw new Error(s.error);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dc-'));
    try {
      const files = s.files.map((f) => { const p = path.join(tmp, f.name); fs.writeFileSync(p, f.text); return p; });
      await vbox.copyIn(String(id), files, { user: String(cred.user || 'tester'), password: String(cred.password || ''), to: 'C:\\Users\\Public\\Desktop' });
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    return { files: s.files.map((f) => f.name) };
  }));
  ipcMain.handle('tvm:dc-health', (_e, id, d, cred) => guard(async () => {
    const s = VM.dcScripts(d);
    if (s.error) throw new Error(s.error);
    const r = await vbox.runPs(String(id), s.files[1].text, { user: String(cred.user || 'tester'), password: String(cred.password || '') });
    const checks = healthFrom(r.code, r.lines);
    return { pass: r.code === 0 && checks.every((c) => c.ok), checks, lines: r.lines.slice(-20) };
  }));
  ipcMain.handle('tvm:show', (_e, p) => { const f = String(p || ''); if (f && f.startsWith(folder())) shell.openPath(fs.existsSync(f) && fs.statSync(f).isDirectory() ? f : path.dirname(f)); return true; });
  ipcMain.handle('tvm:open-material', async () => { const m = findMaterial(env); if (!m) return { ok: false }; shell.openPath(m); return { ok: true }; });
}
// Material VirtualBox, a separate front end for VirtualBox, when it is installed.
function findMaterial(env = process.env) {
  if (env.BSG_MATERIAL_VBOX) return fs.existsSync(env.BSG_MATERIAL_VBOX) ? env.BSG_MATERIAL_VBOX : '';
  const local = env.LOCALAPPDATA || '';
  const places = [path.join(local, 'Programs', 'Material VirtualBox', 'Material VirtualBox.exe'), path.join(env.ProgramFiles || 'C:\\Program Files', 'Material VirtualBox', 'Material VirtualBox.exe'), '/Applications/Material VirtualBox.app'];
  return places.find((p) => p && fs.existsSync(p)) || '';
}

module.exports = { MARK, CREATE_STEPS, findTool, asTool, run, parseInfo, makeVbox, healthFrom, makeStore, registerTestvmIpc, sha256File, findMaterial };
