// SPDX-License-Identifier: AGPL-3.0-only
// A stand-in for the GitHub, GitLab and Forgejo REST calls that Publish to a forge makes, for the
// tests and the screenshots. Paths start with the forge kind: /github/user, /gitlab/projects ...
'use strict';
const http = require('http');

const TOKENS = { github: 'tok-gh', gitlab: 'tok-gl', forgejo: 'tok-fj' };
const USERS = { github: 'maker-one', gitlab: 'workshop-two', forgejo: 'studio-three' };

function standIn() {
  const repos = new Map();
  let nextId = 100;
  let nextSha = 1;
  const sha = () => `s${nextSha++}`;
  const key = (k, o, r) => `${k}:${o}/${r}`;
  const make = (k, o, r, { priv = true, files = {}, from = null } = {}) => {
    const rep = { id: nextId++, owner: o, name: r, private: priv, files: new Map(Object.entries(files).map(([p, d]) => [p, { data: d, sha: sha() }])), head: sha(), from, commits: 0 };
    repos.set(key(k, o, r), rep);
    return rep;
  };
  const view = (k, rep) => (k === 'gitlab'
    ? { id: rep.id, path_with_namespace: `${rep.owner}/${rep.name}`, default_branch: 'main', visibility: rep.private ? 'private' : 'public', web_url: `https://gitlab.test/${rep.owner}/${rep.name}`, import_status: 'finished' }
    : { full_name: `${rep.owner}/${rep.name}`, private: rep.private, default_branch: 'main', html_url: `https://${k}.test/${rep.owner}/${rep.name}` });
  const seen = [];
  const trees = new Map();
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const [, kind, ...rest] = req.url.split('?')[0].split('/');
      const p = '/' + rest.join('/');
      const q = new URL(req.url, 'http://x').searchParams;
      const b = body ? JSON.parse(body) : null;
      const send = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
      const auth = kind === 'github' ? req.headers.authorization === `Bearer ${TOKENS.github}` : kind === 'gitlab' ? req.headers['private-token'] === TOKENS.gitlab : req.headers.authorization === `token ${TOKENS.forgejo}`;
      seen.push({ kind, method: req.method, p, body: b });
      if (!auth) return send(401, { message: 'Bad credentials' });
      let m;
      if (p === '/user') return send(200, kind === 'gitlab' ? { username: USERS.gitlab } : { login: USERS[kind] });
      if (p === '/user/orgs') return send(200, kind === 'github' ? [{ login: 'print-lab' }] : []);
      if (p === '/groups') return send(200, [{ id: 7, full_path: 'bench-group' }]);
      if (kind === 'gitlab') {
        if ((m = /^\/projects\/([^/]+)$/.exec(p)) && req.method === 'GET') {
          const full = decodeURIComponent(m[1]);
          const rep = [...repos.entries()].find(([k2]) => k2 === `gitlab:${full}`);
          return rep ? send(200, view('gitlab', rep[1])) : send(404, { message: '404 Project Not Found' });
        }
        if (p === '/projects' && req.method === 'POST') {
          const owner = b.namespace_id === 7 ? 'bench-group' : USERS.gitlab;
          return send(201, view('gitlab', make('gitlab', owner, b.path, { priv: b.visibility !== 'public' })));
        }
        if ((m = /^\/projects\/([^/]+)\/fork$/.exec(p))) {
          const src = repos.get(`gitlab:${decodeURIComponent(m[1])}`);
          if (!src) return send(404, {});
          const files = Object.fromEntries([...src.files].map(([k2, v]) => [k2, v.data]));
          return send(201, view('gitlab', make('gitlab', b.namespace_path, b.path, { priv: b.visibility !== 'public', files, from: src })));
        }
        const byId = (id) => [...repos.values()].find((r) => r.id === Number(id));
        if ((m = /^\/projects\/(\d+)\/repository\/tree$/.exec(p))) {
          const rep = byId(m[1]);
          if (!rep.files.size) return send(404, { message: '404 Tree Not Found' });
          return send(200, Number(q.get('page')) > 1 ? [] : [...rep.files].map(([path2, f]) => ({ path: path2, type: 'blob', id: f.sha })));
        }
        if ((m = /^\/projects\/(\d+)\/repository\/commits$/.exec(p))) {
          const rep = byId(m[1]);
          for (const a of b.actions) {
            if (a.action === 'create' && rep.files.has(a.file_path)) return send(400, { message: 'A file with this name already exists' });
            if (a.action === 'update' && !rep.files.has(a.file_path)) return send(400, { message: 'A file with this name does not exist' });
          }
          for (const a of b.actions) rep.files.set(a.file_path, { data: a.content, sha: sha() });
          rep.commits++;
          return send(201, { id: sha() });
        }
        return send(404, {});
      }
      if ((m = /^\/repos\/([^/]+)\/([^/]+)$/.exec(p)) && req.method === 'GET') {
        const rep = repos.get(key(kind, m[1], m[2]));
        return rep ? send(200, view(kind, rep)) : send(404, { message: 'Not Found' });
      }
      if ((p === '/user/repos' || (m = /^\/orgs\/([^/]+)\/repos$/.exec(p))) && req.method === 'POST') {
        const owner = p === '/user/repos' ? USERS[kind] : m[1];
        if (repos.has(key(kind, owner, b.name))) return send(422, { message: 'name already exists on this account' });
        const files = b.auto_init ? { 'README.md': `# ${b.name}\n` } : {};
        return send(201, view(kind, make(kind, owner, b.name, { priv: !!b.private, files })));
      }
      if ((m = /^\/repos\/([^/]+)\/([^/]+)\/forks$/.exec(p))) {
        const src = repos.get(key(kind, m[1], m[2]));
        if (!src) return send(404, {});
        const files = Object.fromEntries([...src.files].map(([k2, v]) => [k2, v.data]));
        return send(202, view(kind, make(kind, b.organization || USERS[kind], b.name || src.name, { priv: src.private, files, from: src })));
      }
      if ((m = /^\/repos\/([^/]+)\/([^/]+)\/(.+)$/.exec(p))) {
        const rep = repos.get(key(kind, m[1], m[2]));
        if (!rep) return send(404, {});
        const tail = m[3];
        if (kind === 'github') {
          if (tail === 'git/ref/heads/main') return send(200, { object: { sha: rep.head } });
          if (tail.startsWith('git/commits/') && req.method === 'GET') return send(200, { tree: { sha: `t-${rep.head}` } });
          if (tail === 'git/trees') { const t = sha(); trees.set(t, b.tree); return send(201, { sha: t }); }
          if (tail === 'git/commits') { const c = sha(); trees.set(c, trees.get(b.tree)); if (String(b.parents) !== rep.head) return send(409, { message: 'not a fast forward' }); return send(201, { sha: c }); }
          if (tail === 'git/refs/heads/main' && req.method === 'PATCH') {
            for (const e of trees.get(b.sha)) rep.files.set(e.path, { data: e.content, sha: sha() });
            rep.head = b.sha; rep.commits++;
            return send(200, { object: { sha: b.sha } });
          }
        } else {
          if (tail === 'git/trees/main') return send(200, { tree: [...rep.files].map(([path2, f]) => ({ path: path2, type: 'blob', sha: f.sha })) });
          if (tail === 'contents' && req.method === 'POST') {
            for (const f of b.files) {
              const now = rep.files.get(f.path);
              if (f.operation === 'create' && now) return send(422, { message: 'repository file already exists' });
              if (f.operation === 'update' && (!now || now.sha !== f.sha)) return send(422, { message: 'sha does not match' });
            }
            for (const f of b.files) rep.files.set(f.path, { data: Buffer.from(f.content, 'base64').toString(), sha: sha() });
            rep.commits++;
            return send(201, { commit: { sha: sha() } });
          }
        }
      }
      send(404, { message: 'Not Found' });
    });
  });
  return { server, repos, seen, make };
}

module.exports = { standIn, TOKENS, USERS };
