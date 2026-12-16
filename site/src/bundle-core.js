// What the app carries inside its installer and how it finds each tool at run time, ported from the
// app's own lookups (app/engine.cjs, app/slicer.cjs, app/printer/rtsp-camera.cjs): an override in an
// environment variable first, then the copy in the install's resources folder, then the copies a
// developer build keeps. None of them downloads anything, so a missing copy is reported, never
// fetched. The build tools in build.manifest.json are the other side: they are fetched on the first
// build, checked against their SHA-256, and kept in the toolchain folder for every build after.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const RES = 'C:\\Users\\you\\AppData\\Local\\BambuStudioGlass\\app-0.1.0\\resources';
  const ASAR = `${RES}\\app.asar`;
  const TOOLCHAIN = '%LOCALAPPDATA%\\BambuStudioGlass\\toolchain';
  const join = (...p) => p.join('\\').replace(/\\{2,}/g, '\\');
  const up = (p) => p.replace(/\\[^\\]+$/, '');

  // Each tool: the variable that overrides it, the places looked in order, and what stops without it.
  const TOOLS = [
    {
      id: 'engine', name: 'Engine', file: 'bsg-engine.exe', env: 'BSG_ENGINE',
      uses: 'The app\'s own C++ engine, which every engine command runs, and the small slicer used when the full one is missing',
      places: () => [join(RES, 'engine', 'bsg-engine.exe'), join(ASAR, 'resources', 'engine', 'bsg-engine.exe'), join(up(ASAR), 'build', 'bsg-engine.exe'), join(up(ASAR), 'build', 'Release', 'bsg-engine.exe')],
      lost: 'Engine commands cannot run. Repair the install from Settings, Updates.',
    },
    {
      id: 'slicer', name: 'Slicing engine', file: 'bsg-slicer.exe', env: 'BSG_SLICER', also: 'with its resources\\profiles folder',
      uses: 'The full slicing engine, with its printer, process and Ink profiles',
      places: () => [join(RES, 'engine', 'slicer', 'bsg-slicer.exe'), join(ASAR, 'resources', 'engine', 'slicer', 'bsg-slicer.exe')],
      lost: 'Slicing falls back to the small engine, without the full profiles. Repair the install from Settings, Updates.',
    },
    {
      id: 'ffmpeg', name: 'Video decoder', file: 'ffmpeg.exe', env: 'BSG_FFMPEG',
      uses: 'The camera view of X1 and H2 printers, which send H.264 video. P1 and A1 cameras send pictures and need no decoder',
      places: () => [join(RES, 'engine', 'ffmpeg', 'ffmpeg.exe'), join(ASAR, 'resources', 'engine', 'ffmpeg', 'ffmpeg.exe')],
      lost: 'Camera view needs the bundled video decoder. Repair the install from Settings, Updates.',
    },
  ];

  // Where a tool is found: every place in order, each found, missing, or not looked at once found.
  function resolve(tool, opts = {}) {
    const missing = new Set(opts.missing || []);
    const envSet = (opts.env || {})[tool.env];
    const list = [];
    if (envSet) list.push({ path: envSet, kind: 'env', label: `${tool.env} is set` });
    tool.places().forEach((p, i) => list.push({ path: p, kind: i ? 'dev' : 'bundled', label: i ? 'Developer build copy' : 'Bundled copy' }));
    let found = null;
    const looked = list.map((k) => {
      if (found) return { ...k, res: 'skip' };
      const here = k.kind === 'env' ? !opts.envBroken : k.kind === 'bundled' ? !missing.has(tool.id) : false;
      if (here) found = k;
      return { ...k, res: here ? 'found' : 'missing' };
    });
    return { tool, looked, found, network: false, message: found ? `Uses the ${found.kind === 'env' ? 'copy named by ' + tool.env : found.kind === 'bundled' ? 'bundled copy' : 'developer copy'}. No network needed.` : tool.lost };
  }
  function resolveAll(opts) {
    const out = TOOLS.map((t) => resolve(t, opts));
    const eng = out.find((x) => x.tool.id === 'engine');
    const sl = out.find((x) => x.tool.id === 'slicer');
    if (!sl.found && !eng.found) sl.message = 'Slicing is unavailable: neither the full slicing engine nor the small engine is there. Repair the install from Settings, Updates.';
    return out;
  }

  // The build side, from build.manifest.json: fetched once, checked, kept.
  const BUILD = [
    { id: 'node', name: 'Node.js', version: '22.12.0', file: 'node-v22.12.0-win-x64.zip', host: 'nodejs.org', sha256: '2b8f2256382f97ad51e29ff71f702961af466c4616393f767455501e6aece9b8', check: 'node.exe' },
    { id: 'cmake', name: 'CMake', version: '4.5.1', file: 'cmake-4.5.1-windows-x86_64.zip', host: 'github.com', sha256: 'bfe6eadb245dc8213e0d3feea316b520cb2aae92f5667ffd76059ba6b05c430c', check: 'bin\\cmake.exe' },
    { id: 'gh', name: 'GitHub CLI', version: '2.63.2', file: 'gh_2.63.2_windows_amd64.zip', host: 'github.com', sha256: 'da7eaeb29cd9251cc477402681efc72ac2283ced94e63a69c1e3bc9aca99eb9b', check: 'bin\\gh.exe' },
    { id: 'slicer', name: 'Slicing engine', version: 'c97a7f6e-r18', file: 'bsg-slicer-windows-x64.zip', host: 'github.com', sha256: '2503ae5a768241dbf6511a3408064236251f9852c676149417fb69d252cc3313', check: 'bsg-slicer.exe' },
    { id: 'ffmpeg', name: 'Video decoder', version: '9.1', file: 'ffmpeg-9.1-essentials_build.zip', host: 'github.com', sha256: 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd', check: 'bin\\ffmpeg.exe' },
  ];
  // What the first build does for one tool: use the kept copy, fetch it, or stop and say why.
  function prepare(b, { network, kept }) {
    if (kept) return { b, state: 'ok', text: `Kept in ${TOOLCHAIN}. No download.` };
    if (!network) return { b, state: 'bad', text: `Not kept yet, and the network is off. Put ${b.file} in ${TOOLCHAIN}\\downloads, then build again.` };
    return { b, state: 'acc', text: `Fetched from ${b.host}, SHA-256 checked, then kept for next time.` };
  }

  const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const C = (typeof globalThis !== 'undefined' && globalThis.crypto) || null;
  // A file someone downloaded for an offline build: which pinned download it is, if any.
  async function identify(name, bytes) {
    const sum = hex(await C.subtle.digest('SHA-256', bytes));
    const byHash = BUILD.find((b) => b.sha256 === sum);
    const byName = BUILD.find((b) => b.file.toLowerCase() === String(name).toLowerCase());
    if (byHash) return { ok: true, sum, b: byHash, text: `${byHash.name} ${byHash.version}: matches the SHA-256 pinned in build.manifest.json.` };
    if (byName) return { ok: false, sum, b: byName, text: `Named like ${byName.name} ${byName.version}, but its SHA-256 is different, so the build would refuse it.` };
    return { ok: false, sum, b: null, text: 'Not one of the pinned downloads.' };
  }

  // Every file this page loaded, from the browser's own record: same site, or another site.
  function sameSite(entries, origin) {
    const files = entries.map((e) => {
      let host = '';
      try { host = new URL(e.name).origin; } catch { host = ''; }
      return { name: e.name.replace(origin, '').split('?')[0] || '/', own: host === origin || e.name.startsWith('data:') || e.name.startsWith('blob:'), bytes: e.encodedBodySize || e.transferSize || 0, type: e.initiatorType || 'other' };
    });
    return { files, others: files.filter((f) => !f.own).length };
  }

  const api = { RES, TOOLCHAIN, TOOLS, BUILD, resolve, resolveAll, prepare, identify, sameSite };
  if (typeof module === 'object' && module.exports) module.exports = api; else window.BSG_BUNDLE = Object.freeze(api);
})();
