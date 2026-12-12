// A stand-in printer for trying the door monitor without a real one. It speaks just enough
// of the printer's LAN MQTT link (TLS on port 8883) for the monitor to connect, ask for a
// full report and follow the doors, the temperatures and the print state.
//
//   node dev/stand-in-printer.mjs            starts it on 127.0.0.1:8883
//   curl 'http://127.0.0.1:8884/door?id=front&open=1'     opens the front door
//   curl 'http://127.0.0.1:8884/state?gcode=FINISH'       sets the print state
//   curl 'http://127.0.0.1:8884/temp?bed=58&chamber=44'   sets the temperatures
//   curl 'http://127.0.0.1:8884/job?name=Bracket&percent=42&layer=80&layers=190&left=37'
//
// In the monitor, enter host 127.0.0.1, any serial number and any access code. It accepts
// every access code, so never run it on a network you do not trust. It is a development
// tool only and is not part of the container image.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer as createTls } from 'node:tls';
import mqttPacket from 'mqtt-packet';

const MQTT_PORT = Number(process.env.STAND_IN_PORT || 8883);
const CONTROL_PORT = Number(process.env.STAND_IN_CONTROL_PORT || 8884);
// STAND_IN_HOST is the address the printer side listens on. A monitor in a container reaches
// this computer through the Docker network's gateway address, not through 127.0.0.1.
const MQTT_HOST = process.env.STAND_IN_HOST || '127.0.0.1';

const state = {
  doors: { front: false, top: false, left: false, right: false },
  gcode: 'IDLE', bed: 24, chamber: 23, nozzle: 25,
  name: '', percent: 0, layer: 0, layers: 0, left: 0,
};
const BITS = { front: 23, top: 24, left: 25, right: 26 };

function report() {
  let stat = 1n; // bit 0 set, so the monitor reads the doors from `stat`
  for (const [id, open] of Object.entries(state.doors)) if (open) stat |= 1n << BigInt(BITS[id]);
  return {
    print: {
      fun: (1n << 12n).toString(16), // door detection is supported
      stat: stat.toString(16),
      gcode_state: state.gcode,
      bed_temper: state.bed, chamber_temper: state.chamber, nozzle_temper: state.nozzle,
      subtask_name: state.name, mc_percent: state.percent, layer_num: state.layer,
      total_layer_num: state.layers, mc_remaining_time: state.left, print_error: 0, hms: [],
    },
  };
}

// A throwaway certificate, as the real printer's is not one a client can verify either.
const dir = mkdtempSync(path.join(tmpdir(), 'stand-in-printer-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=stand-in-printer',
  '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem')], { stdio: 'ignore' });

const clients = new Set();
function publish(socket, topic) {
  socket.write(mqttPacket.generate({ cmd: 'publish', topic, payload: JSON.stringify(report()), qos: 0, retain: false, dup: false }));
}
function publishAll() {
  for (const c of clients) for (const topic of c.topics) publish(c.socket, topic);
}

createTls({ key: readFileSync(path.join(dir, 'key.pem')), cert: readFileSync(path.join(dir, 'cert.pem')) }, (socket) => {
  const client = { socket, topics: new Set() };
  clients.add(client);
  const parser = mqttPacket.parser({ protocolVersion: 4 });
  parser.on('packet', (packet) => {
    if (packet.cmd === 'connect') socket.write(mqttPacket.generate({ cmd: 'connack', returnCode: 0, sessionPresent: false }));
    else if (packet.cmd === 'subscribe') {
      for (const sub of packet.subscriptions) client.topics.add(sub.topic);
      socket.write(mqttPacket.generate({ cmd: 'suback', messageId: packet.messageId, granted: packet.subscriptions.map(() => 0) }));
    } else if (packet.cmd === 'pingreq') socket.write(mqttPacket.generate({ cmd: 'pingresp' }));
    else if (packet.cmd === 'publish') {
      let body = null;
      try { body = JSON.parse(packet.payload.toString('utf8')); } catch { /* not JSON */ }
      if (body && body.pushing && body.pushing.command === 'pushall') for (const topic of client.topics) publish(socket, topic);
      else if (body && body.print && body.print.command === 'gcode_line') console.log(`G-code: ${String(body.print.param).split('\n').length} line(s)`);
    }
  });
  parser.on('error', () => socket.destroy());
  socket.on('data', (chunk) => parser.parse(chunk));
  socket.on('error', () => {});
  socket.on('close', () => clients.delete(client));
}).listen(MQTT_PORT, MQTT_HOST, () => console.log(`Stand-in printer on ${MQTT_HOST}:${MQTT_PORT}`));

createHttp((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const q = url.searchParams;
  const num = (key, into) => { if (q.has(key) && Number.isFinite(Number(q.get(key)))) state[into] = Number(q.get(key)); };
  if (url.pathname === '/door' && q.get('id') in state.doors) state.doors[q.get('id')] = q.get('open') === '1';
  else if (url.pathname === '/state' && q.get('gcode')) state.gcode = String(q.get('gcode')).toUpperCase();
  else if (url.pathname === '/temp') { num('bed', 'bed'); num('chamber', 'chamber'); num('nozzle', 'nozzle'); }
  else if (url.pathname === '/job') { if (q.has('name')) state.name = q.get('name'); num('percent', 'percent'); num('layer', 'layer'); num('layers', 'layers'); num('left', 'left'); }
  else if (url.pathname !== '/') { res.writeHead(404).end('unknown\n'); return; }
  publishAll();
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(state) + '\n');
}).listen(CONTROL_PORT, '127.0.0.1', () => console.log(`Control on http://127.0.0.1:${CONTROL_PORT}`));
