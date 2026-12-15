// Where a slice runs: the wording and the small rules the window needs for slice
// destinations (the places a slice can be sent, sliced and fetched back from).
// Shared by the page and the tests. It never touches a file or the network.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgDest = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // What each kind of place needs typed in. secret: kept in the key store, never shown again.
  const KINDS = {
    local: { icon: 'cube', label: 'This computer', fields: [] },
    'github-actions': {
      icon: 'cloud', label: 'GitHub Actions',
      fields: [
        { key: 'repo', label: 'Repository name', placeholder: 'bsg-slicing', hint: 'Made on your GitHub account when you press Set up. It is public, so its runs cost no paid minutes.' },
      ],
    },
    aws: {
      icon: 'cloud', label: 'Amazon Web Services',
      fields: [
        { key: 'profile', label: 'AWS CLI profile', placeholder: 'default', hint: 'A profile the AWS CLI on this computer is signed in to.' },
        { key: 'region', label: 'Region', placeholder: 'us-east-1' },
        { key: 'bucket', label: 'S3 bucket', placeholder: 'my-slice-jobs' },
        { key: 'instance', label: 'Instance ID', placeholder: 'i-0123456789abcdef0', hint: 'A Windows instance online in Systems Manager, with the engine package in C:\\bsg.' },
        { key: 'exe', label: 'Engine on the instance', placeholder: 'C:\\bsg\\bsg-slicer.exe', optional: true },
        { key: 'resources', label: 'Profiles folder on the instance', placeholder: 'C:\\bsg\\resources', optional: true },
      ],
    },
    'docker-service': {
      icon: 'box', label: 'Slice service',
      fields: [
        { key: 'url', label: 'Address', placeholder: 'http://192.168.1.20:8791', hint: 'Use https:// when it is reached over the internet.' },
        { key: 'key', label: 'Access key', secret: true, hint: 'Kept in this computer\'s key store and never shown again.' },
      ],
    },
    'windows-vm': {
      icon: 'terminal', label: 'Windows virtual machine',
      fields: [
        { key: 'host', label: 'Host name or address', placeholder: 'win11-slicer' },
        { key: 'user', label: 'User name', placeholder: 'slicer' },
        { key: 'port', label: 'SSH port', placeholder: '22', optional: true, number: true },
        { key: 'keyFile', label: 'Key file', placeholder: 'Your usual SSH key', optional: true, hint: 'A full path. Leave it empty to use your usual SSH key.' },
        { key: 'exe', label: 'Engine on the machine', placeholder: 'C:\\bsg\\bsg-slicer.exe', optional: true },
        { key: 'resources', label: 'Profiles folder on the machine', placeholder: 'C:\\bsg\\resources', optional: true },
      ],
    },
    'docker-ssh': {
      icon: 'terminal', label: 'Docker host over SSH',
      fields: [
        { key: 'host', label: 'Host name or address', placeholder: 'studio-nas' },
        { key: 'user', label: 'User name', placeholder: 'slicer' },
        { key: 'port', label: 'SSH port', placeholder: '22', optional: true, number: true },
        { key: 'keyFile', label: 'Key file', placeholder: 'Your usual SSH key', optional: true, hint: 'A full path. Leave it empty to use your usual SSH key.' },
        { key: 'image', label: 'Slice image', placeholder: 'bsg-slice-service:latest', optional: true },
      ],
    },
  };
  const ORDER = ['local', 'github-actions', 'aws', 'docker-service', 'windows-vm', 'docker-ssh'];

  // What each kind needs from the person before it works, in a sentence.
  const NEEDS = {
    'github-actions': 'The GitHub CLI on this computer, signed in. Set up makes a public slicing repository on your account and a key that stays here; every file is encrypted before it leaves.',
    aws: 'The AWS CLI signed in to a profile, an S3 bucket, and a Windows instance online in Systems Manager with the engine package. The instance and the bucket cost money while they exist.',
    'docker-service': 'The slice service image running on a machine of yours (engine/slice-service). It also has its own page for dropping models.',
    'windows-vm': 'OpenSSH Server turned on, a key you can sign in with, and the engine package unpacked to C:\\bsg. Connect once with ssh from a terminal first, so this computer trusts the machine.',
    'docker-ssh': 'A Linux host with Docker, your SSH user in the docker group, and the slice image built there. Connect once with ssh from a terminal first.',
  };

  // The three steps a slice somewhere else goes through, as the progress names them.
  const REMOTE_STEPS = [
    { id: 'send', label: 'Sending the model' },
    { id: 'slice', label: 'Slicing there' },
    { id: 'download', label: 'Downloading the sliced file' },
  ];
  function remoteStepIndex(phase) {
    const i = REMOTE_STEPS.findIndex((s) => s.id === phase);
    return i < 0 ? 0 : i;
  }

  const kindOf = (kind) => KINDS[kind] || { icon: 'cloud', label: String(kind || 'A place'), fields: [] };

  // One line under a place's name, from what it holds.
  function describe(d) {
    const s = (d && d.settings) || {};
    switch (d && d.kind) {
      case 'local': return 'Slices here with the engine that comes with the app. Nothing leaves this computer.';
      case 'github-actions':
        return s.owner ? `Runs in your slicing repository ${s.owner}/${s.repo || 'bsg-slicing'}. Files are encrypted before they leave.`
          : 'Not set up yet: sign in to GitHub and press Set up.';
      case 'aws': return s.instance ? `Your instance ${s.instance} in ${s.region || 'its region'}, through the AWS profile ${s.profile || 'default'}.` : 'Not set up yet.';
      case 'docker-service': return s.url ? `A slice service at ${s.url}.` : 'Not set up yet.';
      case 'windows-vm': return s.host ? `${s.host} over SSH, with the engine installed there.` : 'Not set up yet.';
      case 'docker-ssh': return s.host ? `${s.host} over SSH. Starts a container for each slice.` : 'Not set up yet.';
      default: return '';
    }
  }

  // Is a place filled in enough to try a slice there?
  function filledIn(d) {
    if (!d) return false;
    if (d.kind === 'local') return true;
    const s = d.settings || {};
    if (d.kind === 'github-actions') return Boolean(s.owner) && (d.secrets || []).includes('key');
    const k = kindOf(d.kind);
    return k.fields.every((f) => f.optional || (f.secret ? (d.secrets || []).includes(f.key) : String(s[f.key] ?? '').trim() !== ''));
  }

  // The Slice button's words for the chosen place.
  const sliceLabel = (d) => (!d || d.kind === 'local' ? 'Slice this plate' : `Slice on ${d.label}`);

  // Settings to save from what was typed: empty optional fields left out, numbers as numbers,
  // and a secret only when something new was typed (an empty one keeps the saved secret).
  function settingsFrom(kind, values) {
    const out = {};
    for (const f of kindOf(kind).fields) {
      const raw = values && values[f.key] !== undefined ? String(values[f.key]).trim() : '';
      if (raw === '') continue;
      out[f.key] = f.number && /^\d+$/.test(raw) ? Number(raw) : raw;
    }
    return out;
  }

  // The words for a GitHub account or repository that has Actions turned off.
  function disabledWords(disabled) {
    const d = disabled || {};
    const name = String(d.name || 'this account');
    if (d.kind === 'repository') return { title: 'GitHub Actions is disabled for the repository', name, line: `GitHub has turned Actions off for the repository ${name}, so the slice could not start there.` };
    if (d.kind === 'organization') return { title: 'GitHub Actions is disabled for the organization', name, line: `GitHub has turned Actions off for the organization ${name}, so the slice could not start.` };
    return { title: 'GitHub Actions is disabled for the account', name, line: `GitHub has turned Actions off for ${name}, so the slice could not start.` };
  }

  // Program names keep their own spelling when a sentence starts with one.
  function toolNames(text) {
    return String(text).replace(/^(Ssh|Scp|Gh|Aws|Docker)\b/, (m) => ({ Ssh: 'ssh', Scp: 'scp', Gh: 'gh', Aws: 'The AWS CLI', Docker: 'Docker' })[m]);
  }

  // What the slice card says when a slice somewhere else fails, and which buttons it offers.
  function failureView(res) {
    const r = res || {};
    const where = (r.destination && r.destination.label) || 'the chosen place';
    const view = {
      title: `${where} could not slice plate 1`,
      text: toolNames(r.error || 'The slice did not finish.'),
      note: 'Your model and settings are untouched.',
      retry: r.canRetry !== false,
      fallBack: r.canFallBack !== false,
      setUp: Boolean(r.needsSetUp || r.needsSignIn),
      drumroll: r.code === 'actions-disabled' && Boolean(r.disabled),
    };
    if (r.needsSignIn) view.note = 'Sign in again in Slice places, then try again.';
    else if (r.needsSetUp) view.note = 'Open Slice places to set it up again.';
    if (view.drumroll) {
      const w = disabledWords(r.disabled);
      view.title = 'GitHub Actions is disabled';
      view.heading = w.title;
      view.name = w.name;
      view.text = w.line;
      view.note = 'Your model and settings are untouched, and the encrypted copy that was sent has been removed. Only GitHub can turn Actions back on.';
    }
    return view;
  }

  // A line for a slice that fell back to this computer.
  function fellBackLine(fell) {
    if (!fell) return '';
    const where = (fell.destination && fell.destination.label) || 'The chosen place';
    return `${where} could not slice it (${String(fell.error || 'it failed').replace(/\.$/, '')}), so this computer sliced it instead.`;
  }

  const FALL_BACK = [
    { value: 'ask', label: 'Ask me each time' },
    { value: 'always', label: 'Slice on this computer at once' },
  ];

  return {
    KINDS, ORDER, NEEDS, REMOTE_STEPS, FALL_BACK, remoteStepIndex, kindOf, describe, filledIn, sliceLabel,
    settingsFrom, disabledWords, failureView, fellBackLine, toolNames,
  };
});
