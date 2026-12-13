# Fetches every tool the build needs, pinned and SHA-256 verified, into a per-user folder.
# Every tool in build.manifest.json is fetched on every run, so nothing is left for later.
# Usage: download-dependencies.bat [/s]   (--installer is still accepted and changes nothing)
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$ArgList = @())
. (Join-Path $PSScriptRoot 'common.ps1')

$opts = Get-BuildOptions $ArgList
$wantInstallerTools = $opts.Rest -contains '--installer'
$m = Get-Manifest
$root = Resolve-ToolchainRoot $m
New-Item -ItemType Directory -Force -Path $root | Out-Null

# One run at a time: an exclusive lock file.
$lockPath = Join-Path $root '.lock'
$lock = $null
for ($i = 0; $i -lt 120 -and -not $lock; $i++) {
  try { $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None') }
  catch { if ($i -eq 0) { Write-Note 'Another build is fetching tools, waiting for it.' }; Start-Sleep -Seconds 1 }
}
if (-not $lock) { Stop-Build 'Could not lock the toolchain folder' $lockPath }

function Test-ToolTree($Tool, [string]$Dir) {
  if (-not (Test-Path $Dir)) { return $false }
  $exeDir = $Dir; if ($Tool.root) { $exeDir = Join-Path $Dir $Tool.root }
  $exe = Join-Path $exeDir $Tool.check
  $receipt = Join-Path $Dir '.receipt.json'
  if (-not (Test-Path $exe) -or -not (Test-Path $receipt)) { return $false }
  try { $r = Get-Content -Raw $receipt | ConvertFrom-Json } catch { return $false }
  if ($r.archiveSha256 -ne $Tool.sha256) { return $false }
  # Never trust the marker alone: the executable must still match what was extracted.
  return ((Get-FileSha256 $exe) -eq $r.checkSha256)
}

# Finish or roll back a swap that an earlier run did not complete.
function Repair-Journal($Name, $Tool) {
  $journal = Join-Path $root "$Name.journal.json"
  if (-not (Test-Path $journal)) { return }
  $active = Join-Path $root "$Name-$($Tool.version)"
  $j = $null
  try { $j = Get-Content -Raw $journal | ConvertFrom-Json } catch { $j = $null }
  if ($j -and $j.backup -and -not (Test-ToolTree $Tool $active) -and (Test-Path $j.backup) -and (Test-ToolTree $Tool $j.backup)) {
    if (Test-Path $active) { Move-Item $active "$active.quarantine-$([guid]::NewGuid().ToString('N'))" }
    Move-Item $j.backup $active
    Write-Note "$Name`: restored the last good copy after an interrupted update."
  }
  if (-not $j) {
    $q = "$journal.bad-$([guid]::NewGuid().ToString('N'))"
    Move-Item $journal $q
    Write-Note "$Name`: an unreadable journal was set aside as $q"
    if (-not (Test-ToolTree $Tool $active)) { Write-Note "$Name`: active copy is not valid, it will be fetched again." }
    return
  }
  Remove-Item $journal -Force
}

function Install-Tool([string]$Name, $Tool) {
  $active = Join-Path $root "$Name-$($Tool.version)"
  Repair-Journal $Name $Tool
  if (Test-ToolTree $Tool $active) { Write-Note "$Name $($Tool.version): already present and verified at $active"; return }

  $stage = Join-Path $root ".stage-$Name-$PID-$([guid]::NewGuid().ToString('N'))"
  New-Item -ItemType Directory -Path $stage | Out-Null
  $zip = Join-Path $stage 'download.zip'
  Write-Note "$Name $($Tool.version): downloading $($Tool.url)"
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing -Uri $Tool.url -OutFile $zip
  } catch { Remove-Item -Recurse -Force $stage; Stop-Build "Could not download $Name $($Tool.version)" "$($Tool.url): $($_.Exception.Message)" }
  $got = Get-FileSha256 $zip
  if ($got -ne $Tool.sha256) {
    Remove-Item -Recurse -Force $stage
    Stop-Build "$Name download did not match its pinned SHA-256" "expected $($Tool.sha256), got $got, from $($Tool.url)"
  }
  $tree = Join-Path $stage 'tree'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $tree)
  Remove-Item $zip
  $exeDir = $tree; if ($Tool.root) { $exeDir = Join-Path $tree $Tool.root }
  $exe = Join-Path $exeDir $Tool.check
  if (-not (Test-Path $exe)) { Remove-Item -Recurse -Force $stage; Stop-Build "$Name archive is missing $($Tool.check)" $Tool.url }
  $receipt = [ordered]@{ name = $Name; version = $Tool.version; url = $Tool.url; archiveSha256 = $Tool.sha256; checkSha256 = (Get-FileSha256 $exe); at = (Get-Date).ToString('o') }
  $receipt | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $tree '.receipt.json')

  # Swap in atomically, keeping the old copy until the new one is in place.
  $journal = Join-Path $root "$Name.journal.json"
  $backup = $null
  if (Test-Path $active) { $backup = "$active.backup-$([guid]::NewGuid().ToString('N'))" }
  @{ active = $active; backup = $backup; stage = $tree } | ConvertTo-Json | Set-Content -Encoding UTF8 $journal
  if ($backup) { Move-Item $active $backup }
  try { Move-Item $tree $active }
  catch {
    if ($backup) { Move-Item $backup $active }
    Remove-Item $journal -Force
    Stop-Build "Could not activate $Name" $_.Exception.Message
  }
  Remove-Item $journal -Force
  if ($backup) { Remove-Item -Recurse -Force $backup }
  Remove-Item -Recurse -Force $stage
  Write-Note "$Name $($Tool.version): installed and verified at $active"
}

