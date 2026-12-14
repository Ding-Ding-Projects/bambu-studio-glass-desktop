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
const AUTO = require('./testvm-auto.cjs');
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
    // Step 0, the install media, is done by the caller; these are steps 1 to 5.
    async create({ name, guest, cpu, memGb, diskGb, throwaway, iso, password, folder }, onStep = () => {}, signal) {
      const g = VM.guestOf(guest);
      const step = (n, state, text) => onStep({ n: n + 1, state, text });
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
    // Waits for the guest tools to answer. After a restart (since: true) it first waits for them to go away.
    async waitTools(id, { since = false, ms = 1800000, signal } = {}) {
      let gone = !since;
      for (const end = Date.now() + ms; Date.now() < end; await sleep(pollMs)) {
        if (signal && signal.aborted) throw new Error('Stopped.');
        const v = await prop(id, '/VirtualBox/GuestAdd/Version');
        if (!v) gone = true;
        else if (gone) return v;
      }
      throw new Error('The guest tools did not answer in time. Look at the machine in VirtualBox.');
    },
    // Copies files into a running machine through the guest tools.
    async copyIn(id, files, { user, password, to, domain }) {
      const pw = secretFile(password);
      try { await must(['guestcontrol', id, 'copyto', '--username', user, ...(domain ? ['--domain', domain] : []), '--passwordfile', pw.file, '--target-directory', to, ...files]); } finally { pw.remove(); }
    },
    // Runs a PowerShell script inside a running Windows machine and gives its exit code and output.
    async runPs(id, script, { user, password, domain }) {
      const pw = secretFile(password);
      try {
        const enc = Buffer.from(script, 'utf16le').toString('base64');
        const r = await vb(['guestcontrol', id, 'run', '--username', user, ...(domain ? ['--domain', domain] : []), '--passwordfile', pw.file, '--exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '--',
          'powershell.exe', '-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { timeoutMs: 600000 });
        if (r.code !== 0 && /not ready|No credentials|authenticat|password/i.test(r.err)) throw new Error(why(r));
        return { code: r.code, lines: `${r.out}\n${r.err}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) };
      } finally { pw.remove(); }
    },
  };
}
// ---------- VMware Workstation, driven with vmrun and vmware-vdiskmanager ----------
// Windows guests install from their ISO with Autounattend.xml on a seed floppy, then VMware Tools from
// the second CD drive. The floppy holds the test account's password, so it is deleted after the install.
function makeVmware(vmrun, vdisk, { pollMs = 20000, waitMs = 3 * 3600000, toolsIso = '' } = {}) {
  const vr = (args, o) => run(vmrun, ['-T', 'ws', ...args], o);
  const must = async (args, tool = 'vmrun') => {
    const r = tool === 'vdisk' ? await run(vdisk, args) : await vr(args);
    if (r.code !== 0) throw new Error((r.out || r.err).trim().split(/\r?\n/).pop() || `${tool} stopped without saying why.`);
    return r;
  };
  const running = async (vmx) => (await vr(['list'])).out.split(/\r?\n/).some((l) => l.trim().toLowerCase() === vmx.toLowerCase());
  return {
    async create({ name, guest, cpu, memGb, diskGb, throwaway, iso, password, folder, licenceAccepted }, onStep = () => {}, signal) {
      const g = VM.guestOf(guest);
      if (g.os !== 'windows') throw new Error(`${g.label} installs unattended on VirtualBox. On VMware Workstation, write the machine files instead.`);
      if (!vdisk) throw new Error('vmware-vdiskmanager was not found next to vmrun.');
      const step = (n, state, text) => onStep({ n: n + 1, state, text });
      const s = name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'machine';
      const dir = path.join(folder, s);
      const vmx = path.join(dir, `${s}.vmx`);
      if (fs.existsSync(vmx)) throw new Error(`${vmx} is already there.`);
      step(0, 'now', 'Making the disk');
      fs.mkdirSync(dir, { recursive: true });
      await must(['-c', '-s', `${diskGb}GB`, '-a', 'nvme', '-t', '0', path.join(dir, `${s}.vmdk`)], 'vdisk');
      const seed = path.join(dir, 'seed.flp');
      const host = name.toUpperCase().replace(/[^A-Z0-9-]/g, '-').slice(0, 15);
      fs.writeFileSync(seed, AUTO.fat12Image([{ name: 'Autounattend.xml', data: AUTO.autounattend({ guest, password, hostname: host, licenceAccepted }) }]), { mode: 0o600 });
      const lines = [
        '.encoding = "UTF-8"', 'config.version = "8"', 'virtualHW.version = "21"',
        `displayName = "${name.replace(/"/g, '')}"`, `guestOS = "${g.vmware}"`, `numvcpus = "${cpu}"`, `memsize = "${Math.round(memGb * 1024)}"`, 'firmware = "efi"',
        'nvme0.present = "TRUE"', 'nvme0:0.present = "TRUE"', `nvme0:0.fileName = "${s}.vmdk"`,
        'sata0.present = "TRUE"', 'sata0:1.present = "TRUE"', 'sata0:1.deviceType = "cdrom-image"', `sata0:1.fileName = "${iso}"`,
        ...(toolsIso ? ['sata0:2.present = "TRUE"', 'sata0:2.deviceType = "cdrom-image"', `sata0:2.fileName = "${toolsIso}"`] : []),
        'floppy0.present = "TRUE"', 'floppy0.fileType = "file"', 'floppy0.fileName = "seed.flp"',
        'ethernet0.present = "TRUE"', 'ethernet0.connectionType = "nat"', 'ethernet0.virtualDev = "e1000e"', 'tools.syncTime = "TRUE"',
        // Windows 11 asks for a TPM; Workstation 17.5 and later add one without encrypting the whole machine.
        ...(g.tpm ? ['managedvm.autoAddVTPM = "software"'] : []),
        `annotation = "${MARK}${throwaway ? ', throwaway' : ''}"`,
      ];
      fs.writeFileSync(vmx, `${lines.join('\r\n')}\r\n`);
      step(0, 'done', `${cpu} cores, ${memGb} GB`);
      step(1, 'now', 'Installing unattended');
      try {
        await must(['start', vmx, 'nogui']);
        step(1, 'done', 'Started');
        step(2, 'now', 'Waiting for an address'); step(3, 'now', 'Waiting');
        let ip = ''; let tools = '';
        for (const end = Date.now() + waitMs; Date.now() < end && !(ip && tools); await sleep(pollMs)) {
          if (signal && signal.aborted) throw new Error('Stopped. The machine is still there; delete it from the list if you do not want it.');
          if (!tools) { const r = await vr(['checkToolsState', vmx]); if (/running/.test(r.out)) { tools = 'running'; step(3, 'done', 'VMware Tools running'); } }
          if (tools && !ip) { const r = await vr(['getGuestIPAddress', vmx]); const m = /(\d+\.\d+\.\d+\.\d+)/.exec(r.out); if (r.code === 0 && m) { ip = m[1]; step(2, 'done', ip); } }
        }
        if (!(ip && tools)) throw new Error(`${name} did not answer within ${Math.round(waitMs / 3600000)} hours. It is still there; look at it in VMware Workstation.`);
        step(4, 'now', 'Shutting down');
        await must(['stop', vmx, 'soft']);
        for (const end = Date.now() + 600000; Date.now() < end && (await running(vmx)); await sleep(Math.min(pollMs, 2000)));
        // The seed floppy held the password: take it out of the machine and off the disk.
        fs.writeFileSync(vmx, fs.readFileSync(vmx, 'utf8').replace('floppy0.present = "TRUE"', 'floppy0.present = "FALSE"'));
        step(4, 'now', 'Taking the snapshot');
        await must(['snapshot', vmx, 'clean']);
        step(4, 'done', 'clean');
        return { name, vmx, ip, tools, dir };
      } finally { fs.rmSync(seed, { force: true }); }
    },
  };
}
const CREATE_STEPS = ['Get and check the install media', 'Make the machine', 'Install the guest', 'Network reachable', 'Guest tools answer', 'Snapshot clean taken'];

