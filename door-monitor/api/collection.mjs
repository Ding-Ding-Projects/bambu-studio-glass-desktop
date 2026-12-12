// The door monitor's web API as a request collection (Postman v2.1, which Insomnia, Bruno and
// Hoppscotch import too). This file is the one list of requests: the collection JSON beside it
// and the website's API page are both made from it, and a test checks that every route in
// ../server/src/server.mjs is here.
//
//   node door-monitor/api/collection.mjs        writes door-monitor.postman_collection.json
//   node door-monitor/api/collection.mjs --check fails when that file is out of date

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILE = 'door-monitor.postman_collection.json';
export const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
export const AUTH_HEADER = 'x-monitor-password';

// Variables a person fills in after importing. None of them holds a value from anyone's monitor.
export const VARIABLES = [
  { key: 'baseUrl', value: 'http://localhost:8790', description: 'Where the door monitor runs: http://<its address>:8790.' },
  { key: 'monitorPassword', value: '', description: 'The password set on the monitor\'s first start. Sent as the x-monitor-password header.' },
  { key: 'provisionKey', value: '', description: 'Only for Provision: the key in provision.key in the monitor\'s data folder. Works from the same computer only.' },
  { key: 'jobId', value: '', description: 'A queued job\'s id: 12 letters and digits from 0-9 and a-f, as Read the queue lists them.' },
  { key: 'loginToken', value: '', description: 'The token at the end of the one-time link that Provision returns.' },
];

const json = (body) => ({ kind: 'json', body });

