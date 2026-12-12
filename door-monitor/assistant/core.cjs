'use strict';
// Logic for the door monitor deployment assistant that needs no window, so it can be tested.
// The assistant only ever runs the docker command with fixed arguments built here.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');

const CONTAINER = 'bsg-door-monitor';
const VOLUME = 'bsg-door-monitor-data';
const LOCAL_IMAGE = 'bsg-door-monitor';
const DEFAULT_PORT = 8790;
const REMOVE_WORD = 'REMOVE';
const HEALTH_TRIES = 45; // 45 looks, two seconds apart: 90 seconds
const SOURCES = ['build', 'pull', 'present'];

const validTarget = (s) => typeof s === 'string' && s.length <= 255 && /^[A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.:-]*$/.test(s);
const validPort = (n) => Number.isInteger(n) && n >= 1024 && n <= 65535;
const validImage = (s) => typeof s === 'string' && s.length <= 200 && /^[a-z0-9][a-z0-9._/:-]*$/.test(s) && !s.includes('//');
const validTag = (s) => typeof s === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(s);
const validPassword = (s) => typeof s === 'string' && s.length >= 8 && s.length <= 200;

class InputError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// Turns what the window sends into checked options. Throws an InputError that names the field.
function normalize(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const target = o.target === 'ssh' ? 'ssh' : 'local';
  const ssh = String(o.ssh || '').trim();
  if (target === 'ssh' && !validTarget(ssh)) throw new InputError('ssh', 'Write the SSH target as user@host, for example docker@my-docker-host.');
  const port = Number(o.port);
  if (!validPort(port)) throw new InputError('port', 'Pick a port from 1024 to 65535.');
  const source = SOURCES.includes(o.source) ? o.source : 'build';
  let image = String(o.image || '').trim();
  let tag = String(o.tag || '').trim();
  if (source === 'build') { image = LOCAL_IMAGE; tag = 'local'; }
  else {
    if (!image) image = source === 'present' ? LOCAL_IMAGE : '';
    if (!validImage(image)) throw new InputError('image', 'Write the image as a registry name, for example ghcr.io/owner/door-monitor.');
    if (!tag) tag = source === 'present' && image === LOCAL_IMAGE ? 'local' : 'latest';
    if (!validTag(tag)) throw new InputError('tag', 'Write the version as a tag such as latest or 1.0.0.');
  }
  return { target, ssh: target === 'ssh' ? ssh : '', port, source, image, tag };
}

const imageName = (o) => `${o.image}:${o.tag}`;
const targetName = (o) => (o.target === 'ssh' ? o.ssh : 'this computer');

// The environment for every docker call: where the engine is and what the compose file reads.
function envFor(o, base = process.env) {
  const env = { ...base, DOOR_MONITOR_PORT: String(o.port), DOOR_MONITOR_IMAGE: o.image, DOOR_MONITOR_TAG: o.tag };
  if (o.target === 'ssh') env.DOCKER_HOST = `ssh://${o.ssh}`;
  else delete env.DOCKER_HOST;
  return env;
}

// The steps of one deployment, in order. The printer step is there only when a printer is handed over.
function stepsFor(o, { handOver = false } = {}) {
  const image = { build: 'Build the image from the carried source', pull: `Pull ${imageName(o)}`, present: `Use ${imageName(o)} already there` }[o.source];
  return [
    { id: 'docker', label: 'Check Docker' },
    { id: 'port', label: `Check port ${o.port}` },
    { id: 'image', label: image },
    { id: 'start', label: 'Start the container' },
    { id: 'health', label: 'Wait for the health check' },
    ...(handOver ? [{ id: 'printer', label: 'Hand over the printer' }] : []),
    { id: 'reach', label: 'Open the page from this computer' },
  ];
}