// Health checks from dc-health.ps1's lines, in the order of VM.HEALTH.
function healthFrom(code, lines) {
  const has = (re) => lines.some((l) => re.test(l));
  const checks = [/dcdiag found problems/, /(SYSVOL|NETLOGON) share missing/, /DNS records missing/, /Time service not answering/].map((re) => ({ ok: !has(re) }));
  // A run that failed without naming a check counts against dcdiag, the broadest of them.
  if (code !== 0 && checks.every((c) => c.ok)) checks[0].ok = false;
  return checks;
}

// ---------- The list's own settings: groups and pins, VMware machines, checked media, sealed passwords ----------
function makeStore(file) {
  const blank = () => ({ marks: {}, vmware: [], domain: 'lab.local', creds: {}, media: {}, expect: {}, hashes: {}, host: null });
  const read = () => {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      const o = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      return { marks: o(j.marks), vmware: Array.isArray(j.vmware) ? j.vmware : [], domain: j.domain || 'lab.local', creds: o(j.creds), media: o(j.media), expect: o(j.expect), hashes: o(j.hashes), host: j.host || null };
    } catch { return blank(); }
  };
  let st = read();
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(st, null, 1), { mode: 0o600 }); };
  return {
    get: () => st,
    mark(id, over) { st.marks[id] = { ...(st.marks[id] || {}), ...over }; save(); return st.marks[id]; },
    forget(id, name) { delete st.marks[id]; st.vmware = st.vmware.filter((v) => v.id !== id); if (name) delete st.creds[name.toLowerCase()]; save(); },
    addVmware(v) { st.vmware.push(v); save(); },
    domain(d) { st.domain = d; save(); },
    set(key, k, v) { if (v === undefined) delete st[key][k]; else st[key][k] = v; save(); },
    host(v) { st.host = v; save(); },
  };
}
const groupGuess = (m) => (/ubuntu|debian|linux/i.test(m.os || '') ? 'linux' : /20\d\d|server|dc/i.test(`${m.os} ${m.name}`) ? 'domain' : 'release');
const sameFile = (rec) => { try { const s = fs.statSync(rec.file); return s.size === rec.size && Math.round(s.mtimeMs) === Math.round(rec.mtimeMs); } catch { return false; } };
const WHY = { release: 'Release checks', domain: 'Domain lab', linux: 'Linux targets' };

