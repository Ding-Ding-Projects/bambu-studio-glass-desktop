// The connection to one Bambu Lab printer over its LAN MQTT link (TLS on port 8883, user
// `bblp`, the LAN access code as the password). It asks for a full report on connect,
// follows the door sensors and the print state, and sends live G-code commands.

import { EventEmitter } from 'node:events';
import mqtt from 'mqtt';
import { DoorTracker, readDoors } from './door.mjs';
import { readTemperatures } from './temperatures.mjs';

// Job and error fields followed from the reports, beside the door and temperature ones.
const EXTRA = () => ({ printError: 0, hms: [], subtask: null, percent: null, layer: null, totalLayers: null, remainingMinutes: null, nozzleTemp: null });

export class PrinterLink extends EventEmitter {
  // locate({ serial, host, port }) looks for the printer at a new address after it has been
  // unreachable for lostAfterMs; a found address is reported as a 'moved' event.
  constructor({ connectTimeout = 10000, port = 8883, locate = null, lostAfterMs = 30000, searchGapMs = 60000, checkMs = 5000 } = {}) {
    super();
    this.locate = locate;
    this.lostAfterMs = lostAfterMs;
    this.searchGapMs = searchGapMs;
    this.checkMs = checkMs;
    this.watchTimer = null;
    this.client = null;
    this.settings = null;
    this.tracker = new DoorTracker();
    this.status = { connection: 'not-configured', error: null, supported: null, gcodeState: null, bedTemp: null, chamberTemp: null, lastReport: null, ...EXTRA() };
    this.sequence = 1;
    this.connectTimeout = connectTimeout;
    this.port = port;
  }

  configure(settings) {
    this.stop();
    this.settings = settings && settings.host && settings.serial && settings.accessCode ? { ...settings } : null;
    this.tracker.reset();
    this.status = { connection: this.settings ? 'connecting' : 'not-configured', error: null, supported: null, gcodeState: null, bedTemp: null, chamberTemp: null, lastReport: null, ...EXTRA() };
    this.emit('status', this.snapshot());
    if (this.settings) this.start();
  }

  start() {
    const { host, serial, accessCode } = this.settings;
    this.reachedAt = Date.now();
    this.searchedAt = 0;
    if (this.locate) {
      this.watchTimer = setInterval(() => this.followMove(), this.checkMs);
      this.watchTimer.unref?.();
    }
    this.client = mqtt.connect(`mqtts://${host}:${this.port}`, {
      username: 'bblp',
      password: accessCode,
      // The printer serves a certificate signed by its maker's own authority.
      rejectUnauthorized: false,
      reconnectPeriod: 5000,
      connectTimeout: this.connectTimeout,
      clientId: `door-monitor-${Math.random().toString(16).slice(2, 10)}`,
    });
    const report = `device/${serial}/report`;
    this.client.on('connect', () => {
      this.reachedAt = Date.now();
      this.status.connection = 'connected';
      this.status.error = null;
      this.client.subscribe(report, (err) => {
        if (err) this.fail(`Subscribe failed: ${err.message}`);
        else this.request({ pushing: { sequence_id: String(this.sequence++), command: 'pushall' } });
      });
      this.emit('status', this.snapshot());
    });
    this.client.on('message', (topic, payload) => {
      if (topic !== report) return;
      let message;
      try {
        message = JSON.parse(payload.toString('utf8'));
      } catch {
        return;
      }
      this.onReport(message);
    });
    this.client.on('error', (err) => this.fail(err && err.message ? err.message : String(err)));
    this.client.on('offline', () => {
      if (this.status.connection !== 'error') this.status.connection = 'offline';
      this.emit('status', this.snapshot());
    });
    this.client.on('reconnect', () => {
      this.status.connection = 'connecting';
      this.emit('status', this.snapshot());
    });
  }

