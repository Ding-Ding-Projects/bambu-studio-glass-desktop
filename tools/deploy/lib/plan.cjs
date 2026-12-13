'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const { isIPv4 } = require('node:net');
const { randomUUID } = require('node:crypto');
const { revision } = require('./source.cjs');
const registry = 'ghcr.io/ding-ding-projects/bambu-studio-glass-desktop';
const cloud = target => ['ecs','ami'].includes(target);
const media = target => ['usb','pi'].includes(target);
const virtual = target => ['virtualbox','vmware'].includes(target);
const lan = ip => isIPv4(ip) && /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(ip);
function check(ok, reason) { if (!ok) throw Error(reason); }
function string(raw, key, regex, message = 'Invalid field') {
  const value = raw[key];
  check(typeof value === 'string' && value.length <= 256 && regex.test(value), message + ' (' + key + ').');
  return value;
}
const profile = raw => string(raw, 'profile', /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/);
const region = raw => string(raw, 'region', /^[a-z]{2}-[a-z]+-\d$/);
const imageRef = record => registry + (record.digest ? '@' + record.digest : ':sha-' + record.commit);
function approvedDevices(raw) {
  const device = ip => lan(ip) && !/\.(?:0|255)$/.test(ip) && ip !== raw.ip;
  function list(value,normalize) {
    if (value === undefined || value === '') return '';
    check(typeof value === 'string' && value.length <= 1024 && !/[\x00-\x1f]/.test(value),'Invalid device list.');
    const items = value.split(',').map(item => normalize(item.trim()));
    check(items.length <= 16 && new Set(items).size === items.length,'Use up to 16 distinct addresses per list.');
    return items.join(',');
  }
  const printerHosts = list(raw.printerHosts,ip => {
    check(device(ip),'Use individual private IPv4 addresses for printers other than this host.');
    return ip;
  });
  const monitorUrls = list(raw.monitorUrls,url => {
    const match = /^https:\/\/([\d.]+)(?::([1-9]\d{0,4}))?\/?$/.exec(url);
    check(match && device(match[1]) && Number(match[2] || 443) <= 65535,
      'Use HTTPS monitor origins with a private IPv4 address and optional port.');
    return new URL(url).origin + '/';
  });
  return {printerHosts,monitorUrls};
}
function ecsDevices(raw) {
  const grant = raw.allowOwnerTargets;
  check(grant === undefined || typeof grant === 'boolean','Choose whether the owner may approve devices.');
  check(raw.public === undefined || typeof raw.public === 'boolean','Choose the load balancer exposure.');
  const targets = approvedDevices(raw);
  const requested = grant || targets.printerHosts || targets.monitorUrls;
  check(!requested || (raw.target === 'ecs' && !raw.public && typeof raw.client === 'string' &&
    raw.client.endsWith('/32') && lan(raw.client.slice(0,-3))), 'Device access requires an internal ECS service and a private client address.');
  return {...targets,allowOwnerTargets:grant === true};
}
function plan(raw, commit) {
  check(revision.test(commit), 'Missing source revision.');
  const target = string(raw,'target', /^(local|ssh|virtualbox|vmware|usb|pi|ecs|ami)$/);
  const name = string(raw,'name', /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,47}$/u);
  const id = 'glass-' + randomUUID().replaceAll('-', '').slice(0, 24);
  const p = {id,name,target,commit, build: raw.build === true};
  const setupClient = raw.setupClient === undefined ? '' : raw.setupClient;
  check(setupClient === '' || (['local','ssh'].includes(target) && typeof setupClient === 'string' && lan(setupClient)),
    'Enter one private IPv4 address for first registration on a local or SSH host.');
  check(!raw.allowOwnerTargets || target === 'ecs','Owner device approval is available only on private ECS deployments.');
  if (!p.build && raw.digest) p.digest = string(raw,'digest', /^sha256:[a-f0-9]{64}$/);
  if (target === 'local' || target === 'ssh') {
    p.setupClient = setupClient;
    Object.assign(p,approvedDevices(raw));
    p.port = Number(raw.port);
    check(Number.isInteger(p.port) && p.port >= 1024 && p.port <= 65535, 'Choose port 1024 to 65535.');
    check(lan(raw.ip), 'Choose a private IPv4 address.');
    p.ip = raw.ip;
    if (target === 'ssh') p.user = string(raw,'user', /^[a-z_][a-z0-9_-]{0,31}$/i);
  }
  if (virtual(target)) {
    p.port = 8080;
    if (raw.ip) { check(lan(raw.ip), 'Use a private guest address.'); p.ip = raw.ip; }
    if (target === 'virtualbox') p.bridge = string(raw, 'bridge', /^[^"\x00-\x1f]{1,160}$/);
  }
  if (media(target)) p.disk = string(raw, 'disk', /^[0-9a-f]{64}$/);
  if (cloud(target)) {
    const devices = ecsDevices(raw);
    if (target === 'ecs') Object.assign(p,devices);
    p.profile = profile(raw);
    p.region = region(raw);
    p.account = string(raw,'account', /^\d{12}$/);
    p.arn = string(raw,'arn', /^arn:aws:(sts|iam)::\d{12}:[\w+=,.@:/-]+$/);
    check(p.arn.split(':')[4] === p.account, 'Check the selected AWS account.');
    p.vpc = string(raw,'vpc', /^vpc-(?:[a-f0-9]{8}|[a-f0-9]{17})$/);
    p.subnets = ['subnetA','subnetB','privateA','privateB'].map(k => string(raw,k,/^subnet-(?:[a-f0-9]{8}|[a-f0-9]{17})$/));
    check(p.subnets[0] !== p.subnets[1] && p.subnets[2] !== p.subnets[3], 'Choose two availability zones.');
    p.cert = string(raw,'cert',/^arn:aws:acm:[\w-]+:\d{12}:certificate\/[0-9a-f-]{36}$/);
    check(p.cert.startsWith('arn:aws:acm:' + p.region + ':' + p.account + ':'), 'Certificate must match account and region.');
    p.zone = string(raw,'zone', /^Z[A-Z0-9]{5,32}$/);
    p.domain = string(raw,'domain', /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);
    p.public = raw.public === true;
    p.client = string(raw,'client', /^[\d.]+\/32$/);
    const addr = p.client.split('/')[0];
    check(isIPv4(addr) && (p.public || lan(addr)), 'Enter one allowed client IPv4 address with /32.');
  }
  return p;
}
function consent(p, input) {
  check(input.id === p.id, 'Review this plan again.');
  if (cloud(p.target)) {
    check(input.cost === true && input.account === p.account, 'Confirm account and billing.');
    check(!p.public || input.exposure === true, 'Confirm internet-facing access.');
    const devices = ecsDevices(p);
    if (devices.allowOwnerTargets || devices.printerHosts || devices.monitorUrls)
      check(input.deviceConsent === true,'Confirm the reviewed private device settings and existing network reachability.');
  }
  if (media(p.target)) check(input.erase === p.erase && !!p.erase, 'Confirm the selected disk and its size.');
}
function unique(list, p) {
  check(!list.some(q => q.name.toLowerCase() === p.name.toLowerCase() || q.id === p.id ||
    (p.ip && p.ip === q.ip && p.port === q.port) || (p.domain && p.domain === q.domain)),
    'This name, endpoint or port is already managed.');
}
module.exports = {plan, consent, unique, check, lan, virtual, media, cloud, profile, region, imageRef,ecsDevices};
