// The automatic half of the Test machines page: where each guest's install image and each
// provider's installer come from, getting them and checking them against the publisher's own
// SHA-256 list, the test account's password made here and kept sealed, a seed floppy that lets
// Windows Setup run unattended on VMware Workstation, and the domain controller scripts that run
// without anyone at the keyboard. Licences, consent and sign-ins stay with the person: those steps
// are named, never done here.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// ---------- Where things come from ----------
// auto: the publisher posts the image and a SHA256SUMS list in one folder, so both are fetched and
// checked here. yours: the publisher asks for its licence or a sign-up first, so the person gets it;
// the page then finds it in Downloads and checks it.
const MS_WIN11 = 'https://www.microsoft.com/software-download/windows11';
const MS_SRV = 'https://www.microsoft.com/evalcenter/evaluate-windows-server-2025';
const MEDIA = {
  win11: { auto: false, page: MS_WIN11, host: 'microsoft.com', look: /win11.*x64.*\.iso$/i, why: 'Microsoft asks you to accept its licence before the download, so getting it is yours. It is found in Downloads and checked here once it lands.' },
  srv2025: { auto: false, page: MS_SRV, host: 'microsoft.com', look: /(server.?2025|26100).*(eval|server).*\.iso$/i, why: 'The 180-day evaluation needs your sign-up on Microsoft\'s page, so getting it is yours. It is found in Downloads and checked here once it lands.' },
  srv2025core: { auto: false, page: MS_SRV, host: 'microsoft.com', look: /(server.?2025|26100).*(eval|server).*\.iso$/i, why: 'The 180-day evaluation needs your sign-up on Microsoft\'s page, so getting it is yours. It is found in Downloads and checked here once it lands.' },
  ubuntu: { auto: true, base: 'https://releases.ubuntu.com/24.04/', host: 'ubuntu.com', pick: /^ubuntu-24\.04(\.\d+)?-desktop-amd64\.iso$/ },
  ubuntusrv: { auto: true, base: 'https://releases.ubuntu.com/24.04/', host: 'ubuntu.com', pick: /^ubuntu-24\.04(\.\d+)?-live-server-amd64\.iso$/ },
  debian: { auto: true, base: 'https://cdimage.debian.org/cdimage/archive/latest-oldstable-live/amd64/iso-hybrid/', host: 'debian.org', pick: /^debian-live-12\.\d+\.\d+-amd64-gnome\.iso$/ },
  debiansrv: { auto: true, base: 'https://cdimage.debian.org/cdimage/archive/latest-oldstable/amd64/iso-cd/', host: 'debian.org', pick: /^debian-12\.\d+\.\d+-amd64-netinst\.iso$/ },
};
// The providers. VirtualBox posts its installers with a SHA256SUMS list; VMware Workstation needs a
// Broadcom sign-in, so that download is the person's.
const VBOX_BASE = 'https://download.virtualbox.org/virtualbox/';
const VMWARE_PAGE = 'https://support.broadcom.com/group/ecx/productdownloads?subfamily=VMware%20Workstation%20Pro';
const HOST_PICK = { win32: /^VirtualBox-\d+\.\d+\.\d+-\d+-Win\.exe$/, darwin: /^VirtualBox-\d+\.\d+\.\d+-\d+-macOSArm64\.dmg$/ };
// Only these pages are ever opened from the page, never an address from anywhere else.
const PAGES = { win11: MS_WIN11, srv2025: MS_SRV, srv2025core: MS_SRV, virtualbox: 'https://www.virtualbox.org/wiki/Downloads', vmware: VMWARE_PAGE };

