// The app's copy of the website's site/src/runners-core.js, kept the same apart from this header.
// Rules for choosing where a build job runs: a self-hosted runner that is online, idle and carries every
// label the job asks for, and otherwise a pinned GitHub-hosted image. A pull_request on a public
// repository never runs on a self-hosted runner. Also writes a real workflow file that makes the same
// choice at run time from the repository's runner list. Pure functions, no network.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const HOSTED = { name: 'windows-2025', image: '20261201.1' };
  const TRIGGERS = [
    { value: 'push', label: 'push' },
    { value: 'workflow_dispatch', label: 'workflow_dispatch' },
    { value: 'pull_request', label: 'pull_request' },
  ];
  const JOBS = [
    { value: 'build-installer', labels: ['self-hosted', 'windows', 'x64', 'slicer-build'] },
    { value: 'package', labels: ['self-hosted', 'windows', 'x64'] },
    { value: 'publish-release', labels: ['self-hosted', 'windows'] },
  ];
  // The shape of `gh api repos/OWNER/REPO/actions/runners`, with a sample inventory of four runners.
  const lab = (names) => names.map((name, n) => ({ id: n + 1, name, type: n < 3 ? 'read-only' : 'custom' }));
  const SAMPLE = {
    total_count: 4,
    runners: [
      { id: 11, name: 'workshop-win-01', os: 'Windows', status: 'online', busy: false, labels: lab(['self-hosted', 'windows', 'x64', 'slicer-build']), access: 'This repository' },
      { id: 12, name: 'workshop-win-02', os: 'Windows', status: 'offline', busy: false, labels: lab(['self-hosted', 'windows', 'x64', 'slicer-build']), access: 'This repository' },
      { id: 13, name: 'office-linux-01', os: 'Linux', status: 'online', busy: true, labels: lab(['self-hosted', 'linux', 'x64']), access: 'Organization' },
      { id: 14, name: 'bench-mac-01', os: 'macOS', status: 'online', busy: false, labels: lab(['self-hosted', 'macos', 'arm64']), access: 'Organization' },
    ],
  };
  const READ_AT = '2026-12-11 04:14';
  const COMMAND = 'gh api repos/OWNER/bambu-studio-glass/actions/runners';
  const RULES = [
    { id: 'pr', text: 'Public repository: no pull_request trigger on a self-hosted runner' },
    { id: 'limits', text: 'Self-hosted runners stay resource-limited and keep write-safe triggers' },
    { id: 'queue', text: 'No workflow waits in the queue on an offline label' },
  ];

  const arch = (labels) => labels.find((l) => /^(x64|arm64|x86|arm)$/i.test(l)) || '';
  // Turns the JSON that `gh api .../actions/runners` prints (or a bare array of runners) into a list.
  // Throws an Error with a plain message when the text is not such a list.
  function parse(text) {
    let data;
    try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw new Error('That text is not JSON. Paste what gh api prints.'); }
    const list = Array.isArray(data) ? data : data && Array.isArray(data.runners) ? data.runners : null;
    if (!list) throw new Error('No runners list was found. Paste the output of the gh api command above.');
    if (list.length > 500) throw new Error('That list has over 500 runners, so it was not read.');
    return list.map((r, n) => {
      if (!r || typeof r !== 'object' || typeof r.name !== 'string') throw new Error(`Runner ${n + 1} has no name.`);
      const labels = (Array.isArray(r.labels) ? r.labels : []).map((l) => (typeof l === 'string' ? l : l && l.name)).filter((l) => typeof l === 'string' && l).map((l) => l.slice(0, 80));
      const os = typeof r.os === 'string' ? r.os : '';
      return {
        name: r.name.slice(0, 80), os, plat: [os || 'Unknown system', arch(labels)].filter(Boolean).join(' '),
        access: typeof r.access === 'string' ? r.access : 'This repository',
        online: String(r.status).toLowerCase() === 'online', busy: !!r.busy, labels,
      };
    });
  }
  const fits = (runner, need) => need.every((l) => runner.labels.some((x) => x.toLowerCase() === l.toLowerCase()));
  const stateOf = (r) => (!r.online ? 'Offline' : r.busy ? 'Busy' : 'Idle');

  // The choice for one job: { where: 'self' | 'hosted', runner, labels, reason, rules: [{id, text, ok}] }
  function decide(runners, trigger, job, opts = {}) {
    const publicRepo = opts.publicRepo !== false;
    const j = JOBS.find((x) => x.value === job) || JOBS[0];
    const need = j.labels;
    const fork = publicRepo && trigger === 'pull_request';
    const free = runners.filter((r) => r.online && !r.busy && fits(r, need));
    const pick = fork ? null : free[0] || null;
    let reason;
    if (fork) reason = 'pull_request can carry code from forks, so on this public repository it never runs on a self-hosted runner. It goes to the pinned hosted image.';
    else if (pick) reason = `${pick.name} is online, idle, serves this repository and carries every label this job asks for.`;
    else {
      const busy = runners.filter((r) => r.online && r.busy && fits(r, need)).length;
      const off = runners.filter((r) => !r.online && fits(r, need)).length;
      const why = busy || off ? ` (${[busy && `${busy} busy`, off && `${off} offline`].filter(Boolean).join(', ')})` : '';
      reason = `No self-hosted runner with these labels is online and free${why}, so the job goes to the pinned hosted image instead of waiting on an offline label.`;
    }
    return {
      where: pick ? 'self' : 'hosted', runner: pick, job: j.value, need,
      labels: pick ? need : [HOSTED.name], reason, fork, free: free.length,
      rules: RULES.map((r) => ({ id: r.id, text: r.text, warn: r.id === 'pr' && fork })),
    };
  }

  // A real workflow file. A small "pick" job reads the runner list with a token that may read it,
  // and the build job then runs on `fromJSON(needs.pick.outputs.runs-on)`.
  const yq = (s) => `'${String(s).replace(/'/g, "''")}'`;
  function workflow(job, opts = {}) {
    const j = JOBS.find((x) => x.value === job) || JOBS[0];
    const hosted = opts.hosted || HOSTED.name;
    return `# Choose where ${j.value} runs: a free self-hosted runner with every label, otherwise ${hosted}.
# RUNNER_READ_TOKEN is a fine-grained token with read access to this repository's Administration
# (the default GITHUB_TOKEN cannot list runners). Without it the job runs on ${hosted}.
name: ${j.value} with runner choice
on:
  push:
  workflow_dispatch:
  pull_request:
permissions:
  contents: read
jobs:
  pick:
    runs-on: ubuntu-24.04
    outputs:
      runs-on: \${{ steps.pick.outputs.runs-on }}
    steps:
      - id: pick
        shell: bash
        env:
          GH_TOKEN: \${{ secrets.RUNNER_READ_TOKEN }}
          EVENT: \${{ github.event_name }}
          REPO: \${{ github.repository }}
          NEED: ${yq(JSON.stringify(j.labels))}
          HOSTED: ${yq(JSON.stringify(hosted))}
        run: |
          set -euo pipefail
          choice="$HOSTED"
          why="no token to read the runner list"
          if [ "$EVENT" = "pull_request" ]; then
            why="pull_request never runs on a self-hosted runner"
          elif [ -n "\${GH_TOKEN:-}" ]; then
            gh api "repos/$REPO/actions/runners?per_page=100" > runners.json
            free=$(jq --argjson need "$NEED" '[.runners[] | select(.status == "online" and (.busy | not)) | select([.labels[].name | ascii_downcase] as $have | $need | map(ascii_downcase) | all(. as $n | $have | index($n)))] | length' runners.json)
            total=$(jq '.runners | length' runners.json)
            if [ "$free" -gt 0 ]; then
              choice="$NEED"
              why="$free of $total self-hosted runners are free with every label"
            else
              why="none of $total self-hosted runners is free with every label"
            fi
          fi
          echo "runs-on=$choice" >> "$GITHUB_OUTPUT"
          echo "Runs on $choice: $why." >> "$GITHUB_STEP_SUMMARY"
  ${j.value}:
    needs: pick
    runs-on: \${{ fromJSON(needs.pick.outputs.runs-on) }}
    steps:
      - uses: actions/checkout@v4
      - run: echo "Running ${j.value} on \${{ runner.name }}"
`;
  }
  // The bash script inside the pick job, for tests that run it with a stand-in for gh.
  function pickScript(text) {
    const m = /run: \|\n([\s\S]*?)\n  [a-z-]+:\n    needs: pick/.exec(text);
    return m ? m[1].split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n') : '';
  }

  const api = { HOSTED, TRIGGERS, JOBS, SAMPLE, READ_AT, COMMAND, RULES, parse, fits, stateOf, decide, workflow, pickScript };
  if (typeof module === 'object' && module.exports) module.exports = api; else window.BSG_RUNNERS = Object.freeze(api);
})();
