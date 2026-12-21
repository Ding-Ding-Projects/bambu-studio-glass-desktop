'use strict';
// Talks to a Bambu Lab printer on the local network (LAN mode): live status over MQTT,
// commands, and sending a file over FTPS then starting the print.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { gcodeTo3mf } = require('../door-monitor.cjs');
const { openZip } = require('../cloud/unzip.cjs');
const { MqttClient } = require('./mqtt.cjs');
const { FtpsUploader } = require('./ftps.cjs');
const Models = require('../ui/lib/printer-models.js');
const { readDoors } = require('../door.cjs');

const SERIAL_RE = /^[0-9A-Z]{8,20}$/;
const REPORTED_STATES = new Set(['IDLE', 'FINISH', 'FAILED', 'RUNNING', 'PREPARE', 'SLICING', 'PAUSE', 'OFFLINE']);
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
    if (typeof cn !== 'string' || cn.toUpperCase() !== serial.toUpperCase()) {
      throw new Error('The printer certificate identifies a different device, not ' + serial + '. Check the IP address.');
    }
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
  const model = Models.known(p?.model_id || p?.printer_type || report?.model_id || report?.printer_type || report?.info?.model_id);
  if (model) next.model = model;
  if (!p || typeof p !== 'object') return next;
  const pick = (k, name, f = Number) => { if (p[k] !== undefined) next[name] = f(p[k]); };
  pick('nozzle_temper', 'nozzle'); pick('nozzle_target_temper', 'nozzleTarget');
  pick('bed_temper', 'bed'); pick('bed_target_temper', 'bedTarget');
  // Chamber: older printers send chamber_temper in °C. H2 printers send it in device.ctc.info.temp,
  // and either field may be packed as target * 65536 + current while the chamber heater is on.
  const chamber = readChamber(p.chamber_temper) || readChamber(p.device && p.device.ctc && p.device.ctc.info && p.device.ctc.info.temp);
  if (chamber) {
    next.chamber = chamber.current;
    if (chamber.target !== null) next.chamberTarget = chamber.target;
  }
  const chamberTarget = Number(p.device && p.device.ctc && p.device.ctc.info && p.device.ctc.info.target);
  if (chamberTarget >= 0 && chamberTarget <= 80) next.chamberTarget = chamberTarget;
  else if (Number(p.mc_target_cham) >= 0 && Number(p.mc_target_cham) <= 80) next.chamberTarget = Number(p.mc_target_cham);
  if (p.device && p.device.ctc) next.chamberHeater = true;
  pick('mc_percent', 'percent'); pick('mc_remaining_time', 'remainingMin');
  pick('layer_num', 'layer'); pick('total_layer_num', 'totalLayers');
  if (Object.hasOwn(p, 'gcode_state')) {
    next.state = String(p.gcode_state);
    next.stateReportedAt = REPORTED_STATES.has(next.state) ? Date.now() : null;
  }
  pick('subtask_name', 'job', String);
  pick('wifi_signal', 'wifi', String); pick('spd_lvl', 'speedLevel');
  // The part cooling fan reports a level from 0 to 15; the Device page shows it in per cent.
  pick('cooling_fan_speed', 'fan', (v) => Math.max(0, Math.min(100, Math.round((Number(v) / 15) * 100))));
  if (Array.isArray(p.lights_report)) {
    const ch = p.lights_report.find((l) => l.node === 'chamber_light');
    if (ch) next.light = ch.mode === 'on';
  }
  if (p.print_error !== undefined) next.error = Number(p.print_error);
  if (p.nozzle_diameter !== undefined) { const d = Number(p.nozzle_diameter); if (d > 0 && d < 2) next.nozzleDiameter = d; }
  // Every hotend the printer knows, read as Bambu Studio reads device.nozzle: the mounted ones
  // (0 right, 1 left) and, on the H2C, its rack (16 to 21). The mounted right hotend's size is the
  // printer's nozzle size, so a swap from the rack changes it at once.
  const noz = readNozzles(p);
  if (noz) {
    next.nozzles = noz;
    const right = noz.find((n) => n.id === 0 && n.exists && n.tool === 'nozzle' && n.diameter > 0)
      || noz.find((n) => !n.rack && n.exists && n.tool === 'nozzle' && n.diameter > 0);
    if (right) next.nozzleDiameter = right.diameter;
    if (p.device.holder && typeof p.device.holder === 'object') next.hotendRack = true;
  }
  const ext = readExtruders(p);
  if (ext) { next.extruders = ext.list; next.activeExtruder = ext.active; }
  // Ink Dispenser trays: each report is laid over the trays known before; one that says nothing of them keeps them.
  const trays = readTrays(p, prev.trays);
  if (trays) next.trays = trays;
  // The slot feeding the nozzle now, as the print's Ink mapping numbers it; 255 means none.
  if (p.ams && p.ams.tray_now !== undefined) { const n = Number(p.ams.tray_now); next.activeTray = n >= 0 && n < 255 ? n : null; }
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