// For tests and screenshots: BSG_TVM_MEDIA_BASE puts every publisher address under one local
// server or folder, host first, so https://releases.ubuntu.com/24.04/SHA256SUMS becomes
// <base>/releases.ubuntu.com/24.04/SHA256SUMS.
function relocate(url, base) {
  if (!base) return url;
  const u = new URL(url);
  return `${base.replace(/\/+$/, '')}/${u.host}${u.pathname}`;
}
// A fetch that also reads a folder given as the base, so screenshots need no server.
function makeFetch(fetchFn, base) {
  const folder = base && !/^https?:/i.test(base) ? base : '';
  return async (url, opts) => {
    const at = relocate(url, base);
    if (folder) {
      const f = at;
      if (!fs.existsSync(f)) return { ok: false, status: 404, text: async () => '', body: null, headers: new Map() };
      return { ok: true, status: 200, headers: new Map([['content-length', String(fs.statSync(f).size)]]), text: async () => fs.readFileSync(f, 'utf8'), body: fs.createReadStream(f) };
    }
    return fetchFn(at, opts);
  };
}

// "hash  name" or "hash *name" lines, as sha256sum writes them.
function parseSums(text) {
  const out = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) out.set(path.basename(m[2]), m[1].toLowerCase());
  }
  return out;
}
const newest = (names) => names.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();

// The publisher's newest image for a guest and its SHA-256, read from the publisher's own list.
async function publisherImage(fetch, guest) {
  const m = MEDIA[guest];
  if (!m || !m.auto) return null;
  const r = await fetch(`${m.base}SHA256SUMS`);
  if (!r.ok) throw new Error(`${m.host} did not give its SHA-256 list (${r.status}).`);
  const sums = parseSums(await r.text());
  const name = newest([...sums.keys()].filter((n) => m.pick.test(n)));
  if (!name) throw new Error(`${m.host}'s SHA-256 list has no image for this guest.`);
  return { url: `${m.base}${name}`, name, sha256: sums.get(name), host: m.host };
}
// The newest VirtualBox installer for this platform and its SHA-256, from virtualbox.org's own list.
async function hostInstaller(fetch, platform = process.platform) {
  const pick = HOST_PICK[platform];
  if (!pick) return null;
  const v = await fetch(`${VBOX_BASE}LATEST-STABLE.TXT`);
  if (!v.ok) throw new Error(`virtualbox.org did not say which version is newest (${v.status}).`);
  const ver = (await v.text()).trim();
  if (!/^\d+\.\d+\.\d+$/.test(ver)) throw new Error('virtualbox.org gave a version this page does not understand.');
  const r = await fetch(`${VBOX_BASE}${ver}/SHA256SUMS`);
  if (!r.ok) throw new Error(`virtualbox.org did not give its SHA-256 list (${r.status}).`);
  const sums = parseSums(await r.text());
  const name = [...sums.keys()].find((n) => pick.test(n));
  if (!name) throw new Error(`virtualbox.org's list for ${ver} has no installer for this system.`);
  return { url: `${VBOX_BASE}${ver}/${name}`, name, sha256: sums.get(name), version: ver, host: 'virtualbox.org' };
}

// Downloads to a .part file while hashing, and keeps it only when the SHA-256 matches.
async function download(fetch, url, dest, sha256, { onProgress, signal } = {}) {
  const r = await fetch(url, { signal });
  if (!r.ok || !r.body) throw new Error(`The download stopped before it started (${r.status}).`);
  const total = Number((r.headers.get && r.headers.get('content-length')) || 0);
  const part = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const h = crypto.createHash('sha256');
  const out = fs.createWriteStream(part);
  let got = 0; let last = 0;
  try {
    for await (const chunk of r.body) {
      if (signal && signal.aborted) throw new Error('Stopped. Nothing was kept.');
      const b = Buffer.from(chunk);
      h.update(b); got += b.length;
      if (!out.write(b)) await new Promise((res) => out.once('drain', res));
      if (onProgress && (got - last > 8 * 1024 * 1024 || got === total)) { last = got; onProgress(total ? got / total : 0, got); }
    }
    await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
  const got256 = h.digest('hex');
  if (got256 !== String(sha256).toLowerCase()) {
    fs.rmSync(part, { force: true });
    throw new Error(`The download's SHA-256 does not match the publisher's list, so it was deleted. Got ${got256.slice(0, 16)}..., the list says ${String(sha256).slice(0, 16)}...`);
  }
  fs.renameSync(part, dest);
  return { file: dest, sha256: got256, size: got };
}

// Windows images the person downloaded: ISO files in the given folders whose names fit the guest.
function findCandidates(guest, dirs) {
  const m = MEDIA[guest];
  const out = [];
  for (const d of dirs) {
    let names = [];
    try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) {
      if (!/\.iso$/i.test(n)) continue;
      if (m.auto ? !m.pick.test(n) : !m.look.test(n)) continue;
      const f = path.join(d, n);
      try { const s = fs.statSync(f); if (s.isFile() && s.size > 0) out.push({ file: f, name: n, size: s.size, mtimeMs: s.mtimeMs }); } catch { /* gone */ }
    }
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

// ---------- The test account ----------
// A password with upper and lower case, digits and a symbol, as Windows asks for, and no look-alikes.
function makePassword(n = 20) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '#%+=?@'];
  const all = sets.join('');
  const pick = (s) => s[crypto.randomInt(s.length)];
  const chars = sets.map(pick);
  while (chars.length < n) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}
