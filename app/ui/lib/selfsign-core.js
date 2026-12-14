// The app's copy of the website's site/src/selfsign-core.js, kept the same apart from this header.
// Rules for the page "Signing only where it is required". A release output is signed only when its
// format or runtime refuses it unsigned, and then with a key the project made itself, never a paid
// certificate, a signing service or a timestamp service. The page makes such a key with the browser's
// crypto, signs a real CRX3 package with it (the format browsers use for extensions, which must carry
// a signature) and checks it the way a browser does. It also scans files for private key material.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const C = () => globalThis.crypto.subtle;

  // Every kind of output, and whether its format or runtime demands a signature
  const OUTPUTS = [
    { id: 'setup', name: 'BambuStudio-Glass-Setup.exe', kind: 'Windows setup program', need: false, here: true, why: 'Windows runs an unsigned setup program. It may warn first, and the release notes say so.' },
    { id: 'portable', name: 'BambuStudio-Glass-x64.exe', kind: 'Portable app', need: false, here: true, why: 'Windows runs an unsigned program. It may warn first.' },
    { id: 'nupkg', name: 'BambuStudioGlass-full.nupkg', kind: 'Squirrel package', need: false, here: true, why: 'Squirrel checks each package against the SHA-1 in RELEASES instead.' },
    { id: 'sums', name: 'SHA256SUMS.txt', kind: 'Hash list', need: false, here: true, why: 'A list of hashes, read by the updater. It carries no signature.' },
    { id: 'pdf', name: 'bambu-studio-glass-docs-mobile.pdf', kind: 'Document', need: false, here: true, why: 'A PDF opens without a signature.' },
    { id: 'crx', name: 'bambu-studio-glass-helper.crx', kind: 'Browser extension package', need: true, here: false, why: 'A CRX3 package must carry a signature; browsers refuse one without it. Example only: applies if an extension package is added.' },
    { id: 'msix', name: 'BambuStudioGlass.msix', kind: 'MSIX package', need: true, here: false, why: 'Windows refuses to install an unsigned MSIX. Example only: applies if an MSIX package is added.' },
    { id: 'apk', name: 'bambu-studio-glass.apk', kind: 'Android package', need: true, here: false, why: 'Android refuses to install an unsigned APK. Example only: applies if an Android app is added.' },
  ];
  const NEVER = ['Public certificate authority', 'Paid certificate', 'Signing service', 'Timestamp service'];
  const STORES = [
    { value: 'tab', label: 'This tab only', note: 'The private key cannot be read out of this tab and is gone when it closes. This is where the website keeps it.' },
    { value: 'secret', label: 'Release build secret', note: 'For a real release the private key would live only in an encrypted secret of the release build. The website cannot write one.' },
    { value: 'cred', label: 'Windows Credential Manager', note: 'For a build on your own PC the private key would live only in Windows Credential Manager. The website cannot reach it.' },
  ];
  const STATEMENT = 'Self-signing proves only that the maker holds this project\'s key, not their identity to Windows or a browser.';

  const enc = new TextEncoder();
  const concat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0); const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
  const u32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

  // Protocol buffers, the little the CRX3 header needs
  const varint = (n) => { const out = []; while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); return Uint8Array.from(out); };
  const field = (num, bytes) => concat(varint(num * 8 + 2), varint(bytes.length), bytes);
  const readFields = (b) => {
    const out = [];
    let i = 0;
    const rv = () => { let n = 0; let m = 1; for (;;) { if (i >= b.length) throw new Error('The header ends early.'); const x = b[i++]; n += (x & 127) * m; if (x < 128) return n; m *= 128; } };
    while (i < b.length) {
      const key = rv();
      const wire = key & 7;
      const num = Math.floor(key / 8);
      if (wire === 2) { const len = rv(); if (i + len > b.length) throw new Error('A field runs past the header.'); out.push({ num, bytes: b.subarray(i, i + len) }); i += len; }
      else if (wire === 0) rv();
      else throw new Error('The header has a field this check does not read.');
    }
    return out;
  };

  const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const makeKey = (bits = 4096) => C().generateKey({ ...ALG, modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]) }, false, ['sign', 'verify']);
  const spkiOf = async (pub) => new Uint8Array(await C().exportKey('spki', pub));
  const fingerprint = async (spki) => hex(await C().digest('SHA-256', spki)).toUpperCase().match(/.{4}/g).join(' ');
  const pem = (spki) => `-----BEGIN PUBLIC KEY-----\n${btoa(String.fromCharCode(...spki)).match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----\n`;
  // A browser's id for an extension: the first 16 bytes of the key's SHA-256, each half-byte a letter a to p
  const extensionId = (crxId) => [...crxId].map((b) => String.fromCharCode(97 + (b >> 4)) + String.fromCharCode(97 + (b & 15))).join('');
  const MAGIC = enc.encode('Cr24');
  const SIGN_PREFIX = enc.encode('CRX3 SignedData\x00');

  // A real CRX3 file: "Cr24", version 3, header length, the header, then the ZIP
  const makeCrx = async (zip, keys) => {
    const spki = await spkiOf(keys.publicKey);
    const crxId = new Uint8Array(await C().digest('SHA-256', spki)).slice(0, 16);
    const signed = field(1, crxId);
    const sig = new Uint8Array(await C().sign(ALG, keys.privateKey, concat(SIGN_PREFIX, u32(signed.length), signed, zip)));
    const header = concat(field(2, concat(field(1, spki), field(2, sig))), field(10000, signed));
    return { bytes: concat(MAGIC, u32(3), u32(header.length), header, zip), id: extensionId(crxId), spki };
  };

  // The browser's check: magic, version, a key whose SHA-256 gives the id, and a signature by it
  const verifyCrx = async (bytes) => {
    const fail = (message) => ({ ok: false, message });
    if (bytes.length < 12 || bytes[0] !== 0x43 || bytes[1] !== 0x72 || bytes[2] !== 0x32 || bytes[3] !== 0x34) return fail('This is not a CRX file: it does not start with Cr24.');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(4, true) !== 3) return fail(`This is CRX version ${dv.getUint32(4, true)}. Only version 3 is accepted.`);
    const hlen = dv.getUint32(8, true);
    if (12 + hlen > bytes.length) return fail('The header is longer than the file.');
    let parts;
    try { parts = readFields(bytes.subarray(12, 12 + hlen)); } catch (e) { return fail(e.message); }
    const zip = bytes.subarray(12 + hlen);
    const signedField = parts.find((p) => p.num === 10000);
    if (!signedField) return fail('The header has no signed data.');
    const crxId = (readFields(signedField.bytes).find((p) => p.num === 1) || {}).bytes;
    if (!crxId || crxId.length !== 16) return fail('The signed data has no extension id.');
    const proofs = parts.filter((p) => p.num === 2).map((p) => { const f = readFields(p.bytes); return { spki: (f.find((x) => x.num === 1) || {}).bytes, sig: (f.find((x) => x.num === 2) || {}).bytes }; });
    if (!proofs.length) return fail('The package carries no signature. Browsers refuse it.');
    const data = concat(SIGN_PREFIX, u32(signedField.bytes.length), signedField.bytes, zip);
    let idKey = false;
    for (const p of proofs) {
      if (!p.spki || !p.sig) return fail('A signature in the header is incomplete.');
      let key;
      try { key = await C().importKey('spki', p.spki, ALG, false, ['verify']); } catch { return fail('A public key in the header cannot be read.'); }
      if (!(await C().verify(ALG, key, p.sig, data))) return fail('The signature does not match the contents. The package was changed after it was signed.');
      const d = new Uint8Array(await C().digest('SHA-256', p.spki)).slice(0, 16);
      if (d.every((b, i) => b === crxId[i])) idKey = true;
    }
    if (!idKey) return fail('No key in the header gives the extension id it claims.');
    return { ok: true, message: 'The signature matches and the key gives the extension id. A browser accepts this package.', id: extensionId(crxId), zipBytes: zip.length, proofs: proofs.length };
  };

  // Private key material that must never be in a file of the project
  const PATTERNS = [
    { re: /-----BEGIN (?:RSA |EC |DSA |ENCRYPTED |OPENSSH )?PRIVATE KEY-----/, what: 'A private key in PEM form' },
    { re: /PuTTY-User-Key-File-\d/, what: 'A PuTTY private key' },
    { re: /"kty"\s*:\s*"(?:RSA|EC|OKP)"[\s\S]{0,400}"d"\s*:\s*"/, what: 'A private key in JSON Web Key form' },
    { re: /-----BEGIN PGP PRIVATE KEY BLOCK-----/, what: 'A PGP private key' },
  ];
  const KEY_FILES = /\.(pfx|p12|pvk|snk|jks|keystore|pem\.key|key)$/i;
  const scanText = (name, text) => {
    const found = [];
    if (KEY_FILES.test(name)) found.push({ line: 0, what: 'A file name used for private keys' });
    const lines = String(text).split(/\r?\n/);
    for (const p of PATTERNS) {
      const m = p.re.exec(text);
      if (m) found.push({ line: String(text).slice(0, m.index).split(/\r?\n/).length, what: p.what });
    }
    return { name, found, lines: lines.length };
  };
  // A sample tree of project files, so the scan has something real to read
  const SAMPLE_FILES = [
    { name: 'app/package.json', text: '{\n  "name": "bambu-studio-glass",\n  "version": "0.1.0"\n}\n' },
    { name: '.github/workflows/release.yml', text: 'name: Release\non: push\njobs:\n  build:\n    runs-on: windows-latest\n' },
    { name: 'README.md', text: '# Bambu Studio Glass\nA glass look for the slicer.\n' },
    { name: 'keys/project-public.pem', text: '-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA\n-----END PUBLIC KEY-----\n' },
  ];
  const LEAK_SAMPLE = { name: 'scripts/old-sign.txt', text: ['notes', `-----BEGIN ${'PRIVATE'} KEY-----`, '(sample, not a real key)', `-----END ${'PRIVATE'} KEY-----`, ''].join('\n') };

  const api = { OUTPUTS, NEVER, STORES, STATEMENT, makeKey, spkiOf, fingerprint, pem, extensionId, makeCrx, verifyCrx, scanText, SAMPLE_FILES, LEAK_SAMPLE, readFields, field };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.BSG_SIGN = Object.freeze(api);
})();
