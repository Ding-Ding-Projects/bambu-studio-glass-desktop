#!/usr/bin/env node
// A stand-in for VirtualBox's VBoxManage, for tests and screenshots only. It keeps its machines in a
// folder (FAKE_VBOX_DIR) and answers the commands the Test machines page uses, in VBoxManage's own
// output formats. Nothing runs: an unattended install "finishes" after a few polls of the guest tools.
// FAKE_VBOX_SEED=1 starts it with sample machines, one of them not made by the app.
// FAKE_VBOX_HEALTH=fail makes the domain controller health checks report a missing share.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = process.env.FAKE_VBOX_DIR;
if (!root) { process.stderr.write('FAKE_VBOX_DIR is not set\n'); process.exit(2); }
fs.mkdirSync(root, { recursive: true });
const file = path.join(root, 'state.json');
const MARK = 'Made by Bambu Studio Glass test machines';
// Sample machines keep the same id on every run; new ones get a random one.
const seedId = (name) => { const h = crypto.createHash('sha256').update(name).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };
const uuid = () => { const h = crypto.randomBytes(16).toString('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
const vm = (name, ostype, state, desc, extra = {}) => ({ uuid: seedId(name), name, ostype, state, description: desc, cpus: 4, memory: 8192, snapshots: desc ? ['clean'] : [], guestPolls: 0, net: '', ...extra });
const seed = () => ({
  vms: [
    vm('Win11 clean install', 'Windows 11 (64-bit)', 'running', `${MARK}, throwaway`, { tools: '7.1.4r165100', net: '10.0.2.15' }),
    vm('lab-dc01', 'Windows 2022 (64-bit)', 'running', MARK, { tools: '7.1.4r165100', net: '10.0.2.20', cpus: 2, memory: 4096 }),
    vm('Win11 offline install', 'Windows 11 (64-bit)', 'saved', `${MARK}, throwaway`),
    vm('lab-files', 'Windows 2022 (64-bit)', 'poweroff', MARK, { cpus: 2, memory: 2048 }),
    vm('Ubuntu desktop smoke', 'Ubuntu (64-bit)', 'poweroff', `${MARK}, throwaway`, { cpus: 2, memory: 4096 }),
    vm('Old Windows 7 box', 'Windows 7 (64-bit)', 'poweroff', '', { cpus: 1, memory: 2048 }),
  ],
});
const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return process.env.FAKE_VBOX_SEED ? seed() : { vms: [] }; } };
const S = load();
// Written whole and renamed into place, so a reader never sees half a file.
const save = () => { const t = `${file}.${process.pid}`; fs.writeFileSync(t, JSON.stringify(S, null, 1)); fs.renameSync(t, file); };
const out = (t) => process.stdout.write(`${t}\n`);
const die = (t, code = 1) => { process.stderr.write(`VBoxManage: error: ${t}\n`); save(); process.exit(code); };
const find = (key) => S.vms.find((v) => v.uuid === key || v.name === key) || die(`Could not find a registered machine named '${key}'`);
const opt = (args, name) => { const i = args.indexOf(name); if (i >= 0) return args[i + 1]; const eq = args.find((a) => a.startsWith(`${name}=`)); return eq ? eq.slice(name.length + 1) : undefined; };
const OS = { Windows11_64: 'Windows 11 (64-bit)', Windows2022_64: 'Windows 2022 (64-bit)', Ubuntu_64: 'Ubuntu (64-bit)', Debian_64: 'Debian (64-bit)' };