function readChamber(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (n > 500) { const current = n % 65536; return current > -50 && current < 120 ? { current, target: Math.floor(n / 65536) } : null; }
  return n > -50 && n < 120 ? { current: n, target: null } : null;
}

// The hotend's type string, as Bambu Studio parses it (DevNozzleSystem, s_parse_nozzle_type):
// a plain material key ("hardened_steel"), "N/A" for a hotend the printer cannot read, "H" + flow
// letter + two-digit material (+ "-" diameter), such as "HS01-0.4", or "C..." for the cutter.
const FLOW = { S: 'Standard', A: 'Standard', X: 'Standard', H: 'High Flow', E: 'High Flow', U: 'TPU High Flow', T: 'TPU 285', B: 'E3D High Flow' };
const MATERIAL_CODE = { '00': 'Stainless steel', '01': 'Hardened steel', '05': 'Tungsten carbide' };
const MATERIAL_KEY = { hardened_steel: 'Hardened steel', stainless_steel: 'Stainless steel', tungsten_carbide: 'Tungsten carbide', brass: 'Brass', E3D: 'E3D' };
function parseHotendType(raw) {
  const t = String(raw === undefined || raw === null ? '' : raw).trim().slice(0, 24);
  if (t === 'undefine') return { tool: 'nozzle', material: null, flow: null, diameter: null, known: false };
  if (MATERIAL_KEY[t]) return { tool: 'nozzle', material: MATERIAL_KEY[t], flow: null, diameter: null, known: true };
  if (t === 'N/A') return { tool: 'nozzle', material: null, flow: null, diameter: null, known: false };
  if (t.length >= 4 && t[0] === 'H') {
    const dash = t.indexOf('-');
    const d = dash > 0 ? Number(t.slice(dash + 1)) : NaN;
    const material = MATERIAL_CODE[t.slice(2, 4)] || null;
    return { tool: 'nozzle', material, flow: FLOW[t[1]] || null,
      diameter: d > 0 && d < 2 ? Math.round(d * 10) / 10 : null, known: !!material };
  }
  if (t.length >= 4 && t[0] === 'C') return { tool: 'cutter', material: null, flow: null, diameter: null, known: true };
  return { tool: 'nozzle', material: null, flow: null, diameter: null, known: false };
}

const bit = (v, i) => (Number.isInteger(v) && i >= 0 && i < 31 ? (v >> i) & 1 : 0);
const bits = (v, from, count) => (Number.isInteger(v) ? (v >>> from) & ((1 << count) - 1) : 0);

