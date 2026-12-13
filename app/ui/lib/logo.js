// The logo shown inside the app: the choices, how a saved choice is checked, and how a picture
// file the user drops is looked at before it is used. The window, the settings check in the main
// process and the tests all load this same file. The installed app icon and the app name are
// never changed by any of this.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgLogo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Drawings in a 48 by 48 view box. They use the accent colours, so they follow the theme.
  const PRESETS = [
    { id: 'glass', name: 'Glass printer', note: 'The app\'s own', picture: 'brand/glass-64.png' },
    { id: 'orbit', name: 'Glass orbit', svg: '<circle cx="24" cy="24" r="17" style="fill:var(--acc);opacity:.35"></circle><circle cx="24" cy="24" r="12" style="fill:var(--acc)"></circle><ellipse cx="24" cy="24" rx="21" ry="8" transform="rotate(-24 24 24)" style="fill:none;stroke:var(--acc2);stroke-width:2.5"></ellipse><circle cx="40" cy="15" r="3.5" style="fill:var(--acc3)"></circle>' },
    { id: 'nozzle', name: 'Nozzle', svg: '<rect x="14" y="6" width="20" height="12" rx="3" style="fill:var(--acc2)"></rect><path d="M16 18h16l-5 12h-6z" style="fill:var(--acc)"></path><path d="M22 30h4l-2 5z" style="fill:var(--acc3)"></path><path d="M8 41h32" style="stroke:var(--acc);stroke-width:3;stroke-linecap:round"></path>' },
    { id: 'layers', name: 'Layer stack', svg: '<rect x="8" y="30" width="32" height="8" rx="4" style="fill:var(--acc)"></rect><rect x="11" y="20" width="26" height="8" rx="4" style="fill:var(--acc2)"></rect><rect x="14" y="10" width="20" height="8" rx="4" style="fill:var(--acc3)"></rect>' },
    { id: 'spool', name: 'Spool', svg: '<circle cx="24" cy="24" r="18" style="fill:var(--acc)"></circle><circle cx="24" cy="24" r="12" style="fill:var(--acc2)"></circle><circle cx="24" cy="24" r="5" style="fill:var(--solid)"></circle><path d="M24 6v6M24 36v6" style="stroke:var(--acc3);stroke-width:2.5"></path>' },
    { id: 'plate', name: 'Build plate', svg: '<path d="M24 8l18 10-18 10L6 18z" style="fill:var(--acc)"></path><path d="M6 18v6l18 10V28z" style="fill:var(--acc2)"></path><path d="M42 18v6L24 34V28z" style="fill:var(--acc3)"></path><path d="M15 13l18 10M33 13L15 23" style="stroke:var(--solid);stroke-width:1.2;opacity:.6"></path>' },
    { id: 'hex', name: 'Hex cube', svg: '<path d="M24 5l17 9.5v19L24 43 7 33.5v-19z" style="fill:var(--acc2)"></path><path d="M24 24L7 14.5 24 5l17 9.5z" style="fill:var(--acc)"></path><path d="M24 24v19L7 33.5v-19z" style="fill:var(--acc3)"></path>' },
  ];
  const FITS = [{ id: 'fit', label: 'Fit' }, { id: 'fill', label: 'Fill' }, { id: 'circle', label: 'Circle' }];
  const BACKGROUNDS = [
    { id: 'clear', name: 'Clear', fill: 'transparent' },
    { id: 'accent', name: 'Accent glass', fill: 'var(--sel)' },
    { id: 'night', name: 'Night', fill: '#0B0D12' },
    { id: 'paper', name: 'Paper', fill: '#FFFFFF' },
    { id: 'orange', name: 'Spool orange', fill: '#F28C28' },
    { id: 'blue', name: 'Deep blue', fill: '#1E3A8A' },
  ];
  const SIZES = [16, 24, 32, 48, 64, 96];
  const MASTER = 256;
  const DEFAULT = Object.freeze({ preset: 'glass', fit: 'fill', zoom: 100, fx: 0, fy: 0, bg: 'clear' });
  const LIMIT = { bytes: 20 * 1024 * 1024, side: 8192, minSide: 16, dataUrl: 700000, name: 120 };

  const HEX = /^#[0-9a-fA-F]{6}$/;
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const presetById = (id) => PRESETS.find((p) => p.id === id) || null;

  // A saved logo choice: a preset or 'own' (the picture kept in logoImage), and how it is framed.
  function settingsOk(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const keys = Object.keys(v);
    if (keys.length !== 6 || !keys.every((k) => k in DEFAULT)) return false;
    if (v.preset !== 'own' && !presetById(v.preset)) return false;
    if (!FITS.some((f) => f.id === v.fit)) return false;
    if (!isInt(v.zoom, 50, 150) || !isInt(v.fx, -30, 30) || !isInt(v.fy, -30, 30)) return false;
    return typeof v.bg === 'string' && (BACKGROUNDS.some((b) => b.id === v.bg) || HEX.test(v.bg));
  }
  // The user's own picture, already turned into a square PNG by the window.
  function imageOk(v) {
    if (v === '') return true;
    return typeof v === 'string' && v.length <= LIMIT.dataUrl && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
  }
  function nameOk(v) {
    return typeof v === 'string' && v.length <= LIMIT.name && !/[\u0000-\u001f\u007f<>]/.test(v);
  }
  // Any value read back from the settings file comes out as a whole, valid choice.
  function clean(v) {
    if (settingsOk(v)) return { ...v };
    return { ...DEFAULT };
  }
  const isDefault = (v) => Object.keys(DEFAULT).every((k) => v && v[k] === DEFAULT[k]);
  const same = (a, b) => Object.keys(DEFAULT).every((k) => a && b && a[k] === b[k]);

  // How the drawing sits in its square: Fit leaves a margin, Fill and Circle use the whole square.
  function transform(v) {
    const scale = (v.fit === 'fit' ? 0.78 : 1) * v.zoom / 100;
    return `translate(${v.fx}%, ${v.fy}%) scale(${Math.round(scale * 1000) / 1000})`;
  }
  const radius = (v) => (v.fit === 'circle' ? '50%' : '22%');
  function backgroundFill(v) {
    if (HEX.test(v.bg)) return v.bg;
    const b = BACKGROUNDS.find((x) => x.id === v.bg);
    return b ? b.fill : 'transparent';
  }
  function displayName(v, imageName) {
    if (v.preset === 'own') return imageName || 'Your own image';
    const p = presetById(v.preset);
    return p ? p.name : PRESETS[0].name;
  }

  // ---------- Looking at a dropped file ----------
  const at = (b, i) => (i < b.length ? b[i] : -1);
  const ascii = (b, i, n) => { let s = ''; for (let k = 0; k < n && i + k < b.length; k++) s += String.fromCharCode(b[i + k]); return s; };
  const u32be = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const u32le = (b, i) => b[i] + (b[i + 1] << 8) + (b[i + 2] << 16) + ((b[i + 3] << 24) >>> 0);

  // What kind of picture the bytes hold, from their first bytes, not from the file name.
  function sniff(bytes) {
    const b = bytes;
    if (at(b, 0) === 0x89 && ascii(b, 1, 3) === 'PNG') return 'png';
    if (at(b, 0) === 0xff && at(b, 1) === 0xd8 && at(b, 2) === 0xff) return 'jpeg';
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
    if (ascii(b, 0, 4) === 'GIF8') return 'gif';
    let head = '';
    for (let i = 0; i < Math.min(b.length, 2048); i++) head += String.fromCharCode(b[i]);
    if (/^(﻿|\xef\xbb\xbf)?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
    return null;
  }
  // A PNG is animated when it has an acTL chunk before its first image data.
  function pngAnimated(b) {
    let i = 8;
    while (i + 8 <= b.length) {
      const len = u32be(b, i), type = ascii(b, i + 4, 4);
      if (type === 'acTL') return true;
      if (type === 'IDAT' || type === 'IEND') return false;
      i += 12 + len;
    }
    return false;
  }
  // A WebP is animated when its VP8X header says so or it has an ANIM chunk.
  function webpAnimated(b) {
    let i = 12;
    while (i + 8 <= b.length) {
      const type = ascii(b, i, 4), len = u32le(b, i + 4);
      if (type === 'ANIM' || type === 'ANMF') return true;
      if (type === 'VP8X' && (at(b, i + 8) & 0x02)) return true;
      i += 8 + len + (len & 1);
    }
    return false;
  }
  // How many pictures a GIF holds, by walking its blocks.
  function gifFrames(b) {
    if (b.length < 13) return 0;
    let i = 13;
    if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 0x07) + 1));
    let frames = 0;
    const skipSub = () => { while (i < b.length) { const n = b[i++]; if (n === 0) return; i += n; } };
    while (i < b.length) {
      const c = b[i++];
      if (c === 0x3b) break;
      if (c === 0x21) { i++; skipSub(); continue; }
      if (c === 0x2c) {
        frames++;
        if (i + 9 > b.length) break;
        const flags = b[i + 8];
        i += 9;
        if (flags & 0x80) i += 3 * (1 << ((flags & 0x07) + 1));
        i++;
        skipSub();
        continue;
      }
      break;
    }
    return frames;
  }

  // The first check, before anything is decoded: { ok, kind } or { ok: false, title, reason }.
  function inspect(bytes, name) {
    const file = String(name || 'That file').slice(0, LIMIT.name);
    const no = (reason) => ({ ok: false, title: `${file} was not used`, reason: `${reason} Nothing was applied: your current logo stays.` });
    if (!bytes || !bytes.length) return no('It is empty.');
    if (bytes.length > LIMIT.bytes) return no('It is larger than 20 MB.');
    const kind = sniff(bytes);
    if (kind === 'gif') return gifFrames(bytes) > 1 ? no('It is animated, and only still images can be a logo.') : no('It is a GIF. A logo can be a PNG, JPEG, WebP or SVG.');
    if (!kind) return no('It is not a PNG, JPEG, WebP or SVG picture.');
    if (kind === 'png' && pngAnimated(bytes)) return no('It is animated, and only still images can be a logo.');
    if (kind === 'webp' && webpAnimated(bytes)) return no('It is animated, and only still images can be a logo.');
    if (kind === 'svg' && bytes.length > 2 * 1024 * 1024) return no('It is an SVG larger than 2 MB.');
    return { ok: true, kind };
  }
  // The second check, once the picture is decoded.
  function sizeOk(w, h) {
    if (!(w >= LIMIT.minSide && h >= LIMIT.minSide)) return { ok: false, reason: `It is smaller than ${LIMIT.minSide} by ${LIMIT.minSide} pixels.` };
    if (w > LIMIT.side || h > LIMIT.side) return { ok: false, reason: `It is larger than ${LIMIT.side} by ${LIMIT.side} pixels.` };
    return { ok: true };
  }
  // Where the picture goes in the square master: the whole picture, centred, keeping its shape.
  function containRect(w, h, side = MASTER) {
    const s = Math.min(side / w, side / h);
    const dw = Math.round(w * s), dh = Math.round(h * s);
    return { x: Math.round((side - dw) / 2), y: Math.round((side - dh) / 2), w: dw, h: dh };
  }
  // How much the picture changes when it is drawn very small: the mean difference per colour
  // channel between two RGBA pixel lists of the same size, from 0 to 255.
  function difference(a, b) {
    if (!a || !b || a.length !== b.length || !a.length) return 0;
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      const wa = a[i + 3] / 255, wb = b[i + 3] / 255;
      for (let c = 0; c < 3; c++) sum += Math.abs(a[i + c] * wa - b[i + c] * wb);
      sum += Math.abs(a[i + 3] - b[i + 3]);
    }
    return sum / a.length;
  }
  const LOSS = 9;
  const lossy = (diff) => diff > LOSS;
  function sizeLabel(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} bytes`;
  }

  return {
    PRESETS, FITS, BACKGROUNDS, SIZES, MASTER, DEFAULT, LIMIT, LOSS,
    presetById, settingsOk, imageOk, nameOk, clean, isDefault, same, transform, radius, backgroundFill, displayName,
    sniff, pngAnimated, webpAnimated, gifFrames, inspect, sizeOk, containRect, difference, lossy, sizeLabel,
  };
});