// open: true means the request works without the password.
export const GROUPS = [
  {
    name: 'Health and sign-in',
    id: 'signin',
    requests: [
      { name: 'Health check', method: 'GET', path: '/healthz', open: true, doc: 'Says the monitor is running, with its version and what it can do. Docker\'s health check calls this.' },
      { name: 'Session', method: 'GET', path: '/api/session', open: true, doc: 'Whether a password is set yet and whether this request is signed in.' },
      { name: 'Set the first password', method: 'POST', path: '/api/password', open: true, body: json({ password: '{{monitorPassword}}' }), doc: 'First start only: the first visitor sets the password. Later, a signed-in request changes it by also sending the current one as "current".' },
      { name: 'Sign in', method: 'POST', path: '/api/login', open: true, body: json({ password: '{{monitorPassword}}' }), doc: 'Signs in and returns a session cookie for 30 days. Scripts can skip this and send the x-monitor-password header on each request instead.' },
      { name: 'Sign out', method: 'POST', path: '/api/logout', open: true, doc: 'Clears the session cookie.' },
      { name: 'Open a one-time sign-in link', method: 'GET', path: '/login/{{loginToken}}', open: true, doc: 'A link that Provision returns. It signs one browser in once and then stops working.' },
      { name: 'Provision', method: 'POST', path: '/api/provision', open: true, headers: [{ key: 'x-provision-key', value: '{{provisionKey}}' }], body: json({ password: '{{monitorPassword}}', printer: { host: '192.168.1.50', serial: '01P00A000000000', accessCode: '12345678' }, cooldown: { enabled: true }, setupDone: true }), doc: 'Sets the password, printer and chime in one step, the way the deployment assistant does. Accepted only from the same computer and only with the provision key.' },
    ],
  },
  {
    name: 'State and live updates',
    id: 'state',
    requests: [
      { name: 'Read the whole state', method: 'GET', path: '/api/state', doc: 'Printer status, settings, chimes, cool down, the last 500 events and the queue.' },
      { name: 'Live updates', method: 'GET', path: '/api/stream', stream: true, doc: 'Server-sent events: status, door, queue and cool-down changes as they happen. It stays open.' },
    ],
  },
  {
    name: 'Print queue',
    id: 'queue',
    requests: [
      { name: 'Send a print job', method: 'POST', path: '/api/queue', query: [['name', 'Benchy'], ['plate', '1']], headers: [{ key: 'x-print-params', value: '', disabled: true, description: 'Optional print settings as base64 JSON, at most 32 KB.' }], body: { kind: 'file', file: 'model.3mf' }, doc: 'Uploads a sliced 3MF file (up to 1 GB) and puts it at the end of the queue. Answers with the job id and its place.' },
      { name: 'Read the queue', method: 'GET', path: '/api/queue', doc: 'Every job with its state, and whether the queue is paused.' },
      { name: 'Pause or wait for a clear plate', method: 'POST', path: '/api/queue/settings', body: json({ paused: false, waitForClear: true }), doc: 'Pauses or runs the queue, and sets whether it waits for someone to clear the plate between jobs.' },
      { name: 'Mark the plate clear', method: 'POST', path: '/api/queue/plate-clear', doc: 'Says the plate is clear, so the next job may start.' },
      { name: 'Cancel a job', method: 'POST', path: '/api/queue/{{jobId}}/cancel', doc: 'Cancels a job that is waiting, retrying or failed.' },
      { name: 'Try a job again now', method: 'POST', path: '/api/queue/{{jobId}}/retry', doc: 'Sends a retrying or failed job again at once, if its file is still there.' },
      { name: 'Move a job up', method: 'POST', path: '/api/queue/{{jobId}}/up', doc: 'Moves a job one place nearer the front.' },
      { name: 'Move a job down', method: 'POST', path: '/api/queue/{{jobId}}/down', doc: 'Moves a job one place nearer the back.' },
    ],
  },
  {
    name: 'History',
    id: 'history',
    requests: [
      { name: 'Days with history', method: 'GET', path: '/api/history/days', doc: 'Every day that has events, and the kinds of event there are.' },
      { name: 'History status', method: 'GET', path: '/api/history/status', doc: 'How the history is kept: its size, the newest saved change and whether Git is there.' },
      { name: 'One day of events', method: 'GET', path: '/api/history', query: [['day', '2026-12-12'], ['q', 'door'], ['regex', '0'], ['kinds', 'door,queue']], doc: 'Events of one day, filtered by words or a pattern (regex=1) and by kind.' },
      { name: 'Export events as JSON lines', method: 'GET', path: '/api/history/export', query: [['from', '2026-12-01'], ['to', '2026-12-12'], ['q', ''], ['regex', '0'], ['kinds', '']], save: 'history.jsonl', doc: 'Every event between two days as a JSON lines file, with the same filters.' },
      { name: 'Download the history bundle', method: 'GET', path: '/api/history/bundle', save: 'door-monitor-history.bundle', doc: 'The whole history as a Git bundle, to clone or keep. Needs Git in the container.' },
    ],
  },
  {
    name: 'Settings',
    id: 'settings',
    requests: [
      { name: 'Change the printer', method: 'POST', path: '/api/printer', body: json({ host: '192.168.1.50', serial: '01P00A000000000', accessCode: '12345678' }), doc: 'The printer\'s address, serial number and LAN access code. Leave accessCode out to keep the saved one.' },
      { name: 'Change the chime', method: 'POST', path: '/api/chime', body: json({ enabled: true, doors: ['front'] }), doc: 'Turns the chime on or off and picks the doors, tunes and per-door tunes. Unknown values are left alone.' },
      { name: 'Turn the cool down on or off', method: 'POST', path: '/api/cooldown', body: json({ enabled: true }), doc: 'Runs the fans after a print until the bed and chamber are cool. Turning it off stops the fans at once.' },
      { name: 'Mark setup done', method: 'POST', path: '/api/setup-done', doc: 'Ends the first-start screens.' },
      { name: 'Play a chime on the printer', method: 'POST', path: '/api/preview', body: json({ open: true, id: 'welcome_rise' }), doc: 'Plays one tune on the printer\'s speaker. Refused while it prints or is not connected.' },
    ],
  },
];

export const ALL = GROUPS.flatMap((g) => g.requests.map((r) => ({ ...r, group: g.id, groupName: g.name })));