// device.nozzle.info, read as Bambu Studio reads it (DevNozzleSystemParser::ParseV2_0). An id's low
// hex digit is the hotend's number and a second hex digit of 1 puts it on the rack (16 to 21 are R1
// to R6). The exist bitmask, by id, says which positions hold a hotend; stat bits 1 and 2 say
// whether one is unknown or abnormal. Rack positions the report leaves out are empty. null when
// the report says nothing about nozzles.
function readNozzles(p) {
  const nz = p.device && p.device.nozzle;
  const info = nz && Array.isArray(nz.info) ? nz.info : null;
  if (!info) return null;
  const exist = Number.isInteger(nz.exist) ? nz.exist : null;
  const hc = Number.isInteger(nz.hc) ? nz.hc : null;
  const out = [];
  const seen = new Set();
  for (const n of info) {
    const id = Number(n && n.id);
    if (!Number.isInteger(id) || id < 0 || id > 63 || seen.has(id)) continue;
    seen.add(id);
    const rack = ((id >> 4) & 0xf) === 1;
    const type = parseHotendType(n.type);
    let diameter = typeof n.diameter === 'number' || typeof n.diameter === 'string' ? Number(n.diameter) : 0;
    if (type.diameter) diameter = type.diameter;
    const stat = Number.isInteger(n.stat) ? n.stat : null;
    const state = stat === null ? 0 : bits(stat, 1, 2);
    const temp = Number.isInteger(n.temp) ? { current: bits(n.temp, 0, 16), target: bits(n.temp, 16, 16) } : null;
    const wear = Number(n.wear);
    out.push({
      id, rack, label: label(id),
      exists: exist === null ? true : !!bit(exist, id),
      connected: hc !== null && Number.isInteger(n.addr_id) ? !!bit(hc, n.addr_id) : null,
      tool: type.tool,
      diameter: type.tool === 'nozzle' && diameter > 0 && diameter < 2 ? Math.round(diameter * 100) / 100 : null,
      flow: type.flow, material: type.material,
      unknown: state === 2 || (type.tool === 'nozzle' && !type.known && String(n.type || '') === 'N/A'),
      abnormal: state === 1,
      reliable: stat === null ? true : bit(stat, 0) === 0,
      wear: Number.isFinite(wear) && wear >= 0 && wear <= 100 ? wear : null,
      temp: temp && temp.current < 600 ? temp : null,
      type: String((n && n.type) || '').slice(0, 16),
    });
  }
  const rackIds = out.filter((n) => n.rack).map((n) => n.id);
  if (rackIds.length || (p.device.holder && typeof p.device.holder === 'object')) {
    for (let id = 16; id <= 21; id += 1) {
      if (seen.has(id)) continue;
      out.push({ id, rack: true, label: label(id), exists: false, connected: false, tool: 'nozzle', diameter: null, flow: null, material: null,
        unknown: false, abnormal: false, reliable: true, wear: null, temp: null, type: '' });
    }
  }
  return out.sort((a, b) => a.id - b.id);
}
function label(id) {
  if (((id >> 4) & 0xf) === 1) return `R${(id & 0xf) + 1}`;
  return id === 0 ? 'Right' : id === 1 ? 'Left' : `Nozzle ${id + 1}`;
}

// device.extruder, as Bambu Studio reads it (ExtderSystemParser::ParseV2_0): state bits 0 to 3 are
// the extruder count and 4 to 7 the one printing now; each info entry's hnow names the hotend on it
// and info bit 3 says whether it has one.
function readExtruders(p) {
  const ex = p.device && p.device.extruder;
  if (!ex || !Array.isArray(ex.info)) return null;
  const count = Number.isInteger(ex.state) ? Math.min(2, bits(ex.state, 0, 4)) : ex.info.length;
  const list = [];
  for (const e of ex.info) {
    const id = Number(e && e.id);
    if (!Number.isInteger(id) || id < 0 || id > 1 || list.some((x) => x.id === id)) continue;
    if (count && list.length >= count) break;
    // Each toolhead's temperature, packed as Bambu Studio reads it (DevExtruderSystem): current in
    // the low 16 bits, target in the high 16 bits.
    const temp = Number.isInteger(e.temp) && e.temp >= 0 ? { temp: bits(e.temp, 0, 16), target: bits(e.temp, 16, 16) } : {};
    list.push({ id, side: id === 0 ? 'Right' : 'Left', hotend: Number.isInteger(e.hnow) ? e.hnow : null,
      hasHotend: Number.isInteger(e.info) ? !!bit(e.info, 3) : null, ...temp });
  }
  return { list, active: Number.isInteger(ex.state) ? bits(ex.state, 4, 4) : null };
}

