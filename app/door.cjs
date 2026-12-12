'use strict';
// Door readings and door chimes for the desktop app. This is a copy of the door monitor's
// door-monitor/server/src/door.mjs and chimes.mjs in CommonJS, because the door monitor is not
// packaged with the desktop app. app/tests/door.test.cjs checks that the two stay the same.
//
// The printer reports its door sensors in `print.stat`, a hexadecimal string whose bits
// 23 to 26 are the front door, the top cover, the left door and the right door. Older
// reports carry the front door in bit 23 of `print.home_flag` instead. Bit 12 of
// `print.fun` says whether the printer has door detection at all.
// SPDX-License-Identifier: AGPL-3.0-only

const DOORS = [
  { id: 'front', bit: 23 },
  { id: 'top', bit: 24 },
  { id: 'left', bit: 25 },
  { id: 'right', bit: 26 },
];

function hexBit(hex, bit) {
  if (typeof hex !== 'string' || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  return Number((BigInt('0x' + hex) >> BigInt(bit)) & 1n);
}

// The doors in one report: { supported, doors: { front: true|false|null, ... } }.
// A door is null when this report says nothing about it.
function readDoors(print) {
  const result = { supported: null, doors: { front: null, top: null, left: null, right: null } };
  if (!print || typeof print !== 'object') return result;
  const fun = hexBit(print.fun, 12);
  if (fun !== null) result.supported = fun === 1;
  const stat = typeof print.stat === 'string' && print.stat.length > 0 ? print.stat : null;
  if (stat !== null && hexBit(stat, 0) !== null) {
    for (const door of DOORS) result.doors[door.id] = hexBit(stat, door.bit) === 1;
  } else if (Number.isInteger(print.home_flag)) {
    result.doors.front = ((print.home_flag >> 23) & 1) === 1;
  }
  return result;
}

// Keeps the last known state of each door and turns new readings into edges. The first
// reading of a door only records it, so a door that is already open when the app
// connects does not count as an opening. Unknown readings keep the last state.
class DoorTracker {
  constructor() { this.state = { front: null, top: null, left: null, right: null }; }
  reset() { for (const id of Object.keys(this.state)) this.state[id] = null; }
  // Returns [{ door, open }] for every door that changed.
  observe(doors) {
    const edges = [];
    for (const [id, value] of Object.entries(doors || {})) {
      if (value === null || value === undefined || !(id in this.state)) continue;
      const was = this.state[id];
      this.state[id] = value;
      if (was !== null && was !== value) edges.push({ door: id, open: value });
    }
    return edges;
  }
}

// A chime may only play while the printer is not printing: a tune turns the motors on and
// releases them afterwards and waits for the motion queue.
function mayPlay(gcodeState) {
  return !['RUNNING', 'PAUSE', 'PREPARE', 'SLICING'].includes(String(gcodeState || '').toUpperCase());
}

// Notes are MIDI-style pitches (69 = A4 = 440 Hz, 0 = rest) with a length in buzzer ticks.
const SILENT = 'silent';

const OPEN_CHIMES = [
  { id: 'ding_dong', name: 'Ding-dong', yue: '叮噹', notes: [[76, 25], [72, 35]] },
  { id: 'welcome_rise', name: 'Welcome rise', yue: '歡迎上揚', notes: [[72, 8], [76, 8], [79, 8], [84, 20]] },
  { id: 'shop_bell', name: 'Shop bell', yue: '店舖門鈴', notes: [[88, 6], [0, 4], [88, 14]] },
  { id: 'westminster_open', name: 'Westminster, first phrase', yue: '西敏寺鐘聲第一句', notes: [[76, 15], [72, 15], [74, 15], [67, 30]] },
  { id: 'hello_chirp', name: 'Hello chirp', yue: '哈囉啾啾', notes: [[79, 6], [84, 12]] },
  { id: 'marimba_up', name: 'Marimba up', yue: '木琴上行', notes: [[72, 6], [74, 6], [76, 6], [79, 6], [81, 16]] },
  { id: 'single_ping', name: 'Single ping', yue: '一聲叮', notes: [[84, 12]] },
  { id: 'sunlit_steps', name: 'Sunlit steps', yue: '朝陽小徑', notes: [[67, 14], [72, 10], [74, 10], [76, 22], [79, 32]] },
  { id: 'porch_swing', name: 'Porch swing', yue: '門廊鞦韆', notes: [[69, 18], [76, 8], [74, 18], [0, 6], [77, 12], [81, 28]] },
  { id: 'glass_drops', name: 'Glass drops', yue: '玻璃水珠', notes: [[84, 8], [0, 6], [79, 12], [86, 8], [0, 6], [83, 26]] },
  { id: 'paper_kite', name: 'Paper kite', yue: '紙鳶', notes: [[65, 12], [69, 12], [72, 20], [70, 8], [74, 12], [77, 36]] },
  { id: 'morning_post', name: 'Morning post', yue: '晨早郵差', notes: [[67, 10], [71, 10], [74, 20], [0, 8], [71, 10], [79, 30]] },
  { id: 'harbor_lights', name: 'Harbor lights', yue: '海港燈火', notes: [[62, 20], [69, 10], [65, 10], [72, 20], [76, 28]] },
  { id: 'robin_call', name: 'Robin call', yue: '知更鳥', notes: [[79, 9], [83, 12], [0, 9], [81, 9], [84, 12], [86, 28]] },
  { id: 'lantern_waltz', name: 'Lantern waltz', yue: '燈籠圓舞曲', notes: [[72, 20], [76, 10], [79, 10], [74, 20], [77, 10], [81, 25]] },
  { id: 'brass_knock', name: 'Brass knock', yue: '銅環叩門', notes: [[60, 12], [0, 5], [60, 10], [67, 18], [70, 12], [72, 24]] },
  { id: 'garden_gate', name: 'Garden gate', yue: '花園小門', notes: [[64, 20], [71, 12], [69, 12], [67, 14], [74, 30]] },
  { id: 'first_ferry', name: 'First ferry', yue: '頭班渡輪', notes: [[62, 24], [0, 8], [67, 12], [69, 12], [74, 36]] },
  { id: 'clockwork_skip', name: 'Clockwork skip', yue: '發條舞步', notes: [[72, 8], [75, 16], [79, 8], [78, 16], [82, 24]] },
  { id: SILENT, name: 'Silent', yue: '靜音', notes: [] },
];

const CLOSE_CHIMES = [
  { id: 'dong_ding', name: 'Dong-ding', yue: '噹叮', notes: [[72, 20], [76, 30]] },
  { id: 'falling_arpeggio', name: 'Falling arpeggio', yue: '下行琶音', notes: [[84, 8], [79, 8], [76, 8], [72, 20]] },
  { id: 'westminster_close', name: 'Westminster, closing phrase', yue: '西敏寺鐘聲收尾句', notes: [[67, 15], [74, 15], [76, 15], [72, 30]] },
  { id: 'goodnight', name: 'Goodnight', yue: '早唞', notes: [[76, 14], [74, 14], [72, 28]] },
  { id: 'soft_latch', name: 'Soft latch', yue: '輕輕扣門', notes: [[60, 6], [0, 3], [55, 10]] },
  { id: 'double_tap', name: 'Double tap', yue: '敲兩下', notes: [[72, 5], [0, 4], [72, 5]] },
  { id: 'bye_chirp', name: 'Bye chirp', yue: '拜拜啾啾', notes: [[84, 6], [79, 12]] },
  { id: 'evening_steps', name: 'Evening steps', yue: '黃昏小徑', notes: [[79, 16], [76, 10], [74, 10], [71, 18], [67, 32]] },
  { id: 'velvet_curtain', name: 'Velvet curtain', yue: '絨布簾', notes: [[77, 22], [76, 10], [72, 14], [69, 26], [65, 34]] },
  { id: 'night_ferry', name: 'Night ferry', yue: '夜航渡輪', notes: [[74, 24], [0, 8], [69, 16], [65, 12], [62, 32]] },
  { id: 'cedar_box', name: 'Cedar box', yue: '香柏木盒', notes: [[72, 12], [67, 18], [0, 6], [69, 10], [64, 24]] },
  { id: 'last_lantern', name: 'Last lantern', yue: '最後一盞燈', notes: [[81, 18], [77, 10], [74, 10], [76, 22], [69, 30]] },
  { id: 'rain_on_glass', name: 'Rain on glass', yue: '窗上雨點', notes: [[86, 8], [81, 10], [0, 5], [83, 8], [79, 12], [74, 24]] },
  { id: 'library_bell', name: 'Library bell', yue: '書房鐘聲', notes: [[71, 24], [74, 16], [0, 8], [67, 16], [60, 34]] },
  { id: 'slow_waltz', name: 'Slow waltz', yue: '慢圓舞曲', notes: [[76, 20], [72, 10], [69, 10], [74, 20], [71, 10], [67, 30]] },
  { id: 'harbor_fog', name: 'Harbor fog', yue: '海港薄霧', notes: [[65, 26], [68, 12], [67, 16], [63, 22], [60, 32]] },
  { id: 'pocket_watch', name: 'Pocket watch', yue: '懷錶', notes: [[79, 10], [0, 6], [76, 10], [0, 6], [73, 12], [69, 28]] },
  { id: 'quiet_platform', name: 'Quiet platform', yue: '寧靜月台', notes: [[74, 18], [69, 18], [72, 10], [67, 14], [62, 32]] },
  { id: 'moonset', name: 'Moonset', yue: '月落', notes: [[84, 20], [83, 12], [79, 16], [0, 6], [76, 12], [72, 32]] },
  { id: SILENT, name: 'Silent', yue: '靜音', notes: [] },
];

function findChime(list, id) {
  return list.find((chime) => chime.id === id) || list[0];
}

// The live commands for a chime, as Bambu Studio sends them: motors on, queue drained,
// every note on all three buzzer voices, motors released. Empty for Silent.
function chimeGcode(chime) {
  if (!chime || chime.notes.length === 0) return '';
  let out = 'M17\nM400 S1\nM1006 S1\n';
  for (const [midi, ticks] of chime.notes) {
    // M1006 uses 1 for MIDI 24 and reserves 0 for a rest.
    const pitch = midi === 0 ? 0 : midi - 23;
    const volume = pitch > 0 ? 100 : 0;
    out += `M1006 A${pitch} B${ticks} L${volume} C${pitch} D${ticks} M${volume} E${pitch} F${ticks} N${volume}\n`;
  }
  return out + 'M1006 W\nM18\n';
}

module.exports = { DOORS, readDoors, DoorTracker, mayPlay, SILENT, OPEN_CHIMES, CLOSE_CHIMES, findChime, chimeGcode };