const segments = (path) => path.replace(/^\//, '').split('/');

function postmanRequest(r) {
  const header = [];
  if (r.body && r.body.kind === 'json') header.push({ key: 'content-type', value: 'application/json' });
  if (r.body && r.body.kind === 'file') header.push({ key: 'content-type', value: 'application/octet-stream' });
  for (const h of r.headers || []) header.push({ key: h.key, value: h.value, ...(h.disabled ? { disabled: true } : {}), ...(h.description ? { description: h.description } : {}) });
  const query = (r.query || []).map(([key, value]) => ({ key, value }));
  const raw = `{{baseUrl}}${r.path}${query.length ? '?' + query.map((q) => `${q.key}=${q.value}`).join('&') : ''}`;
  const request = {
    method: r.method,
    header,
    url: { raw, host: ['{{baseUrl}}'], path: segments(r.path), ...(query.length ? { query } : {}) },
    description: r.doc,
  };
  if (r.open) request.auth = { type: 'noauth' };
  if (r.body && r.body.kind === 'json') request.body = { mode: 'raw', raw: JSON.stringify(r.body.body, null, 2), options: { raw: { language: 'json' } } };
  if (r.body && r.body.kind === 'file') request.body = { mode: 'file', file: { src: '' } };
  return { name: r.name, request, response: [] };
}

export function collection() {
  return {
    info: {
      name: 'Printer Door Monitor',
      description: 'The web API of the door monitor in door-monitor/ of Bambu Studio Glass. Set baseUrl and monitorPassword after importing. Requests that work before signing in carry no password. Made by door-monitor/api/collection.mjs; edit that file, not this one.',
      schema: SCHEMA,
    },
    auth: { type: 'apikey', apikey: [{ key: 'key', value: AUTH_HEADER, type: 'string' }, { key: 'value', value: '{{monitorPassword}}', type: 'string' }, { key: 'in', value: 'header', type: 'string' }] },
    variable: VARIABLES.map((v) => ({ key: v.key, value: v.value, type: 'string', description: v.description })),
    item: GROUPS.map((g) => ({ name: g.name, item: g.requests.map(postmanRequest) })),
  };
}

export const collectionText = () => JSON.stringify(collection(), null, 2) + '\n';

// The same request for a shell, with BASE and MONITOR_PASSWORD (and the other variables) as
// shell variables, so a copied command never carries a password.
const SHELL = { baseUrl: 'BASE', monitorPassword: 'MONITOR_PASSWORD', provisionKey: 'PROVISION_KEY', jobId: 'JOB_ID', loginToken: 'LOGIN_TOKEN' };
const shellVars = (s) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => '$' + (SHELL[k] || k.toUpperCase()));
const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
export function curl(r) {
  const q = (r.query || []).filter(([, v]) => v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const parts = ['curl'];
  if (r.stream) parts.push('-N');
  if (r.method !== 'GET') parts.push('-X', r.method);
  parts.push(`"${shellVars('{{baseUrl}}' + r.path)}${q ? '?' + q : ''}"`);
  if (!r.open) parts.push('-H', `"${AUTH_HEADER}: $MONITOR_PASSWORD"`);
  for (const h of r.headers || []) if (!h.disabled) parts.push('-H', `"${h.key}: ${shellVars(h.value)}"`);
  if (r.body && r.body.kind === 'json') {
    const text = JSON.stringify(r.body.body);
    // A body that names a variable is written in double quotes so the shell fills it in.
    if (/\{\{\w+\}\}/.test(text)) parts.push('-H', "'content-type: application/json'", '-d', `"${shellVars(text).replace(/"/g, '\\"')}"`);
    else parts.push('-H', "'content-type: application/json'", '-d', sq(text));
  }
  if (r.body && r.body.kind === 'file') parts.push('-H', "'content-type: application/octet-stream'", '--data-binary', '@' + r.body.file);
  if (r.save) parts.push('-o', r.save);
  return parts.join(' ');
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const target = join(here, FILE);
  if (process.argv.includes('--check')) {
    const now = await readFile(target, 'utf8').catch(() => '');
    if (now !== collectionText()) { console.error(`${FILE} is out of date: run node door-monitor/api/collection.mjs`); process.exit(1); }
    console.log(`${FILE} is current: ${ALL.length} requests.`);
  } else {
    await writeFile(target, collectionText());
    console.log(`Wrote ${FILE}: ${ALL.length} requests in ${GROUPS.length} folders.`);
  }
}
