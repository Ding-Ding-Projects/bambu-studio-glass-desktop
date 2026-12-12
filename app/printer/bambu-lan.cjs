'use strict';
// Talks to a Bambu Lab printer on the local network (LAN mode): live status over MQTT,
// commands, and sending a file over FTPS then starting the print.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { MqttClient } = require('./mqtt.cjs');
const { FtpsUploader } = require('./ftps.cjs');
const { readDoors } = require('../door.cjs');

const SERIAL_RE = /^[0-9A-Z]{8,20}$/;
const CODE_RE = /^[0-9A-Za-z]{6,12}$/;
const IPV4_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

function validatePrinter(p) {
  const errors = [];
  if (!p || typeof p !== 'object') return ['Missing printer details'];
  if (!IPV4_RE.test(String(p.host || ''))) errors.push('Enter the printer IP address, like 192.168.1.40');
  if (!SERIAL_RE.test(String(p.serial || '').toUpperCase())) errors.push('Enter the serial number from the printer screen');
  if (!CODE_RE.test(String(p.accessCode || ''))) errors.push('Enter the access code from the printer screen');
  return errors;
}

// Trust on first use: the certificate name must match the serial, and after the first
// connection its fingerprint must not change.
function makePeerCheck(serial, knownFingerprint, onFirst) {
  return (cert) => {
    if (!cert || !cert.fingerprint256) throw new Error('The printer sent no certificate');
    const cn = cert.subject && cert.subject.CN;
    if (cn && cn.toUpperCase() !== serial.toUpperCase()) throw new Error(`This device says it is ${cn}, not ${serial}. Check the IP address.`);
    if (knownFingerprint && knownFingerprint !== cert.fingerprint256) {
      throw new Error('The printer certificate changed since the last connection. If you reset or replaced the printer, remove it and add it again.');
    }
    if (!knownFingerprint && onFirst) onFirst(cert.fingerprint256);
  };
}

// Merge a partial report into the last full status (P1 and A1 printers send only changes).
function mergeStatus(prev, report) {
  const next = { ...prev };
  const p = report && report.print;
  if (!p || typeof p !== 'object') return next;
  const pick = (k, name, f = Number) => { if (p[k] !== undefined) next[name] = f(p[k]); };
  pick('nozzle_temper', 'nozzle'); pick('nozzle_target_temper', 'nozzleTarget');
  pick('bed_temper', 'bed'); pick('bed_target_temper', 'bedTarget');
  pick('chamber_temper', 'chamber');
  pick('mc_percent', 'percent'); pick('mc_remaining_time', 'remainingMin');
  pick('layer_num', 'layer'); pick('total_layer_num', 'totalLayers');
  pick('gcode_state', 'state', String); pick('subtask_name', 'job', String);
  pick('wifi_signal', 'wifi', String); pick('spd_lvl', 'speedLevel');
  if (Array.isArray(p.lights_report)) {
    const ch = p.lights_report.find((l) => l.node === 'chamber_light');
    if (ch) next.light = ch.mode === 'on';
  }
  if (p.print_error !== undefined) next.error = Number(p.print_error);
  // Doors: a partial report may say nothing about them, so unknown doors keep their last state.
  const d = readDoors(p);
  if (d.supported !== null) next.doorsSupported = d.supported;
  if (Object.values(d.doors).some((v) => v !== null)) {
    const doors = { ...(prev.doors || { front: null, top: null, left: null, right: null }) };
    for (const [k, v] of Object.entries(d.doors)) if (v !== null) doors[k] = v;
    next.doors = doors;
  }
  next.updatedAt = Date.now();
  return next;
}

