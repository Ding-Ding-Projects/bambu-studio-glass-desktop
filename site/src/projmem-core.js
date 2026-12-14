// Rules for the page "Project memory folders": one folder per project under memory/projects, each
// with a scoped profile README, optional verified lessons and an optional private snapshot that the
// public mirror never carries. The layout check runs on a folder you pick or on the samples.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_PROJMEM = api;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  // Words that make a project note speak for every project, which only the shared rules may do
  const GLOBAL = /\b(every|all) (projects?|repositories|repos|workers?)\b|\bglobally\b|\bin any project\b/i;
  const SCOPE = /^(#{1,6}\s*scope\b|scope\s*:)/im;
  const NAME = /^[a-z0-9][a-z0-9._-]{0,62}$/;

  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/^\/+/, '');

  // Paths from a picked folder look like "memory/projects/name/README.md" or "projects/name/README.md"
  // or "name/README.md" when the projects folder itself was picked
  const folders = (files) => {
    const map = new Map();
    for (const f of files || []) {
      const parts = norm(f.path).split('/').filter(Boolean);
      const at = parts.lastIndexOf('projects');
      let rest;
      if (at >= 0 && at < parts.length - 1) rest = parts.slice(at + 1);
      else rest = parts.length > 2 ? parts.slice(1) : parts;
      if (rest.length < 2) continue;
      const name = rest[0];
      const inner = rest.slice(1).join('/');
      if (!map.has(name)) map.set(name, { name, files: [] });
      map.get(name).files.push({ path: inner, text: f.text ?? '', size: f.size ?? (f.text || '').length });
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name)).map((d) => {
      const readme = d.files.find((x) => x.path === 'README.md');
      const lessons = d.files.find((x) => x.path === 'lessons.md');
      const priv = d.files.filter((x) => x.path.startsWith('private/'));
      return { ...d, readme, lessons, priv };
    });
  };

  const isPrivate = (p) => /(^|\/)private\//.test(norm(p));
  const mirror = (files) => (files || []).filter((f) => !isPrivate(f.path));

  const check = (dirs, { mirrorView = false } = {}) => {
    const items = [
      { id: 'readme', label: 'Every folder has a scoped profile README', bad: dirs.filter((d) => !d.readme).map((d) => `${d.name} has no README.md`) },
      { id: 'scope', label: 'Each profile states its project scope', bad: dirs.filter((d) => d.readme && !SCOPE.test(d.readme.text)).map((d) => `${d.name}/README.md has no Scope heading or Scope: line`) },
      { id: 'global', label: 'No global worker behaviour in a project folder', bad: dirs.flatMap((d) => d.files.filter((f) => /\.md$/i.test(f.path) && GLOBAL.test(f.text)).map((f) => `${d.name}/${f.path}: "${f.text.match(GLOBAL)[0]}"`)) },
      { id: 'mirror', label: 'The public mirror holds no private snapshot', bad: mirrorView ? dirs.flatMap((d) => d.priv.map((f) => `${d.name}/${f.path} is in the mirror`)) : [] },
    ];
    const names = dirs.filter((d) => !NAME.test(d.name)).map((d) => `${d.name} is not a plain lower-case folder name`);
    if (names.length) items[0].bad = items[0].bad.concat(names);
    const out = items.map((x) => ({ ...x, ok: x.bad.length === 0 }));
    return { items: out, passed: out.filter((x) => x.ok).length, folders: dirs.length };
  };

  // A new project's folder, ready to add under memory/projects
  const newFolder = (name, scope, lessons = true) => {
    const n = String(name || '').trim().toLowerCase();
    if (!NAME.test(n)) return { ok: false, reason: 'Use a plain lower-case name: letters, digits, dots, dashes or underscores.' };
    const s = String(scope || '').trim() || 'What this project covers.';
    if (GLOBAL.test(s)) return { ok: false, reason: 'The scope speaks for every project. Keep it to this one.' };
    const title = n.replace(/[-_.]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const files = [{ path: `memory/projects/${n}/README.md`, text: `# ${title}\n\n## Scope\n\n${s}\n\nThis profile covers this project only. Shared rules live in the shared rules, not here.\n` }];
    if (lessons) files.push({ path: `memory/projects/${n}/lessons.md`, text: `# ${title}: lessons\n\nVerified methods only. Add a line once a method was tried and confirmed.\n` });
    return { ok: true, files };
  };

  const md = (title, scope, extra = '') => `# ${title}\n\n## Scope\n\n${scope}\n${extra}`;
  const SAMPLE = [
    { path: 'memory/projects/garden-planner/README.md', text: md('Garden planner', 'Planting calendar and bed layouts for one garden.') },
    { path: 'memory/projects/garden-planner/lessons.md', text: '# Lessons\n\n- Water the seed trays from below: tried twice, confirmed.\n' },
    { path: 'memory/projects/recipe-box/README.md', text: md('Recipe box', 'A personal recipe collection and its shopping lists.') },
    { path: 'memory/projects/label-maker/README.md', text: md('Label maker', 'Shelf labels printed for one workshop.') },
    { path: 'memory/projects/label-maker/lessons.md', text: '# Lessons\n\n- Print labels at 100 percent scale: confirmed on the workshop printer.\n' },
    { path: 'memory/projects/label-maker/private/snapshot.md', text: '# Snapshot\n\nKept with the repository. Never mirrored.\n' },
    { path: 'memory/projects/travel-notes/README.md', text: md('Travel notes', 'Packing lists and notes for one family trip.') },
  ];

  return { GLOBAL, SCOPE, NAME, folders, mirror, isPrivate, check, newFolder, SAMPLE };
});
