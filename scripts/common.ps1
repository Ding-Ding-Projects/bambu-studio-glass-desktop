# Shared helpers for build.bat, build-installer.bat and download-dependencies.bat.
# Windows PowerShell 5.1 or later. No machine settings are changed by this file.

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3

$script:RepoRoot = Split-Path -Parent $PSScriptRoot
$script:PhaseClock = $null

function Get-BuildOptions([string[]]$ArgList) {
  $o = [ordered]@{ Silent = $false; Run = $false; AllowDirty = $false; NoPublish = $false; Rest = @() }
  if ($env:SILENT -eq '1') { $o.Silent = $true }
  if ($env:RUN_AFTER_BUILD -eq '1') { $o.Run = $true }
  foreach ($a in $ArgList) {
    switch -Regex ($a) {
      '^(/s|--silent|-s)$'        { $o.Silent = $true; continue }
      '^(/run|--run)$'            { $o.Run = $true; continue }
      '^(--allow-dirty)$'         { $o.AllowDirty = $true; continue }
      '^(--no-publish)$'          { $o.NoPublish = $true; continue }
      default                     { $o.Rest += $a }
    }
  }
  return [pscustomobject]$o
}

function Write-Phase([string]$Name) {
  if ($script:PhaseClock) { Write-Host ("   took {0:n1}s" -f $script:PhaseClock.Elapsed.TotalSeconds) }
  $script:PhaseClock = [Diagnostics.Stopwatch]::StartNew()
  Write-Host ""
  Write-Host "== $Name" -ForegroundColor Cyan
}

function Write-Note([string]$Text) { Write-Host "   $Text" }

function Stop-Build([string]$What, [string]$Detail) {
  Write-Host ""
  Write-Host "FAILED: $What" -ForegroundColor Red
  if ($Detail) { Write-Host "   $Detail" -ForegroundColor Red }
  exit 1
}

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  return (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Relaunch the exact .bat entrypoint elevated, with the same arguments.
# No environment sentinel: the elevated copy passes its own admin check.
function Invoke-ElevatedRelaunch([string]$BatName, [string[]]$ArgList) {
  $bat = Join-Path $script:RepoRoot $BatName
  $quoted = ($ArgList | ForEach-Object { '"' + ($_ -replace '"', '') + '"' }) -join ' '
  Write-Note "Asking Windows for administrator rights once, before any work starts."
  $p = Start-Process -FilePath $env:ComSpec -ArgumentList "/c `"`"$bat`" $quoted`"" -Verb RunAs -Wait -PassThru
  exit $p.ExitCode
}

function Get-Manifest {
  $path = Join-Path $script:RepoRoot 'build.manifest.json'
  if (-not (Test-Path $path)) { Stop-Build 'build.manifest.json is missing' $path }
  $raw = [IO.File]::ReadAllBytes($path)
  $m = [Text.Encoding]::UTF8.GetString($raw) | ConvertFrom-Json
  if ($m.schema -ne 1) { Stop-Build 'build.manifest.json has an unknown schema' "schema=$($m.schema), expected 1" }
  $sha = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($raw)) -replace '-', ''
  $m | Add-Member -NotePropertyName ManifestSha256 -NotePropertyValue $sha.ToLowerInvariant()
  return $m
}

function Resolve-ToolchainRoot($Manifest) {
  return [Environment]::ExpandEnvironmentVariables($Manifest.toolchainRoot)
}

# Rebuild this process's PATH from the registry so freshly installed tools are found,
# then put the pinned toolchain folders first.
function Update-ProcessPath($Manifest) {
  $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $user = [Environment]::GetEnvironmentVariable('Path', 'User')
  $parts = @()
  $root = Resolve-ToolchainRoot $Manifest
  foreach ($prop in $Manifest.tools.PSObject.Properties) {
    $t = $prop.Value
    $active = Join-Path $root "$($prop.Name)-$($t.version)"
    if ($t.root) { $active = Join-Path $active $t.root }
    foreach ($d in $t.pathDirs) { $parts += (Join-Path $active $d) }
  }
  $parts += @($machine, $user) | Where-Object { $_ }
  $env:Path = ($parts -join ';')
}

# The full slicing engine (bsg-slicer with its libraries and profiles) is a pinned,
# SHA-256 verified package named in build.manifest.json under "slicer". Without that
# entry nothing is fetched and the app slices with the small engine alone.
function Test-SlicerPinned($Manifest) {
  $p = $Manifest.PSObject.Properties['slicer']
  if (-not $p -or -not $p.Value) { return $false }
  foreach ($k in @('version', 'url', 'sha256', 'check', 'stageTo')) {
    $f = $p.Value.PSObject.Properties[$k]
    if (-not $f -or -not $f.Value) { return $false }
  }
  return $true
}

# Copies the fetched package to where the app packaging picks it up. Returns the folder,
# or $null when no package is pinned.
function Copy-Slicer($Manifest) {
  if (-not (Test-SlicerPinned $Manifest)) {
    Write-Note 'No full slicing engine is pinned in build.manifest.json, so this build slices with the small engine.'
    return $null
  }
  $s = $Manifest.slicer
  $from = Join-Path (Resolve-ToolchainRoot $Manifest) "slicer-$($s.version)"
  $rootProp = $s.PSObject.Properties['root']
  if ($rootProp -and $rootProp.Value) { $from = Join-Path $from $rootProp.Value }
  if (-not (Test-Path (Join-Path $from $s.check))) { Stop-Build 'The full slicing engine was not fetched' $from }
  $to = Join-Path $script:RepoRoot $s.stageTo
  if (Test-Path $to) { Remove-Item -Recurse -Force $to }
  New-Item -ItemType Directory -Force -Path $to | Out-Null
  Copy-Item -Recurse -Force (Join-Path $from '*') $to
  $receipt = Join-Path $to '.receipt.json'
  if (Test-Path $receipt) { Remove-Item -Force $receipt }
  Write-Note "Full slicing engine $($s.version) copied to $to"
  return $to
}

