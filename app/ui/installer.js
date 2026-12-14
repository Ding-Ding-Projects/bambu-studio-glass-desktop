// The Installer studio page: the payload folder (names and sizes) in a searchable tree, the setup flow
// with a live, editable preview of each page, the installer formats with the toolchains found on this
// PC, and a build that runs here, writes a GitHub Actions workflow, or runs inside a test machine.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const IN = window.BSG_INSTALLER;
  const el = Kit.el;
  const api = window.bsg && window.bsg.installer;
  const root = document.getElementById('ws-installer');
  if (!root || !api || !IN) return;

  const FMT = {
    inno: { name: 'Inno Setup', tool: 'inno' }, nsis: { name: 'NSIS', tool: 'nsis' }, wix: { name: 'WiX MSI', tool: 'wix' },
    squirrel: { name: 'Squirrel.Windows', tool: 'squirrel' }, sevenzip: { name: '7-Zip self-extractor', tool: 'sevenzip' },
    portable: { name: 'Portable zip', tool: '' }, msix: { name: 'MSIX', tool: 'makeappx' },
  };
  const ORDER = Object.keys(FMT);
  const SCRIPTS = new Set(['inno', 'nsis', 'wix']);
  const PAGE_ICON = { welcome: 'info', licence: 'book', folder: 'folder', shortcuts: 'pin', ready: 'check', installing: 'download', finish: 'spark' };
  const st = { v: null, page: 'folder', open: new Set(), build: null, loaded: false, err: '' };
  const put = (node, ...kids) => { node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const motion = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mb = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${Math.round(n / 1024 ** 2)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
  const plan = () => st.v.plan;
  const pay = () => st.v.payload;
  const model = () => IN.defaults({ ...plan().m, files: pay() ? pay().files : [] });
  const sw = (on, label, onChange, disabled) => {
    const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: !!on, disabled: !!disabled });
    input.addEventListener('change', () => onChange(input.checked));
    return el('span', { class: 'g-switch' }, input, el('span'));
  };
  const seg = (label, items, cur, pick) => el('div', { class: 'g-seg g-is-seg', role: 'group', 'aria-label': label },
    items.map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(cur === v), onclick: () => pick(v) }, cur === v ? Kit.icon('check', 14) : null, t)));
  async function apply(r) {
    if (!r.ok) { Kit.toast(r.error, { error: true }); return false; }
    st.v = r; draw(); return true;
  }
  let saveT = 0; let pendingM = {};
  // Text fields save after a pause and redraw only what reads them, so typing keeps its place.
  const saveM = (patch) => {
    Object.assign(plan().m, patch); pendingM = { ...pendingM, ...patch };
    clearTimeout(saveT);
    saveT = setTimeout(async () => { const p = pendingM; pendingM = {}; const r = await api.set({ m: p }); if (r.ok) { st.v = { ...r, plan: { ...r.plan, m: { ...r.plan.m, ...pendingM } } }; drawTop(); drawRight(); } }, 350);
    drawTop(); drawRight();
  };

  // ---------- Top ----------
  const top = el('section', { class: 'g-glass g-is-top', dataset: { g: 'panel' } });
  function drawTop() {
    if (!st.v) return;
    const p = plan();
    top.replaceChildren();
    put(top,
      el('div', { class: 'g-is-title' }, el('h1', { text: 'Installer studio' }),
        el('p', { class: 'g-cap', text: `${p.m.name} ${p.m.version}, one project for every installer format.` }),
        el('button', { type: 'button', class: 'g-btn is-tonal g-is-details', onclick: details }, Kit.icon('edit', 16), 'App details')),
      el('div', { class: 'g-is-pick' }, el('span', { class: 'g-is-lab', text: 'Build on' }),
        seg('Build on', [['pc', 'This PC'], ['github', 'GitHub Actions'], ['vm', 'Test machine']], p.buildOn, async (v) => apply(await api.set({ buildOn: v })))),
      el('div', { class: 'g-is-pick' }, el('span', { class: 'g-is-lab', text: 'Signing' }),
        seg('Signing', [['off', 'Unsigned'], ['on', 'Signed']], p.signing.on ? 'on' : 'off', async (v) => apply(await api.set({ signing: { on: v === 'on' } })))));
  }

  // ---------- Left: the payload ----------
  const left = el('section', { class: 'g-glass g-is-col g-is-pay', dataset: { g: 'panel' } });
  const find = Kit.search({ label: 'Search the payload', placeholder: 'Search the payload', onChange: () => drawTree() });
  const tree = el('div', { class: 'g-is-tree', role: 'tree', 'aria-label': 'Payload' });
  // Folders and their sizes from the flat list of files.
  function nodes() {
    const rootN = { kids: new Map(), size: 0 };
    for (const f of pay().files) {
      let n = rootN; const parts = f.path.split('/');
      parts.forEach((part, i) => {
        n.size += f.size;
        if (!n.kids.has(part)) n.kids.set(part, { name: part, path: parts.slice(0, i + 1).join('/'), kids: new Map(), size: 0, file: i === parts.length - 1 });
        n = n.kids.get(part);
      });
      n.size += f.size;
    }
    return rootN;
  }
  function drawTree() {
    tree.replaceChildren();
    if (!pay() || !pay().files.length) return;
    const mt = find.matcher();
    if (!mt.empty) {
      const hits = pay().files.filter((f) => mt.test(f.path)).slice(0, 200);
      if (!hits.length) tree.append(el('p', { class: 'g-cap g-is-none', text: 'No file in the payload matches.' }));
      hits.forEach((f) => tree.append(row({ name: f.path.replace(/\//g, '\\'), size: f.size, file: true, path: f.path }, 0)));
      return;
    }
    const walk = (n, depth) => {
      const kids = [...n.kids.values()].sort((a, b) => (a.file - b.file) || a.name.localeCompare(b.name));
      for (const k of kids) {
        tree.append(row(k, depth));
        if (!k.file && st.open.has(k.path)) walk(k, depth + 1);
      }
    };
    walk(nodes(), 0);
  }
  function row(k, depth) {
    const open = st.open.has(k.path);
    const r = el('button', { type: 'button', class: `g-is-node${k.file ? '' : ' is-dir'}${open ? ' is-open' : ''}`, role: 'treeitem', 'aria-expanded': k.file ? null : String(open),
      onclick: () => { if (k.file) return; if (open) st.open.delete(k.path); else st.open.add(k.path); drawTree(); } },
    el('span', { class: 'g-is-dot' }), el('b', { text: k.file ? k.name : `${k.name}\\` }), el('span', { class: 'g-is-size', text: mb(k.size) }));
    r.style.setProperty('--d', depth);
    if (k.path === plan().m.exe) r.append(el('span', { class: 'g-chip is-ok', text: 'Starts' }));
    return r;
  }
  function drawLeft() {
    const p = pay();
    left.replaceChildren();
    const head = el('div', { class: 'g-is-head' },
      el('div', { class: 'g-grow' }, el('h2', { text: 'Payload' }),
        el('p', { class: 'g-cap', text: p && p.files.length ? `What the installer puts on the PC. ${mb(p.bytes)} in ${p.count.toLocaleString('en')} files.` : 'What the installer puts on the PC.' })),
      el('button', { type: 'button', class: 'g-btn is-icon', title: 'Pick another folder', 'aria-label': 'Pick another folder', onclick: () => pickPayload() }, Kit.icon('folder', 18)));
    if (!p || !p.files.length) {
      put(left, head, el('div', { class: 'g-is-empty' },
        el('span', { class: 'g-is-orb' }, Kit.icon('box', 34)),
        el('h3', { text: p && p.error ? 'That folder could not be read' : 'Pick the built app' }),
        el('p', { class: 'g-cap', text: p && p.error ? p.error : 'The folder of files the installer puts on the PC, such as a dist folder. Only names and sizes are read until you build.' }),
        st.v.fromApp ? el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => pickPayload('app') }, Kit.icon('download', 16), 'Start from this app') : null,
        el('button', { type: 'button', class: st.v.fromApp ? 'g-btn is-tonal' : 'g-btn is-filled', dataset: st.v.fromApp ? {} : { g: 'cta' }, onclick: () => pickPayload() }, Kit.icon('folder', 16), 'Pick a folder')));
      return;
    }
    put(left, head, find.el, tree,
      el('div', { class: 'g-is-foot' },
        el('button', { type: 'button', class: 'g-btn is-tonal g-is-wide', onclick: openAsDisk }, Kit.icon('disk', 16), 'Open as a virtual disk'),
        el('p', { class: 'g-cap', text: 'Packs the payload into a VHDX on the Virtual disks page, ready to attach and edit in File Explorer.' })));
    drawTree();
  }
  async function pickPayload(given) {
    const r = await api.pickPayload(given);
    if (await apply(r) && pay()) { st.open = new Set(); Kit.toast(`${pay().count.toLocaleString('en')} files read from ${pay().dir.split(/[\\/]/).pop()}.`); }
  }
  function openAsDisk() {
    if (!ui.vdisks || !pay()) return;
    ui.showWorkspace('vdisks');
    ui.vdisks.setPack([pay().dir]);
  }

  // ---------- Centre: the setup flow ----------
  const centre = el('section', { class: 'g-glass g-is-col g-is-flow', dataset: { g: 'panel' } });
  function drawCentre() {
    const m = model();
    const shown = IN.PAGES.filter((p) => m.pages[p.id].show).length;
    const list = el('ol', { class: 'g-is-pages' }, IN.PAGES.map((p, i) => {
      const on = m.pages[p.id].show;
      return el('li', {}, el('button', { type: 'button', class: `g-is-pg${st.page === p.id ? ' is-sel' : ''}${on ? '' : ' is-off'}`, 'aria-pressed': String(st.page === p.id), onclick: () => { st.page = p.id; drawCentre(); } },
        el('span', { class: 'g-is-num', text: String(i + 1) }), el('b', { text: p.label }), on ? null : el('span', { class: 'g-cap', text: 'Hidden' })));
    }));
    const page = IN.PAGES.find((p) => p.id === st.page);
    const pg = m.pages[page.id];
    const idx = IN.PAGES.indexOf(page);
    // Shows the words as Setup will, with {name} and the rest filled in; a click shows the template to edit.
    const editable = (node, key) => {
      node.value = IN.fill(pg[key], m);
      node.addEventListener('focus', () => { node.value = plan().m.pages[page.id][key]; });
      node.addEventListener('blur', () => { node.value = IN.fill(plan().m.pages[page.id][key], model()); });
      node.addEventListener('input', () => setPage({ [key]: node.value }));
      return node;
    };
    const headIn = editable(el('textarea', { rows: IN.fill(pg.head, m).length > 26 ? 2 : 1, class: 'g-is-phead', title: 'Click to edit. {name}, {version} and {dir} are filled in.', 'aria-label': 'Page heading', maxLength: 200 }), 'head');
    const textIn = editable(el('textarea', { class: 'g-is-ptext', rows: 2, title: 'Click to edit. {name}, {version} and {dir} are filled in.', 'aria-label': 'Page words', maxLength: 2000 }), 'text');
    const pv = el('div', { class: `g-is-win${pg.show ? '' : ' is-hidden'}`, role: 'region', 'aria-label': `${page.label} page preview` },
      el('div', { class: 'g-is-winbar' }, el('span', { class: 'g-is-appdot' }), el('b', { text: `${m.name} Setup` }), el('span', { class: 'g-grow' }), Kit.icon('x', 14)),
      el('div', { class: 'g-is-winbody' }, headIn, textIn, pageBody(page.id, m)),
      el('div', { class: 'g-is-winfoot' },
        el('button', { type: 'button', class: 'g-btn is-tonal g-is-small', disabled: idx === 0, onclick: () => { st.page = IN.PAGES[idx - 1].id; drawCentre(); } }, 'Back'),
        el('button', { type: 'button', class: 'g-btn is-filled g-is-small', disabled: idx === IN.PAGES.length - 1, onclick: () => { st.page = IN.PAGES[idx + 1].id; drawCentre(); } }, idx === IN.PAGES.length - 2 ? 'Finish' : 'Next')));
    centre.replaceChildren();
    put(centre,
      el('div', { class: 'g-is-head' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Setup flow' }), el('p', { class: 'g-cap', text: 'Click a page to preview and edit it.' })),
        el('span', { class: 'g-chip', text: `${shown} of ${IN.PAGES.length} pages shown` })),
      el('div', { class: 'g-is-flowbody' }, el('div', { class: 'g-is-line' }, list), pv),
      el('div', { class: 'g-is-show' },
        el('div', { class: 'g-grow' }, el('b', { text: 'Show this page' }),
          el('span', { class: 'g-cap', text: page.fixed ? 'Installing always shows: it is where the files are copied.' : `Hidden pages keep their defaults and are skipped. ${pg.head === page.head && pg.text === page.text ? 'Words from the setup flow template.' : 'Your own words.'}` })),
        pg.head !== page.head || pg.text !== page.text ? el('button', { type: 'button', class: 'g-btn is-tonal g-is-small', onclick: () => { setPage({ head: page.head, text: page.text }); drawCentre(); } }, Kit.icon('undo', 14), 'Template words') : null,
        sw(pg.show, 'Show this page', async (on) => { await setPages({ [page.id]: { ...pg, show: on } }); drawCentre(); }, page.fixed)));
  }
  async function setPages(pages) { plan().m.pages = { ...plan().m.pages, ...pages }; const r = await api.set({ m: { pages } }); if (r.ok) { st.v = r; drawRight(); } }
  function setPage(patch) {
    const id = st.page;
    const next = { ...plan().m.pages[id], ...patch };
    saveM({ pages: { ...plan().m.pages, [id]: next } });
  }
  const opt = (key, label) => el('label', { class: 'g-is-opt' },
    sw(plan().m.options[key], label, (on) => { saveM({ options: { ...plan().m.options, [key]: on } }); }), el('span', { text: label }));
  function pageBody(id, m) {
    if (id === 'licence') {
      return el('div', { class: 'g-is-lic' },
        el('pre', { class: 'g-is-lictext', text: m.licence ? m.licence.slice(0, 3000) : 'No licence text yet.' }),
        el('div', { class: 'g-is-row' }, el('span', { class: 'g-cap', text: m.licence ? `${m.licence.length.toLocaleString('en')} characters` : 'Add a licence, or hide this page.' }),
          el('button', { type: 'button', class: 'g-btn is-tonal g-is-small', onclick: async () => { if (await apply(await api.pickLicence())) drawCentre(); } }, Kit.icon('book', 14), 'Load licence file')));
    }
    if (id === 'folder') {
      return el('div', { class: 'g-is-fold' }, el('code', { class: 'g-is-path', text: IN.installDirShown(m) }),
        seg('Who it installs for', [['user', 'Just me'], ['machine', 'Everyone']], m.scope, (v) => { saveM({ scope: v }); drawCentre(); }),
        el('p', { class: 'g-cap', text: m.scope === 'user' ? 'Per-user install, no administrator rights needed.' : 'Installs for everyone and asks for administrator rights.' }));
    }
    if (id === 'shortcuts') {
      const exes = (pay() ? pay().files : []).filter((f) => /\.exe$/i.test(f.path));
      const pick = el('select', { 'aria-label': 'Program the shortcuts start', onchange: () => saveM({ exe: pick.value }) },
        exes.length ? exes.map((f) => el('option', { value: f.path, text: f.path.replace(/\//g, '\\'), selected: f.path === m.exe })) : el('option', { value: '', text: 'No program in the payload yet' }));
      const box = el('div', { class: 'g-is-opts' }, el('label', { class: 'g-is-exe' }, el('span', { class: 'g-cap', text: 'Program the shortcuts start' }), pick),
        opt('desktop', 'Desktop shortcut'), opt('startMenu', 'Start menu folder'), opt('path', 'Add to PATH'));
      requestAnimationFrame(() => Kit.enhance(box));
      return box;
    }
    if (id === 'ready') {
      return el('dl', { class: 'g-is-sum' },
        el('dt', { text: 'Folder' }), el('dd', { text: IN.installDirShown(m) }),
        el('dt', { text: 'Files' }), el('dd', { text: pay() ? `${pay().count.toLocaleString('en')}, ${mb(pay().bytes)}` : 'None yet' }),
        el('dt', { text: 'Shortcuts' }), el('dd', { text: [m.options.desktop && 'Desktop', m.options.startMenu && 'Start menu'].filter(Boolean).join(' and ') || 'None' }));
    }
    if (id === 'installing') return el('div', { class: 'g-is-prog' }, el('span', { class: 'g-is-bar' }, el('i')), el('span', { class: 'g-cap', text: m.exe ? `Copying ${m.exe.split('/').pop()}` : 'Copying the files' }));
    if (id === 'finish') return el('div', { class: 'g-is-opts' }, opt('run', `Start ${m.name} now`));
    return el('div', { class: 'g-is-welcome' }, el('span', { class: 'g-is-orb is-small' }, Kit.icon('download', 26)));
  }

  // ---------- Right: the formats ----------
  const right = el('section', { class: 'g-glass g-is-col g-is-out', dataset: { g: 'panel' } });
  const ffind = Kit.search({ label: 'Search formats', placeholder: 'Search formats', onChange: () => drawRight() });
  function toolLine(id) {
    const t = st.v.tools[FMT[id].tool];
    if (id === 'portable') return { text: 'Built in, no toolchain', tone: '' };
    if (id === 'msix') return { text: t && t.found ? 'Needs a signing certificate and package manifest, not offered yet' : 'Needs the Windows SDK, not found on this PC', tone: 'off' };
    if (id === 'squirrel' && !(st.v.tools.squirrel.found && st.v.tools.nuget.found)) return { text: 'NuGet and Squirrel.exe not found, writes the .nuspec', tone: 'warn' };
    if (!t || !t.found) return { text: SCRIPTS.has(id) ? `${t ? t.label : FMT[id].name} not found here, writes the script` : `${t ? t.label : FMT[id].name} not found on this PC`, tone: SCRIPTS.has(id) ? 'warn' : 'off' };
    if (id === 'sevenzip' && !t.sfx) return { text: `7-Zip ${t.version}, but 7z.sfx is missing`, tone: 'warn' };
    return t.pinned ? { text: `${t.label} ${t.version || ''}, pinned`, tone: 'ok' } : { text: `${t.label} ${t.version} found, pinned ${t.pin}`, tone: 'warn' };
  }
  const usable = (id) => {
    if (id === 'msix') return false;
    if (st.v.plan.buildOn !== 'pc') return SCRIPTS.has(id);
    if (id === 'sevenzip') return !!(st.v.tools.sevenzip.found && st.v.tools.sevenzip.sfx);
    return true;
  };
  const chosen = () => ORDER.filter((id) => plan().formats[id] && usable(id));
  function problems() {
    const m = model();
    const out = [];
    for (const id of chosen().filter((x) => SCRIPTS.has(x))) for (const p of IN.check(m, id)) if (p.level === 'error' && !out.some((o) => o.text === p.text)) out.push(p);
    if (plan().signing.on && !/^[0-9A-F]{40}$/i.test(plan().signing.thumb)) out.push({ field: 'thumb', text: 'Signed needs the thumbprint of a certificate in your Windows store.' });
    if (plan().buildOn === 'vm' && !st.v.vms.some((x) => x.id === plan().vm)) out.push({ field: 'vm', text: st.v.vms.length ? 'Pick the test machine to build in.' : 'Make a Windows test machine first, on the Test machines page.' });
    return out;
  }
  function drawRight() {
    if (!st.v) return;
    const mt = ffind.matcher();
    const list = el('div', { class: 'g-is-fmts' });
    for (const id of ORDER) {
      const line = toolLine(id);
      if (!mt.empty && !mt.test(`${FMT[id].name} ${line.text}`)) continue;
      const can = usable(id);
      list.append(el('div', { class: `g-is-fmt${can ? '' : ' is-off'}${line.tone ? ` is-${line.tone}` : ''}` },
        el('div', { class: 'g-grow' }, el('b', { text: FMT[id].name }), el('span', { class: 'g-cap', text: can || id === 'msix' ? line.text : plan().buildOn === 'pc' ? line.text : 'Built on this PC only' })),
        id === 'msix' ? el('span', { class: 'g-chip is-warn', text: 'Unavailable' }) : sw(plan().formats[id] && can, `Build ${FMT[id].name}`, async (on) => apply(await api.set({ formats: { [id]: on } })), !can)));
    }
    const n = chosen().length;
    const probs = st.v.payload && st.v.payload.files.length ? problems() : [{ field: 'payload', text: 'Pick the folder of files to install.' }];
    const where = whereBox();
    const label = plan().buildOn === 'github' ? `Write ${n} script${n === 1 ? '' : 's'} and the workflow` : plan().buildOn === 'vm' ? `Build ${n} in the test machine` : `Build ${n} installer${n === 1 ? '' : 's'}`;
    right.replaceChildren();
    put(right,
      el('div', { class: 'g-is-head' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Output formats' }), el('p', { class: 'g-cap', text: 'Toolchains found on this PC, checked against their pins.' })),
        el('button', { type: 'button', class: 'g-btn is-icon', title: 'Look for the tools again', 'aria-label': 'Look for the tools again', onclick: async () => { if (await apply(await api.state(true))) Kit.toast('Looked for the tools again.'); } }, Kit.icon('refresh', 18))),
      ffind.el, list,
      el('div', { class: 'g-is-foot' }, where,
        probs.length ? el('ul', { class: 'g-is-probs' }, probs.slice(0, 3).map((p) => el('li', {}, Kit.icon('warn', 14), el('span', { text: p.text })))) : null,
        el('p', { class: 'g-cap', text: plan().signing.on ? 'Signed with your certificate, without a timestamp. Windows trusts it as far as it trusts the certificate.' : 'Unsigned is the default and always allowed. Windows may warn people who run it.' }),
        el('button', { type: 'button', class: 'g-btn is-filled g-is-wide g-is-go', dataset: { g: 'cta' }, disabled: !!probs.length || !n || !!(st.build && !st.build.done), onclick: build }, Kit.icon('spark', 18), label)));
    requestAnimationFrame(() => Kit.enhance(where));
  }
  function whereBox() {
    const p = plan();
    const box = el('div', { class: 'g-is-where' });
    if (p.signing.on) {
      const thumb = el('input', { type: 'text', class: 'g-field', value: p.signing.thumb, placeholder: 'Certificate thumbprint, 40 characters', 'aria-label': 'Certificate thumbprint', maxLength: 59, spellcheck: false });
      thumb.addEventListener('change', async () => apply(await api.set({ signing: { on: true, thumb: thumb.value } })));
      box.append(el('label', { class: 'g-is-field' }, el('span', { class: 'g-cap', text: st.v.tools.signtool.found ? `SignTool ${st.v.tools.signtool.version} signs with this certificate from your Windows store` : 'SignTool was not found, so the installers stay unsigned' }), thumb));
    }
    if (p.buildOn === 'pc') {
      box.append(el('div', { class: 'g-is-row' }, el('span', { class: 'g-cap', text: `Goes to ${(p.out || st.v.outDefault || 'a folder beside the payload').split(/[\\/]/).slice(-2).join('\\')}` }),
        el('button', { type: 'button', class: 'g-btn is-tonal g-is-small', onclick: async () => apply(await api.pickOut()) }, Kit.icon('folder', 14), 'Change')));
    } else if (p.buildOn === 'github') {
      box.append(el('p', { class: 'g-cap', text: 'Writes the scripts and build-installers.yml. Commit them with the payload; GitHub builds on its Windows runner when you start the workflow.' }));
    } else {
      const pick = el('select', { 'aria-label': 'Test machine', onchange: async () => apply(await api.set({ vm: pick.value })) },
        el('option', { value: '', text: st.v.vms.length ? 'Pick a test machine' : 'No Windows test machine made here' }),
        st.v.vms.map((x) => el('option', { value: x.id, text: `${x.name}${x.running ? '' : ', off'}`, selected: x.id === p.vm })));
      box.append(el('label', { class: 'g-is-field' }, el('span', { class: 'g-cap', text: 'Copies the payload and scripts in and runs the tools installed there' }), pick));
    }
    return box;
  }

  // ---------- App details ----------
  async function details() {
    const m = plan().m;
    const f = (label, key, attrs = {}) => { const i = el('input', { type: 'text', class: 'g-field', value: m[key] || '', 'aria-label': label, ...attrs }); return [i, el('label', { class: 'g-is-dlg' }, el('span', { text: label }), i)]; };
    const [name, nameL] = f('Name', 'name', { maxLength: 120 });
    const [ver, verL] = f('Version', 'version', { maxLength: 23 });
    const [pub, pubL] = f('Publisher', 'publisher', { maxLength: 120 });
    const [url, urlL] = f('Web address', 'url', { maxLength: 400, placeholder: 'https://' });
    const [fold, foldL] = f('Install folder name', 'folder', { maxLength: 120 });
    const [out, outL] = f('Setup file name', 'output', { maxLength: 80 });
    const [id, idL] = f('App id', 'id', { maxLength: 36, spellcheck: false });
    const ok = await Kit.dialog({ title: 'App details', body: [
      el('p', { text: 'These go into every installer: the name in Apps and features, the folder and the id that updates use.' }),
      el('div', { class: 'g-is-dlggrid' }, nameL, verL, pubL, urlL, foldL, outL, idL,
        el('button', { type: 'button', class: 'g-btn is-tonal g-is-small', onclick: () => { id.value = IN.guidFrom(`${name.value}|${Date.now()}`); } }, Kit.icon('refresh', 14), 'New id')),
      el('p', { class: 'g-cap', text: 'Keep the app id the same from one version to the next, or Windows treats the update as a different app.' }),
    ], actions: [{ label: 'Cancel', value: false }, { label: 'Save', value: true, kind: 'filled', icon: 'check' }] });
    if (!ok) return;
    const r = await api.set({ m: { name: name.value.trim(), version: ver.value.trim(), publisher: pub.value.trim(), url: url.value.trim(), folder: fold.value.trim(), output: out.value.trim(), id: id.value.trim().toUpperCase() } });
    if (await apply(r)) {
      const sent = { version: ver.value.trim(), id: id.value.trim().toUpperCase(), output: out.value.trim() };
      const kept = Object.entries(sent).filter(([k, v]) => v && st.v.plan.m[k] !== v).map(([k]) => ({ version: 'version', id: 'app id', output: 'setup file name' }[k]));
      Kit.toast(kept.length ? `Saved, but the ${kept.join(' and ')} did not fit and kept the old value.` : 'App details saved.', kept.length ? { error: true } : undefined);
    }
  }

  // ---------- The build takeover ----------
  const take = el('div', { class: 'g-is-take', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Building installers' });
  async function askCred(name) {
    const user = el('input', { type: 'text', class: 'g-field', value: 'tester', 'aria-label': 'Account', autocomplete: 'off' });
    const pw = el('input', { type: 'password', class: 'g-field', 'aria-label': 'Password', autocomplete: 'current-password', 'data-autofocus': '' });
    const ok = await Kit.dialog({ title: `Sign in to ${name} to build there`, body: [
      el('p', { text: 'The guest tools copy the files in and run the build as this account. The password is used once and is not kept.' }),
      el('label', { class: 'g-is-dlg' }, el('span', { text: 'Account' }), user), el('label', { class: 'g-is-dlg' }, el('span', { text: 'Password' }), pw),
    ], actions: [{ label: 'Cancel', value: false }, { label: 'Go on', value: true, kind: 'filled', icon: 'key' }] });
    return ok && pw.value ? { user: user.value.trim() || 'tester', password: pw.value } : null;
  }
  async function build() {
    const ids = chosen();
    let cred = null;
    if (plan().buildOn === 'vm') { const vm = st.v.vms.find((x) => x.id === plan().vm); cred = await askCred(vm ? vm.name : 'the test machine'); if (!cred) return; }
    st.build = { n: (st.builds = (st.builds || 0) + 1), ids, steps: Object.fromEntries(ids.map((id) => [id, { state: 'wait', text: 'Waiting' }])), done: false, result: null, error: '' };
    drawTake(); drawRight();
    const r = await api.build(cred);
    st.build.done = true;
    if (!r.ok) st.build.error = r.error;
    else { st.build.result = r; for (const x of r.results) st.build.steps[x.id] = { ...st.build.steps[x.id], ...x }; }
    drawTake(); drawRight();
    const bad = !r.ok || Object.values(st.build.steps).some((s) => s.state === 'fail');
    const card = take.querySelector('.g-is-takecard');
    if (bad && card && motion()) { card.classList.remove('is-shake'); void card.offsetWidth; card.classList.add('is-shake'); }
    if (!bad && motion() && card) { const b = card.getBoundingClientRect(); requestAnimationFrame(() => Kit.celebrate(b.left + b.width / 2, b.top + 90)); }
  }
  api.onStep((s) => {
    if (!st.build || !st.build.steps[s.id]) return;
    st.build.steps[s.id] = { ...st.build.steps[s.id], ...s };
    drawTake();
  });
  const STATE = { wait: ['Waiting', ''], working: ['Working', 'is-now'], done: ['Done', 'is-ok'], script: ['Script written', 'is-ok'], skip: ['Skipped', 'is-off'], fail: ['Failed', 'is-bad'] };
  function drawTake() {
    const b = st.build;
    if (!b) { take.hidden = true; return; }
    take.hidden = false;
    const fills = Object.values(b.steps).filter((s) => !['wait', 'working'].includes(s.state)).length;
    const anyBad = !!b.error || Object.values(b.steps).some((s) => s.state === 'fail');
    const head = !b.done ? `Building ${b.ids.length} installer${b.ids.length === 1 ? '' : 's'}` : anyBad ? 'Some installers did not build' : plan().buildOn === 'github' ? 'Scripts and workflow written' : 'Installers ready';
    const bars = b.ids.map((id, i) => {
      const s = b.steps[id];
      const [word, cls] = STATE[s.state] || STATE.wait;
      const f = s.state === 'working' ? (s.f || 0) : s.state === 'wait' ? 0 : 1;
      const li = el('li', { class: `g-is-tbar ${cls}` });
      li.style.setProperty('--i', i);
      return put(li,
        el('div', { class: 'g-is-trow' }, el('b', { text: FMT[id].name }), el('span', { class: 'g-cap g-grow', text: s.text }), s.size ? el('span', { class: 'g-cap', text: mb(s.size) }) : null, el('span', { class: `g-chip ${cls}`, text: word }),
          s.file ? el('button', { type: 'button', class: 'g-btn is-icon g-is-small', title: 'Show in its folder', 'aria-label': `Show the ${FMT[id].name} file in its folder`, onclick: () => api.show(s.file) }, Kit.icon('folder', 14)) : null),
        el('span', { class: `g-is-meter${s.state === 'working' && !s.f ? ' is-flow' : ''}` }, el('i', { style: { transform: `scaleX(${f})` } })));
    });
    // The card and its rocket are made once per build and kept, so the launch and the rings do not
    // start again on every step; only the words, bars and buttons are drawn again.
    let card = take.querySelector('.g-is-takecard');
    if (!card || card.dataset.build !== String(b.n)) {
      const rocket = el('div', { class: 'g-is-rocket' }, el('span', { class: 'g-is-ring' }), el('span', { class: 'g-is-ring is-2' }), el('span', { class: 'g-is-ricon' }));
      card = el('div', { class: 'g-is-takecard g-glass is-fresh' }, rocket, el('div', { class: 'g-is-takebody' }));
      card.dataset.build = String(b.n);
      take.replaceChildren(card);
      setTimeout(() => card.classList.remove('is-fresh'), 1400);
    }
    card.classList.toggle('is-done', b.done); card.classList.toggle('is-bad', anyBad);
    const icon = b.done ? (anyBad ? 'warn' : 'check') : 'spark';
    const ric = card.querySelector('.g-is-ricon');
    if (ric.dataset.icon !== icon) { ric.dataset.icon = icon; ric.replaceChildren(Kit.icon(icon, 40)); }
    card.querySelector('.g-is-takebody').replaceChildren(...[
      el('h2', { text: head }),
      el('p', { class: 'g-cap', text: b.error || (b.done ? (b.result ? `In ${b.result.outDir}` : '') : `${fills} of ${b.ids.length} finished`) }),
      el('ol', { class: 'g-is-tbars' }, bars),
      b.done ? el('div', { class: 'g-is-takefoot' },
        b.result ? el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => api.show(b.result.outDir) }, Kit.icon('folder', 16), 'Open the folder') : null,
        el('button', { type: 'button', class: 'g-btn is-filled', 'data-autofocus': '', onclick: () => { st.build = null; drawTake(); drawRight(); } }, 'Close')) : null].filter(Boolean));
  }

  function draw() { drawTop(); drawLeft(); drawCentre(); drawRight(); }
  async function load(again) {
    const r = await api.state(again);
    st.loaded = true;
    if (!r.ok) { st.err = r.error; Kit.toast(r.error, { error: true }); return; }
    st.v = r; draw();
  }
  root.append(top, el('div', { class: 'g-is-cols' }, left, centre, right), take);
  new MutationObserver(() => { if (!root.hidden && !st.loaded) load(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  if (!root.hidden) load();

  ui.installer = { state: () => st, load, pickPayload, setPage: (id) => { st.page = id; drawCentre(); }, open: (p) => { st.open.add(p); drawTree(); }, details, build, search: (q) => { const i = find.el.querySelector('input'); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); drawTree(); } };
  ui.addCommand({ label: 'Installer studio', run: () => ui.showWorkspace('installer') });
  ui.addCommand({ label: 'Build the installers', run: () => { ui.showWorkspace('installer'); } });
})();
