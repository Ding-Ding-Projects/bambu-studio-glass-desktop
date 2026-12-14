// Virtual disk rules for the Virtual disks page. Copied from the website's site/src/vdisk-core.js so the
// desktop app and the website write the same VHDX, VHD and FAT32 bytes; only the creator name differs.
// The main process uses it to create, pack and convert disk files, and the page uses it for sizes and
// the diskpart lines. Nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(function (g) {
  'use strict';
  const MB = 1024 * 1024;
  const SECTOR = 512;

  // ---- Small helpers
  const zeros = new Uint8Array(MB);
  const u8 = (n) => new Uint8Array(n);
  const ascii = (b, at, s) => { for (let i = 0; i < s.length; i++) b[at + i] = s.charCodeAt(i) & 0xff; };
  const le16 = (b, at, v) => { b[at] = v & 0xff; b[at + 1] = (v >>> 8) & 0xff; };
  const le32 = (b, at, v) => { b[at] = v & 0xff; b[at + 1] = (v >>> 8) & 0xff; b[at + 2] = (v >>> 16) & 0xff; b[at + 3] = (v >>> 24) & 0xff; };
  const le64 = (b, at, v) => { le32(b, at, v % 0x100000000); le32(b, at + 4, Math.floor(v / 0x100000000)); };
  const be16 = (b, at, v) => { b[at] = (v >>> 8) & 0xff; b[at + 1] = v & 0xff; };
  const be32 = (b, at, v) => { b[at] = (v >>> 24) & 0xff; b[at + 1] = (v >>> 16) & 0xff; b[at + 2] = (v >>> 8) & 0xff; b[at + 3] = v & 0xff; };
  const be64 = (b, at, v) => { be32(b, at, Math.floor(v / 0x100000000)); be32(b, at + 4, v % 0x100000000); };
  const r16 = (b, at) => b[at] | (b[at + 1] << 8);
  const r32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
  const r64 = (b, at) => r32(b, at) + r32(b, at + 4) * 0x100000000;
  const rb32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
  const rb64 = (b, at) => rb32(b, at) * 0x100000000 + rb32(b, at + 4);
  const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
  const randomBytes = (n) => { const b = u8(n); g.crypto.getRandomValues(b); return b; };

  // GUIDs in the mixed byte order VHDX uses: the first three groups little-endian, the rest as written.
  function guidBytes(s) {
    const h = s.replace(/[{}-]/g, '');
    const b = u8(16);
    const at = (i) => parseInt(h.slice(i * 2, i * 2 + 2), 16);
    [3, 2, 1, 0, 5, 4, 7, 6].forEach((src, i) => { b[i] = at(src); });
    for (let i = 8; i < 16; i++) b[i] = at(i);
    return b;
  }
  function guidText(b, at = 0) {
    const x = (i) => b[at + i].toString(16).padStart(2, '0');
    return `${[3, 2, 1, 0].map(x).join('')}-${[5, 4].map(x).join('')}-${[7, 6].map(x).join('')}-${[8, 9].map(x).join('')}-${[10, 11, 12, 13, 14, 15].map(x).join('')}`.toUpperCase();
  }
  const sameBytes = (a, at, b) => b.every((v, i) => a[at + i] === v);
  const G = {
    bat: '2DC27766-F623-4200-9D64-115E9BFD4A08',
    meta: '8B7CA206-4790-4B9A-B8FE-575F050F886E',
    fileParams: 'CAA16737-FA36-4D43-B3B6-33F0AA44E76B',
    size: '2FA54224-CD1B-4876-B211-5DBED83BF4B8',
    page83: 'BECA12AB-B2E6-4523-93EF-C309E000C746',
    logical: '8141BF1D-A96F-4709-BA47-F233A8FAAB5F',
    physical: 'CDA348C7-445D-4471-9CC9-E9885251C556',
  };

  // CRC-32C (Castagnoli), the checksum VHDX headers and tables carry.
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32c(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  // ---- Sizes and plans
  const FORMATS = { vhdx: { max: 64 * 1024 * 1024 * MB, label: 'VHDX' }, vhd: { max: 2040 * 1024 * MB, label: 'VHD' } };
  const gbText = (bytes) => { const v = bytes / (1024 * MB); return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} GB`; };
  const mbText = (bytes) => (bytes >= 1024 * MB ? gbText(bytes) : `${Math.max(1, Math.round(bytes / MB))} MB`);
  // A new size is refused below the used space (shrinking stops at the last used block) or above the format's limit.
  function resizeCheck({ format, usedGb, newGb }) {
    if (!(newGb > 0)) return 'Pick a size above 0 GB.';
    if (newGb < usedGb) return `Shrinking stops at the last used block, so ${usedGb} GB is the smallest this disk can be.`;
    const max = FORMATS[format] ? FORMATS[format].max / (1024 * MB) : Infinity;
    if (newGb > max) return `A ${FORMATS[format].label} file holds at most ${max >= 1024 && max % 1024 === 0 ? `${max / 1024} TB` : `${max} GB`}.`;
    return '';
  }
  // The diskpart lines for each action. Convert has no diskpart command, as the board says.
  function diskpart(action, { file, gb, readonly, format, type }) {
    const sel = `select vdisk file="${file}"`;
    switch (action) {
      case 'create': return [`create vdisk file="${file}" maximum=${Math.round(gb * 1024)} type=${type === 'fixed' ? 'fixed' : 'expandable'}`, sel, 'attach vdisk', 'create partition primary', 'format fs=ntfs quick', 'assign'];
      case 'attach': return [sel, readonly ? 'attach vdisk readonly' : 'attach vdisk'];
      case 'detach': return [sel, 'detach vdisk'];
      case 'compact': return [sel, 'attach vdisk readonly', 'compact vdisk', 'detach vdisk'];
      case 'resize': return [sel, `expand vdisk maximum=${Math.round(gb * 1024)}`];
      case 'merge': return [sel, 'merge vdisk depth=1'];
      case 'convert': return ['rem diskpart has no convert command', 'rem this route copies blocks through the Windows virtual disk API', `rem target: ${file.replace(/\.[a-z]+$/i, '')}.${format}`];
      default: return [];
    }
  }
  // Quick pack sizing: the first guess, and the exact size once the volume is laid out.
  function packEstimate(totalBytes) { return Math.max(64 * MB, Math.ceil((totalBytes * 1.05 + 16 * MB) / MB) * MB); }

  // ---- FAT32 volume with the dropped files, laid out in memory as extents (offset and bytes or a Blob)
  const sfnOk = /[A-Z0-9!#$%&'()@^_`{}~-]/;
  function shortName(name, taken) {
    const dot = name.lastIndexOf('.');
    const base = (dot > 0 ? name.slice(0, dot) : name).toUpperCase().split('').filter((c) => sfnOk.test(c)).join('') || 'FILE';
    const ext = (dot > 0 ? name.slice(dot + 1) : '').toUpperCase().split('').filter((c) => sfnOk.test(c)).join('').slice(0, 3);
    for (let n = 1; n < 1000000; n++) {
      const tail = `~${n}`;
      const s = (base.slice(0, 8 - tail.length) + tail).padEnd(8, ' ') + ext.padEnd(3, ' ');
      if (!taken.has(s)) { taken.add(s); return s; }
    }
    throw new Error('Too many files with the same name');
  }
  const sfnSum = (s) => { let sum = 0; for (let i = 0; i < 11; i++) sum = (((sum & 1) << 7) + (sum >> 1) + s.charCodeAt(i)) & 0xff; return sum; };
  function dosStamp(d) {
    const date = ((Math.max(1980, d.getUTCFullYear()) - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
    const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2);
    return { date, time };
  }
  // Directory entries for one name: long-name entries first, then the short entry.
  function dirEntries(name, attr, cluster, size, taken, when) {
    const sfn = shortName(name, taken);
    const sum = sfnSum(sfn);
    const units = [...name].flatMap((c) => { const cp = c.codePointAt(0); return cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp]; });
    const parts = Math.max(1, Math.ceil(units.length / 13));
    const out = [];
    for (let p = parts; p >= 1; p--) {
      const e = u8(32);
      e[0] = p | (p === parts ? 0x40 : 0); e[11] = 0x0f; e[13] = sum;
      const slots = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30];
      slots.forEach((at, i) => { const k = (p - 1) * 13 + i; le16(e, at, k < units.length ? units[k] : k === units.length ? 0 : 0xffff); });
      out.push(e);
    }
    const e = u8(32);
    ascii(e, 0, sfn); e[11] = attr;
    const { date, time } = dosStamp(when);
    le16(e, 14, time); le16(e, 16, date); le16(e, 18, date); le16(e, 22, time); le16(e, 24, date);
    le16(e, 20, cluster >>> 16); le16(e, 26, cluster & 0xffff); le32(e, 28, size);
    out.push(e);
    return out;
  }
  const dotEntry = (name, cluster, when) => { const e = u8(32); ascii(e, 0, name.padEnd(11, ' ')); e[11] = 0x10; const { date, time } = dosStamp(when); le16(e, 14, time); le16(e, 16, date); le16(e, 24, date); le16(e, 22, time); le16(e, 20, cluster >>> 16); le16(e, 26, cluster & 0xffff); return e; };

  // files: [{ path: 'folder/name.3mf', size, data: Uint8Array or Blob }]
  function treeOf(files) {
    const root = { name: '', dirs: new Map(), files: [] };
    for (const f of files) {
      const bits = String(f.path).split(/[\\/]+/).filter(Boolean);
      if (!bits.length) continue;
      let d = root;
      for (const b of bits.slice(0, -1)) { if (!d.dirs.has(b)) d.dirs.set(b, { name: b, dirs: new Map(), files: [] }); d = d.dirs.get(b); }
      d.files.push({ name: bits[bits.length - 1], size: f.size, data: f.data, path: bits.join('/') });
    }
    return root;
  }
  function fat32Layout(files, { label = 'PACK', when = new Date(0), volumeBytes, serial = 0x12345678 } = {}) {
    const root = treeOf(files);
    const dirs = [];
    (function walk(d, parent) { d.parent = parent; dirs.push(d); for (const c of d.dirs.values()) walk(c, d); })(root, null);
    const allFiles = dirs.flatMap((d) => d.files);
    const used = allFiles.reduce((s, f) => s + f.size, 0);
    const sectors = Math.floor(volumeBytes / SECTOR);
    const spc = volumeBytes >= 512 * MB ? 8 : 1;
    const cb = spc * SECTOR;
    const rsvd = 32;
    let fatSz = 1;
    for (let i = 0; i < 20; i++) { const clusters = Math.floor((sectors - rsvd - 2 * fatSz) / spc); const need = Math.ceil(((clusters + 2) * 4) / SECTOR); if (need === fatSz) break; fatSz = need; }
    const clusters = Math.floor((sectors - rsvd - 2 * fatSz) / spc);
    if (clusters < 65525) throw new Error('The volume is too small for FAT32');
    // Count directory entries to size each directory, then hand out clusters in order.
    const sizeOfName = (n) => Math.max(1, Math.ceil([...n].reduce((s, c) => s + (c.codePointAt(0) > 0xffff ? 2 : 1), 0) / 13)) + 1;
    for (const d of dirs) {
      let n = (d.parent ? 2 : 1) + 1; // dot entries, or the label; plus the end marker
      for (const c of d.dirs.values()) n += sizeOfName(c.name);
      for (const f of d.files) n += sizeOfName(f.name);
      d.clusters = Math.max(1, Math.ceil((n * 32) / cb));
    }
    let next = 2;
    for (const d of dirs) { d.first = next; next += d.clusters; }
    for (const f of allFiles) { f.clusters = Math.ceil(f.size / cb); f.first = f.clusters ? next : 0; next += f.clusters; }
    const usedClusters = next - 2;
    if (usedClusters > clusters) return { fits: false, need: usedClusters * cb, cb };
    const fat = u8(fatSz * SECTOR);
    le32(fat, 0, 0x0ffffff8); le32(fat, 4, 0x0fffffff);
    const chain = (first, count) => { for (let i = 0; i < count; i++) le32(fat, (first + i) * 4, i === count - 1 ? 0x0fffffff : first + i + 1); };
    for (const d of dirs) chain(d.first, d.clusters);
    for (const f of allFiles) if (f.clusters) chain(f.first, f.clusters);
    const dataStart = (rsvd + 2 * fatSz) * SECTOR;
    const at = (cluster) => dataStart + (cluster - 2) * cb;
    const extents = [];
    // Boot sector, FSInfo and their backups.
    const boot = u8(SECTOR);
    boot.set([0xeb, 0x58, 0x90]); ascii(boot, 3, 'MSDOS5.0');
    le16(boot, 11, SECTOR); boot[13] = spc; le16(boot, 14, rsvd); boot[16] = 2; boot[21] = 0xf8;
    le16(boot, 24, 63); le16(boot, 26, 255); le32(boot, 28, 2048); le32(boot, 32, sectors);
    le32(boot, 36, fatSz); le32(boot, 44, 2); le16(boot, 48, 1); le16(boot, 50, 6);
    boot[64] = 0x80; boot[66] = 0x29; le32(boot, 67, serial); ascii(boot, 71, label.toUpperCase().slice(0, 11).padEnd(11, ' ')); ascii(boot, 82, 'FAT32   ');
    boot[510] = 0x55; boot[511] = 0xaa;
    const info = u8(SECTOR);
    le32(info, 0, 0x41615252); le32(info, 484, 0x61417272); le32(info, 488, clusters - usedClusters); le32(info, 492, next); le32(info, 508, 0xaa550000);
    extents.push({ at: 0, data: boot }, { at: SECTOR, data: info }, { at: 6 * SECTOR, data: boot }, { at: 7 * SECTOR, data: info });
    extents.push({ at: rsvd * SECTOR, data: fat }, { at: (rsvd + fatSz) * SECTOR, data: fat });
    for (const d of dirs) {
      const taken = new Set();
      const buf = u8(d.clusters * cb);
      let p = 0;
      const put = (e) => { buf.set(e, p); p += 32; };
      if (d.parent) { put(dotEntry('.', d.first, when)); put(dotEntry('..', d.parent.parent ? d.parent.first : 0, when)); }
      else { const e = u8(32); ascii(e, 0, label.toUpperCase().slice(0, 11).padEnd(11, ' ')); e[11] = 0x08; put(e); }
      for (const c of d.dirs.values()) dirEntries(c.name, 0x10, c.first, 0, taken, when).forEach(put);
      for (const f of d.files) dirEntries(f.name, 0x20, f.first, f.size, taken, when).forEach(put);
      extents.push({ at: at(d.first), data: buf });
    }
    for (const f of allFiles) if (f.size) extents.push({ at: at(f.first), data: f.data });
    extents.sort((a, b) => a.at - b.at);
    return { fits: true, extents, cb, clusters, usedClusters, fatSz, used, files: allFiles.length, dirs: dirs.length - 1 };
  }

  // A disk holding one primary FAT32 partition from 1 MB, like Windows makes.
  function mbr(volumeSectors, signature) {
    const b = u8(SECTOR);
    le32(b, 440, signature);
    const e = 446;
    b[e] = 0; b[e + 1] = 0xfe; b[e + 2] = 0xff; b[e + 3] = 0xff; b[e + 4] = 0x0c; b[e + 5] = 0xfe; b[e + 6] = 0xff; b[e + 7] = 0xff;
    le32(b, e + 8, 2048); le32(b, e + 12, volumeSectors);
    b[510] = 0x55; b[511] = 0xaa;
    return b;
  }
  // Lays out the files and grows the disk until they fit, the way Quick pack grows without asking.
  function packLayout(files, { label, when, planned, signature = 0x5047534b, serial } = {}) {
    const total = files.reduce((s, f) => s + f.size, 0);
    const plan = planned || packEstimate(total);
    let disk = plan;
    for (let i = 0; i < 40; i++) {
      const vol = disk - MB;
      const lay = fat32Layout(files, { label, when, volumeBytes: vol, serial });
      if (lay.fits) {
        const extents = [{ at: 0, data: mbr(Math.floor(vol / SECTOR), signature) }, ...lay.extents.map((x) => ({ at: x.at + MB, data: x.data }))];
        return { planned: plan, disk, grew: disk > plan, extents, layout: lay };
      }
      disk = Math.ceil((Math.max(disk * 1.15, lay.need + 32 * MB)) / MB) * MB;
    }
    throw new Error('The files did not fit');
  }

  // ---- Writers. Each returns { parts, size }: parts go straight into new Blob(parts).
  const lenOf = (d) => (d instanceof Uint8Array ? d.length : d.size);
  const sliceOf = (d, a, b) => (d instanceof Uint8Array ? d.subarray(a, b) : d.slice(a, b));
  // The parts that make one stretch [start, end) of the disk: data where an extent covers it, zeros elsewhere.
  function stretch(extents, start, end) {
    const parts = [];
    let pos = start;
    const pad = (n) => { while (n > 0) { const k = Math.min(n, zeros.length); parts.push(zeros.subarray(0, k)); n -= k; } };
    for (const x of extents) {
      const xs = x.at, xe = x.at + lenOf(x.data);
      if (xe <= start || xs >= end) continue;
      const a = Math.max(xs, pos), b = Math.min(xe, end);
      if (a > pos) pad(a - pos);
      if (b > a) parts.push(sliceOf(x.data, a - xs, b - xs));
      pos = Math.max(pos, b);
    }
    if (end > pos) pad(end - pos);
    return parts;
  }
  const touched = (extents, blockSize) => {
    const s = new Set();
    for (const x of extents) { const n = lenOf(x.data); if (!n) continue; for (let i = Math.floor(x.at / blockSize); i <= Math.floor((x.at + n - 1) / blockSize); i++) s.add(i); }
    return [...s].sort((a, b) => a - b);
  };

  function vhdx(size, extents = [], { blockSize = MB, ids } = {}) {
    if (size % MB) size = Math.ceil(size / MB) * MB;
    const rand = ids || { file: randomBytes(16), data: randomBytes(16), page83: randomBytes(16) };
    const head = u8(3 * MB); // identifier, two headers, two region tables, the log from 1 MB and metadata from 2 MB; the BAT follows at 3 MB
    ascii(head, 0, 'vhdxfile');
    const creator = 'Bambu Studio Glass';
    for (let i = 0; i < creator.length; i++) le16(head, 8 + i * 2, creator.charCodeAt(i));
    const chunkRatio = (2 ** 23 * SECTOR) / blockSize;
    const payload = Math.ceil(size / blockSize);
    const batEntries = payload + Math.floor((payload - 1) / chunkRatio);
    const batBytes = Math.ceil((batEntries * 8) / MB) * MB;
    const batOffset = 3 * MB;
    const dataStart = batOffset + batBytes;
    for (const [i, seq] of [[0, 1], [1, 2]]) {
      const h = u8(4096);
      ascii(h, 0, 'head'); le64(h, 8, seq); h.set(rand.file, 16); h.set(rand.data, 32);
      le16(h, 64, 0); le16(h, 66, 1); le32(h, 68, MB); le64(h, 72, MB);
      le32(h, 4, crc32c(h));
      head.set(h, 64 * 1024 * (i + 1));
    }
    const rt = u8(64 * 1024);
    ascii(rt, 0, 'regi'); le32(rt, 8, 2);
    rt.set(guidBytes(G.bat), 16); le64(rt, 32, batOffset); le32(rt, 40, batBytes); le32(rt, 44, 1);
    rt.set(guidBytes(G.meta), 48); le64(rt, 64, 2 * MB); le32(rt, 72, MB); le32(rt, 76, 1);
    le32(rt, 4, crc32c(rt));
    head.set(rt, 192 * 1024); head.set(rt, 256 * 1024);
    const md = head.subarray(2 * MB, 3 * MB);
    ascii(md, 0, 'metadata'); le16(md, 10, 5);
    const items = [[G.fileParams, 8, 4], [G.size, 8, 6], [G.page83, 16, 6], [G.logical, 4, 6], [G.physical, 4, 6]];
    let off = 64 * 1024;
    items.forEach(([id, len, flags], i) => {
      const e = 32 + i * 32;
      md.set(guidBytes(id), e); le32(md, e + 16, off); le32(md, e + 20, len); le32(md, e + 24, flags);
      if (id === G.fileParams) { le32(md, off, blockSize); le32(md, off + 4, 0); }
      if (id === G.size) le64(md, off, size);
      if (id === G.page83) md.set(rand.page83, off);
      if (id === G.logical) le32(md, off, SECTOR);
      if (id === G.physical) le32(md, off, 4096);
      off += Math.max(len, 8);
    });
    const blocks = touched(extents, blockSize);
    const bat = u8(batBytes);
    blocks.forEach((blk, n) => {
      const offMB = (dataStart + n * blockSize) / MB;
      const entry = blk + Math.floor(blk / chunkRatio);
      le32(bat, entry * 8, ((offMB % 4096) * 0x100000 + 6) >>> 0); le32(bat, entry * 8 + 4, Math.floor(offMB / 4096));
    });
    const parts = [head, bat];
    for (const blk of blocks) parts.push(...stretch(extents, blk * blockSize, (blk + 1) * blockSize));
    return { parts, size: dataStart + blocks.length * blockSize, virtualSize: size, blocks: blocks.length };
  }

  function chs(size) {
    let ts = Math.floor(size / SECTOR);
    if (ts > 65535 * 16 * 255) ts = 65535 * 16 * 255;
    let spt, heads, cth;
    if (ts >= 65535 * 16 * 63) { spt = 255; heads = 16; cth = Math.floor(ts / spt); }
    else {
      spt = 17; cth = Math.floor(ts / spt); heads = Math.max(4, Math.floor((cth + 1023) / 1024));
      if (cth >= heads * 1024 || heads > 16) { spt = 31; heads = 16; cth = Math.floor(ts / spt); }
      if (cth >= heads * 1024) { spt = 63; heads = 16; cth = Math.floor(ts / spt); }
    }
    return { cyl: Math.floor(cth / heads), heads, spt };
  }
  const VHD_EPOCH = Date.UTC(2000, 0, 1);
  function vhdFooter(size, type, when, uuid) {
    const f = u8(SECTOR);
    ascii(f, 0, 'conectix'); be32(f, 8, 2); be32(f, 12, 0x00010000);
    be64(f, 16, type === 2 ? 0xffffffffffffffff : SECTOR);
    if (type === 2) { for (let i = 16; i < 24; i++) f[i] = 0xff; }
    be32(f, 24, Math.max(0, Math.floor((when.getTime() - VHD_EPOCH) / 1000)));
    ascii(f, 28, 'bsgw'); be32(f, 32, 0x00010000); ascii(f, 36, 'Wi2k');
    be64(f, 40, size); be64(f, 48, size);
    const g3 = chs(size); be16(f, 56, g3.cyl); f[58] = g3.heads; f[59] = g3.spt;
    be32(f, 60, type); f.set(uuid, 68);
    let sum = 0; for (let i = 0; i < SECTOR; i++) sum += f[i];
    be32(f, 64, (~sum) >>> 0);
    return f;
  }
  // A dynamic VHD: footer copy, header, BAT, the blocks that hold data, footer.
  function vhd(size, extents = [], { when = new Date(), uuid = randomBytes(16) } = {}) {
    if (size % MB) size = Math.ceil(size / MB) * MB;
    const block = 2 * MB;
    const entries = Math.ceil(size / block);
    const batBytes = Math.ceil((entries * 4) / SECTOR) * SECTOR;
    const foot = vhdFooter(size, 3, when, uuid);
    const hdr = u8(1024);
    ascii(hdr, 0, 'cxsparse'); for (let i = 8; i < 16; i++) hdr[i] = 0xff;
    be64(hdr, 16, 1536); be32(hdr, 24, 0x00010000); be32(hdr, 28, entries); be32(hdr, 32, block);
    let sum = 0; for (let i = 0; i < 1024; i++) sum += hdr[i];
    be32(hdr, 36, (~sum) >>> 0);
    const bat = u8(batBytes).fill(0xff);
    const blocks = touched(extents, block);
    const first = 1536 + batBytes;
    const bitmap = u8(SECTOR).fill(0xff); // 4096 sectors in a 2 MB block, one bit each
    blocks.forEach((blk, n) => be32(bat, blk * 4, (first + n * (SECTOR + block)) / SECTOR));
    const parts = [foot, hdr, bat];
    for (const blk of blocks) parts.push(bitmap, ...stretch(extents, blk * block, (blk + 1) * block));
    parts.push(foot);
    return { parts, size: first + blocks.length * (SECTOR + block) + SECTOR, virtualSize: size, blocks: blocks.length };
  }

  // ---- Readers. read(offset, length) returns bytes (a Promise is fine); size is the file's length.
  async function inspect(read, size, name = '') {
    const out = { name, fileSize: size, kind: 'Unknown', format: '', type: '', virtualSize: 0, note: '' };
    const lower = name.toLowerCase();
    const head = await read(0, Math.min(size, 512));
    if (size >= 8 && text(head, 0, 8) === 'vhdxfile') {
      out.format = lower.endsWith('.vhds') ? 'vhds' : 'vhdx';
      out.kind = out.format === 'vhds' ? 'VHD Set' : 'VHDX';
      if (out.format === 'vhds') { out.note = 'A VHD Set file points at its own checkpoint files.'; return out; }
      const rt = await read(192 * 1024, 64 * 1024);
      if (text(rt, 0, 4) !== 'regi') { out.note = 'The region table is missing, so the file looks damaged.'; return out; }
      const check = r32(rt, 4); const copy = rt.slice(); le32(copy, 4, 0);
      if (crc32c(copy) !== check) out.note = 'The first region table fails its checksum.';
      const metaId = guidBytes(G.meta);
      let mdOff = 0;
      for (let i = 0; i < r32(rt, 8) && i < 2047; i++) { const e = 16 + i * 32; if (sameBytes(rt, e, metaId)) mdOff = r64(rt, e + 16); }
      if (!mdOff) { out.note = 'No metadata region was found.'; return out; }
      const md = await read(mdOff, 64 * 1024);
      const want = { size: guidBytes(G.size), fp: guidBytes(G.fileParams) };
      for (let i = 0; i < r16(md, 10) && i < 2047; i++) {
        const e = 32 + i * 32;
        const at = mdOff + r32(md, e + 16);
        if (sameBytes(md, e, want.size)) out.virtualSize = r64(await read(at, 8), 0);
        if (sameBytes(md, e, want.fp)) { const v = await read(at, 8); out.blockSize = r32(v, 0); out.type = r32(v, 4) & 2 ? 'differencing' : r32(v, 4) & 1 ? 'fixed' : 'dynamic'; }
      }
      return out;
    }
    if (size >= 512) {
      const tail = await read(size - 512, 512);
      const foot = text(tail, 0, 8) === 'conectix' ? tail : text(head, 0, 8) === 'conectix' ? head : null;
      if (foot) {
        out.kind = 'VHD'; out.format = 'vhd';
        out.virtualSize = rb64(foot, 48);
        out.type = { 2: 'fixed', 3: 'dynamic', 4: 'differencing' }[rb32(foot, 60)] || 'unknown';
        let sum = 0; for (let i = 0; i < 512; i++) if (i < 64 || i > 67) sum += foot[i];
        if (((~sum) >>> 0) !== rb32(foot, 64)) out.note = 'The footer fails its checksum.';
        if (out.type === 'differencing') {
          const h = await read(rb64(foot, 16), 1024);
          let p = ''; for (let i = 64; i < 576; i += 2) { const c = (h[i] << 8) | h[i + 1]; if (!c) break; p += String.fromCharCode(c); }
          out.parent = p;
        }
        return out;
      }
    }
    if (size >= 32774) {
      const pvd = await read(32768, 6);
      if (text(pvd, 1, 5) === 'CD001') { out.kind = 'ISO'; out.format = 'iso'; out.type = 'read only'; out.virtualSize = size; return out; }
    }
    out.note = 'This is not a VHD, VHDX, VHD Set or ISO file.';
    return out;
  }

  // Reads a VHDX this page wrote, then the FAT32 volume inside it, back into files. Used to verify a pack.
  function readVhdx(bytes) {
    const rt = bytes.subarray(192 * 1024, 256 * 1024);
    if (text(bytes, 0, 8) !== 'vhdxfile' || text(rt, 0, 4) !== 'regi') throw new Error('Not a VHDX file');
    const copy = rt.slice(); le32(copy, 4, 0);
    if (crc32c(copy) !== r32(rt, 4)) throw new Error('The region table fails its checksum');
    for (const at of [64 * 1024, 128 * 1024]) { const h = bytes.slice(at, at + 4096); const c = r32(h, 4); le32(h, 4, 0); if (crc32c(h) !== c) throw new Error('A header fails its checksum'); }
    let batOff = 0, mdOff = 0;
    for (let i = 0; i < r32(rt, 8); i++) { const e = 16 + i * 32; if (sameBytes(rt, e, guidBytes(G.bat))) batOff = r64(rt, e + 16); if (sameBytes(rt, e, guidBytes(G.meta))) mdOff = r64(rt, e + 16); }
    const md = bytes.subarray(mdOff);
    let blockSize = 0, vsize = 0;
    for (let i = 0; i < r16(md, 10); i++) { const e = 32 + i * 32; const at = r32(md, e + 16); if (sameBytes(md, e, guidBytes(G.fileParams))) blockSize = r32(md, at); if (sameBytes(md, e, guidBytes(G.size))) vsize = r64(md, at); }
    const chunkRatio = (2 ** 23 * SECTOR) / blockSize;
    const read = (off, len) => {
      const out = u8(len);
      for (let p = 0; p < len;) {
        const v = off + p; const blk = Math.floor(v / blockSize); const inBlk = v % blockSize; const k = Math.min(len - p, blockSize - inBlk);
        const e = (blk + Math.floor(blk / chunkRatio)) * 8;
        const lo = r32(bytes, batOff + e), hi = r32(bytes, batOff + e + 4);
        if ((lo & 7) === 6) { const fileOff = (Math.floor(lo / 0x100000) + hi * 4096) * MB; out.set(bytes.subarray(fileOff + inBlk, fileOff + inBlk + k), p); }
        p += k;
      }
      return out;
    };
    return { virtualSize: vsize, blockSize, read };
  }
  function readFat32Files(read) {
    const m = read(0, SECTOR);
    if (m[510] !== 0x55 || m[511] !== 0xaa || m[450] !== 0x0c) throw new Error('No FAT32 partition');
    const base = r32(m, 454) * SECTOR;
    const bs = read(base, SECTOR);
    const spc = bs[13], rsvd = r16(bs, 14), nf = bs[16], fatSz = r32(bs, 36), rootClus = r32(bs, 44);
    const cb = spc * SECTOR;
    const fat = read(base + rsvd * SECTOR, fatSz * SECTOR);
    const data = base + (rsvd + nf * fatSz) * SECTOR;
    const clusterChain = (c) => { const out = []; while (c >= 2 && c < 0x0ffffff8 && out.length < 1e7) { out.push(c); c = r32(fat, c * 4) & 0x0fffffff; } return out; };
    const readChain = (c, n) => { const out = u8(n); let p = 0; for (const x of clusterChain(c)) { if (p >= n) break; const k = Math.min(cb, n - p); out.set(read(data + (x - 2) * cb, k), p); p += k; } return out; };
    const files = [];
    let label = '';
    (function walk(c, prefix) {
      const chainC = clusterChain(c);
      const buf = readChain(c, chainC.length * cb);
      let lfn = [];
      for (let p = 0; p < buf.length; p += 32) {
        if (buf[p] === 0) break;
        if (buf[p] === 0xe5) { lfn = []; continue; }
        const attr = buf[p + 11];
        if (attr === 0x0f) { const units = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30].map((o) => r16(buf, p + o)); lfn.unshift(units); continue; }
        if (attr & 0x08) { label = text(buf, p, 11).trim(); lfn = []; continue; }
        const short = text(buf, p, 11);
        const units = lfn.flat(); const end = units.indexOf(0);
        const name = lfn.length ? String.fromCharCode(...(end < 0 ? units : units.slice(0, end))) : short.trim();
        lfn = [];
        if (short.startsWith('.')) continue;
        const first = (r16(buf, p + 20) << 16) | r16(buf, p + 26);
        if (attr & 0x10) walk(first, `${prefix}${name}/`);
        else files.push({ path: prefix + name, size: r32(buf, p + 28), bytes: readChain(first, r32(buf, p + 28)) });
      }
    })(rootClus, '');
    return { label, files, clusterBytes: cb };
  }

  g.BSG_VD = Object.freeze({
    MB, FORMATS, gbText, mbText, resizeCheck, diskpart, packEstimate, packLayout, fat32Layout, vhdx, vhd, vhdFooter, chs,
    inspect, readVhdx, readFat32Files, crc32c, guidBytes, guidText,
  });
}(typeof window !== 'undefined' ? window : globalThis));