// The Ink Dispenser trays in a report, or null when the report says nothing about them.
// index is what a print's Ink mapping names: unit * 4 + tray, and 254 for the outside spool.
// Many printers send only what changed: a tray entry can carry just its amount left, and a unit
// or tray left out of a report is unchanged. So each report is laid over the trays known before
// (prev), as Bambu Studio does. A tray entry that holds nothing but its id is an empty tray, and
// tray_exist_bits, when sent, says which trays hold a spool.
const TRAY_FIELDS = ['tray_type', 'tray_color', 'tray_sub_brands', 'tray_info_idx', 'remain'];
function readTrays(p, prev) {
  const units = p.ams && Array.isArray(p.ams.ams) ? p.ams.ams : null;
  const ext = p.vt_tray && typeof p.vt_tray === 'object' ? [p.vt_tray] : [];
  if (!units && !ext.length) return null;
  const before = new Map((Array.isArray(prev) ? prev : []).map((t) => [t.index, t]));
  const bits = (v) => { const n = parseInt(String(v ?? ''), 16); return Number.isFinite(n) && /^[0-9a-fA-F]{1,8}$/.test(String(v)) ? n : null; };
  const exist = p.ams ? bits(p.ams.tray_exist_bits) : null;
  const unitsThere = p.ams ? bits(p.ams.ams_exist_bits) : null;
  const out = new Map();
  const one = (t, unit, index, label, hum, extruder) => {
    const old = before.get(index);
    const sent = TRAY_FIELDS.some((k) => t[k] !== undefined);
    // An entry with only its id is an empty tray; one with some fields changes only those.
    const field = (k) => (t[k] !== undefined ? t[k] : sent && old ? old.raw?.[k] : undefined);
    const raw = Object.fromEntries(TRAY_FIELDS.map((k) => [k, field(k)]));
    const type = String(raw.tray_type || '').slice(0, 24);
    const hex = /^[0-9a-fA-F]{6}/.test(String(raw.tray_color || '')) ? '#' + String(raw.tray_color).slice(0, 6).toUpperCase() : '';
    const remain = Number(raw.remain);
    const idx = /^[A-Za-z0-9_-]{1,16}$/.test(String(raw.tray_info_idx || '')) ? String(raw.tray_info_idx) : '';
    const held = index === 254 || exist === null || ((exist >> index) & 1) === 1;
    const empty = !type || !held;
    out.set(index, { index, unit, label, type: empty ? '' : type, colour: empty ? '' : hex, name: empty ? '' : String(raw.tray_sub_brands || '').slice(0, 40),
      idx: empty ? '' : idx, empty, remain: !empty && remain >= 0 && remain <= 100 ? remain : null,
      ...(extruder !== undefined ? { extruder } : old && old.extruder !== undefined ? { extruder: old.extruder } : {}),
      ...(unit !== null ? { humidity: hum !== undefined ? hum : old?.humidity ?? null } : {}), raw: empty ? {} : raw });
  };
  for (const u of units || []) {
    const unit = Number(u.id);
    if (!(unit >= 0 && unit < 16) || !Array.isArray(u.tray)) continue;
    // Newer firmware sends the unit's humidity in per cent; older firmware only a level, which is not shown.
    const h = u.humidity_raw === undefined || u.humidity_raw === null || u.humidity_raw === '' ? NaN : Number(u.humidity_raw);
    const hum = u.humidity_raw === undefined ? undefined : h >= 0 && h <= 100 ? h : null;
    // The extruder a unit feeds, as Bambu Studio reads it (DevFilaSystemParser: info bits 8 to 11;
    // 0 is the right, main extruder, 1 the left; 0xE means not bound to one).
    const info = /^[0-9a-fA-F]{1,16}$/.test(String(u.info ?? '')) ? Number((BigInt('0x' + u.info) >> 8n) & 15n) : null;
    const extruder = info === 0 || info === 1 ? info : undefined;
    for (const t of u.tray) {
      const tray = Number(t.id);
      if (!(tray >= 0 && tray < 4)) continue;
      one(t, unit, unit * 4 + tray, `${String.fromCharCode(65 + unit)}${tray + 1}`, hum, extruder);
    }
  }
  for (const t of ext) one(t, null, 254, 'Outside spool');
  // Trays this report left out stay as they were, unless the unit is gone or the tray now says empty.
  for (const [index, t] of before) {
    if (out.has(index)) continue;
    if (index !== 254 && unitsThere !== null && ((unitsThere >> t.unit) & 1) === 0) continue;
    if (index !== 254 && exist !== null && ((exist >> index) & 1) === 0) { out.set(index, { ...t, type: '', colour: '', name: '', idx: '', empty: true, remain: null, raw: {} }); continue; }
    out.set(index, t);
  }
  return [...out.values()].sort((a, b) => a.index - b.index);
}