const [cmd, ...args] = process.argv.slice(2);
// Reading commands leave the state file alone.
const READS = new Set(['--version', 'list', 'showvminfo']);
if (!fs.existsSync(file)) save();
switch (cmd) {
  case '--version': out('7.1.4r165100'); break;
  case 'list':
    if (args[0] === 'vms') for (const v of S.vms) out(`"${v.name}" {${v.uuid}}`);
    else if (args[0] === 'runningvms') for (const v of S.vms.filter((x) => x.state === 'running')) out(`"${v.name}" {${v.uuid}}`);
    else die(`unknown list ${args[0]}`);
    break;
  case 'showvminfo': {
    const v = find(args[0]);
    out(`name="${v.name}"`);
    out(`UUID="${v.uuid}"`);
    out(`ostype="${v.ostype}"`);
    out(`description="${v.description}"`);
    out(`CfgFile="${path.join(root, 'machines', v.name, `${v.name}.vbox`)}"`);
    out(`memory=${v.memory}`);
    out(`cpus=${v.cpus}`);
    out(`VMState="${v.state}"`);
    v.snapshots.forEach((s, i) => out(`SnapshotName${i ? `-${i}` : ''}="${s}"`));
    break;
  }
  case 'createvm': {
    const name = opt(args, '--name');
    if (S.vms.some((v) => v.name.toLowerCase() === name.toLowerCase())) die(`Machine settings file already exists for '${name}'`);
    const v = vm(name, OS[opt(args, '--ostype')] || 'Other', 'poweroff', '', { cpus: 1, memory: 512, uuid: uuid() });
    S.vms.push(v);
    fs.mkdirSync(path.join(root, 'machines', name), { recursive: true });
    out(`Virtual machine '${name}' is created and registered.`); out(`UUID: ${v.uuid}`);
    break;
  }
  case 'modifyvm': {
    const v = find(args[0]);
    if (opt(args, '--cpus')) v.cpus = Number(opt(args, '--cpus'));
    if (opt(args, '--memory')) v.memory = Number(opt(args, '--memory'));
    if (opt(args, '--description') !== undefined) v.description = opt(args, '--description');
    break;
  }
  case 'createmedium': fs.writeFileSync(opt(args, '--filename'), 'stand-in disk'); out('0%...100%'); out(`Medium created. UUID: ${uuid()}`); break;
  case 'storagectl': case 'storageattach': find(args[0]); break;
  case 'unattended': {
    const v = find(args[1]);
    const iso = opt(args, '--iso');
    if (!iso || !fs.existsSync(iso)) die(`Could not open the ISO '${iso}'`);
    const pw = opt(args, '--password-file');
    if (!pw || !fs.existsSync(pw) || !fs.readFileSync(pw, 'utf8')) die('No password file');
    v.installing = true; v.state = 'running'; v.guestPolls = 0;
    out('VBoxManage: info: Starting VM...');
    break;
  }
  case 'guestproperty': {
    const v = find(args[1]);
    const prop = args[2];
    // A domain controller restarting after its promotion: no guest tools for a few looks.
    if (v.rebooting > 0) { v.rebooting -= 1; out('No value set!'); break; }
    if (v.installing && v.state === 'running') {
      v.guestPolls += 1;
      if (v.guestPolls >= 2) { v.tools = '7.1.4r165100'; v.net = '10.0.2.31'; v.installing = false; }
    }
    if (prop === '/VirtualBox/GuestAdd/Version') out(v.tools && v.state === 'running' ? `Value: ${v.tools}` : 'No value set!');
    else if (prop === '/VirtualBox/GuestInfo/Net/0/V4/IP') out(v.net && v.state === 'running' ? `Value: ${v.net}` : 'No value set!');
    else out('No value set!');
    break;
  }
  case 'startvm': { const v = find(args[0]); if (v.state === 'running') die('The machine is already running'); v.state = 'running'; out(`VM "${v.name}" has been successfully started.`); break; }
  case 'controlvm': {
    const v = find(args[0]);
    if (v.state !== 'running') die(`Machine '${v.name}' is not currently running`);
    if (args[1] === 'acpipowerbutton' || args[1] === 'poweroff') v.state = 'poweroff';
    else die(`unknown controlvm ${args[1]}`);
    break;
  }
  case 'snapshot': {
    const v = find(args[0]);
    if (args[1] === 'take') { if (v.state !== 'poweroff' && v.state !== 'running') die('bad state'); v.snapshots.push(args[2]); out('0%...100%'); }
    else if (args[1] === 'restore') { if (v.state === 'running') die('Cannot restore a snapshot of a running machine'); if (!v.snapshots.includes(args[2])) die(`Could not find a snapshot named '${args[2]}'`); v.state = 'poweroff'; v.restored = (v.restored || 0) + 1; out(`Restoring snapshot '${args[2]}'`); }
    else die(`unknown snapshot ${args[1]}`);
    break;
  }
  case 'unregistervm': {
    const v = find(args[0]);
    if (v.state === 'running') die('Cannot unregister the machine because it is running');
    S.vms = S.vms.filter((x) => x !== v);
    fs.rmSync(path.join(root, 'machines', v.name), { recursive: true, force: true });
    break;
  }
  case 'guestcontrol': {
    const v = find(args[0]);
    if (v.state !== 'running' || !v.tools || v.rebooting > 0) die('The guest execution service is not ready (yet)');
    const pw = opt(args, '--passwordfile');
    if (!opt(args, '--username') || !pw || !fs.existsSync(pw)) die('No credentials');
    if (args[1] === 'copyto') {
      const to = opt(args, '--target-directory');
      v.copied = [...(v.copied || []), ...args.slice(2).filter((a) => !a.startsWith('--') && fs.existsSync(a)).map((a) => `${to}\\${path.basename(a)}`)];
      break;
    }
    const enc = args[args.indexOf('-EncodedCommand') + 1] || '';
    const script = Buffer.from(enc, 'base64').toString('utf16le');
    if (/^# bsg-dc-role/.test(script)) { v.role = true; out('AD DS role installed.'); }
    else if (/^# bsg-dc-promote/.test(script)) {
      // The restore password must have been copied in as a file, never on the command line.
      if (!v.role) die('The AD DS role is not installed');
      if (!(v.copied || []).some((c) => /bsg-dsrm\.txt$/.test(c))) die('bsg-dsrm.txt was not copied in');
      v.promoted = true; v.rebooting = 2; out('The operation completed successfully. The server will restart.');
    } else if (/^# bsg-dc-dns/.test(script)) {
      if (!v.promoted || !opt(args, '--domain')) die('Logon failure: unknown user name or bad password');
      out('DNS points at itself.');
    } else if (/dcdiag/.test(script)) {
      if (process.env.FAKE_VBOX_HEALTH === 'fail') { out('SYSVOL share missing'); save(); process.exit(1); }
      out('All health checks pass.');
    } else if (/Install-ADDSForest/.test(script)) out('The operation completed successfully. The server will restart.');
    else if (/# bsg-build/.test(script)) {
      // The Installer studio's build: Inno Setup is "installed" in the guest, the others are not.
      if (!(v.copied || []).some((c) => /bsg-build\.zip$/.test(c))) die('bsg-build.zip was not copied in');
      for (const id of ['inno', 'nsis', 'wix']) if (script.includes(`built ${id}`)) out(id === 'inno' ? 'built inno' : `missing ${id}`);
    }
    else die('unknown script');
    break;
  }
  default: die(`unknown command ${cmd}`);
}
if (!READS.has(cmd)) save();