function commandPayload(kind, seq, opts = {}) {
  const s = String(seq);
  switch (kind) {
    case 'pushall': return { pushing: { sequence_id: s, command: 'pushall' } };
    case 'pause': case 'resume': case 'stop': return { print: { sequence_id: s, command: kind } };
    case 'light': return { system: { sequence_id: s, command: 'ledctrl', led_node: 'chamber_light', led_mode: opts.on ? 'on' : 'off', led_on_time: 500, led_off_time: 500, loop_times: 0, interval_time: 0 } };
    // One or more live G-code lines, used for the door chime.
    case 'gcode-line': return { print: { sequence_id: s, command: 'gcode_line', param: String(opts.gcode || '') } };
    case 'print-gcode': return { print: { sequence_id: s, command: 'gcode_file', param: `/sdcard/${opts.name}` } };
    case 'print-3mf': return { print: {
      sequence_id: s, command: 'project_file', param: `Metadata/plate_${opts.plate || 1}.gcode`,
      project_id: '0', profile_id: '0', task_id: '0', subtask_id: '0', subtask_name: opts.name.replace(/\.3mf$/i, ''),
      url: `file:///sdcard/${opts.name}`, md5: opts.md5 || '', timelapse: false, bed_type: 'auto',
      bed_levelling: true, bed_leveling: true, flow_cali: false, vibration_cali: false, layer_inspect: false, use_ams: !!opts.useAms,
    } };
    default: throw new Error(`Unknown printer command: ${kind}`);
  }
}

function safeRemoteName(localPath) {
  const ext = path.extname(localPath).toLowerCase();
  if (ext !== '.gcode' && ext !== '.3mf') throw new Error('Only .gcode and .3mf files can be sent to the printer');
  const base = path.basename(localPath, path.extname(localPath)).replace(/[^\w.-]+/g, '_').slice(0, 60) || 'print';
  return base + ext;
}

class LanPrinter extends EventEmitter {
  constructor(cfg) {
    super();
    this.cfg = { ...cfg, serial: String(cfg.serial).toUpperCase() };
    this.status = { state: 'OFFLINE' };
    this.seq = 1;
  }
  async connect() {
    const c = this.cfg;
    const verifyPeer = makePeerCheck(c.serial, c.fingerprint, (fp) => { this.cfg.fingerprint = fp; this.emit('trusted', fp); });
    this.mqtt = new MqttClient({ host: c.host, port: c.mqttPort || 8883, username: 'bblp', password: c.accessCode, verifyPeer });
    this.mqtt.on('message', (_topic, payload) => {
      let msg; try { msg = JSON.parse(payload.toString('utf8')); } catch { return; }
      this.status = mergeStatus(this.status, msg);
      this.emit('status', this.status);
    });
    this.mqtt.on('close', () => { this.status = { ...this.status, state: 'OFFLINE' }; this.emit('status', this.status); this.emit('close'); });
    this.mqtt.on('error', (e) => this.emit('error', e));
    await this.mqtt.connect();
    this.mqtt.subscribe(`device/${c.serial}/report`);
    this.send('pushall');
  }
  send(kind, opts) { this.mqtt.publish(`device/${this.cfg.serial}/request`, JSON.stringify(commandPayload(kind, this.seq++, opts))); }
  async sendFile(localPath, { start = true, plate = 1, useAms = false } = {}, onProgress) {
    const name = safeRemoteName(localPath);
    const ftp = new FtpsUploader({ host: this.cfg.host, port: this.cfg.ftpPort || 990, password: this.cfg.accessCode, verifyPeer: makePeerCheck(this.cfg.serial, this.cfg.fingerprint) });
    try { await ftp.connect(); await ftp.upload(localPath, name, onProgress); } finally { await ftp.close().catch(() => {}); }
    if (start) {
      if (name.endsWith('.3mf')) {
        const md5 = crypto.createHash('md5').update(fs.readFileSync(localPath)).digest('hex');
        this.send('print-3mf', { name, plate, md5, useAms });
      } else this.send('print-gcode', { name });
    }
    return { name };
  }
  disconnect() { if (this.mqtt) this.mqtt.end(); }
}

module.exports = { LanPrinter, validatePrinter, mergeStatus, commandPayload, makePeerCheck, safeRemoteName };