// ams_mapping uses unit * 4 + slot per Ink, 254/255 for an outside spool and -1 for unused.
// ams_mapping2 spells the same as { ams_id, slot_id }, with 255/255 for unused and ams 255 for
// the outside spools.
function amsMapping2(mapping) {
  return mapping.map((v) => {
    const n = Number(v);
    if (n === 254 || n === 255) return { ams_id: 255, slot_id: n - 254 };
    if (!(n >= 0 && n < 254)) return { ams_id: 255, slot_id: 255 };
    return { ams_id: Math.floor(n / 4), slot_id: n % 4 };
  });
}

function commandPayload(kind, seq, opts = {}) {
  const s = String(seq);
  switch (kind) {
    case 'pushall': return { pushing: { sequence_id: s, command: 'pushall' } };
    case 'pause': case 'resume': case 'stop': return { print: { sequence_id: s, command: kind } };
    case 'light': return { system: { sequence_id: s, command: 'ledctrl', led_node: 'chamber_light', led_mode: opts.on ? 'on' : 'off', led_on_time: 500, led_off_time: 500, loop_times: 0, interval_time: 0 } };
    // A new target temperature for the nozzle or the bed, in whole degrees within safe limits.
    case 'temp': {
      const part = opts.part === 'bed' ? 'bed' : opts.part === 'nozzle' ? 'nozzle' : null;
      const max = part === 'bed' ? 110 : 300;
      const t = Math.round(Number(opts.target));
      if (!part || !(t >= 0 && t <= max)) throw new Error(`Choose a ${part || 'nozzle or bed'} target from 0 to ${max} °C`);
      // A printer with two toolheads takes each nozzle's target by its index, as Bambu Studio sends it
      // (command_set_nozzle_new); 0 is the right nozzle and 1 the left.
      if (part === 'nozzle' && (opts.extruder === 0 || opts.extruder === 1)) {
        return { print: { sequence_id: s, command: 'set_nozzle_temp', extruder_index: opts.extruder, target_temp: t } };
      }
      return { print: { sequence_id: s, command: 'gcode_line', param: `${part === 'bed' ? 'M140' : 'M104'} S${t}\n` } };
    }
    // The print speed level: 1 Silent, 2 Standard, 3 Sport, 4 Ludicrous.
    case 'speed': {
      const lvl = Math.round(Number(opts.level));
      if (!(lvl >= 1 && lvl <= 4)) throw new Error('Choose a print speed from Silent to Ludicrous');
      return { print: { sequence_id: s, command: 'print_speed', param: String(lvl) } };
    }
    // The part cooling fan, in per cent.
    case 'fan': {
      const pct = Math.round(Number(opts.percent));
      if (!(pct >= 0 && pct <= 100)) throw new Error('Choose a fan speed from 0 to 100 %');
      return { print: { sequence_id: s, command: 'gcode_line', param: `M106 P1 S${Math.round((pct / 100) * 255)}\n` } };
    }
    // One or more live G-code lines, used for the door chime.
    case 'gcode-line': return { print: { sequence_id: s, command: 'gcode_line', param: String(opts.gcode || '') } };
    // H2C hotend rack, as Bambu Studio's Device page sends it (PageHotend.cpp): from a rack
    // position (16 to 21, R1 to R6) to the toolhead (0) mounts that hotend; from 0 to an empty
    // rack position puts the mounted one back. temper_check is left on, so the printer still
    // checks the chamber temperature for the Ink at the hotend inlet.
    case 'nozzle-exchange': {
      const from = Number(opts.from); const to = Number(opts.to);
      const rack = (n) => Number.isInteger(n) && n >= 16 && n <= 21;
      if (!((rack(from) && to === 0) || (from === 0 && rack(to)))) throw new Error('Choose a rack position to mount, or an empty one to put the hotend back');
      return { print: { sequence_id: s, command: 'nozzle_exchange', from, to } };
    }
    case 'print-gcode': return { print: { sequence_id: s, command: 'gcode_file', param: `/sdcard/${opts.name}` } };
    case 'print-3mf': return { print: {
      sequence_id: s, command: 'project_file', param: `Metadata/plate_${opts.plate || 1}.gcode`,
      project_id: '0', profile_id: '0', task_id: '0', subtask_id: '0', subtask_name: opts.name.replace(/\.3mf$/i, ''),
      url: opts.ftp ? `ftp:///${opts.name}` : `file:///sdcard/${opts.name}`, md5: opts.md5 || '', timelapse: !!opts.timelapse, bed_type: 'auto',
      bed_levelling: opts.levelling !== false, bed_leveling: opts.levelling !== false, flow_cali: !!opts.flowCali,
      // Newer printers decide from these whole-number fields and ignore the true/false ones.
      ...(opts.ftp ? { file: opts.name, auto_bed_leveling: opts.levelling !== false ? 1 : 0, extrude_cali_flag: opts.flowCali ? 1 : 0 } : {}),
      vibration_cali: false, layer_inspect: false, use_ams: !!opts.useAms,
      ...(opts.useAms && Array.isArray(opts.amsMapping) && opts.amsMapping.length ? { ams_mapping: opts.amsMapping.map((n) => Number(n)) } : {}),
      // Newer printers also read ams_mapping2: the unit and slot for each Ink, as Bambu Studio sends.
      ...(opts.ftp && opts.useAms && Array.isArray(opts.amsMapping) && opts.amsMapping.length ? { ams_mapping2: amsMapping2(opts.amsMapping) } : {}),
    } };
    default: throw new Error(`Unknown printer command: ${kind}`);
  }
}

