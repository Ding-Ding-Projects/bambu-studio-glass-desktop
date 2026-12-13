# SPDX-License-Identifier: AGPL-3.0-only
# Called by the root build scripts. Does not publish or start the application.
[CmdletBinding()]
param(
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [switch]$PreflightOnly
)
. (Join-Path $PSScriptRoot '..\..\scripts\common.ps1')
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    if (!$Version) { $Version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version }
    if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a numeric three-part version.' }
    node scripts/bundle.cjs
    if ($LASTEXITCODE -ne 0) { throw 'Deployment source bundling failed.' }
    node scripts/preflight.cjs
    if ($LASTEXITCODE -ne 0) { throw 'Deployment source verification failed.' }
    if ($PreflightOnly) { return }
    node ../../scripts/ensure-deps.cjs .
    if ($LASTEXITCODE -ne 0) { throw 'Deployment tools are unavailable.' }
    node node_modules/electron-builder/cli.js --win portable --x64 --publish never "--config.extraMetadata.version=$Version"
    if ($LASTEXITCODE -ne 0) { throw 'Portable deployment packaging failed.' }
    node scripts/preflight.cjs --packaged $Version
    if ($LASTEXITCODE -ne 0) { throw 'Packaged deployment resources did not verify.' }
    $name = "BambuStudio-Glass-Deploy-$Version.exe"
    $file = Get-Item -LiteralPath (Join-Path 'dist' $name)
    if ($file.Length -le 0) { throw 'Empty deployment executable.' }
    $sha = Get-FileSha256 $file.FullName
    [IO.File]::WriteAllText((Join-Path $file.DirectoryName 'SHA256SUMS.txt'), "$sha  $name" + [Environment]::NewLine, [Text.Encoding]::ASCII)
    Write-Output $file.FullName
} finally { Pop-Location }
