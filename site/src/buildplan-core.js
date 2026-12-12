// Build planner for the Tools page: a few questions about the build you want, answered in the
// browser, turned into the exact build.bat or build-installer.bat command and the steps that
// command will take. The website runs nothing; the phases come from the scripts themselves.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_BUILDPLAN = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The flags scripts/common.ps1 reads. "for" says which script takes it.
  const FLAGS = [
    { id: 'silent', flag: '/s', also: ['--silent', '-s', 'SILENT=1'], for: ['app', 'installer'], text: 'No prompts.' },
    { id: 'run', flag: '/run', also: ['--run', 'RUN_AFTER_BUILD=1'], for: ['app'], text: 'Start the app after a good build.' },
    { id: 'dirty', flag: '--allow-dirty', also: [], for: ['app'], text: 'Build with uncommitted changes; the receipt is marked dirty.' },
    { id: 'nopublish', flag: '--no-publish', also: [], for: ['installer'], text: 'Build the installer without publishing a release.' },
  ];
  const SCRIPTS = { app: 'build.bat', installer: 'build-installer.bat' };

  const defaults = () => ({ make: 'app', source: 'have', shell: 'cmd', silent: false, run: true, dirty: false, publish: false });

  const clean = (a = {}) => {
    const d = defaults();
    const pick = (v, list, def) => (list.includes(v) ? v : def);
    return {
      make: pick(a.make, ['app', 'installer', 'both'], d.make),
      source: pick(a.source, ['have', 'clone', 'zip'], d.source),
      shell: pick(a.shell, ['cmd', 'powershell'], d.shell),
      silent: a.silent === true,
      run: a.run === undefined ? d.run : a.run === true,
      dirty: a.dirty === true,
      publish: a.publish === true,
    };
  };

  const flagsFor = (which, a) => {
    const out = [];
    if (a.silent) out.push('/s');
    if (which === 'app') {
      if (a.run && a.make === 'app') out.push('/run');
      if (a.dirty) out.push('--allow-dirty');
    } else if (!a.publish) out.push('--no-publish');
    return out;
  };
  const line = (which, a) => {
    const prefix = a.shell === 'powershell' ? '.\\' : '';
    return [prefix + SCRIPTS[which], ...flagsFor(which, a)].join(' ');
  };

  // phases: { app: [...], installer: [...] } as read from the scripts at build time.
  const plan = (answers, phases, repo) => {
    const a = clean(answers);
    const steps = [];
    const commands = [];
    const needs = ['A 64-bit Windows 10 or 11 PC.', 'An internet connection: every tool is downloaded and checked against its SHA-256 on each run.'];
    const notes = [];
    const problems = [];
    const folder = repo ? repo.split('/')[1] : 'bambu-studio-glass-desktop';

    if (a.source === 'clone') {
      needs.push('Git, to copy the source.');
      commands.push({ id: 'clone', label: 'Copy the source', text: `git clone https://github.com/${repo}.git` });
      commands.push({ id: 'cd', label: 'Go into it', text: `cd ${folder}` });
    } else if (a.source === 'zip') {
      notes.push('A source zip is not a git checkout: the build works, but publishing a release needs a git checkout.');
      if (a.make !== 'app' && a.publish) problems.push({ field: 'publish', text: 'Publishing needs a git checkout. Copy the source with git, or turn publishing off.' });
    }
    const runs = a.make === 'both' ? ['app', 'installer'] : [a.make];
    for (const which of runs) {
      commands.push({ id: which, label: which === 'app' ? 'Build the app' : 'Build the installer', text: line(which, a) });
      let list = ((phases && phases[which]) || []).slice();
      if (which === 'installer') {
        // The installer script ends early, at its first Done, when it does not publish.
        const pub = list.findIndex((p) => /^Publishing/.test(p));
        if (pub > 0) list = a.publish ? list.filter((p, n) => !(n === pub - 1 && p === 'Done')) : list.slice(0, pub);
      }
      for (const p of list) steps.push({ script: SCRIPTS[which], text: p });
    }
    if (a.make !== 'installer') {
      if (a.dirty) notes.push('build.bat builds your uncommitted changes and marks the receipt dirty.');
      else notes.push('build.bat stops if the source has uncommitted or untracked files. Commit them first, or allow them.');
      if (a.make === 'app' && a.run) notes.push('The app starts by itself after a good build.');
      else notes.push(a.silent ? 'The app is not started at the end.' : 'At the end build.bat asks whether to start the app.');
    }
    if (a.make !== 'app') {
      if (a.dirty) problems.push({ field: 'dirty', text: 'build-installer.bat never builds uncommitted changes. Commit them first, or build the app only.' });
      if (a.publish) {
        needs.push('The GitHub CLI signed in (gh auth login), with the right to publish releases to the repository.');
        notes.push('Before building, the installer script checks that HEAD is the pushed default branch and that its release tag does not exist yet. It publishes a normal GitHub release and reads it back.');
      } else notes.push('The installer is built in the app\'s dist folder and not published.');
      if (a.make === 'both') notes.push('build-installer.bat builds the app again for the installer, so building both takes about twice as long.');
    }
    if (a.silent) notes.push('No prompts: when you are not an administrator, installing the C++ compiler may fail, and the script says so.');
    else notes.push('Windows asks for permission once if the C++ compiler has to be installed.');
    return { answers: a, commands, steps, needs, notes, problems };
  };

  // A .bat file that runs the commands in order and stops at the first failure.
  const batch = (p) => {
    const L = ['@echo off', 'rem Made by the Build tab on the Tools page of the Bambu Studio Glass website.', 'setlocal'];
    for (const c of p.commands) {
      if (c.id === 'clone' || c.id === 'cd') L.push(c.text.replace(/^cd /, 'cd /d '));
      else L.push(`call ${c.text.replace(/^\.\\/, '')}`);
      L.push('if errorlevel 1 exit /b 1');
    }
    L.push('exit /b 0');
    return L.join('\r\n') + '\r\n';
  };

  // Every flag line printed by common.ps1, for the test that keeps FLAGS honest.
  const readFlags = (ps1) => [...String(ps1).matchAll(/'\^\(([^)]*)\)\$'/g)].map((m) => m[1].split('|'));
  const readPhases = (ps1) => [...String(ps1).matchAll(/Write-Phase '([^']+)'/g)].map((m) => m[1]);

  return { FLAGS, SCRIPTS, defaults, clean, plan, batch, readFlags, readPhases };
});