  // A printer that has not answered for a while may have a new address from the router.
  async followMove() {
    const settings = this.settings;
    if (!settings || this.searching || (this.client && this.client.connected)) return;
    const now = Date.now();
    if (now - this.reachedAt < this.lostAfterMs || now - this.searchedAt < this.searchGapMs) return;
    this.searching = true;
    this.searchedAt = now;
    let found = null;
    try { found = await this.locate({ serial: settings.serial, host: settings.host, port: this.port }); } catch { found = null; }
    this.searching = false;
    if (found && this.settings === settings && found !== settings.host && !(this.client && this.client.connected)) {
      this.emit('moved', { from: settings.host, to: found });
    }
  }

  fail(message) {
    // Never echo the access code back, even inside a library error.
    const code = this.settings && this.settings.accessCode;
    this.status.connection = 'error';
    this.status.error = code ? message.split(code).join('***') : message;
    this.emit('status', this.snapshot());
  }

  onReport(message) {
    const print = message && message.print;
    if (!print) return;
    this.status.lastReport = new Date().toISOString();
    if (typeof print.gcode_state === 'string') this.status.gcodeState = print.gcode_state;
    const { bed, chamber } = readTemperatures(print);
    if (bed !== null) this.status.bedTemp = bed;
    if (chamber !== null) this.status.chamberTemp = chamber;
    if (typeof print.nozzle_temper === 'number') this.status.nozzleTemp = print.nozzle_temper;
    if (typeof print.print_error === 'number') this.status.printError = print.print_error;
    if (Array.isArray(print.hms)) this.status.hms = print.hms.map((h) => hmsCode(h)).filter(Boolean);
    if (typeof print.subtask_name === 'string') this.status.subtask = print.subtask_name;
    if (typeof print.mc_percent === 'number') this.status.percent = print.mc_percent;
    if (typeof print.layer_num === 'number') this.status.layer = print.layer_num;
    if (typeof print.total_layer_num === 'number') this.status.totalLayers = print.total_layer_num;
    if (typeof print.mc_remaining_time === 'number') this.status.remainingMinutes = print.mc_remaining_time;
    // The printer's answer to a start command (and to other commands it acknowledges).
    if (typeof print.command === 'string' && print.command === 'project_file') this.emit('project-reply', { result: print.result, reason: print.reason, sequence: print.sequence_id });
    const { supported, doors } = readDoors(print);
    if (supported !== null) this.status.supported = supported;
    for (const edge of this.tracker.observe(doors)) this.emit('door', edge);
    this.emit('status', this.snapshot());
  }

  request(body) {
    if (!this.client || !this.client.connected) return false;
    this.client.publish(`device/${this.settings.serial}/request`, JSON.stringify(body));
    return true;
  }

  // Sends a full request body built elsewhere, with this link's next sequence number.
  nextSequence() { return this.sequence++; }

  sendGcode(gcode) {
    if (!gcode) return false;
    return this.request({ print: { sequence_id: String(this.sequence++), command: 'gcode_line', param: gcode } });
  }

  snapshot() {
    return { ...this.status, doors: { ...this.tracker.state } };
  }

  stop() {
    if (this.watchTimer) { clearInterval(this.watchTimer); this.watchTimer = null; }
    if (this.client) {
      const old = this.client;
      this.client = null;
      old.removeAllListeners();
      // A connect timeout still pending on the old client fires after this; without a
      // listener that error would end the process.
      old.on('error', () => {});
      old.end(true);
    }
  }
}

// HMS entries arrive as { attr, code } numbers; the readable form is AAAA_AAAA_CCCC_CCCC.
export function hmsCode(h) {
  if (!h || typeof h.attr !== 'number' || typeof h.code !== 'number') return null;
  const hex = (n) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const a = hex(h.attr);
  const c = hex(h.code);
  return `${a.slice(0, 4)}_${a.slice(4)}_${c.slice(0, 4)}_${c.slice(4)}`;
}