// Sealed with the system's own key store (Windows DPAPI, the macOS keychain). Without one, nothing
// is written: the password lives only until the app closes.
function makeVault(safeStorage) {
  const can = () => !!(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());
  const memory = new Map();
  return {
    sealed: can,
    seal(key, text) {
      if (can()) return { sealed: safeStorage.encryptString(String(text)).toString('base64') };
      memory.set(key, String(text));
      return { memory: true };
    },
    open(key, rec) {
      if (rec && rec.sealed && can()) return safeStorage.decryptString(Buffer.from(rec.sealed, 'base64'));
      return memory.get(key) || '';
    },
  };
}

// ---------- A seed floppy for VMware ----------
// A 1.44 MB FAT12 floppy image holding small files at its root, with long file names, so Windows
// Setup finds Autounattend.xml on it.
function fat12Image(files, label = 'SEED') {
  const SEC = 512; const img = Buffer.alloc(2880 * SEC);
  // Boot sector: 512 bytes a sector, 1 a cluster, 1 reserved, 2 FATs, 224 root entries, 2880 sectors,
  // media F0, 9 sectors a FAT, 18 a track, 2 heads.
  Buffer.from([0xEB, 0x3C, 0x90]).copy(img, 0);
  img.write('BSGSEED ', 3, 'ascii');
  img.writeUInt16LE(512, 11); img[13] = 1; img.writeUInt16LE(1, 14); img[16] = 2; img.writeUInt16LE(224, 17);
  img.writeUInt16LE(2880, 19); img[21] = 0xF0; img.writeUInt16LE(9, 22); img.writeUInt16LE(18, 24); img.writeUInt16LE(2, 26);
  img[38] = 0x29; img.writeUInt32LE(crypto.randomBytes(4).readUInt32LE(0), 39);
  img.write(label.toUpperCase().padEnd(11, ' ').slice(0, 11), 43, 'ascii'); img.write('FAT12   ', 54, 'ascii');
  img[510] = 0x55; img[511] = 0xAA;
  const fat = Buffer.alloc(9 * SEC);
  const setFat = (n, v) => { const o = Math.floor(n * 1.5); if (n % 2 === 0) { fat[o] = v & 0xFF; fat[o + 1] = (fat[o + 1] & 0xF0) | ((v >> 8) & 0x0F); } else { fat[o] = (fat[o] & 0x0F) | ((v << 4) & 0xF0); fat[o + 1] = (v >> 4) & 0xFF; } };
  setFat(0, 0xFF0); setFat(1, 0xFFF);
  const root = Buffer.alloc(14 * SEC); let slot = 0;
  const entry = () => { const o = slot * 32; slot += 1; if (slot > 224) throw new Error('Too many files for the seed floppy.'); return o; };
  const vol = entry(); root.write(label.toUpperCase().padEnd(11, ' ').slice(0, 11), vol, 'ascii'); root[vol + 11] = 0x08;
  let cluster = 2;
  files.forEach((f, i) => {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8');
    const dot = f.name.lastIndexOf('.');
    const stem = (dot > 0 ? f.name.slice(0, dot) : f.name).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const ext = (dot > 0 ? f.name.slice(dot + 1) : '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
    const short = `${stem.length > 8 ? `${stem.slice(0, 6)}~${i + 1}` : stem.padEnd(8, ' ')}`.padEnd(8, ' ') + ext.padEnd(3, ' ');
    let sum = 0; for (let k = 0; k < 11; k++) sum = (((sum & 1) << 7) + (sum >> 1) + short.charCodeAt(k)) & 0xFF;
    // Long name entries, last part first.
    const u = [...f.name].map((c) => c.charCodeAt(0));
    const parts = Math.ceil((u.length + 1) / 13);
    for (let p = parts; p >= 1; p--) {
      const o = entry();
      root[o] = p | (p === parts ? 0x40 : 0); root[o + 11] = 0x0F; root[o + 13] = sum;
      const at = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30];
      for (let k = 0; k < 13; k++) {
        const idx = (p - 1) * 13 + k;
        root.writeUInt16LE(idx < u.length ? u[idx] : idx === u.length ? 0 : 0xFFFF, o + at[k]);
      }
    }
    const o = entry();
    root.write(short, o, 'ascii'); root[o + 11] = 0x20;
    const need = Math.max(1, Math.ceil(data.length / SEC));
    if (cluster + need > 2849) throw new Error('The seed files do not fit on a floppy.');
    root.writeUInt16LE(data.length ? cluster : 0, o + 26); root.writeUInt32LE(data.length, o + 28);
    for (let c = 0; c < need; c++) setFat(cluster + c, c === need - 1 ? 0xFFF : cluster + c + 1);
    data.copy(img, (33 + cluster - 2) * SEC);
    cluster += need;
  });
  fat.copy(img, SEC); fat.copy(img, 10 * SEC); root.copy(img, 19 * SEC);
  return img;
}