// Every docker command the assistant can run. Nothing a person types becomes an argument
// except the image name, which normalize() has checked, and a path to the compose file.
const commands = {
  version: () => ['--version'],
  composeVersion: () => ['compose', 'version', '--short'],
  info: () => ['info', '--format', '{{.ServerVersion}} {{.Architecture}}'],
  state: () => ['inspect', '--format', '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}|{{.State.StartedAt}}|{{.Config.Image}}', CONTAINER],
  health: () => ['inspect', '--format', '{{if .State.Health}}{{.State.Health.Status}}{{end}}', CONTAINER],
  ports: () => ['inspect', '--format', '{{range $p, $b := .NetworkSettings.Ports}}{{range $b}}{{.HostPort}} {{end}}{{end}}', CONTAINER],
  imagePresent: (o) => ['image', 'inspect', '--format', '{{.Id}}', imageName(o)],
  build: (file) => ['compose', '-f', file, 'build'],
  pull: (file) => ['compose', '-f', file, 'pull'],
  up: (file) => ['compose', '-f', file, 'up', '-d', '--no-build'],
  stop: (file) => ['compose', '-f', file, 'stop'],
  down: (file, { removeData = false } = {}) => ['compose', '-f', file, 'down', ...(removeData ? ['--volumes'] : [])],
  logs: (file, { follow = false, tail = 200 } = {}) => ['compose', '-f', file, 'logs', '--no-color', '--tail', String(tail), ...(follow ? ['--follow'] : [])],
  provision: () => ['exec', '-i', CONTAINER, 'node', 'src/provision-cli.mjs'],
};

// The request piped to the container on standard input. It is never logged or saved.
function provisionRequest({ password, replacePassword = false, printer } = {}) {
  const request = {};
  if (password !== undefined) {
    if (!validPassword(password)) throw new InputError('password', 'Use between 8 and 200 characters.');
    request.password = password;
    if (replacePassword) request.replacePassword = true;
  }
  if (printer !== undefined) {
    const host = String(printer.host || '').trim();
    const serial = String(printer.serial || '').trim();
    const accessCode = String(printer.accessCode || '').trim();
    if (!/^[A-Za-z0-9.\-:]{1,253}$/.test(host)) throw new InputError('host', 'Write the printer address as an IP address or a host name.');
    if (!/^[A-Za-z0-9]{6,40}$/.test(serial)) throw new InputError('serial', 'The serial number is 6 to 40 letters and digits.');
    if (!/^[A-Za-z0-9]{4,32}$/.test(accessCode)) throw new InputError('access-code', 'The access code is 4 to 32 letters and digits.');
    request.printer = { host, serial, accessCode };
  }
  return JSON.stringify(request);
}

