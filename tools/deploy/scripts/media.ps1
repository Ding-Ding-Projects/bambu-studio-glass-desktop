# SPDX-License-Identifier: AGPL-3.0-only
# No disk is selected by default. The elevated process repeats discovery,
# verifies both identities and holds the volume locks through readback.
[CmdletBinding()]
param([ValidateSet('List','Write')][string]$Action = 'List', [string]$Request)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
function Get-RemovableTargets {
    $os = (Get-Partition -DriveLetter $env:SystemDrive[0]).DiskNumber
    foreach ($disk in Get-Disk) {
        if ($disk.Number -eq $os -or $disk.IsBoot -or $disk.IsSystem -or $disk.IsOffline -or
            $disk.IsReadOnly -or $disk.IsClustered -or $disk.HealthStatus -ne 'Healthy' -or
            $disk.BusType -notin @('USB','SD','MMC') -or !$disk.UniqueId -or !$disk.SerialNumber) { continue }
        $device = Get-CimInstance Win32_DiskDrive -Filter "Index=$($disk.Number)"
        if (!$device -or $device.MediaType -notmatch '^Removable' -or !$device.PNPDeviceID) { continue }
        $identity = "$($disk.Number)|$($disk.UniqueId)|$($disk.SerialNumber)|$($disk.Size)|$($device.PNPDeviceID)"
        $hash = [Security.Cryptography.SHA256]::Create()
        try { $id = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($identity))).Replace('-','').ToLowerInvariant() }
        finally { $hash.Dispose() }
        [pscustomobject]@{ id=$id; number=$disk.Number; name=$disk.FriendlyName; bytes=$disk.Size; sector=$disk.LogicalSectorSize }
    }
}
if ($Action -eq 'List') {
    ConvertTo-Json -InputObject @(Get-RemovableTargets) -Compress
    exit 0
}
if (!$Request) { throw 'No selection.' }
$r = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Request)) | ConvertFrom-Json
function Get-ConfirmedDrive {
    $found = @(Get-RemovableTargets | Where-Object { $_.id -ceq $r.id })
    if ($found.Count -ne 1 -or $r.erase -cne "ERASE $($found[0].number) $($found[0].bytes)") {
        throw 'Missing or changed device. Select it again.'
    }
    $found[0]
}
$disk = Get-ConfirmedDrive
if ($r.file -notmatch '^[a-zA-Z]:\\' -or $r.hash -notmatch '^[a-f0-9]{64}$' -or
    (Get-Partition -DriveLetter $r.file[0]).DiskNumber -eq $disk.number) { throw 'Invalid image location.' }
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class GlassMedia {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool DeviceIoControl(SafeFileHandle handle, uint code, IntPtr input, int inSize, IntPtr output, int outSize, out int returned, IntPtr overlap);
  public static SafeFileHandle Open(string name, bool volume) {
    var handle = CreateFile(name, 0xc0000000, 3, IntPtr.Zero, 3, 0x80000000, IntPtr.Zero);
    if(handle.IsInvalid) throw new IOException("Could not open device.");
    int bytes;
    if(volume && (!DeviceIoControl(handle,0x90018,IntPtr.Zero,0,IntPtr.Zero,0,out bytes,IntPtr.Zero) ||
                  !DeviceIoControl(handle,0x90020,IntPtr.Zero,0,IntPtr.Zero,0,out bytes,IntPtr.Zero))) {
      handle.Dispose(); throw new IOException("Volume is in use. Close files and try again.");
    }
    return handle;
  }
}
'@
$source = [IO.File]::Open($r.file, 'Open', 'Read', 'Read')
$locks = [Collections.Generic.List[IDisposable]]::new()
$hasher = [Security.Cryptography.SHA256]::Create()
try {
    if ($source.Length -le 0 -or $source.Length -gt $disk.bytes -or ($source.Length % $disk.sector) -ne 0) { throw 'Image does not fit.' }
    $digest = [BitConverter]::ToString($hasher.ComputeHash($source)).Replace('-','').ToLowerInvariant()
    if ($digest -cne $r.hash) { throw 'Image changed.' }
    $source.Position = 0
    $devicePath = "\\.\PhysicalDrive$($disk.number)"
    $handle = [GlassMedia]::Open($devicePath,$false)
    $locks.Add($handle)
    $null = Get-ConfirmedDrive
    $device = Get-Disk -Number $disk.number
    if ($device.NumberOfPartitions -gt 0) {
        foreach ($part in Get-Partition -DiskNumber $disk.number) {
            if ($part.IsBoot -or $part.IsSystem) { throw 'Protected partition.' }
            foreach ($mount in $part.AccessPaths) {
                if ($mount -match '^\\\\\?\\Volume\{[a-f0-9-]+\}\\$') {
                    $locks.Add([GlassMedia]::Open($mount.TrimEnd('\'),$true))
                }
            }
        }
    }
    $target = [IO.FileStream]::new($handle,[IO.FileAccess]::ReadWrite,1048576,$false)
    $locks.Add($target)
    $source.CopyTo($target,1048576)
    $target.Flush($true)
    $target.Position = 0
    $hasher.Initialize()
    $buffer = [byte[]]::new(1048576)
    $remaining = $source.Length
    while ($remaining -gt 0) {
        $n = $target.Read($buffer,0,[int][Math]::Min([long]$buffer.Length,[long]$remaining))
        if ($n -le 0) { throw 'Incomplete readback.' }
        $null = $hasher.TransformBlock($buffer,0,$n,$buffer,0)
        $remaining -= $n
    }
    $null = $hasher.TransformFinalBlock($buffer,0,0)
    if ([BitConverter]::ToString($hasher.Hash).Replace('-','').ToLowerInvariant() -cne $digest) { throw 'Disk verification failed.' }
} finally {
    for ($i = $locks.Count - 1; $i -ge 0; $i--) { $locks[$i].Dispose() }
    $hasher.Dispose()
    $source.Dispose()
}
exit 0
