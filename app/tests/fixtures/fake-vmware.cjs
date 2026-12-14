#!/usr/bin/env node
// A stand-in for VMware Workstation's vmrun and vmware-vdiskmanager, for tests and screenshots only.
// It keeps what it knows in a folder (FAKE_VMWARE_DIR). Called with -c it acts as vmware-vdiskmanager
// and writes a small file; otherwise it answers the vmrun commands the Test machines page uses. A
// started machine "installs" from its seed floppy: the guest tools run and an address shows after a
// few looks. Nothing runs.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = process.env.FAKE_VMWARE_DIR;
if (!root) { process.stderr.write('FAKE_VMWARE_DIR is not set\n'); process.exit(2); }
fs.mkdirSync(root, { recursive: true });
const file = path.join(root, 'state.json');
const S = (() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { vms: {} }; } })();
const save = () => { const t = `${file}.${process.pid}`; fs.writeFileSync(t, JSON.stringify(S, null, 1)); fs.renameSync(t, file); };
const out = (t) => process.stdout.write(`${t}\n`);
const die = (t) => { out(`Error: ${t}`); save(); process.exit(1); };

let args = process.argv.slice(2);
if (args[0] === '-c') {
  const dest = args[args.length - 1];
  if (fs.existsSync(dest)) die('The file already exists');
  fs.writeFileSync(dest, 'stand-in disk');
  out('Creating disk ...'); out('Virtual disk creation successful.');
  process.exit(0);
}
if (args[0] === '-T') args = args.slice(2);
const [cmd, vmx, ...rest] = args;
const vm = () => (S.vms[vmx] ||= { state: 'off', polls: 0, snapshots: [], seedSeen: false });
switch (cmd) {
  case undefined: out('vmrun version 1.17.0 build-24319023'); break;
  case 'list': { const on = Object.entries(S.vms).filter(([, v]) => v.state === 'on'); out(`Total running VMs: ${on.length}`); for (const [k] of on) out(k); break; }
  case 'start': {
    if (!fs.existsSync(vmx)) die('Cannot open VM');
    const v = vm();
    const text = fs.readFileSync(vmx, 'utf8');
    const seed = /floppy0\.present = "TRUE"/.test(text) && path.join(path.dirname(vmx), 'seed.flp');
    v.seedSeen = !!(seed && fs.existsSync(seed) && fs.readFileSync(seed).includes(Buffer.from('A\0u\0t\0o\0u\0')));
    v.state = 'on'; v.polls = 0; v.mode = rest[0] || 'gui';
    break;
  }
  case 'checkToolsState': { const v = vm(); if (v.state === 'on') v.polls += 1; out(v.state === 'on' && v.seedSeen && v.polls >= 2 ? 'running' : 'notRunning'); break; }
  case 'getGuestIPAddress': { const v = vm(); if (v.state === 'on' && v.polls >= 2) out('192.168.217.131'); else die('The VMware Tools are not running in the virtual machine'); break; }
  case 'stop': { const v = vm(); if (v.state !== 'on') die('The virtual machine is not powered on'); v.state = 'off'; break; }
  case 'snapshot': { const v = vm(); v.snapshots.push(rest[0]); break; }
  case 'revertToSnapshot': { const v = vm(); if (!v.snapshots.includes(rest[0])) die('A snapshot with the name does not exist'); v.state = 'off'; v.reverted = (v.reverted || 0) + 1; break; }
  case 'deleteVM': { const v = vm(); if (v.state === 'on') die('The virtual machine is powered on'); delete S.vms[vmx]; fs.rmSync(path.dirname(vmx), { recursive: true, force: true }); break; }
  default: die(`Unknown command ${cmd}`);
}
save();
