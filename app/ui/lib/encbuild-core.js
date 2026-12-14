// The app's copy of the website's site/src/encbuild-core.js, kept the same apart from this header.
// Rules for building a private project on a public builder: the payload is sealed with AES-256-GCM on
// the owner's side under an opaque id, the public builder holds only generic files and sealed payloads,
// opens a payload with a key kept as a secret, seals what it built the same way and returns it to the
// private repository. A scan checks every public file for names of the private side. If anything is
// missing the run stops with the exact blocker and never builds an unsealed fallback.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const C = (typeof globalThis !== 'undefined' && globalThis.crypto) || null;
  const MAGIC = [66, 83, 71, 69, 49, 0]; // "BSGE1\0"
  const enc = new TextEncoder();
  const BUILDER = 'qelvo-tarn-8x';
  const TAG = 'v0.0.14-sample';
  const PRIVATE_NAMES = ['bambu-studio-glass', 'Bambu Studio Glass', 'Ink Dispenser', TAG, 'slicer-build'];
  const PRIVATE_FACTS = [
    { title: '.github/workflows is absent', cap: 'No workflow file lives in the private source' },
    { title: 'Payload sealed before upload', cap: 'Sealed on the owner side, no names inside' },
    { title: 'Opaque id kept here', cap: 'The id to repository mapping is kept only here' },
    { title: 'Release goes back to this repository', cap: 'The builder never publishes anywhere public' },
  ];

  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => { const t = atob(String(s).trim()); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
  const opaqueId = () => hex(C.getRandomValues(new Uint8Array(3)));

  async function makeKey() {
    return C.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  }
  // The key as the secret value the builder keeps: 32 bytes, base64.
  async function keyText(key) { return b64(new Uint8Array(await C.subtle.exportKey('raw', key))); }
  async function keyFrom(text) {
    let raw;
    try { raw = unb64(text); } catch { throw new Error('That key is not base64.'); }
    if (raw.length !== 32) throw new Error('A payload key is 32 bytes.');
    return C.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }
  async function keyPrint(key) {
    const raw = new Uint8Array(await C.subtle.exportKey('raw', key));
    return hex(await C.subtle.digest('SHA-256', raw)).slice(0, 16);
  }
  // Sealed file: "BSGE1\0", a 12 byte IV, then AES-256-GCM ciphertext with its 16 byte tag. The opaque
  // id is bound in as additional data, so a payload cannot be renamed to another id.
  async function seal(bytes, key, id) {
    const iv = C.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await C.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(id) }, key, bytes));
    const out = new Uint8Array(6 + 12 + ct.length);
    out.set(MAGIC, 0); out.set(iv, 6); out.set(ct, 18);
    return out;
  }
  async function open(blob, key, id) {
    const u = new Uint8Array(blob);
    if (u.length < 34 || MAGIC.some((v, i) => u[i] !== v)) return { ok: false, message: 'Exact blocker: this is not a sealed payload.' };
    try {
      const pt = await C.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(6, 18), additionalData: enc.encode(id) }, key, u.subarray(18));
      return { ok: true, bytes: new Uint8Array(pt), message: `Opened payload ${id}, ${pt.byteLength} bytes.` };
    } catch {
      return { ok: false, message: 'Exact blocker: the payload did not open with this key and id, or it was changed. Nothing was built.' };
    }
  }

  // The script the public builder runs, the same format in Node.
  const SCRIPT = `// Opens or seals a payload for this builder. Usage:
//   node .github/scripts/payload.mjs open <id> <out>   reads payloads/<id>.enc
//   node .github/scripts/payload.mjs seal <id> <in> <out>
// The key comes from PAYLOAD_KEY. Anything missing or wrong stops the run; nothing is built unsealed.
import { readFileSync, writeFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
const MAGIC = Buffer.from('BSGE1\\0', 'latin1');
const stop = (why) => { console.error('Exact blocker: ' + why); process.exit(2); };
const [mode, id, a, b] = process.argv.slice(2);
if (!/^[0-9a-f]{6,32}$/.test(id || '')) stop('the payload id is not an opaque hex id.');
const key = Buffer.from(process.env.PAYLOAD_KEY || '', 'base64');
if (key.length !== 32) stop('no 32 byte payload key in PAYLOAD_KEY.');
if (mode === 'open') {
  let blob;
  try { blob = readFileSync('payloads/' + id + '.enc'); } catch { stop('payloads/' + id + '.enc is missing.'); }
  if (blob.length < 34 || !blob.subarray(0, 6).equals(MAGIC)) stop('this is not a sealed payload.');
  const d = createDecipheriv('aes-256-gcm', key, blob.subarray(6, 18));
  d.setAAD(Buffer.from(id));
  d.setAuthTag(blob.subarray(blob.length - 16));
  let out;
  try { out = Buffer.concat([d.update(blob.subarray(18, blob.length - 16)), d.final()]); } catch { stop('the payload did not open with this key and id, or it was changed.'); }
  writeFileSync(a || 'payload.zip', out);
  console.log('Opened payload ' + id + ', ' + out.length + ' bytes.');
} else if (mode === 'seal') {
  let data;
  try { data = readFileSync(a); } catch { stop('nothing was built to seal.'); }
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(id));
  const body = Buffer.concat([c.update(data), c.final()]);
  writeFileSync(b || 'output.enc', Buffer.concat([MAGIC, iv, body, c.getAuthTag()]));
  console.log('Sealed ' + data.length + ' bytes for ' + id + '.');
} else stop('the mode is open or seal.');
`;

  const WORKFLOW = `name: build
on:
  workflow_dispatch:
    inputs:
      id:
        description: Opaque payload id
        required: true
permissions:
  contents: read
jobs:
  build:
    runs-on: windows-2025
    steps:
      - uses: actions/checkout@v4
      - name: Open the payload
        shell: bash
        env:
          ID: \${{ inputs.id }}
          PAYLOAD_KEY: \${{ secrets.PAYLOAD_KEY }}
        run: |
          node .github/scripts/payload.mjs open "$ID" payload.zip
          mkdir work && cd work && unzip -q ../payload.zip
      - name: Build
        shell: bash
        working-directory: work
        run: ./build.sh
      - name: Seal the output and return it
        shell: bash
        env:
          ID: \${{ inputs.id }}
          PAYLOAD_KEY: \${{ secrets.PAYLOAD_KEY }}
          GH_TOKEN: \${{ secrets.RETURN_TOKEN }}
          RETURN_REPO: \${{ secrets.RETURN_REPO }}
        run: |
          test -n "$GH_TOKEN" && test -n "$RETURN_REPO" || { echo "Exact blocker: no way back to the private repository. Nothing was published."; exit 2; }
          (cd work/out && zip -qr ../../output.zip .)
          node .github/scripts/payload.mjs seal "$ID" output.zip "$ID.out.enc"
          gh release upload "$(gh release list -R "$RETURN_REPO" -L 1 --json tagName -q '.[0].tagName')" "$ID.out.enc" -R "$RETURN_REPO"
`;
  const README = `# ${BUILDER}

A generic build runner for sealed payloads. Each payload in payloads/ is sealed with AES-256-GCM and
named by an opaque id. The build workflow opens one payload with a key kept as a secret, builds it,
seals the output and sends it back. Nothing here names the projects it builds.
`;
  const SECURITY = 'Report a problem with this builder through the repository\'s private security advisory form.\n';
  const LICENSE = 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.\n';
  const LEAKY_README = `${README}\nBuilt for Bambu Studio Glass releases (tag ${TAG}).\n`;

  // The public files of the builder. `payload` is { id, bytes } for the payload made in the tab.
  function publicFiles(payload, leak) {
    const files = [
      { name: 'README.md', note: 'Generic sealed build runner, no project names', kind: 'public', text: leak ? LEAKY_README : README },
      { name: '.github/workflows/build.yml', note: 'workflow_dispatch with one opaque id input', kind: 'public', text: WORKFLOW },
      { name: '.github/scripts/payload.mjs', note: 'Opens and seals payloads, stops on any blocker', kind: 'public', text: SCRIPT },
    ];
    if (payload) files.push({ name: `payloads/${payload.id}.enc`, note: `${size(payload.bytes.length)}, sealed in this tab`, kind: 'sealed', bytes: payload.bytes });
    else files.push({ name: 'payloads/7c1e9a.enc', note: 'Sample place for a sealed payload. Seal one to put it here.', kind: 'sealed', bytes: new Uint8Array(0) });
    files.push({ name: 'payloads/b04d22.enc', note: 'Another project, sample', kind: 'sealed', bytes: new Uint8Array(0) });
    files.push({ name: 'SECURITY.md', note: 'How to report a problem with the builder', kind: 'public', text: SECURITY });
    files.push({ name: 'LICENSE', note: 'MIT', kind: 'public', text: LICENSE });
    return files;
  }
  function size(n) { return n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`; }

  // Looks for each private name in every public file's path and contents, case-insensitively.
  function scan(files, names) {
    const want = names.map((n) => String(n).trim()).filter((n) => n.length >= 3);
    return files.map((f) => {
      let body = f.text;
      if (body === undefined) { body = ''; const u = f.bytes || new Uint8Array(0); for (let i = 0; i < u.length; i++) body += String.fromCharCode(u[i]); }
      const hay = `${f.name}\n${body}`.toLowerCase();
      const found = want.filter((n) => hay.includes(n.toLowerCase()));
      return { name: f.name, found };
    });
  }
  // The three steps of a run, and where it stops when the builder is not there.
  function route(down) {
    return down
      ? [{ text: 'Seal on the owner side', state: 'ok' }, { text: 'Builder unavailable, stopped', state: 'bad' }, { text: 'No release, no fallback', state: 'bad' }]
      : [{ text: 'Seal on the owner side', state: 'ok' }, { text: 'Dispatch the opaque id', state: 'ok' }, { text: 'Release to the private repository', state: 'ok' }];
  }
  const SAMPLE_FILES = [
    { name: 'build.sh', data: '#!/bin/sh\nset -e\nmkdir -p out\necho "sample build" > out/README.txt\n' },
    { name: 'src/main.txt', data: 'Sample source for the sealed build example.\n' },
  ];

  const api = { BUILDER, TAG, PRIVATE_NAMES, PRIVATE_FACTS, SCRIPT, WORKFLOW, README, SAMPLE_FILES, opaqueId, makeKey, keyText, keyFrom, keyPrint, seal, open, publicFiles, scan, route, size, b64, unb64 };
  if (typeof module === 'object' && module.exports) module.exports = api; else window.BSG_ENCB = Object.freeze(api);
})();
