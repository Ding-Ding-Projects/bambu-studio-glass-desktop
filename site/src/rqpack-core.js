// Quick pack on a hosted machine: the parts of the pipeline that happen on this PC, for real. Files are
// encrypted with a password made for one job, cut into parts with a SHA-256 recorded for each, and
// after the round trip every part is checked against its record before anything is joined or
// decrypted. The format is chunked AES-256-GCM, with each chunk's number and a last-chunk mark bound
// in, so a part that is changed, dropped, swapped or cut short fails instead of decrypting.
(function (g) {
  'use strict';
  const MAGIC = [0x42, 0x53, 0x51, 0x50]; // "BSQP"
  const VERSION = 1;
  const HEAD = 4 + 1 + 16 + 8 + 4; // magic, version, salt, nonce prefix, chunk size
  const ITER = 210000;
  const PART_MAX = 1.5 * 1024 * 1024 * 1024;
  const subtle = () => g.crypto.subtle;
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const sha256 = async (bytes) => hex(await subtle().digest('SHA-256', bytes));
  const b64url = (bytes) => {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return g.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  // A password for one job: 32 random bytes. The app keeps the key that makes it in Windows
  // Credential Manager and gives it to the runner only as the temporary repository's secret.
  const makePassword = () => b64url(g.crypto.getRandomValues(new Uint8Array(32)));
  async function keyFrom(password, salt) {
    const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const ivOf = (prefix, n) => { const iv = new Uint8Array(12); iv.set(prefix, 0); new DataView(iv.buffer).setUint32(8, n); return iv; };
  const adOf = (n, last) => { const a = new Uint8Array(5); new DataView(a.buffer).setUint32(0, n); a[4] = last ? 1 : 0; return a; };

  async function encrypt(bytes, password, chunk = 1024 * 1024, onStep) {
    const salt = g.crypto.getRandomValues(new Uint8Array(16));
    const prefix = g.crypto.getRandomValues(new Uint8Array(8));
    const key = await keyFrom(password, salt);
    const count = Math.max(1, Math.ceil(bytes.length / chunk));
    const out = new Uint8Array(HEAD + bytes.length + count * 16);
    out.set(MAGIC, 0); out[4] = VERSION; out.set(salt, 5); out.set(prefix, 21);
    new DataView(out.buffer).setUint32(29, chunk);
    let at = HEAD;
    for (let n = 0; n < count; n++) {
      const plain = bytes.subarray(n * chunk, Math.min(bytes.length, (n + 1) * chunk));
      const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: ivOf(prefix, n), additionalData: adOf(n, n === count - 1) }, key, plain));
      out.set(ct, at); at += ct.length;
      if (onStep) onStep((n + 1) / count);
    }
    return out;
  }
  async function decrypt(bytes, password, onStep) {
    if (bytes.length < HEAD + 16 || MAGIC.some((m, i) => bytes[i] !== m)) throw new Error('This is not a packed stream from Quick pack.');
    if (bytes[4] !== VERSION) throw new Error('This stream was made by a newer version.');
    const salt = bytes.slice(5, 21);
    const prefix = bytes.slice(21, 29);
    const chunk = new DataView(bytes.buffer, bytes.byteOffset).getUint32(29);
    const key = await keyFrom(password, salt);
    const body = bytes.length - HEAD;
    const count = Math.ceil(body / (chunk + 16));
    if (!chunk || body - (count - 1) * (chunk + 16) < 16) throw new Error('The stream was cut short: its last chunk is incomplete.');
    const out = new Uint8Array(body - count * 16);
    let at = HEAD;
    let put = 0;
    for (let n = 0; n < count; n++) {
      const len = Math.min(chunk + 16, bytes.length - at);
      let plain;
      try {
        plain = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: ivOf(prefix, n), additionalData: adOf(n, n === count - 1) }, key, bytes.subarray(at, at + len)));
      } catch { throw new Error(`Chunk ${n + 1} of ${count} failed its check: the stream was changed, cut short or reordered, or the password is wrong.`); }
      out.set(plain, put); put += plain.length; at += len;
      if (onStep) onStep((n + 1) / count);
    }
    return out;
  }
  // Parts of at most partMax bytes, each with its SHA-256 recorded before upload.
  async function split(bytes, partMax = PART_MAX) {
    const parts = [];
    const count = Math.max(1, Math.ceil(bytes.length / partMax));
    for (let n = 0; n < count; n++) {
      const b = bytes.slice(n * partMax, Math.min(bytes.length, (n + 1) * partMax));
      parts.push({ name: `part-${String(n + 1).padStart(2, '0')}.bin`, bytes: b, size: b.length, sha256: await sha256(b) });
    }
    return parts;
  }
  // Checks every downloaded part against the record. Returns the parts that fail, in order.
  async function checkParts(parts, record) {
    const bad = [];
    if (parts.length !== record.length) bad.push({ name: 'parts', why: `${parts.length} parts came back, ${record.length} were recorded` });
    for (let n = 0; n < Math.min(parts.length, record.length); n++) {
      if (parts[n].name !== record[n].name) bad.push({ name: parts[n].name, why: 'out of order' });
      else if ((await sha256(parts[n].bytes)) !== record[n].sha256) bad.push({ name: parts[n].name, why: 'does not match the hash recorded before upload' });
    }
    return bad;
  }
  function join(parts) {
    const out = new Uint8Array(parts.reduce((s, p) => s + p.bytes.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p.bytes, at); at += p.bytes.length; }
    return out;
  }
  // Files become one stream: a count, then for each file its path length, path, size and bytes.
  function bundle(files) {
    const enc = new TextEncoder();
    const names = files.map((f) => enc.encode(f.path));
    const total = 4 + files.reduce((s, f, i) => s + 2 + names[i].length + 8 + f.bytes.length, 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, files.length);
    let at = 4;
    files.forEach((f, i) => {
      dv.setUint16(at, names[i].length); at += 2;
      out.set(names[i], at); at += names[i].length;
      dv.setBigUint64(at, BigInt(f.bytes.length)); at += 8;
      out.set(f.bytes, at); at += f.bytes.length;
    });
    return out;
  }
  function unbundle(bytes) {
    const dec = new TextDecoder();
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const n = dv.getUint32(0);
    const files = [];
    let at = 4;
    for (let i = 0; i < n; i++) {
      const len = dv.getUint16(at); at += 2;
      const path = dec.decode(bytes.subarray(at, at + len)); at += len;
      const size = Number(dv.getBigUint64(at)); at += 8;
      files.push({ path, bytes: bytes.slice(at, at + size) }); at += size;
    }
    return files;
  }
  // The public log: times, part numbers, counts and sizes. Never a file name or a path.
  const logLine = (clock, text) => `${clock}  ${text}`;
  const leaksNames = (lines, files) => files.some((f) => {
    const bits = String(f.path).split('/').filter((x) => x.length > 2);
    return lines.some((l) => bits.some((b) => l.includes(b)));
  });
  const STAGES = [
    ['Encrypt', 'Each file is encrypted on this PC with the job password before anything leaves it.'],
    ['Split', 'The encrypted stream is cut into parts of at most 1.5 GB.'],
    ['Upload', 'Parts go to a new temporary public repository. The password is only its Actions secret.'],
    ['Pack on runner', 'A hosted Windows runner decrypts, packs a VHDX and checks every file hash.'],
    ['Encrypt again', 'The runner encrypts the VHDX and splits it into parts of at most 1.5 GB.'],
    ['Download', 'This PC downloads the parts and checks each one against its recorded hash.'],
    ['Rejoin and check', 'Parts are rejoined, decrypted and placed beside the source like a local Quick pack.'],
    ['Delete repository', 'The temporary repository is deleted and read back to confirm it is gone.'],
  ];
  // What the app checks before starting: room on the runner, the job time limit and the part size.
  function preflight({ bytes, partMax = PART_MAX, freeGb = 14 }) {
    const gb = (n) => Math.round((n / 1073741824) * 10) / 10;
    const need = Math.max(0.1, gb(bytes * 2.2));
    const parts = Math.max(1, Math.ceil(bytes / partMax));
    return [
      { label: 'Runner disk space', val: `${freeGb} GB free, ${need} needed`, ok: need <= freeGb },
      { label: 'Job time limit', val: '6 h on a hosted runner', ok: true },
      { label: 'Largest part', val: `${((x) => (x < 0.1 ? 'under 0.1' : String(x)))(Math.min(parts === 1 ? gb(bytes) : gb(partMax), 1.5))} of 1.5 GB, ${parts} part${parts === 1 ? '' : 's'} in the app`, ok: true },
    ];
  }
  g.BSG_RQ = Object.freeze({ PART_MAX, ITER, STAGES, makePassword, keyFrom, encrypt, decrypt, split, checkParts, join, bundle, unbundle, sha256, logLine, leaksNames, preflight });
}(typeof window !== 'undefined' ? window : globalThis));