// ---------- Windows Setup answers ----------
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const IMAGE = { win11: 'Windows 11 Pro', srv2025: 'Windows Server 2025 Datacenter Evaluation (Desktop Experience)', srv2025core: 'Windows Server 2025 Datacenter Evaluation' };
// Autounattend.xml for a Windows guest on VMware. The licence line is there only when the person
// accepted Microsoft's licence on the page; without it Setup shows the licence to them in the window.
// After the first sign-in it installs VMware Tools from the second CD drive.
function autounattend({ guest, user = 'tester', password, hostname, licenceAccepted }) {
  const comp = (pass, name, body) => `  <settings pass="${pass}">\n    <component name="${name}" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">\n${body}\n    </component>\n  </settings>`;
  const pe = [
    '      <DiskConfiguration><Disk wcm:action="add"><DiskID>0</DiskID><WillWipeDisk>true</WillWipeDisk><CreatePartitions>',
    '        <CreatePartition wcm:action="add"><Order>1</Order><Type>EFI</Type><Size>260</Size></CreatePartition>',
    '        <CreatePartition wcm:action="add"><Order>2</Order><Type>MSR</Type><Size>16</Size></CreatePartition>',
    '        <CreatePartition wcm:action="add"><Order>3</Order><Type>Primary</Type><Extend>true</Extend></CreatePartition>',
    '      </CreatePartitions><ModifyPartitions>',
    '        <ModifyPartition wcm:action="add"><Order>1</Order><PartitionID>1</PartitionID><Format>FAT32</Format><Label>System</Label></ModifyPartition>',
    '        <ModifyPartition wcm:action="add"><Order>2</Order><PartitionID>3</PartitionID><Format>NTFS</Format><Label>Windows</Label><Letter>C</Letter></ModifyPartition>',
    '      </ModifyPartitions></Disk></DiskConfiguration>',
    `      <ImageInstall><OSImage><InstallFrom><MetaData wcm:action="add"><Key>/IMAGE/NAME</Key><Value>${xml(IMAGE[guest] || IMAGE.win11)}</Value></MetaData></InstallFrom><InstallTo><DiskID>0</DiskID><PartitionID>3</PartitionID></InstallTo></OSImage></ImageInstall>`,
    `      <UserData>${licenceAccepted ? '<AcceptEula>true</AcceptEula>' : ''}<FullName>Tester</FullName></UserData>`,
  ].join('\n');
  const intl = '      <InputLocale>en-US</InputLocale><SystemLocale>en-US</SystemLocale><UILanguage>en-US</UILanguage><UserLocale>en-US</UserLocale>';
  const tools = 'cmd /c for %d in (D E F G H) do if exist %d:\\setup64.exe start /wait %d:\\setup64.exe /S /v "/qn REBOOT=R"';
  const oobe = [
    `      <OOBE>${licenceAccepted ? '<HideEULAPage>true</HideEULAPage>' : ''}<HideOnlineAccountScreens>true</HideOnlineAccountScreens><HideWirelessSetupInOOBE>true</HideWirelessSetupInOOBE><ProtectYourPC>3</ProtectYourPC></OOBE>`,
    `      <UserAccounts><LocalAccounts><LocalAccount wcm:action="add"><Name>${xml(user)}</Name><Group>Administrators</Group><Password><Value>${xml(password)}</Value><PlainText>true</PlainText></Password></LocalAccount></LocalAccounts></UserAccounts>`,
    `      <AutoLogon><Enabled>true</Enabled><LogonCount>1</LogonCount><Username>${xml(user)}</Username><Password><Value>${xml(password)}</Value><PlainText>true</PlainText></Password></AutoLogon>`,
    `      <FirstLogonCommands><SynchronousCommand wcm:action="add"><Order>1</Order><CommandLine>${xml(tools)}</CommandLine><Description>VMware Tools</Description></SynchronousCommand></FirstLogonCommands>`,
  ].join('\n');
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<unattend xmlns="urn:schemas-microsoft-com:unattend">',
    comp('windowsPE', 'Microsoft-Windows-International-Core-WinPE', intl),
    comp('windowsPE', 'Microsoft-Windows-Setup', pe),
    comp('specialize', 'Microsoft-Windows-Shell-Setup', `      <ComputerName>${xml(String(hostname).slice(0, 15))}</ComputerName>`),
    comp('oobeSystem', 'Microsoft-Windows-Shell-Setup', oobe),
    '</unattend>',
    '',
  ].join('\n');
}

