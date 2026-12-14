// Throwaway test machine rules shared by the Test machine examples page and its tests: the guests and
// what each needs, name and domain checks, and the real scripts and files that make a machine on
// VirtualBox or VMware Workstation and promote a domain controller. Nothing here runs a machine; the
// files are written for the person to run on their own PC.
(function (g) {
  'use strict';
  const GROUPS = [['release', 'Release checks'], ['domain', 'Domain lab'], ['linux', 'Linux targets']];
  // id, label, family, VirtualBox type, VMware guestOS, the ISO it needs, licence line
  const GUESTS = [
    { id: 'win11', label: 'Windows 11 Pro 24H2', os: 'windows', vbox: 'Windows11_64', vmware: 'windows11-64', iso: 'Windows 11 24H2 ISO, downloaded from Microsoft', tpm: true },
    { id: 'srv2025', label: 'Windows Server 2025 Desktop', os: 'windows', vbox: 'Windows2022_64', vmware: 'windows2019srvnext-64', iso: 'Server 2025 evaluation ISO, a 180-day evaluation from Microsoft', server: true },
    { id: 'srv2025core', label: 'Windows Server 2025 Core', os: 'windows', vbox: 'Windows2022_64', vmware: 'windows2019srvnext-64', iso: 'Server 2025 evaluation ISO, a 180-day evaluation from Microsoft', server: true, core: true },
    { id: 'ubuntu', label: 'Ubuntu 24.04 Desktop', os: 'linux', vbox: 'Ubuntu_64', vmware: 'ubuntu-64', iso: 'Ubuntu 24.04.1 desktop ISO from ubuntu.com' },
    { id: 'ubuntusrv', label: 'Ubuntu 24.04 Server', os: 'linux', vbox: 'Ubuntu_64', vmware: 'ubuntu-64', iso: 'Ubuntu 24.04.1 server ISO from ubuntu.com' },
    { id: 'debian', label: 'Debian 12 Desktop', os: 'linux', vbox: 'Debian_64', vmware: 'debian12-64', iso: 'Debian 12.8 ISO from debian.org' },
    { id: 'debiansrv', label: 'Debian 12 Server', os: 'linux', vbox: 'Debian_64', vmware: 'debian12-64', iso: 'Debian 12.8 netinst ISO from debian.org' },
  ];
  const PROVIDERS = { virtualbox: 'VirtualBox', vmware: 'VMware Workstation' };
  const guestOf = (id) => GUESTS.find((x) => x.id === id) || GUESTS[0];

  // A machine name: what both VirtualBox and VMware take as a folder name.
  function nameCheck(name, taken = []) {
    const n = String(name || '').trim();
    if (!n) return 'Give the machine a name.';
    if (n.length > 64) return 'Keep the name to 64 characters.';
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(n)) return 'Use letters, digits, spaces, dots, dashes and underscores, starting with a letter or digit.';
    if (taken.some((t) => t.toLowerCase() === n.toLowerCase())) return 'A machine with this name is already in the list.';
    return '';
  }
  // Limits on the sizes the form offers, by guest.
  function sizeCheck({ guest, cpu, memGb, diskGb }) {
    const gst = guestOf(guest);
    if (gst.id === 'win11' && memGb < 4) return 'Windows 11 needs at least 4 GB of memory.';
    if (gst.id === 'win11' && diskGb < 64) return 'Windows 11 needs at least 64 GB of disk.';
    if (gst.server && diskGb < 32) return 'Windows Server needs at least 32 GB of disk.';
    if (gst.server && !gst.core && memGb < 2) return 'Windows Server with the desktop needs at least 2 GB of memory.';
    if (cpu < 1 || cpu > 32) return 'Pick 1 to 32 cores.';
    return '';
  }

  // A domain name for a new forest: DNS rules, the NetBIOS name taken from it, and Microsoft's advice.
  function domainCheck(name) {
    const d = String(name || '').trim().toLowerCase().replace(/\.$/, '');
    const labels = d.split('.');
    const out = { domain: d, netbios: '', error: '', advice: '' };
    if (!d) { out.error = 'Type a domain name, like lab.example.com.'; return out; }
    if (d.length > 253) { out.error = 'A domain name is at most 253 characters.'; return out; }
    if (labels.length < 2) { out.error = 'Use at least two parts, like lab.local. A single-label name is not supported for a new forest.'; return out; }
    for (const l of labels) {
      if (!l || l.length > 63 || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(l)) { out.error = `"${l}" is not a valid part: use letters, digits and dashes, up to 63 characters, not starting or ending with a dash.`; return out; }
    }
    if (/^\d+$/.test(labels[labels.length - 1])) { out.error = 'The last part cannot be all digits.'; return out; }
    out.netbios = labels[0].replace(/-/g, '').toUpperCase().slice(0, 15) || 'LAB';
    if (labels[labels.length - 1] === 'local') out.advice = '.local works in a closed lab, but it clashes with mDNS on the same network. Microsoft suggests a subdomain of a domain you own, like ad.example.com.';
    return out;
  }

  // What a new machine needs, in the order the board lists it.
  function needs({ provider, guest, found = {} }) {
    const gst = guestOf(guest);
    return [
      { label: `${PROVIDERS[provider]} on this PC`, ok: !!found.provider, fix: provider === 'vmware' ? 'Install VMware Workstation from Broadcom, free for personal use.' : 'Install VirtualBox from virtualbox.org.' },
      { label: gst.iso, ok: !!found.iso, fix: 'Download it from the publisher and check its SHA-256 before use.' },
      { label: gst.os === 'windows' ? 'Licence: evaluation media or your own key, never a shared one' : 'Licence: free to use, no key needed', ok: true },
      { label: 'Only machines made by this app are changed. Others are left alone.', ok: true },
    ];
  }

  const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const slug = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'machine';
  // A PowerShell script that makes the machine on VirtualBox with VBoxManage, installs it unattended,
  // waits for the guest tools and takes the clean snapshot. The password is asked for, never written.
  function virtualboxScript({ name, guest, cpu, memGb, diskGb, throwaway }) {
    const gst = guestOf(guest);
    const n = psq(name);
    const L = [
      `# Makes the throwaway test machine ${name} on VirtualBox: ${gst.label}, ${cpu} cores, ${memGb} GB memory, ${diskGb} GB disk.`,
      '# Run it in PowerShell on your own PC. It changes only the machine it makes.',
      '$ErrorActionPreference = \'Stop\'',
      '$vbox = Join-Path $env:ProgramFiles \'Oracle\\VirtualBox\\VBoxManage.exe\'',
      'if (-not (Test-Path $vbox)) { throw \'VirtualBox is not installed. Install it from virtualbox.org first.\' }',
      `$name = ${n}`,
      `$iso = Read-Host 'Path to the ${gst.iso.split(',')[0]}'`,
      'if (-not (Test-Path $iso)) { throw "No file at $iso" }',
      'Write-Host "SHA-256 of the ISO: $((Get-FileHash $iso -Algorithm SHA256).Hash). Compare it with the publisher\'s before going on."',
      'if ((Read-Host \'Does it match? Type yes to go on\') -ne \'yes\') { throw \'Stopped before making anything.\' }',
      `$dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) ${psq(`Test machines\\${slug(name)}`)}`,
      'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
      `& $vbox createvm --name $name --ostype ${gst.vbox} --basefolder $dir --register`,
      `& $vbox modifyvm $name --cpus ${cpu} --memory ${Math.round(memGb * 1024)} --vram 128 --graphicscontroller vboxsvga --nic1 nat${gst.os === 'windows' ? ' --firmware efi' : ''}${gst.tpm ? ' --tpm-type 2.0' : ''}`,
      `& $vbox modifyvm $name --description 'Made by Bambu Studio Glass test machines${throwaway ? ', throwaway' : ''}'`,
      `& $vbox createmedium disk --filename (Join-Path $dir "$name.vdi") --size ${diskGb * 1024} --variant Standard`,
      '& $vbox storagectl $name --name SATA --add sata --controller IntelAhci',
      '& $vbox storageattach $name --storagectl SATA --port 0 --device 0 --type hdd --medium (Join-Path $dir "$name.vdi")',
      '$cred = Get-Credential -UserName tester -Message \'Password for the test account inside the machine\'',
      '$pw = Join-Path $dir \'pw.txt\'',
      '[IO.File]::WriteAllText($pw, $cred.GetNetworkCredential().Password)',
      'try {',
      `  & $vbox unattended install $name --iso $iso --user tester --full-user-name 'Tester' --password-file $pw --install-additions --time-zone UTC${gst.os === 'linux' ? ' --hostname "$($name.ToLower() -replace \'[^a-z0-9-]\',\'-\').lab"' : ''} --start-vm=headless`,
      '} finally { Remove-Item $pw -Force }',
      'Write-Host \'Installing. Waiting for the guest tools to answer...\'',
      'do { Start-Sleep 20; $v = & $vbox guestproperty get $name /VirtualBox/GuestAdd/Version } until ($v -match \'Value:\')',
      '& $vbox controlvm $name acpipowerbutton',
      'do { Start-Sleep 5 } until ((& $vbox showvminfo $name --machinereadable) -match \'VMState="poweroff"\')',
      '& $vbox snapshot $name take clean --description \'Clean install, guest tools answering\'',
      'Write-Host "$name is ready with the snapshot clean."',
    ];
    if (throwaway) L.push('# Throw away on shut down: run this after each test to go back to the clean snapshot.', '# & $vbox snapshot $name restore clean');
    return `${L.join('\r\n')}\r\n`;
  }
  // A VMware Workstation machine file and the script that makes its disk and the clean snapshot.
  function vmwareFiles({ name, guest, cpu, memGb, diskGb, throwaway }) {
    const gst = guestOf(guest);
    const s = slug(name);
    const vmx = [
      '.encoding = "UTF-8"', 'config.version = "8"', 'virtualHW.version = "21"',
      `displayName = "${String(name).replace(/"/g, '')}"`, `guestOS = "${gst.vmware}"`,
      `numvcpus = "${cpu}"`, `memsize = "${Math.round(memGb * 1024)}"`, `firmware = "${gst.os === 'windows' ? 'efi' : 'bios'}"`,
      'nvme0.present = "TRUE"', `nvme0:0.present = "TRUE"`, `nvme0:0.fileName = "${s}.vmdk"`,
      'sata0.present = "TRUE"', 'sata0:1.present = "TRUE"', 'sata0:1.deviceType = "cdrom-image"', 'sata0:1.fileName = "install.iso"',
      'ethernet0.present = "TRUE"', 'ethernet0.connectionType = "nat"', 'ethernet0.virtualDev = "e1000e"',
      'usb.present = "TRUE"', 'tools.syncTime = "TRUE"',
      `annotation = "Made by Bambu Studio Glass test machines${throwaway ? ', throwaway' : ''}"`,
    ];
    if (gst.tpm) vmx.push('# Windows 11 needs a virtual TPM. VMware adds one only after the machine is encrypted: Settings, Options, Access Control.');
    const ps = [
      `# Makes the disk and the clean snapshot for ${name} on VMware Workstation. Put ${s}.vmx and this script in one folder.`,
      '$ErrorActionPreference = \'Stop\'',
      '$vmw = Join-Path ${env:ProgramFiles(x86)} \'VMware\\VMware Workstation\'',
      'if (-not (Test-Path (Join-Path $vmw \'vmrun.exe\'))) { throw \'VMware Workstation is not installed.\' }',
      '$iso = Read-Host \'Path to the install ISO\'',
      'Write-Host "SHA-256 of the ISO: $((Get-FileHash $iso -Algorithm SHA256).Hash). Compare it with the publisher\'s before going on."',
      'if ((Read-Host \'Does it match? Type yes to go on\') -ne \'yes\') { throw \'Stopped before making anything.\' }',
      'Copy-Item $iso (Join-Path $PSScriptRoot \'install.iso\')',
      `& (Join-Path $vmw 'vmware-vdiskmanager.exe') -c -s ${diskGb}GB -a nvme -t 0 (Join-Path $PSScriptRoot '${s}.vmdk')`,
      `& (Join-Path $vmw 'vmrun.exe') -T ws start (Join-Path $PSScriptRoot '${s}.vmx')`,
      'Read-Host \'Install the guest and VMware Tools in the window that opened, shut it down, then press Enter\'',
      `& (Join-Path $vmw 'vmrun.exe') -T ws snapshot (Join-Path $PSScriptRoot '${s}.vmx') clean`,
      `Write-Host '${String(name).replace(/'/g, "''")} is ready with the snapshot clean.'`,
    ];
    if (throwaway) ps.push('# Throw away on shut down: run this after each test to go back to the clean snapshot.', `# & (Join-Path $vmw 'vmrun.exe') -T ws revertToSnapshot (Join-Path $PSScriptRoot '${s}.vmx') clean`);
    return [{ name: `${s}.vmx`, text: `${vmx.join('\r\n')}\r\n` }, { name: `make-${s}.ps1`, text: `${ps.join('\r\n')}\r\n` }];
  }
  function machineFiles(m) {
    return m.provider === 'vmware' ? vmwareFiles(m) : [{ name: `make-${slug(m.name)}.ps1`, text: virtualboxScript(m) }];
  }
  // The domain controller run: promote a new forest, then the health checks. The recovery password is asked for.
  function dcScripts(domainName) {
    const c = domainCheck(domainName);
    if (c.error) return { error: c.error, files: [] };
    const setup = [
      `# Promotes this Windows Server to the first domain controller of ${c.domain}. Run it inside the test machine, as administrator.`,
      '$ErrorActionPreference = \'Stop\'',
      'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools',
      '$dsrm = Read-Host -AsSecureString \'Directory services restore password, kept by you\'',
      `Install-ADDSForest -DomainName ${psq(c.domain)} -DomainNetbiosName ${psq(c.netbios)} -InstallDns -SafeModeAdministratorPassword $dsrm -Force`,
      '# The server restarts by itself. Run the health checks after it is back.',
    ];
    const health = [
      `# Health checks for ${c.domain}. Run inside the domain controller after it restarts.`,
      '$ok = $true',
      'dcdiag /q; if ($LASTEXITCODE -ne 0) { $ok = $false; Write-Host \'dcdiag found problems\' }',
      'foreach ($s in \'SYSVOL\', \'NETLOGON\') { if (-not (Get-SmbShare -Name $s -ErrorAction SilentlyContinue)) { $ok = $false; Write-Host "$s share missing" } }',
      `if (-not (Resolve-DnsName -Type SRV ${psq(`_ldap._tcp.dc._msdcs.${c.domain}`)} -ErrorAction SilentlyContinue)) { $ok = $false; Write-Host 'DNS records missing' }`,
      'w32tm /query /status | Out-Null; if ($LASTEXITCODE -ne 0) { $ok = $false; Write-Host \'Time service not answering\' }',
      'if ($ok) { Write-Host \'All health checks pass.\' } else { exit 1 }',
    ];
    return { error: '', domain: c.domain, netbios: c.netbios, files: [{ name: 'promote-dc.ps1', text: `${setup.join('\r\n')}\r\n` }, { name: 'dc-health.ps1', text: `${health.join('\r\n')}\r\n` }] };
  }
  const HEALTH = (domain) => ['dcdiag, all tests', 'SYSVOL and NETLOGON shares', `DNS records for ${domain}`, 'Time sync with the host'];

  g.BSG_VM = Object.freeze({ GROUPS, GUESTS, PROVIDERS, guestOf, nameCheck, sizeCheck, domainCheck, needs, virtualboxScript, vmwareFiles, machineFiles, dcScripts, HEALTH });
}(typeof window !== 'undefined' ? window : globalThis));