function registerTestvmIpc({ ipcMain, dialog, shell, app, getWin, env = process.env, pollMs, safeStorage, clipboard, fetch: fetchFn, platform = process.platform }) {
  const store = makeStore(path.join(app.getPath('userData'), 'testvm.json'));
  const send = (ch, v) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, v); };
  const vault = AUTO.makeVault(safeStorage);
  const fetch = AUTO.makeFetch(fetchFn || globalThis.fetch, env.BSG_TVM_MEDIA_BASE || '');
  const poll = pollMs || Number(env.BSG_TVM_POLL_MS) || 0; // a quicker look for the stand-in in screenshots
  // The tools are looked for again on every refresh, so a VirtualBox installed a minute ago is found.
  let vbTool = null; let vbox = null; let vmTool = null; let vdTool = null; let toolsIso = '';
  function findTools() {
    const vb = findTool('vbox', env, platform);
    if (vb && (!vbTool || vb.cmd !== vbTool.cmd || vb.pre[0] !== vbTool.pre[0])) { vbTool = vb; vbox = makeVbox(vbTool, poll ? { pollMs: poll } : {}); }
    if (!vb) { vbTool = null; vbox = makeVbox(null); }
    vmTool = findTool('vmrun', env, platform);
    const near = vmTool && !vmTool.pre.length ? path.dirname(vmTool.cmd) : '';
    vdTool = env.BSG_VMDISK ? asTool(env.BSG_VMDISK) : near && fs.existsSync(path.join(near, platform === 'win32' ? 'vmware-vdiskmanager.exe' : 'vmware-vdiskmanager')) ? asTool(path.join(near, platform === 'win32' ? 'vmware-vdiskmanager.exe' : 'vmware-vdiskmanager')) : null;
    toolsIso = env.BSG_VMWARE_TOOLS_ISO || (near && fs.existsSync(path.join(near, 'windows.iso')) ? path.join(near, 'windows.iso') : '');
  }
  findTools();
  const folder = () => path.join(env.BSG_TVM_HOME || app.getPath('documents'), 'Test machines');
  const mediaDir = () => path.join(folder(), 'Install media');
  const downloads = () => env.BSG_TVM_DOWNLOADS || (() => { try { return app.getPath('downloads'); } catch { return ''; } })();
  let busy = null;

  // ---- Hashing, once a file ----
  const hashing = new Map();
  async function hashOf(file) {
    const s = fs.statSync(file);
    const known = store.get().hashes[file];
    if (known && known.size === s.size && Math.round(known.mtimeMs) === Math.round(s.mtimeMs)) return known.sha256;
    if (!hashing.has(file)) {
      hashing.set(file, sha256File(file, (f) => send('tvm:hash', { file, f })).then((sha256) => {
        store.set('hashes', file, { size: s.size, mtimeMs: s.mtimeMs, sha256 });
        return sha256;
      }).finally(() => hashing.delete(file)));
    }
    return hashing.get(file);
  }
  function keep(guest, c, sha256, source) {
    const rec = { file: c.file, size: c.size, mtimeMs: c.mtimeMs, sha256, source };
    store.set('media', guest, rec);
    return { state: 'ready', file: c.file, name: path.basename(c.file), sha256, source };
  }
  // Where a guest's install image stands: ready (here and checked), auto (fetched and checked when
  // the machine is made), check (here, waiting for the publisher's SHA-256), or yours (to download).
  async function mediaInfo(guest) {
    const m = AUTO.MEDIA[guest];
    if (!m) return { state: 'none' };
    const known = store.get().media[guest];
    if (known && sameFile(known)) return { state: 'ready', file: known.file, name: path.basename(known.file), sha256: known.sha256, source: known.source, host: m.host };
    const dirs = [mediaDir(), downloads()].filter(Boolean);
    if (m.auto) {
      let pub = null; let note = '';
      try { pub = await AUTO.publisherImage(fetch, guest); } catch (e) { note = e.message; }
      if (!pub) return { state: 'auto', host: m.host, note };
      const have = AUTO.findCandidates(guest, dirs).find((c) => c.name === pub.name);
      if (have && (await hashOf(have.file)) === pub.sha256) return { ...keep(guest, have, pub.sha256, `${m.host}'s SHA-256 list`), host: m.host };
      return { state: 'auto', host: m.host, name: pub.name, sha256: pub.sha256 };
    }
    const c = AUTO.findCandidates(guest, dirs)[0];
    if (!c) return { state: 'yours', host: m.host, why: m.why };
    const sha256 = await hashOf(c.file);
    const expect = store.get().expect[guest];
    if (expect && expect === sha256) return { ...keep(guest, c, sha256, `the SHA-256 ${m.host} lists`), host: m.host };
    return { state: 'check', host: m.host, file: c.file, name: c.name, sha256, mismatch: !!expect, why: m.why };
  }
  // Gets the image now if the publisher posts it, so the machine can be made.
  async function mediaReady(guest, onStep, signal) {
    let info = await mediaInfo(guest);
    if (info.state === 'auto') {
      const pub = await AUTO.publisherImage(fetch, guest);
      onStep('now', `Downloading ${pub.name} from ${pub.host}`);
      const got = await AUTO.download(fetch, pub.url, path.join(mediaDir(), pub.name), pub.sha256, { signal, onProgress: (f) => onStep('now', `Downloading from ${pub.host}, ${Math.round(f * 100)}%`) });
      const s = fs.statSync(got.file);
      info = keep(guest, { file: got.file, size: s.size, mtimeMs: s.mtimeMs }, got.sha256, `${pub.host}'s SHA-256 list`);
    }
    if (info.state !== 'ready') throw new Error(info.state === 'check' ? `Paste the SHA-256 ${info.host} lists for ${info.name}, so it can be checked.` : `Download the ISO from ${info.host} first. That step is yours.`);
    onStep('done', `${info.name}, SHA-256 matches ${info.source}`);
    return info;
  }

  // ---- The test account ----
  const credKey = (name) => String(name || '').toLowerCase();
  const credOf = (name) => { const rec = store.get().creds[credKey(name)]; if (!rec) return null; const password = vault.open(credKey(name), rec); return password ? { user: rec.user || 'tester', password } : null; };
  function keepCred(name, password) { store.set('creds', credKey(name), { user: 'tester', ...vault.seal(credKey(name), password) }); }

  async function vmwareList() {
    const running = vmTool ? (await run(vmTool, ['-T', 'ws', 'list'])).out : '';
    return store.get().vmware.map((v) => {
      const made = fs.existsSync(path.join(path.dirname(v.vmx), `${path.basename(v.vmx, '.vmx')}.vmdk`));
      const on = running.split(/\r?\n/).some((l) => l.trim().toLowerCase() === v.vmx.toLowerCase());
      return { id: v.id, name: v.name, provider: 'vmware', state: on ? 'running' : made ? 'poweroff' : 'written', stateText: on ? 'Running' : made ? 'Off' : 'Script written', os: VM.guestOf(v.guest).label, cpus: v.cpu, memGb: v.memGb, mine: true, throwaway: v.throwaway, clean: made && v.clean !== false, vmx: v.vmx, ip: v.ip || '' };
    });
  }
  async function state() {
    findTools();
    const providers = {
      virtualbox: { found: !!vbTool, version: vbTool ? await vbox.version() : '' },
      vmware: { found: !!vmTool, version: vmTool ? ((await run(vmTool, [])).out.match(/vmrun version ([\d.]+)/) || [])[1] || 'found' : '', drives: !!(vmTool && vdTool) },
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
      m.why = k.why || '';
      m.hasCred = m.mine && !!store.get().creds[credKey(m.name)];
    }
    const h = store.get().host;
    return { platform, providers, machines, error, domain: store.get().domain, folder: folder(), busy: !!busy, materialVbox: !!findMaterial(env), sealed: vault.sealed(),
      host: h && fs.existsSync(h.file) ? { name: path.basename(h.file), version: h.version } : null, hostAuto: platform === 'win32' || platform === 'darwin' };
  }
  const guard = async (fn) => { try { return { ok: true, ...(await fn()) }; } catch (e) { return { ok: false, error: e.message }; } };
  const vmwareOf = (id) => store.get().vmware.find((v) => v.id === id);
  const nameOf = async (id) => { const v = vmwareOf(id); if (v) return v.name; const m = vbox && (await vbox.info(id)); return m ? m.name : ''; };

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
      const args = { start: ['start', vw.vmx, 'nogui'], window: ['start', vw.vmx, 'gui'], shutdown: ['stop', vw.vmx, 'soft'], revert: ['revertToSnapshot', vw.vmx, 'clean'], delete: ['deleteVM', vw.vmx] }[what];
      if (!args) throw new Error('Unknown action.');
      const r = await run(vmTool, ['-T', 'ws', ...args]);
      if (r.code !== 0) throw new Error((r.out || r.err).trim() || 'vmrun stopped without saying why.');
      if (what === 'shutdown' && vw.throwaway) await run(vmTool, ['-T', 'ws', 'revertToSnapshot', vw.vmx, 'clean']);
      if (what === 'delete') store.forget(id, vw.name);
      return { name: vw.name };
    }
    const m = what === 'start' ? await vbox.start(id) : what === 'window' ? await vbox.start(id, { window: true }) : what === 'shutdown' ? await vbox.shutdown(id)
      : what === 'revert' ? await vbox.revert(id) : what === 'delete' ? await vbox.remove(id) : null;
    if (!m) throw new Error('Unknown action.');
    if (what === 'delete') store.forget(id, m.removed);
    return { machine: m };
  }));
  ipcMain.handle('tvm:media', (_e, guest) => guard(async () => ({ media: await mediaInfo(String(guest)) })));
  // The SHA-256 the publisher lists, pasted by the person from the page they downloaded from.
  ipcMain.handle('tvm:media-expect', (_e, guest, sha) => guard(async () => {
    const g = String(guest); const s = String(sha || '').trim().toLowerCase();
    if (!AUTO.MEDIA[g] || AUTO.MEDIA[g].auto) throw new Error('This guest\'s SHA-256 comes from its publisher\'s list.');
    if (!/^[0-9a-f]{64}$/.test(s)) throw new Error('A SHA-256 is 64 letters and digits, 0 to 9 and a to f.');
    store.set('expect', g, s);
    return { media: await mediaInfo(g) };
  }));
  ipcMain.handle('tvm:open-page', (_e, key) => { const u = AUTO.PAGES[String(key)]; if (!u) return { ok: false }; shell.openExternal(u); return { ok: true }; });
  // An ISO picked by hand is checked the same way: against the publisher's list, or the pasted SHA-256.
  ipcMain.handle('tvm:pick-iso', async (_e, given, guest) => {
    let file = given ? String(given) : '';
    if (!file) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Pick the install ISO', properties: ['openFile'], filters: [{ name: 'Disc images', extensions: ['iso'] }, { name: 'All files', extensions: ['*'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    try {
      const g = String(guest || ''); const m = AUTO.MEDIA[g];
      const s = fs.statSync(file);
      const sha256 = await hashOf(file);
      let match = null; let against = '';
      if (m && m.auto) {
        const pub = await AUTO.publisherImage(fetch, g).catch(() => null);
        if (pub) { match = pub.sha256 === sha256 || [...(await listedSums(g))].includes(sha256); against = `${m.host}'s SHA-256 list`; }
      } else if (m) { const e = store.get().expect[g]; if (e) { match = e === sha256; against = `the SHA-256 ${m.host} lists`; } }
      if (match) keep(g, { file, size: s.size, mtimeMs: s.mtimeMs }, sha256, against);
      return { ok: true, file, name: path.basename(file), size: s.size, sha256, match, against };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  async function listedSums(g) {
    const r = await fetch(`${AUTO.MEDIA[g].base}SHA256SUMS`).catch(() => null);
    return r && r.ok ? AUTO.parseSums(await r.text()).values() : [];
  }
  // VirtualBox's installer, fetched from virtualbox.org and checked. Running it is the person's step.
  ipcMain.handle('tvm:host-get', () => guard(async () => {
    const pick = await AUTO.hostInstaller(fetch, platform);
    if (!pick) throw new Error('On this system VirtualBox comes from its package manager. Install it there.');
    const got = await AUTO.download(fetch, pick.url, path.join(folder(), 'Providers', pick.name), pick.sha256, { onProgress: (f) => send('tvm:host', { f }) });
    store.host({ file: got.file, version: pick.version, sha256: got.sha256 });
    return { name: pick.name, version: pick.version };
  }));
  ipcMain.handle('tvm:host-install', () => guard(async () => {
    const h = store.get().host;
    if (!h || !fs.existsSync(h.file) || (await sha256File(h.file)) !== h.sha256) throw new Error('Get the VirtualBox installer again; the checked copy is gone or changed.');
    const err = await shell.openPath(h.file);
    if (err) throw new Error(err);
    return { name: path.basename(h.file) };
  }));
  ipcMain.handle('tvm:copy-password', (_e, id) => guard(async () => {
    const name = await nameOf(String(id));
    const c = credOf(name);
    if (!c) throw new Error('This machine\'s password was not made here, so it is not kept here.');
    clipboard.writeText(c.password);
    // Taken off the clipboard after 45 seconds, unless something else was copied since.
    setTimeout(() => { try { if (clipboard.readText() === c.password) clipboard.writeText(''); } catch { /* closed */ } }, 45000).unref?.();
    return { user: c.user, seconds: 45 };
  }));

  // Makes one VirtualBox or VMware machine, media first. The password is made here and kept sealed.
  async function make(opts, o, onStep, signal) {
    const g = VM.guestOf(opts.guest);
    if (g.os === 'windows' && !o.licence) throw new Error(`Accept Microsoft's licence terms for ${g.label} first. That step is yours.`);
    onStep({ n: 0, state: 'now', text: 'Looking for the install media' });
    const media = await mediaReady(opts.guest, (state, text) => onStep({ n: 0, state, text }), signal);
    const password = AUTO.makePassword();
    keepCred(opts.name, password);
    const why = String(o.why || '').trim().slice(0, 80) || (opts.dc ? `Domain controller for ${opts.dc}` : WHY[opts.group || groupGuess({ os: g.label, name: opts.name })] || 'Testing');
    if (opts.provider === 'vmware') {
      const vw = makeVmware(vmTool, vdTool, { ...(poll ? { pollMs: poll } : {}), toolsIso });
      const r = await vw.create({ ...opts, iso: media.file, password, folder: folder(), licenceAccepted: !!o.licence }, onStep, signal);
      const id = `vmware-${crypto.randomBytes(6).toString('hex')}`;
      store.addVmware({ id, name: opts.name, guest: opts.guest, cpu: opts.cpu, memGb: opts.memGb, throwaway: opts.throwaway, vmx: r.vmx, ip: r.ip, clean: true });
      store.mark(id, { group: opts.group || groupGuess({ os: g.label, name: opts.name }), guest: opts.guest, why });
      return { machine: { id, name: opts.name, provider: 'vmware', ip: r.ip, tools: r.tools, throwaway: opts.throwaway, clean: true, mine: true, state: 'poweroff' }, why, media: media.name };
    }
    const m = await vbox.create({ ...opts, iso: media.file, password, folder: folder() }, onStep, signal);
    store.mark(m.id, { group: opts.group || groupGuess(m), guest: opts.guest, why });
    return { machine: m, why, media: media.name };
  }
  ipcMain.handle('tvm:create', (_e, o) => guard(async () => {
    if (busy) throw new Error('A machine is already being made.');
    findTools();
    const opts = { provider: o.provider === 'vmware' ? 'vmware' : 'virtualbox', name: String(o.name || '').trim(), guest: String(o.guest), cpu: Number(o.cpu) | 0, memGb: Number(o.memGb), diskGb: Number(o.diskGb) | 0, throwaway: !!o.throwaway, group: o.group };
    const taken = (await state()).machines.map((m) => m.name);
    const bad = VM.nameCheck(opts.name, taken) || VM.sizeCheck(opts);
    if (bad) throw new Error(bad);
    fs.mkdirSync(folder(), { recursive: true });
    const g = VM.guestOf(opts.guest);
    // Without vmrun and vmware-vdiskmanager, or for a Linux guest, VMware machines are written as files.
    if (opts.provider === 'vmware' && (o.write || !vmTool || !vdTool || g.os !== 'windows')) {
      const dir = path.join(folder(), opts.name.replace(/[^A-Za-z0-9._-]+/g, '-'));
      fs.mkdirSync(dir, { recursive: true });
      const files = VM.vmwareFiles(opts);
      for (const f of files) fs.writeFileSync(path.join(dir, f.name), f.text, { flag: 'wx' });
      const id = `vmware-${crypto.randomBytes(6).toString('hex')}`;
      store.addVmware({ id, name: opts.name, guest: opts.guest, cpu: opts.cpu, memGb: opts.memGb, throwaway: opts.throwaway, vmx: path.join(dir, files[0].name) });
      store.mark(id, { group: opts.group || groupGuess({ os: g.label, name: opts.name }), guest: opts.guest });
      return { written: files.map((f) => path.join(dir, f.name)), folder: dir, name: opts.name };
    }
    if (opts.provider === 'virtualbox' && !vbTool) throw new Error('VirtualBox is not on this PC yet. Get it from the list above; installing it is your step.');
    busy = new AbortController();
    try { return await make(opts, o, (s) => send('tvm:step', s), busy.signal); } finally { busy = null; }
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
  // The sign-in for a machine: the one kept for it, else the one typed for this run.
  const signIn = async (id, cred) => { const k = credOf(await nameOf(id)); if (cred && cred.password) return { user: String(cred.user || 'tester'), password: String(cred.password), domain: cred.domain }; if (k) return { ...k, domain: cred && cred.domain }; throw new Error('Type the account and password for this machine.'); };
  // Puts both scripts on the desktop of the domain controller machine, to run there as administrator.
  ipcMain.handle('tvm:dc-copy', (_e, id, d, cred) => guard(async () => {
    const s = VM.dcScripts(d);
    if (s.error) throw new Error(s.error);
    const who = await signIn(String(id), cred);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dc-'));
    try {
      const files = s.files.map((f) => { const p = path.join(tmp, f.name); fs.writeFileSync(p, f.text); return p; });
      await vbox.copyIn(String(id), files, { ...who, to: 'C:\\Users\\Public\\Desktop' });
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    return { files: s.files.map((f) => f.name) };
  }));
  ipcMain.handle('tvm:dc-health', (_e, id, d, cred) => guard(async () => {
    const s = VM.dcScripts(d);
    if (s.error) throw new Error(s.error);
    const who = await signIn(String(id), { ...(cred || {}), domain: (cred && cred.domain) || (store.get().marks[String(id)] || {}).dcNetbios });
    const r = await vbox.runPs(String(id), s.files[1].text, who);
    const checks = healthFrom(r.code, r.lines);
    return { pass: r.code === 0 && checks.every((c) => c.ok), checks, lines: r.lines.slice(-20) };
  }));
  // The whole domain controller in one run: make lab-dc01 if it is missing, install the role,
  // promote it with a restore password made here and kept sealed, point DNS at itself, then the checks.
  ipcMain.handle('tvm:dc-run', (_e, d, o = {}) => guard(async () => {
    if (busy) throw new Error('A machine is already being made.');
    const c = VM.domainCheck(d);
    if (c.error) throw new Error(c.error);
    store.domain(c.domain);
    findTools();
    if (!vbTool) throw new Error('VirtualBox is not on this PC yet. Get it from the list on the left; installing it is your step.');
    const step = (n, st, text) => send('tvm:dcstep', { n, state: st, text });
    busy = new AbortController();
    const signal = busy.signal;
    try {
      step(0, 'now', 'Looking for lab-dc01');
      let m = (await vbox.list()).find((x) => x.name.toLowerCase() === 'lab-dc01');
      if (m && !m.mine) throw new Error('lab-dc01 here was not made by this app, so it is left alone.');
      if (!m) {
        step(0, 'now', 'Making lab-dc01');
        const r = await make({ provider: 'virtualbox', name: 'lab-dc01', guest: 'srv2025', cpu: 2, memGb: 4, diskGb: 48, throwaway: false, group: 'domain', dc: c.domain }, o, (s) => { send('tvm:step', s); step(0, 'now', `${CREATE_STEPS[s.n]}: ${s.text}`); }, signal);
        m = r.machine;
      }
      const who = credOf('lab-dc01');
      if (!who) throw new Error('lab-dc01\'s password was not made here. Use Save scripts and run them inside it.');
      if ((await vbox.info(m.id)).state !== 'running') { step(0, 'now', 'Starting lab-dc01'); await vbox.start(m.id); }
      step(0, 'now', 'Waiting for the guest tools');
      await vbox.waitTools(m.id, { signal });
      step(0, 'done', 'Running');
      const s = AUTO.dcRunScripts(c);
      const must = async (n, script, as, label) => {
        step(n, 'now', label);
        const r = await vbox.runPs(m.id, script, as);
        if (r.code !== 0) { step(n, 'warn', 'Stopped'); throw new Error(`${AUTO.DC_STEPS[n]} stopped: ${r.lines.slice(-1)[0] || 'no message'}`); }
        step(n, 'done', r.lines.slice(-1)[0] || 'Done');
      };
      await must(1, s.role, who, 'Installing');
      // The restore password goes in as a file that the script reads once and deletes.
      step(2, 'now', 'Promoting');
      const dsrm = AUTO.makePassword(24);
      store.set('creds', `dsrm:${c.domain}`, { user: 'DSRM', ...vault.seal(`dsrm:${c.domain}`, dsrm) });
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dc-'));
      try { const f = path.join(tmp, 'bsg-dsrm.txt'); fs.writeFileSync(f, dsrm, { mode: 0o600 }); await vbox.copyIn(m.id, [f], { ...who, to: 'C:\\Windows\\Temp' }); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
      await must(2, s.promote, who, 'Promoting');
      step(2, 'now', 'Restarting as a domain controller');
      await vbox.waitTools(m.id, { since: true, signal });
      step(2, 'done', `${c.domain} is up`);
      // After the promotion the account belongs to the domain.
      const dom = { ...who, domain: c.netbios };
      store.mark(m.id, { dcNetbios: c.netbios });
      await must(3, s.dns, dom, 'Pointing DNS');
      step(4, 'now', 'Running');
      const r = await vbox.runPs(m.id, VM.dcScripts(c.domain).files[1].text, dom);
      const checks = healthFrom(r.code, r.lines);
      const pass = r.code === 0 && checks.every((x) => x.ok);
      step(4, pass ? 'done' : 'warn', pass ? 'Pass' : 'Problems');
      const info = await vbox.info(m.id);
      return { machine: { ...info, ip: m.ip || '' }, domain: c.domain, pass, checks };
    } finally { busy = null; }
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

module.exports = { MARK, CREATE_STEPS, findTool, asTool, run, parseInfo, makeVbox, makeVmware, healthFrom, makeStore, registerTestvmIpc, sha256File, findMaterial };