function Install-Msvc {
  if (Test-Msvc) { Write-Note 'MSVC C++ build tools: already installed.'; return }
  $tried = @()
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    $tried += "winget $($m.msvc.winget)"
    Write-Note "MSVC C++ build tools: installing with winget (it checks the installer's hash)."
    & winget install --id $m.msvc.winget --exact --source winget --accept-package-agreements --accept-source-agreements --override $m.msvc.wingetOverride
    if (Test-Msvc) { Write-Note 'MSVC C++ build tools: installed.'; return }
  }
  $choco = Get-Command choco -ErrorAction SilentlyContinue
  if ($choco) {
    $tried += "choco $($m.msvc.chocolatey -join ' ')"
    Write-Note 'MSVC C++ build tools: installing with Chocolatey (checksums enforced).'
    & choco install @($m.msvc.chocolatey) -y --no-progress
    if (Test-Msvc) { Write-Note 'MSVC C++ build tools: installed.'; return }
  }
  if (-not $tried) { $tried += 'winget (not found)'; $tried += 'choco (not found)' }
  Stop-Build 'MSVC C++ build tools are not installed and could not be installed' ("Tried: " + ($tried -join '; ') + ". They need administrator rights; run build.bat without /s so it can ask Windows for them.")
}

try {
  Write-Phase 'Fetching pinned tools'
  foreach ($prop in $m.tools.PSObject.Properties) {
    $t = $prop.Value
    if ($t.PSObject.Properties['installerOnly'] -and $t.installerOnly -and -not $wantInstallerTools) { continue }
    Install-Tool $prop.Name $t
  }
  if (Test-SlicerPinned $m) {
    Write-Phase 'Fetching the full slicing engine'
    Install-Tool 'slicer' $m.slicer
  }
  if ($m.PSObject.Properties['ffmpeg'] -and $m.ffmpeg) {
    Write-Phase 'Fetching the camera video helper'
    Install-Tool 'ffmpeg' $m.ffmpeg
  }
  Write-Phase 'Checking the C++ compiler'
  Install-Msvc
  Update-ProcessPath $m
  Write-Phase 'Tools ready'
  Write-Note "Toolchain folder: $root"
} finally {
  if ($lock) { $lock.Dispose() }
}
exit 0