# The video helper for X1 and H2 cameras: a pinned, SHA-256 verified ffmpeg build named in
# build.manifest.json under "ffmpeg". Only ffmpeg.exe and its licence go into the app.
function Copy-Ffmpeg($Manifest) {
  $p = $Manifest.PSObject.Properties['ffmpeg']
  if (-not $p -or -not $p.Value) { Write-Note 'No video helper is pinned, so X1 and H2 cameras show their stream address.'; return $null }
  $f = $p.Value
  $from = Join-Path (Resolve-ToolchainRoot $Manifest) "ffmpeg-$($f.version)"
  if ($f.root) { $from = Join-Path $from $f.root }
  $exe = Join-Path $from $f.check
  if (-not (Test-Path $exe)) { Stop-Build 'The video helper was not fetched' $exe }
  $to = Join-Path $script:RepoRoot $f.stageTo
  if (Test-Path $to) { Remove-Item -Recurse -Force $to }
  New-Item -ItemType Directory -Force -Path $to | Out-Null
  Copy-Item -Force $exe $to
  $licence = Join-Path $from 'LICENSE'
  if (Test-Path $licence) { Copy-Item -Force $licence (Join-Path $to 'LICENSE-ffmpeg.txt') }
  Write-Note "Video helper ffmpeg $($f.version) copied to $to"
  return $to
}

function Get-FileSha256([string]$Path) {
  # Nested Windows PowerShell processes can inherit an incompatible module path.
  # Stream the exact file through .NET even when Get-FileHash cannot be imported.
  $sha = [Security.Cryptography.SHA256]::Create()
  $stream = $null
  try {
    $stream = [IO.File]::OpenRead((Get-Item -LiteralPath $Path).FullName)
    return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
  } finally {
    if ($stream) { $stream.Dispose() }
    $sha.Dispose()
  }
}

function Invoke-Checked([string]$What, [string]$File, [string[]]$ArgList, [string]$WorkDir = $script:RepoRoot) {
  Write-Note "> $File $($ArgList -join ' ')"
  Push-Location $WorkDir
  try {
    & $File @ArgList
    $code = $LASTEXITCODE
  } finally { Pop-Location }
  if ($code -ne 0) { Stop-Build $What "`"$File`" exited with code $code" }
}

# Source identity: a git checkout, or a source copy unpacked by the build assistant
# (SOURCE_COMMIT written next to its file manifest).
function Get-SourceState {
  # A linked checkout has a .git file. An unpacked build has neither a
  # directory nor a file and must never inherit a parent checkout's revision.
  if (Test-Path -LiteralPath (Join-Path $script:RepoRoot '.git')) {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
      Stop-Build 'Git is required for this checkout' 'Install Git or choose the built-in source.'
    }
    Push-Location $script:RepoRoot
    try {
      $top = & git rev-parse --show-toplevel
      if ($LASTEXITCODE -ne 0 -or !$top -or [IO.Path]::GetFullPath($top) -ne $script:RepoRoot) {
        Stop-Build 'Cannot verify the checkout' 'Choose the root of the Glass repository.'
      }
      $commit = (& git rev-parse HEAD).Trim()
      $tree = (& git rev-parse 'HEAD^{tree}').Trim()
      $index = (& git write-tree).Trim()
      $dirty = @(& git status --porcelain --untracked-files=all)
    } finally { Pop-Location }
    return [pscustomobject]@{ Kind = 'git'; Commit = $commit; Tree = $tree; Index = $index; Dirty = $dirty }
  }
  $marker = Join-Path $script:RepoRoot 'SOURCE_COMMIT'
  if (Test-Path -LiteralPath $marker -PathType Leaf) {
    $commit = ([string](Get-Content -Raw -LiteralPath $marker)).Trim()
    if ($commit -cnotmatch '^[0-9a-f]{40}$') {
      Stop-Build 'Invalid SOURCE_COMMIT' 'Extract the built-in source again.'
    }
    return [pscustomobject]@{ Kind = 'unpacked'; Commit = $commit; Tree = ''; Index = ''; Dirty = @() }
  }
  Stop-Build 'Cannot tell which source this is' 'Run from a git checkout, or from a source copy that has SOURCE_COMMIT.'
}

function Assert-CleanSource($State, [bool]$AllowDirty) {
  if ($State.Dirty.Count -eq 0) { return }
  Write-Host "   The source has local changes:" -ForegroundColor Yellow
  $State.Dirty | Select-Object -First 20 | ForEach-Object { Write-Host "     $_" -ForegroundColor Yellow }
  if ($AllowDirty) { Write-Note '--allow-dirty was given, so the receipt is marked dirty.'; return }
  Stop-Build 'The source has uncommitted or untracked files' 'Commit or remove them, or pass --allow-dirty for a local test build.'
}

function Find-VsWhere {
  $p = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
  if (Test-Path $p) { return $p }
  return $null
}

function Test-Msvc {
  $vswhere = Find-VsWhere
  if (-not $vswhere) { return $false }
  $found = & $vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
  return [bool]$found
}