// The name the file gets on the printer: the job name when one is given, else the file's own name.
function safeRemoteName(localPath, wanted) {
  const ext = path.extname(localPath).toLowerCase();
  if (ext !== '.gcode' && ext !== '.3mf') throw new Error('Only .gcode and .3mf files can be sent to the printer');
  const own = path.basename(localPath, path.extname(localPath));
  const from = typeof wanted === 'string' && wanted.trim() ? wanted.trim().replace(/\.(gcode|3mf)$/i, '') : own;
  // Printers refuse names with extra dots ("MACETA.stl.gcode"), so model extensions go and dots become _.
  const base = from.replace(/(\.gcode)?\.(stl|obj|step|stp|amf|3mf|gcode)$/i, '').replace(/[^\w-]+/g, '_').replace(/^[_-]+|_+$/g, '').slice(0, 60) || 'print';
  return base + ext;
}

// The engine's print file next to a sliced G-code (plate.gcode -> plate.gcode.3mf), only when
// the G-code inside it is this exact G-code, checked by its MD5. Anything else returns null.
function slicedPackageFor(gcodePath) {
  const pkg = gcodePath.replace(/\.gcode$/i, '.gcode.3mf');
  try {
    if (pkg === gcodePath || !fs.statSync(pkg).isFile()) return null;
    const zip = openZip(pkg);
    try {
      if (!zip.has('Metadata/slice_info.config') || !zip.has('Metadata/plate_1.gcode')) return null;
      const want = crypto.createHash('md5').update(fs.readFileSync(gcodePath)).digest('hex').toUpperCase();
      // The writer stores the plate G-code's MD5 beside it; reading that avoids unpacking a long print.
      const inner = zip.has('Metadata/plate_1.gcode.md5')
        ? zip.read('Metadata/plate_1.gcode.md5', { maxBytes: 64 }).toString('utf8').trim().toUpperCase()
        : crypto.createHash('md5').update(zip.read('Metadata/plate_1.gcode', { maxBytes: 512 * 1024 * 1024 })).digest('hex').toUpperCase();
      return inner === want ? pkg : null;
    } finally { zip.close(); }
  } catch { return null; }
}

// Newer models refuse file:///sdcard paths with "unsupported print file path or name"; see
// Models.usesSdcard. They start plain G-code only inside a .gcode.3mf, as Bambu Studio sends it.
const usesSdcard = (serial, reportedModel) => Models.usesSdcard(serial, reportedModel);

