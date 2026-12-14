// Tests for the Test machine examples page: names, sizes and domain names are checked as the app checks
// them, the scripts it writes make the machine the form describes, never hold a password, and the page
// sends nothing.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dist = join(here, '..', 'dist');
const box = { Math, JSON, String, Error, Object };
runInNewContext(readFileSync(join(src, 'testvm-core.js'), 'utf8'), box);
const T = box.BSG_VM;

test('machine names and sizes follow the guest rules', () => {
  assert.equal(T.nameCheck('Win11 clean install 2', ['Win11 clean install']), '');
  assert.match(T.nameCheck('win11 CLEAN install', ['Win11 clean install']), /already in the list/);
  assert.match(T.nameCheck('', []), /Give the machine a name/);
  assert.match(T.nameCheck('bad/name', []), /letters, digits/);
  assert.match(T.sizeCheck({ guest: 'win11', cpu: 4, memGb: 2, diskGb: 64 }), /4 GB of memory/);
  assert.match(T.sizeCheck({ guest: 'win11', cpu: 4, memGb: 8, diskGb: 40 }), /64 GB of disk/);
  assert.equal(T.sizeCheck({ guest: 'srv2025core', cpu: 2, memGb: 2, diskGb: 32 }), '');
  assert.equal(T.sizeCheck({ guest: 'debiansrv', cpu: 1, memGb: 2, diskGb: 16 }), '');
});

test('domain names follow DNS rules and give a NetBIOS name', () => {
  const ok = T.domainCheck('ad.example.com');
  assert.equal(ok.error, '');
  assert.equal(ok.netbios, 'AD');
  assert.equal(ok.advice, '');
  assert.match(T.domainCheck('lab.local').advice, /mDNS/);
  assert.match(T.domainCheck('lab').error, /at least two parts/);
  assert.match(T.domainCheck('-bad.example.com').error, /not a valid part/);
  assert.match(T.domainCheck('lab.123').error, /all digits/);
  assert.equal(T.domainCheck('my-test-lab-forest.example.org').netbios, 'MYTESTLABFOREST');
});

test('the VirtualBox script makes the machine on the form and holds no password', () => {
  const ps = T.virtualboxScript({ name: "Bob's box", guest: 'win11', cpu: 6, memGb: 12, diskGb: 80, throwaway: true });
  assert.match(ps, /createvm --name \$name --ostype Windows11_64/);
  assert.match(ps, /\$name = 'Bob''s box'/);
  assert.match(ps, /--cpus 6 --memory 12288/);
  assert.match(ps, /--firmware efi --tpm-type 2\.0/);
  assert.match(ps, /--size 81920/);
  assert.match(ps, /Get-FileHash \$iso -Algorithm SHA256/);
  assert.match(ps, /Get-Credential/);
  assert.match(ps, /Remove-Item \$pw -Force/);
  assert.match(ps, /snapshot \$name take clean/);
  assert.match(ps, /snapshot \$name restore clean/);
  assert.ok(ps.includes('\r\n'));
  const linux = T.virtualboxScript({ name: 'Deb', guest: 'debiansrv', cpu: 1, memGb: 2, diskGb: 16, throwaway: false });
  assert.ok(!/firmware efi|tpm/.test(linux));
  assert.match(linux, /--hostname/);
  assert.ok(!/restore clean/.test(linux));
});

test('VMware files name the guest, the disk and the snapshot', () => {
  const files = T.machineFiles({ provider: 'vmware', name: 'Ubuntu smoke', guest: 'ubuntu', cpu: 2, memGb: 4, diskGb: 32, throwaway: false });
  assert.deepEqual([...files.map((f) => f.name)], ['Ubuntu-smoke.vmx', 'make-Ubuntu-smoke.ps1']);
  assert.match(files[0].text, /guestOS = "ubuntu-64"/);
  assert.match(files[0].text, /memsize = "4096"/);
  assert.match(files[0].text, /nvme0:0\.fileName = "Ubuntu-smoke\.vmdk"/);
  assert.match(files[1].text, /vmware-vdiskmanager\.exe'\) -c -s 32GB/);
  assert.match(files[1].text, /snapshot .* clean/);
});

test('the domain controller scripts ask for the recovery password and check the forest', () => {
  const s = T.dcScripts('ad.example.com');
  assert.equal(s.error, '');
  assert.deepEqual([...s.files.map((f) => f.name)], ['promote-dc.ps1', 'dc-health.ps1']);
  assert.match(s.files[0].text, /Install-ADDSForest -DomainName 'ad\.example\.com' -DomainNetbiosName 'AD'/);
  assert.match(s.files[0].text, /Read-Host -AsSecureString/);
  assert.ok(!/ConvertTo-SecureString/.test(s.files[0].text));
  assert.match(s.files[1].text, /dcdiag/);
  assert.match(s.files[1].text, /_ldap\._tcp\.dc\._msdcs\.ad\.example\.com/);
  assert.match(s.files[1].text, /w32tm/);
  assert.match(T.dcScripts('lab').error, /two parts/);
});

test('the page writes only in the tab', { skip: !existsSync(join(dist, 'testvm.html')) && 'the website is not built' }, () => {
  const html = readFileSync(join(dist, 'testvm.html'), 'utf8');
  assert.ok(html.includes('data-tv-create') && html.includes('data-tv-dom'));
  const js = readFileSync(join(src, 'testvm.js'), 'utf8') + readFileSync(join(src, 'testvm-core.js'), 'utf8');
  assert.ok(!/localStorage|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(js));
  assert.ok(!/\bAMS\b|filament/i.test(html));
});
