# Builds the Squirrel.Windows installer and publishes it as a normal GitHub release.
# Usage: build-installer.bat [/s] [--no-publish]
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$ArgList = @())
. (Join-Path $PSScriptRoot 'common.ps1')

$opts = Get-BuildOptions $ArgList
$m = Get-Manifest
$publish = -not $opts.NoPublish

Write-Phase 'Checking rights'
if (Test-IsAdmin) { Write-Note 'Running as administrator.' }
elseif (Test-Msvc) { Write-Note 'Not administrator, and none is needed.' }
elseif ($opts.Silent) { Write-Note 'Silent mode and not administrator: no prompt.' }
else { Invoke-ElevatedRelaunch 'build-installer.bat' $ArgList }

Write-Phase 'Fetching dependencies'
$fetchArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'download-dependencies.ps1'), '--installer')
if ($opts.Silent) { $fetchArgs += '/s' }
& powershell.exe @fetchArgs
if ($LASTEXITCODE -ne 0) { Stop-Build 'Fetching dependencies failed' "download-dependencies exited with code $LASTEXITCODE" }
Update-ProcessPath $m

Write-Phase 'Checking the source and the release'
$src = Get-SourceState
Assert-CleanSource $src $false
$appDir = Join-Path $script:RepoRoot $m.app.dir
$version = (Get-Content -Raw (Join-Path $appDir 'package.json') | ConvertFrom-Json).version
if ($env:BSG_BUILD_RUN) {
  if ($env:BSG_BUILD_RUN -notmatch '^\d{1,9}$' -or $env:BSG_BUILD_COMMIT -ne $src.Commit) {
    Stop-Build 'Unexpected release number or revision' 'Build the assistant and the installer from the same source.'
  }
  $parts = $version.Split('.')
  $version = "$($parts[0]).$($parts[1]).$env:BSG_BUILD_RUN"
}
$short = $src.Commit.Substring(0, 7)
$tag = "v$version-$($m.release.localTagPrefix).$short"
if ($publish) {
  if ($src.Kind -ne 'git') { Stop-Build 'Publishing needs a git checkout' 'Use --no-publish to only build the installer.' }
  & gh auth status 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { Stop-Build 'GitHub CLI is not signed in' 'Run: gh auth login   then run build-installer.bat again. Nothing was built or published.' }
  Push-Location $script:RepoRoot
  try {
    & git fetch --quiet origin
    $default = ((& git symbolic-ref refs/remotes/origin/HEAD 2>$null) -replace '^refs/remotes/origin/', '').Trim()
    if (-not $default) { $default = 'main' }
    $remoteHead = (& git rev-parse "origin/$default").Trim()
  } finally { Pop-Location }
  if ($remoteHead -ne $src.Commit) { Stop-Build "HEAD is not the pushed $default" "HEAD $($src.Commit), origin/$default $remoteHead. Push first, then run again." }
  # "release not found" is the answer we want. Windows PowerShell 5.1 turns a native command's
  # error output into a stopping error, so read only the exit code here.
  $prevPref = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & gh release view $tag *> $null; $tagExists = $LASTEXITCODE -eq 0 } finally { $ErrorActionPreference = $prevPref }
  if ($tagExists) { Stop-Build "Release $tag already exists" 'Make a new commit, or use --no-publish.' }
  Write-Note "Will publish $tag from $($src.Commit)"
} else { Write-Note '--no-publish: the installer is built but not published.' }

Write-Phase 'Building the C++ engine'
Invoke-Checked 'CMake configure failed' 'cmake' @($m.engine.configure)
Invoke-Checked 'Engine build failed' 'cmake' @($m.engine.build)
$stage = Join-Path $script:RepoRoot $m.engine.stageTo
New-Item -ItemType Directory -Force -Path $stage | Out-Null
foreach ($o in $m.engine.outputs) { Copy-Item -Force (Join-Path $script:RepoRoot $o) $stage }
Copy-Slicer $m | Out-Null
Copy-Ffmpeg $m | Out-Null

Write-Phase 'Building the installer'
Invoke-Checked 'npm ci failed' 'npm.cmd' @($m.app.install) $appDir
Invoke-Checked 'The app packages are not fully installed' 'node.exe' @((Join-Path $PSScriptRoot 'ensure-deps.cjs'), $appDir, '--check')
$dist = Join-Path $appDir 'dist'
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
Invoke-Checked 'Installer packaging failed' 'npm.cmd' @('run', $m.app.installerScript) $appDir