// The file as the printer takes it, and the name it gets there. A newer printer (ftpPaths)
// starts plain G-code only inside a .gcode.3mf, so a G-code file becomes the engine's print file
// for that exact G-code when there is one, else a temporary wrapper. With project set, G-code is
// always packaged that way: Bambu Studio and its network plugin only ever send a project file.
// Call cleanup() when done to remove a temporary wrapper.
function preparePrintFile(localPath, { name: wanted, plate = 1, ftpPaths = false, project = false } = {}) {
  let name = safeRemoteName(localPath, wanted);
  let wrapped = null;
  const pack = (ftpPaths || project) && name.endsWith('.gcode');
  const sliced = pack ? slicedPackageFor(localPath) : null;
  if (sliced) {
    // The engine's print file for this exact G-code: what Bambu Studio itself would send.
    name = name.replace(/\.gcode$/, '.gcode.3mf');
    localPath = sliced;
    plate = 1;
  } else if (pack) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-send-'));
    wrapped = path.join(dir, 'plate.gcode.3mf');
    fs.writeFileSync(wrapped, gcodeTo3mf(fs.readFileSync(localPath), 1));
    name = name.replace(/\.gcode$/, '.gcode.3mf');
    localPath = wrapped;
    plate = 1;
  }
  return { path: localPath, name, plate, cleanup: () => { if (wrapped) fs.rmSync(path.dirname(wrapped), { recursive: true, force: true }); } };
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
    c.assertRecord?.();
    const checkPeer = makePeerCheck(c.serial, c.fingerprint, (fp) => { this.emit('trusted', fp); c.fingerprint = fp; });
    const verifyPeer = cert => { c.assertRecord?.(); checkPeer(cert); c.assertRecord?.(); };
    this.mqtt = new MqttClient({ host: c.host, port: c.mqttPort || 8883, username: 'bblp', password: c.accessCode, verifyPeer });
    this.mqtt.on('message', (_topic, payload) => {
      let msg; try { msg = JSON.parse(payload.toString('utf8')); } catch { return; }
      this.status = mergeStatus(this.status, msg);
      this.emit('status', this.status);
    });
    this.mqtt.on('close', () => { this.status = { ...this.status, state: 'OFFLINE', stateReportedAt: null }; this.emit('status', this.status); this.emit('close'); });
    this.mqtt.on('error', (e) => this.emit('error', e));
    await this.mqtt.connect();
    c.assertRecord?.();
    this.mqtt.subscribe(`device/${c.serial}/report`);
    this.send('pushall');
  }
  send(kind, opts) { this.mqtt.publish(`device/${this.cfg.serial}/request`, JSON.stringify(commandPayload(kind, this.seq++, opts))); }
  // The file as the printer will take it; see preparePrintFile.
  prepareFile(localPath, { name, plate, project } = {}) {
    return preparePrintFile(localPath, { name, plate, project, ftpPaths: !usesSdcard(this.cfg.serial, this.status && this.status.model) });
  }
  async sendFile(localPath, { start = true, plate = 1, useAms = false, name: wanted, levelling = true, flowCali = false, timelapse = false, amsMapping, beforePrint, beforeUpload, assertDestination } = {}, onProgress) {
    const ftpPaths = !usesSdcard(this.cfg.serial, this.status && this.status.model);
    const prepared = preparePrintFile(localPath, { name: wanted, plate, ftpPaths });
    let name = prepared.name;
    localPath = prepared.path;
    plate = prepared.plate;
    try {
    assertDestination?.();
    const ftp = new FtpsUploader({ host: this.cfg.host, port: this.cfg.ftpPort || 990, password: this.cfg.accessCode,
      verifyPeer: makePeerCheck(this.cfg.serial, this.cfg.fingerprint), assertDestination, beforeUpload });
    try { await ftp.connect(); await ftp.upload(localPath, name, onProgress); } finally { await ftp.close().catch(() => {}); }
    if (start) {
      const project = name.endsWith('.3mf');
      let md5;
      try {
        if (project) md5 = crypto.createHash('md5').update(fs.readFileSync(localPath)).digest('hex');
        if (beforePrint) await beforePrint();
        assertDestination?.();
      } catch {
        throw Object.assign(new Error('The file was uploaded, but the print was not started. Check the printer before sending again.'), { code: 'uploaded-not-started' });
      }
      try {
        if (project) this.send('print-3mf', { name, plate, md5, useAms, levelling, flowCali, timelapse, amsMapping, ftp: ftpPaths });
        else this.send('print-gcode', { name });
      } catch {
        throw Object.assign(new Error('The file was uploaded, but print start could not be confirmed. Check the printer before sending again.'), { code: 'start-uncertain' });
      }
    }
    return { name };
    } finally {
      prepared.cleanup();
    }
  }
  disconnect() { if (this.mqtt) this.mqtt.end(); }
}

module.exports = { LanPrinter, validatePrinter, mergeStatus, readTrays, parseHotendType, commandPayload, makePeerCheck, safeRemoteName, slicedPackageFor, preparePrintFile, amsMapping2 };
