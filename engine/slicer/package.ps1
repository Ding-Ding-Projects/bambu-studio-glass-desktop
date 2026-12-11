# Gathers bsg-slicer.exe, every library it loads and the fork's profiles into
# one folder that runs on a clean Windows PC.
# SPDX-License-Identifier: AGPL-3.0-only
param(
  [Parameter(Mandatory)] [string] $BuildDir,
  [Parameter(Mandatory)] [string] $DepsDir,
  [Parameter(Mandatory)] [string] $ForkDir,
  [Parameter(Mandatory)] [string] $OutDir
)
$ErrorActionPreference = 'Stop'

$exe = Join-Path $BuildDir 'bsg-slicer\bsg-slicer.exe'
if (-not (Test-Path $exe)) { throw "bsg-slicer.exe was not built at $exe" }
New-Item -ItemType Directory -Force $OutDir | Out-Null
Copy-Item $exe $OutDir -Force

# Folders that may hold a library the program loads: the fork's build output
# (the fork copies its runtime libraries there while configuring), the
# dependency build, and the compiler's own redistributable runtime.
$search = @(
  (Join-Path $BuildDir 'src'),
  (Join-Path $DepsDir 'usr\local\bin'),
  (Join-Path $DepsDir 'usr\local\bin\occt'),
  (Join-Path $DepsDir 'usr\local\lib')
)
if ($env:VCToolsRedistDir) {
  $search += Get-ChildItem -Path (Join-Path $env:VCToolsRedistDir 'x64') -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^Microsoft\.VC\d+\.(CRT|OpenMP)$' } | ForEach-Object { $_.FullName }
}
$search = $search | Where-Object { Test-Path $_ }

function Get-Imports([string] $file) {
  $lines = & dumpbin /nologo /dependents $file
  foreach ($line in $lines) {
    if ($line -match '^\s+(\S+\.dll)\s*$') { $Matches[1] }
  }
}

$queue = [System.Collections.Generic.Queue[string]]::new()
$queue.Enqueue((Join-Path $OutDir 'bsg-slicer.exe'))
$seen = @{}
while ($queue.Count -gt 0) {
  foreach ($name in Get-Imports $queue.Dequeue()) {
    $key = $name.ToLowerInvariant()
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true
    foreach ($dir in $search) {
      $candidate = Join-Path $dir $name
      if (Test-Path $candidate) {
        Copy-Item $candidate $OutDir -Force
        $queue.Enqueue((Join-Path $OutDir $name))
        break
      }
    }
  }
}

# The profiles the driver loads, and the small data folders the slicing library
# reads beside them.
$resources = Join-Path $OutDir 'resources'
New-Item -ItemType Directory -Force $resources | Out-Null
foreach ($folder in @('profiles', 'info', 'flush', 'filament_mixing')) {
  $from = Join-Path $ForkDir "resources\$folder"
  if (Test-Path $from) { Copy-Item $from $resources -Recurse -Force }
}
Copy-Item (Join-Path $ForkDir 'LICENSE') (Join-Path $OutDir 'LICENSE-source-fork.txt') -Force -ErrorAction SilentlyContinue

$files = Get-ChildItem $OutDir -File
"Packaged $($files.Count) files beside bsg-slicer.exe:"
$files | Sort-Object Name | ForEach-Object { "  {0,-28} {1,10:N0} bytes" -f $_.Name, $_.Length }
