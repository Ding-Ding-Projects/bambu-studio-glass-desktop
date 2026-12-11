# One-click build: fetch tools, build the C++ engine, package the app, verify, optionally run.
# Usage: build.bat [/s] [/run] [--allow-dirty]
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$ArgList = @())
. (Join-Path $PSScriptRoot 'common.ps1')

$opts = Get-BuildOptions $ArgList
$m = Get-Manifest
Write-Host "Bambu Studio Glass build ($($m.product)), manifest sha256 $($m.ManifestSha256)"

Write-Phase 'Checking rights'
if (Test-IsAdmin) { Write-Note 'Running as administrator.' }
elseif (Test-Msvc) { Write-Note 'Not administrator, and none is needed: every tool goes into your user folder.' }
elseif ($opts.Silent) { Write-Note 'Silent mode and not administrator: no prompt. Installing the C++ compiler may fail and will say so.' }
else { Invoke-ElevatedRelaunch 'build.bat' $ArgList }

Write-Phase 'Checking the source'
$src = Get-SourceState
Write-Note "Source: $($src.Kind) at $($src.Commit)"
Assert-CleanSource $src $opts.AllowDirty

Write-Phase 'Fetching dependencies'
$fetchArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'download-dependencies.ps1'))
if ($opts.Silent) { $fetchArgs += '/s' }
& powershell.exe @fetchArgs
if ($LASTEXITCODE -ne 0) { Stop-Build 'Fetching dependencies failed' "download-dependencies exited with code $LASTEXITCODE" }
Update-ProcessPath $m

Write-Phase 'Building the C++ engine'
Invoke-Checked 'CMake configure failed' 'cmake' @($m.engine.configure)
Invoke-Checked 'Engine build failed' 'cmake' @($m.engine.build)
$stage = Join-Path $script:RepoRoot $m.engine.stageTo
New-Item -ItemType Directory -Force -Path $stage | Out-Null
foreach ($o in $m.engine.outputs) {
  $p = Join-Path $script:RepoRoot $o
  if (-not (Test-Path $p)) { Stop-Build 'Engine output is missing' $p }
  Copy-Item -Force $p $stage
}
Write-Note "Engine copied to $stage"

Write-Phase 'Installing app dependencies'
$appDir = Join-Path $script:RepoRoot $m.app.dir
Invoke-Checked 'npm ci failed' 'npm.cmd' @($m.app.install) $appDir
Invoke-Checked 'The app packages are not fully installed' 'node.exe' @((Join-Path $PSScriptRoot 'ensure-deps.cjs'), $appDir, '--check')

Write-Phase 'Packaging the app'
$dist = Join-Path $appDir 'dist'
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
Invoke-Checked 'Packaging failed' 'npm.cmd' @('run', $m.app.packageScript) $appDir

Write-Phase 'Verifying the build'
$exe = Join-Path $script:RepoRoot $m.app.runnable
$asar = Join-Path $script:RepoRoot $m.app.asar
foreach ($f in @($exe, $asar)) {
  if (-not (Test-Path $f) -or (Get-Item $f).Length -eq 0) { Stop-Build 'Packaged file is missing or empty' $f }
}
$engineInApp = Join-Path (Split-Path $asar) 'engine\bsg-engine.exe'
if (-not (Test-Path $engineInApp)) { Stop-Build 'The engine is missing from the packaged app' $engineInApp }
& $engineInApp version | Out-Host
if ($LASTEXITCODE -ne 0) { Stop-Build 'The packaged engine does not start' "$engineInApp exited with $LASTEXITCODE" }
$after = Get-SourceState
if ($after.Commit -ne $src.Commit -or ($after.Dirty.Count -ne $src.Dirty.Count)) { Stop-Build 'The source changed during the build' 'Run build.bat again.' }
$receipt = [ordered]@{
  commit = $src.Commit; tree = $src.Tree; index = $src.Index; dirty = ($src.Dirty.Count -gt 0)
  manifestSha256 = $m.ManifestSha256; manifestSchema = $m.schema
  packageCommand = "npm run $($m.app.packageScript)"
  exe = $exe; exeSha256 = (Get-FileSha256 $exe); asarSha256 = (Get-FileSha256 $asar)
  builtAt = (Get-Date).ToString('o')
}
$receiptPath = Join-Path $dist 'build-receipt.json'
$receipt | ConvertTo-Json | Set-Content -Encoding UTF8 $receiptPath
Write-Note "Built: $exe"
Write-Note "SHA-256: $($receipt.exeSha256)"
Write-Note "Receipt: $receiptPath"
Write-Note 'This build is not code-signed, so Windows may show an unknown publisher warning.'

Write-Phase 'Done'
$launch = $opts.Run
if (-not $launch -and -not $opts.Silent) {
  $answer = Read-Host 'Start Bambu Studio Glass now? [y/N]'
  $launch = $answer -match '^(y|yes)$'
}
if ($launch) {
  $check = Get-Content -Raw $receiptPath | ConvertFrom-Json
  if ((Get-FileSha256 $exe) -ne $check.exeSha256) { Stop-Build 'The built app changed after it was verified' $exe }
  Write-Note "Starting $exe"
  Start-Process -FilePath $exe
}
exit 0