// ---------- The domain controller, without anyone at the keyboard ----------
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;
// Each script carries a first line naming its step, so its output can be told apart.
function dcRunScripts(c) {
  return {
    role: ['# bsg-dc-role', '$ErrorActionPreference = \'Stop\'', 'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools | Out-Null', 'Write-Host \'AD DS role installed.\''].join('\r\n'),
    // The restore password arrives as a file copied in a moment before, read once and deleted.
    promote: ['# bsg-dc-promote', '$ErrorActionPreference = \'Stop\'', '$f = \'C:\\Windows\\Temp\\bsg-dsrm.txt\'',
      '$dsrm = ConvertTo-SecureString (Get-Content -Raw $f).Trim() -AsPlainText -Force', 'Remove-Item $f -Force',
      `Install-ADDSForest -DomainName ${psq(c.domain)} -DomainNetbiosName ${psq(c.netbios)} -InstallDns -SafeModeAdministratorPassword $dsrm -Force -NoRebootOnCompletion:$false | Out-Null`].join('\r\n'),
    dns: ['# bsg-dc-dns', '$ErrorActionPreference = \'Stop\'', 'Get-NetAdapter | Where-Object Status -eq Up | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses 127.0.0.1 }',
      `if (-not (Resolve-DnsName ${psq(c.domain)} -ErrorAction SilentlyContinue)) { Write-Host 'DNS does not answer for the domain'; exit 1 }`, 'Write-Host \'DNS points at itself.\''].join('\r\n'),
  };
}
const DC_STEPS = ['Create lab-dc01 from Server 2025', 'Install the AD DS role', 'Promote to domain controller', 'Point DNS at itself', 'Run health checks'];

module.exports = { MEDIA, PAGES, VMWARE_PAGE, relocate, makeFetch, parseSums, publisherImage, hostInstaller, download, findCandidates, makePassword, makeVault, fat12Image, autounattend, dcRunScripts, DC_STEPS, IMAGE };
