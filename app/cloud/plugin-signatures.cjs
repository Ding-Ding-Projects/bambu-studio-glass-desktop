'use strict';
// Windows Authenticode policy for the Bambu network plugin.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// SHA-256 of the leaf signing certificates and exact DLLs in Bambu's official
// 02.09.02.50 package. New binaries or certificates need a reviewed pin update.
// Authenticode must also trust every embedded signature.
const BAMBU_CERT = '9FDA59514EB0789C9A41AA91C537510C106C9411D0862C907BE9CA8FA26431D0';
const AGORA_CERT = '929F26DC24FADA492688198E31CCA700E6CF6D0FBB6088ECB386EF61761A2463';
const FILE_PINS = new Map([
  ['bambu_networking.dll', [BAMBU_CERT, '50A8F989084EFB7EFC01B9E36FEF3AA5C406A0DAC1E3F05FA0EB2B290837418A']],
  ['bambusource.dll', [BAMBU_CERT, '9A99FAE64BF0FD0B707D8A98FC2910E78A314C3A8EA085B10AE14F741BB5F7F8']],
  ['live555.dll', [BAMBU_CERT, '44AF9C44FE21AF7CFF0E72A1368533759EA8F33964F655BC54B3FECC22F64F33']],
  ['agora_rtc_sdk.dll', [AGORA_CERT, '8C787C971B19BA66C840C9ABF88AD2A6A4C50D171152D035F8BEA0BAB77A8C16']],
  ['libagora-ffmpeg.dll', [AGORA_CERT, '992087AB4B5156363FEB10A15F7E1B3BEC76742888CA088AFBB9D498AED58AEE']],
  ['libagora-soundtouch.dll', [AGORA_CERT, '424307BE3AC37E42DAC6731914B110CB4FF1E5219EC72F18D9D708AFEF52D38C']],
  ['libaosl.dll', [AGORA_CERT, 'B75E70F4829A4FC0EE7A5DD73934B135F76E0CE2F0142F505DB51562EB9E4ABE']],
]);

const POWERSHELL = String.raw`
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1')
$sha256 = [Security.Cryptography.SHA256]::Create()
$results = @((ConvertFrom-Json $env:BSG_PLUGIN_FILES) | ForEach-Object {
  $file = Get-Item -LiteralPath $_ -Force
  if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Plugin file is a reparse point' }
  $signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
  $fingerprint = if ($signature.SignerCertificate) { [BitConverter]::ToString($sha256.ComputeHash($signature.SignerCertificate.RawData)).Replace('-', '') }
  $stream = [IO.File]::OpenRead($file.FullName)
  try { $digest = [BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-', '') } finally { $stream.Dispose() }
  [pscustomobject]@{
    name = $file.Name
    status = [string]$signature.Status
    type = [string]$signature.SignatureType
    fingerprint = $fingerprint
    digest = $digest
  }
})
ConvertTo-Json -InputObject $results -Compress
`;

function readWindowsSignatures(files) {
  if (process.platform !== 'win32') throw new Error('Network plugin verification requires Windows Authenticode');
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', POWERSHELL], {
    env: { ...process.env, BSG_PLUGIN_FILES: JSON.stringify(files) },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  if (result.status !== 0) throw new Error('Windows could not verify the network plugin signatures. Try the download again.');
  try { return JSON.parse(result.stdout); } catch {
    throw new Error('Windows returned unreadable network plugin signature results. Try the download again.');
  }
}

function verifySignatures(dir, { readSignatures = readWindowsSignatures, installed = false } = {}) {
  if (!fs.lstatSync(dir).isDirectory()) throw new Error('The network plugin folder is not a regular directory');
  const files = new Map();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name.toLowerCase();
    if (installed && name === 'plugin.json' && entry.isFile()) continue;
    if (!entry.isFile() || !FILE_PINS.has(name) || files.has(name)) {
      throw new Error(`Unexpected network plugin entry: ${entry.name}. Download the plugin again.`);
    }
    files.set(name, path.resolve(dir, entry.name));
  }
  for (const name of FILE_PINS.keys()) {
    if (!files.has(name)) throw new Error(`The network plugin has no ${name}. Download the plugin again.`);
  }

  const results = readSignatures([...files.values()]);
  if (!Array.isArray(results) || results.length !== files.size) {
    throw new Error('Windows did not return a signature result for every network plugin file. Try the download again.');
  }
  for (const result of results) {
    const name = typeof result?.name === 'string' ? result.name.toLowerCase() : '';
    if (!files.delete(name)) throw new Error('Windows returned an unexpected network plugin signature result. Try the download again.');
    if (result.status !== 'Valid') {
      throw new Error(`Windows rejected the Authenticode signature for ${name} (${result.status || 'unknown status'}). Download the plugin again.`);
    }
    const [fingerprint, digest] = FILE_PINS.get(name);
    if (result.type !== 'Authenticode' || result.fingerprint !== fingerprint) {
      throw new Error(`The signing certificate for ${name} is unrecognized. Try again after updating Bambu Studio Glass.`);
    }
    if (result.digest !== digest) {
      throw new Error(`The contents of ${name} do not match the reviewed network plugin. Try again after updating Bambu Studio Glass.`);
    }
  }
  return { checked: true, files: results.length };
}

module.exports = { verifySignatures };
