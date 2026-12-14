// Publishing a project's printer and ink profiles to a forge (GitHub, GitLab or a Forgejo host such
// as Codeberg) under an account the person picks. Several accounts can be signed in at once; each
// token lives only in the system credential store under its own name. The route is Fork when the
// account's forge holds the source and a fork can carry the asked visibility, else Copy and push,
// which works everywhere, and the route taken is always reported with its reason. This file holds the
// rules, the real API calls and git commands each route makes, and the repository's files; nothing
// here talks to a network.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const PROVIDERS = {
    github: { label: 'GitHub', host: 'github.com', api: 'https://api.github.com', fork: true, vis: ['public', 'private'], orgVis: ['public', 'private'], enterpriseVis: ['public', 'private', 'internal'] },
    gitlab: { label: 'GitLab', host: 'gitlab.com', api: 'https://gitlab.com/api/v4', fork: true, vis: ['public', 'internal', 'private'], orgVis: ['public', 'internal', 'private'], enterpriseVis: ['public', 'internal', 'private'] },
    forgejo: { label: 'Codeberg', host: 'codeberg.org', api: 'https://codeberg.org/api/v1', fork: true, vis: ['public', 'private'], orgVis: ['public', 'private'], enterpriseVis: ['public', 'private'] },
  };
  // Where the profile library comes from: the repository a fork is made of.
  const SOURCE = { provider: 'github', owner: 'print-commons', name: 'glass-profiles', visibility: 'public', id: 482913 };
  const ACCOUNTS = [
    { id: 'gh-maker', provider: 'github', user: 'maker-one', orgs: [{ name: 'print-lab', enterprise: false }, { name: 'acme-fab', enterprise: true }], repos: { 'maker-one': ['hinge-profiles', 'glass-profiles-old'], 'print-lab': ['glass-profiles'], 'acme-fab': [] }, forks: ['print-lab'] },
    { id: 'gl-workshop', provider: 'gitlab', user: 'workshop-two', orgs: [{ name: 'bench-group', enterprise: false }], repos: { 'workshop-two': [], 'bench-group': ['ink-sets'] } },
    { id: 'cb-studio', provider: 'forgejo', user: 'studio-three', orgs: [], repos: { 'studio-three': ['notes'] } },
  ];
  const VIS_LABEL = { public: 'Public', private: 'Private', internal: 'Internal' };

  // The name the token is kept under in Windows Credential Manager; never in settings, a database or an export.
  const keyName = (a) => `bambu-studio-glass/forge/${PROVIDERS[a.provider].host}/${a.user}`;
  const ini = (a) => a.user.split(/[-_.]/).map((p) => p[0] || '').join('').slice(0, 2).toUpperCase();
  const owners = (a) => [{ name: a.user, kind: 'user', enterprise: false }, ...a.orgs.map((o) => ({ name: o.name, kind: 'org', enterprise: o.enterprise }))];
  function visibilities(a, ownerName) {
    const P = PROVIDERS[a.provider];
    const o = owners(a).find((x) => x.name === ownerName);
    if (!o) return [];
    return o.kind === 'user' ? P.vis : o.enterprise ? P.enterpriseVis : P.orgVis;
  }
  // Repository name rules of each forge.
  function checkName(provider, name) {
    const n = String(name || '');
    if (!n) return 'Give the repository a name.';
    if (n.length > 100) return 'Names can be 100 characters at most.';
    if (n === '.' || n === '..') return 'A name cannot be . or ..';
    if (/\.git$/i.test(n) || (provider === 'gitlab' && /\.atom$/i.test(n))) return `A name cannot end in ${/\.atom$/i.test(n) ? '.atom' : '.git'}.`;
    if (!/^[A-Za-z0-9._-]+$/.test(n)) return 'Use letters, digits, dots, dashes and underscores only.';
    if (provider === 'gitlab' && !/^[A-Za-z0-9_]/.test(n)) return 'GitLab names start with a letter, a digit or an underscore.';
    return '';
  }
  const taken = (a, owner, name) => (a.repos[owner] || []).some((r) => r.toLowerCase() === String(name).toLowerCase());

  // Which route a publish takes, and why. Asking for Fork is a wish: when a fork cannot be made the
  // copy is pushed instead and the reason is part of the report.
  function decide(a, req) {
    const P = PROVIDERS[a.provider];
    const bad = checkName(a.provider, req.name);
    if (bad) return { ok: false, title: 'The name cannot be used', reason: bad };
    if (taken(a, req.owner, req.name)) return { ok: false, title: `${req.owner}/${req.name} already exists`, reason: 'Pick another name, or another owner. Nothing is overwritten.' };
    if (!visibilities(a, req.owner).includes(req.visibility)) return { ok: false, title: `${VIS_LABEL[req.visibility] || req.visibility} is not offered here`, reason: `${P.label} offers ${visibilities(a, req.owner).map((v) => VIS_LABEL[v]).join(', ')} for ${req.owner}.` };
    if (req.route !== 'fork') return { ok: true, route: 'copy', reason: 'Copy and push was picked. It works on every forge.' };
    if (a.provider !== SOURCE.provider) return { ok: true, route: 'copy', reason: `The profiles come from ${PROVIDERS[SOURCE.provider].label}, so ${P.label} cannot fork them. A copy is pushed instead.` };
    if (req.visibility !== SOURCE.visibility && a.provider === 'github') return { ok: true, route: 'copy', reason: `A fork of a ${SOURCE.visibility} repository on GitHub stays ${SOURCE.visibility}, so a ${VIS_LABEL[req.visibility].toLowerCase()} copy is pushed instead.` };
    if ((a.forks || []).includes(req.owner)) return { ok: true, route: 'copy', reason: `${req.owner} already has a fork of ${SOURCE.owner}/${SOURCE.name}, and GitHub allows one, so a copy is pushed instead.` };
    return { ok: true, route: 'fork', reason: `${P.label} holds ${SOURCE.owner}/${SOURCE.name}, so it is forked and your changes are pushed on top.` };
  }

  // The real calls each route makes, in order. The token goes in the Authorization header from the
  // credential store and is never written in these lines.
  function calls(a, req, route) {
    const P = PROVIDERS[a.provider];
    const isOrg = req.owner !== a.user;
    const out = [];
    if (route === 'fork') {
      if (a.provider === 'github') out.push({ method: 'POST', url: `${P.api}/repos/${SOURCE.owner}/${SOURCE.name}/forks`, body: { ...(isOrg ? { organization: req.owner } : {}), name: req.name, default_branch_only: true } });
      else if (a.provider === 'gitlab') out.push({ method: 'POST', url: `${P.api}/projects/${encodeURIComponent(`${SOURCE.owner}/${SOURCE.name}`)}/fork`, body: { namespace_path: req.owner, name: req.name, path: req.name, visibility: req.visibility } });
      else out.push({ method: 'POST', url: `${P.api}/repos/${SOURCE.owner}/${SOURCE.name}/forks`, body: { ...(isOrg ? { organization: req.owner } : {}), name: req.name } });
    } else if (a.provider === 'github') {
      out.push({ method: 'POST', url: isOrg ? `${P.api}/orgs/${req.owner}/repos` : `${P.api}/user/repos`, body: { name: req.name, description: 'Printer and ink profiles shared from Bambu Studio Glass', ...(isOrg ? { visibility: req.visibility } : { private: req.visibility !== 'public' }), auto_init: false } });
    } else if (a.provider === 'gitlab') {
      out.push({ method: 'POST', url: `${P.api}/projects`, body: { name: req.name, path: req.name, ...(isOrg ? { namespace_path: req.owner } : {}), visibility: req.visibility, initialize_with_readme: false } });
    } else {
      out.push({ method: 'POST', url: isOrg ? `${P.api}/orgs/${req.owner}/repos` : `${P.api}/user/repos`, body: { name: req.name, private: req.visibility !== 'public', auto_init: false } });
    }
    out.push({ method: 'GET', url: a.provider === 'gitlab' ? `${P.api}/projects/${encodeURIComponent(`${req.owner}/${req.name}`)}` : `${P.api}/repos/${req.owner}/${req.name}`, body: null });
    return out;
  }
  const remote = (a, req) => `https://${PROVIDERS[a.provider].host}/${req.owner}/${req.name}.git`;
  function gitLines(a, req, route) {
    const url = remote(a, req);
    const lines = ['git init -b main', 'git add .', 'git commit -m "Share printer and ink profiles"'];
    if (route === 'fork') lines.push(`git remote add origin ${url}`, 'git fetch origin', 'git rebase origin/main');
    else lines.push(`git remote add origin ${url}`);
    lines.push(`git -c credential.helper=manager push -u origin main`);
    return lines;
  }

  // The repository's files: one profile per printer and per ink, and a README with their list.
  const PRINTERS = ['X1 Carbon', 'X1E', 'P1S', 'P1P', 'A1', 'A1 mini'];
  const INKS = ['PLA Basic', 'PLA Matte', 'PLA Silk', 'PETG HF', 'PETG Translucent', 'ABS', 'ASA', 'TPU 95A', 'PA6-CF', 'PC', 'PLA-CF', 'Support W'];
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function files(project) {
    const name = project || 'Hinge bracket set';
    const list = [];
    for (const p of PRINTERS) {
      for (const n of [0.4, 0.2].concat(p.includes('mini') ? [] : [0.6])) {
        list.push({ name: `printers/${slug(p)}-${String(n).replace('.', '')}.json`, data: JSON.stringify({ type: 'machine', name: `${p} ${n} nozzle`, nozzle_diameter: [n], printable_height: p.includes('mini') ? 180 : 250, retraction_length: [n < 0.4 ? 0.6 : 0.8], from: 'Bambu Studio Glass' }, null, 2) + '\n' });
      }
    }
    for (const i of INKS) {
      const t = { PLA: [190, 230, 60], PET: [230, 270, 70], ABS: [240, 280, 90], ASA: [240, 280, 90], TPU: [200, 240, 35], PA6: [260, 300, 100], PC: [260, 300, 110], Sup: [190, 240, 60] }[i.slice(0, 3)] || [200, 240, 60];
      list.push({ name: `inks/${slug(i)}.json`, data: JSON.stringify({ type: 'filament', name: `Glass ${i}`, nozzle_temperature_range_low: [t[0]], nozzle_temperature_range_high: [t[1]], hot_plate_temp: [t[2]], from: 'Bambu Studio Glass' }, null, 2) + '\n' });
    }
    list.push({ name: 'project.json', data: JSON.stringify({ project: name, printers: PRINTERS.length, inks: INKS.length }, null, 2) + '\n' });
    list.push({ name: 'LICENSE', data: 'These profiles are shared under CC0 1.0. Use them for anything.\n' });
    list.push({ name: '.gitattributes', data: '*.json text eol=lf\n' });
    list.push({ name: 'README.md', data: `# ${name}: printer and ink profiles\n\nShared from Bambu Studio Glass. Import a file with File > Import > Import configs.\n\n## Printers\n\n${list.filter((f) => f.name.startsWith('printers/')).map((f) => `- ${f.name}`).join('\n')}\n\n## Inks\n\n${list.filter((f) => f.name.startsWith('inks/')).map((f) => `- ${f.name}`).join('\n')}\n` });
    return list;
  }
  const size = (list) => list.reduce((n, f) => n + new TextEncoder().encode(f.data).length, 0);

  // A publish played through: the report always names the route and why.
  function publish(a, req, list) {
    const d = decide(a, req);
    if (!d.ok) return { ok: false, ...d };
    return { ok: true, route: d.route, reason: d.reason, calls: calls(a, req, d.route), git: gitLines(a, req, d.route), url: `https://${PROVIDERS[a.provider].host}/${req.owner}/${req.name}`, count: list.length, bytes: size(list) };
  }

  const api = { PROVIDERS, SOURCE, ACCOUNTS, VIS_LABEL, keyName, ini, owners, visibilities, checkName, taken, decide, calls, remote, gitLines, files, size, publish };
  if (typeof module === 'object' && module.exports) module.exports = api; else window.BSG_FORGE = Object.freeze(api);
})();