// Reads the one line of JSON the container answers with. Returns null when it is not JSON.
function provisionReply(text) {
  const line = String(text || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
  try { const v = JSON.parse(line); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

// A one-time sign-in link is only ever "/login/" and a token.
const loginPath = (reply) => (reply && typeof reply.login === 'string' && /^\/login\/[a-f0-9]{16,128}$/.test(reply.login) ? reply.login : null);

// Removes every secret from text before it reaches the log.
function redact(text, secrets) {
  let out = String(text);
  for (const s of secrets || []) if (s && String(s).length >= 4) out = out.split(String(s)).join('[hidden]');
  return out;
}

function lanAddress(o, interfaces) {
  if (o.target === 'ssh') return o.ssh.split('@').pop().replace(/:\d+$/, '');
  for (const list of Object.values(interfaces || {})) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) return a.address;
  }
  return '127.0.0.1';
}
const urlFor = (hostName, port) => `http://${hostName}:${port}/`;
const safeUrl = (url) => typeof url === 'string' && /^http:\/\/[A-Za-z0-9.:-]+\/(login\/[a-f0-9]{16,128})?$/.test(url);

// "running|healthy|2026-12-12T01:02:03.4Z|image:tag" from commands.state()
function parseState(out) {
  const [status = '', health = '', startedAt = '', image = ''] = String(out || '').trim().split('|');
  if (!status) return null;
  return { status, health: health || null, startedAt: startedAt || null, image: image || null };
}

// What went wrong, why, and what to do about it, for the step that failed.
function problem(step, o, detail = '') {
  const where = targetName(o);
  const remote = o.target === 'ssh';
  const table = {
    'docker-missing': ['Docker is not installed on this computer', 'The docker command was not found. It is needed here even when the door monitor runs on another host, because this computer sends the commands.', ['Install Docker Desktop on this computer.', 'Open a new window of this assistant and try again.']],
    'compose-missing': ['Docker Compose is not available', 'The docker command answered, but "docker compose" did not.', ['Update Docker Desktop to a current version.', 'Try again.']],
    'engine-stopped': ['Docker is installed but not running', 'The Docker engine on this computer did not answer.', ['Start Docker Desktop and wait until it says it is running.', 'Try again.']],
    'ssh-engine': [`Docker on ${where} cannot be reached over SSH`, 'The SSH connection or the Docker engine on that host did not answer. The assistant never asks for an SSH password, so the connection must work with your own SSH key.', [`In a terminal, check that "ssh ${o.ssh} docker info" works without asking for a password.`, 'Check the user name and the host name.', 'Try again.']],
    port: [`Port ${o.port} is already used on ${where}`, 'Another program answers on that port, and it is not the door monitor.', [`Pick another port, for example ${o.port === 65535 ? 8790 : o.port + 1}.`, 'Or stop the program that uses the port.', 'Try again.']],
    source: ['The source to build from is missing', 'This copy of the assistant does not carry the door monitor source, and it is not inside the repository.', ['Use the assistant from a full copy of the repository, or a packaged copy.', 'Or choose a published image instead of building.']],
    build: ['The image could not be built', `Docker on ${where} stopped while building. The log has the line that failed.`, ['Check that the computer that builds can reach the internet: the build downloads the Node base image and one package.', 'Read the last lines of the log.', 'Try again. Steps that already passed are kept by Docker.']],
    pull: [`${imageName(o)} could not be pulled`, 'The registry did not hand over the image.', ['Check the image name and the version.', 'Check the network on ' + where + '.', 'If the image is private, sign in on that host with "docker login" first.']],
    present: [`${imageName(o)} is not on ${where}`, 'You chose to use an image that is already there, but Docker has no image with that name and version.', ['Check the name and the version.', 'Or choose to build the image, or to pull it.']],
    start: ['The container did not start', 'Docker Compose could not start the door monitor.', [`If port ${o.port} was taken in the meantime, pick another port.`, 'Read the last lines of the log.', 'Try again.']],
    health: ['The door monitor did not report healthy', 'The container started, but its health check did not pass within 90 seconds.', ['Press Show the logs to see what the door monitor printed.', 'Try again.']],
    printer: ['The printer was not handed over', 'The door monitor runs, but it did not accept the printer details.', ['Check the IP address, the serial number and the access code on the printer screen.', 'Try again, or enter them in the door monitor\'s own setup page.']],
    reach: ['The page does not answer from this computer', `The door monitor is healthy inside Docker on ${where}, but its page did not answer here.`, [remote ? `Open port ${o.port} in the firewall on ${where}.` : `Allow port ${o.port} in the firewall on this computer.`, 'Check that this computer and the host are on the same network.', 'Try again.']],
    cancelled: ['Stopped', 'You stopped the deployment.', ['Press Deploy to start again. Steps that already passed are quick the second time.']],
  };
  const [title, why, fixes] = table[step] || ['Something went wrong', 'A step failed and the assistant does not know this failure.', ['Read the last lines of the log.', 'Try again.']];
  return { step, title, why, fixes, detail: String(detail || '').trim().split(/\r?\n/).slice(-3).join('\n') };
}

// The folder that holds door-monitor/compose.yaml, door-monitor/Dockerfile and the interface kit.
function isSource(dir) {
  return Boolean(dir) && ['door-monitor/compose.yaml', 'door-monitor/Dockerfile', 'door-monitor/server/package.json', 'door-monitor/server/src/server.mjs', 'app/ui/kit.css', 'app/ui/kit.js', 'app/ui/lib/match.js']
    .every((f) => fs.existsSync(path.join(dir, ...f.split('/'))));
}
function findSource(candidates) {
  for (const dir of candidates.filter(Boolean)) if (isSource(dir)) return path.resolve(dir);
  return null;
}
const composeFile = (source) => path.join(source, 'door-monitor', 'compose.yaml');

// Which file a page address maps to: the window's own files, or the interface kit.
function pageFile(pathname, { ui, kit }) {
  const rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
  if (rel.split('/').some((part) => part === '..' || part === '' || part.startsWith('.'))) return null;
  if (rel.startsWith('kit/')) {
    const rest = rel.slice(4);
    if (!/^(kit\.css|kit\.js|lib\/match\.js|fonts\/[A-Za-z0-9._-]+)$/.test(rest)) return null;
    return path.join(kit, ...rest.split('/'));
  }
  if (!/^[A-Za-z0-9._-]+$/.test(rel)) return null;
  return path.join(ui, rel);
}

module.exports = {
  CONTAINER, VOLUME, LOCAL_IMAGE, DEFAULT_PORT, REMOVE_WORD, HEALTH_TRIES, SOURCES, InputError,
  validTarget, validPort, validImage, validTag, validPassword, normalize, imageName, targetName, envFor, stepsFor,
  commands, provisionRequest, provisionReply, loginPath, redact, lanAddress, urlFor, safeUrl, parseState, problem,
  isSource, findSource, composeFile, pageFile,
};