Write-Phase 'Verifying the installer'
$outDir = Join-Path $script:RepoRoot $m.app.installerDir
$assets = @()
foreach ($pattern in $m.app.installerAssets) {
  $hit = @(Get-ChildItem -Path $outDir -Filter $pattern -File -ErrorAction SilentlyContinue)
  if ($hit.Count -eq 0) { Stop-Build "Expected installer file is missing: $pattern" $outDir }
  $assets += $hit
}

# Only a verified Git checkout has the complete publication inputs. An unpacked
# build-assistant project can build a local installer with --no-publish.
if ($src.Kind -eq 'git') {
  Write-Phase 'Packaging the deployment assistant'
  $deployDir = Join-Path $script:RepoRoot 'tools\deploy'
  Invoke-Checked 'Deployment packages could not be installed' 'npm.cmd' @('ci', '--no-audit', '--no-fund') $deployDir
  Invoke-Checked 'Deployment packaging failed' 'powershell.exe' @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $deployDir 'package.ps1'), '-Version', $version)
  $assets += Get-Item -LiteralPath (Join-Path $deployDir "dist\BambuStudio-Glass-Deploy-$version.exe")
  Write-Phase 'Making the phone documentation'
  Invoke-Checked 'Documentation build failed' 'node.exe' @('site/build.mjs')
  $assets += Get-Item -LiteralPath (Join-Path $script:RepoRoot 'site\dist\bambu-studio-glass-docs-mobile.pdf')
}
$lines = @()
foreach ($a in $assets) {
  if ($a.Length -eq 0) { Stop-Build 'An installer file is empty' $a.FullName }
  $h = Get-FileSha256 $a.FullName
  $lines += "$h  $($a.Name)"
  Write-Note "$($a.Name)  $($a.Length) bytes  sha256 $h"
}
$after = Get-SourceState
if ($after.Commit -ne $src.Commit -or $after.Dirty.Count -ne 0) { Stop-Build 'The source changed during the build' 'Nothing was published.' }
$sums = Join-Path $outDir 'SHA256SUMS.txt'
$lines | Set-Content -Encoding ASCII $sums
Write-Note 'Signing: unsigned. Windows SmartScreen will show an unknown publisher warning.'

if (-not $publish) { Write-Phase 'Done'; Write-Note "Installer folder: $outDir"; exit 0 }

Write-Phase 'Publishing the GitHub release'
$notes = Join-Path $outDir 'release-notes.md'
@(
  "Bambu Studio Glass $version, built locally by build-installer.bat from $($src.Commit).",
  '',
  'Signing: unsigned.',
  '',
  'SHA-256:',
  '```'
) + $lines + @('```') | Set-Content -Encoding UTF8 $notes
$files = @($assets | ForEach-Object { $_.FullName }) + @($sums)
Push-Location $script:RepoRoot
try {
  # Only a numbered build from the Release workflow becomes "latest": older installed apps ask
  # GitHub for the latest release, and a local 0.1.0 build there would hide every real update.
  $latest = if ($env:BSG_BUILD_RUN) { '--latest' } else { '--latest=false' }
  & gh release create $tag @files --target $src.Commit --title "Bambu Studio Glass $version ($short)" --notes-file $notes $latest
  if ($LASTEXITCODE -ne 0) { Stop-Build 'gh release create failed' "exit code $LASTEXITCODE" }
  # The REST answer carries each file's digest; older gh versions leave it out of release view.
  $view = & gh api "repos/{owner}/{repo}/releases/tags/$tag" | ConvertFrom-Json
} finally { Pop-Location }
if ($LASTEXITCODE -or $view.draft -or $view.prerelease -or $view.tag_name -ne $tag -or $view.target_commitish -ne $src.Commit) { Stop-Build 'The release does not match the source' $tag }
foreach ($f in $files) {
  $n = Split-Path -Leaf $f
  $asset = @($view.assets | Where-Object { $_.name -eq $n -or $_.name -eq ($n -replace ' ', '.') })
  if ($asset.Count -ne 1 -or $asset[0].size -ne (Get-Item $f).Length -or
      ($asset[0].PSObject.Properties['digest'] -and $asset[0].digest -and $asset[0].digest -ne "sha256:$(Get-FileSha256 $f)")) {
    Stop-Build "Release could not verify $n" $view.html_url
  }
}
Write-Note "Published: $($view.html_url)"
Write-Phase 'Done'
exit 0
