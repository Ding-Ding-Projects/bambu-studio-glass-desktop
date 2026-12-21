'use strict';
// Starting a print through Bambu Lab's network plugin, the way Bambu Studio does it.
//
// Bambu Studio never builds the printer's start command itself. Its PrintJob
// (src/slic3r/GUI/Jobs/PrintJob.cpp) fills a PrintParams and hands it to the plugin:
// a printer reached over the local network gets connect_printer, then the access check
// start_send_gcode_to_sdcard ("verify_job"), then start_local_print; a printer bound to the
// signed-in account gets start_print. The plugin uploads the file and sends the start command.
// This module builds the same PrintParams from the Send print options and drives the plugin host
// (bsg-cloud) through those calls. When the plugin is not installed, not ready, or cannot reach
// the printer before anything was uploaded, it says so and the caller uses the direct route.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Models = require('../ui/lib/printer-models.js');

// Printers whose resources/printers/<type>.json in Bambu Studio sets "ftp_folder": "sdcard/"
// (C11 P1P, C12 P1S, N1 A1 mini, N2S A1). Every other model leaves it empty.
const SDCARD_FOLDER = new Set(['P1P', 'P1S', 'A1', 'A1 mini']);
function ftpFolderFor(serial, reportedModel) {
  return SDCARD_FOLDER.has(Models.modelOf(serial, reportedModel)) ? 'sdcard/' : '';
}

// Bambu Studio's two mapping arrays (SelectMachineDialog::get_ams_mapping_result): the first
// holds tray ids with the outside spool as -1; the second holds { ams_id, slot_id }, 255/255 for
// unused. Glass marks the outside spools 254 and 255.
function mappingStrings(useAms, amsMapping) {
  if (!useAms || !Array.isArray(amsMapping) || !amsMapping.length) return { ams_mapping: '', ams_mapping2: '', ams_mapping_info: '' };
  const v0 = amsMapping.map((n) => {
    const t = Number(n);
    return Number.isInteger(t) && t >= 0 && t < 254 ? t : -1;
  });
  const v1 = amsMapping.map((n) => {
    const t = Number(n);
    if (t === 254 || t === 255) return { ams_id: 255, slot_id: t - 254 };
    if (!(Number.isInteger(t) && t >= 0 && t < 254)) return { ams_id: 255, slot_id: 255 };
    return { ams_id: Math.floor(t / 4), slot_id: t % 4 };
  });
  const info = amsMapping.map((n, i) => ({ ams: v0[i], targetColor: '', filamentId: '', filamentType: '', sourceColor: '' }));
  return { ams_mapping: JSON.stringify(v0), ams_mapping2: JSON.stringify(v1), ams_mapping_info: JSON.stringify(info) };
}

// The PrintParams PrintJob::process fills for a print from the plater, field for field. The keys
// are the PrintParams field names; the host copies them into the plugin's struct.
function buildPrintParams({ serial, ip, accessCode, model, file, name, plate = 1, connectionType = 'lan', options = {} }) {
  const task = String(name || path.basename(file)).replace(/\.gcode\.3mf$|\.3mf$|\.gcode$/i, '');
  const levelling = options.levelling !== false;
  const flowCali = !!options.flowCali;
  const maps = mappingStrings(options.useAms, options.amsMapping);
  return {
    dev_id: String(serial).toUpperCase(),
    task_name: task,
    project_name: task,
    preset_name: `${task}_plate_${plate}`,
    filename: file,
    config_filename: file,
    plate_index: plate,
    ftp_folder: ftpFolderFor(serial, model),
    ftp_file: '',
    ftp_file_md5: '',
    nozzle_mapping: Array.isArray(options.nozzleMapping) && options.nozzleMapping.length ? JSON.stringify(options.nozzleMapping) : '',
    ...maps,
    nozzles_info: Array.isArray(options.nozzlesInfo) ? JSON.stringify(options.nozzlesInfo) : '[]',
    connection_type: connectionType,
    comments: '',
    origin_profile_id: 0,
    stl_design_id: 0,
    origin_model_id: '',
    print_type: 'from_normal',
    dst_file: '',
    dev_name: '',
    dev_ip: ip,
    use_ssl_for_ftp: true,
    use_ssl_for_mqtt: true,
    username: 'bblp',
    password: accessCode,
    task_bed_leveling: levelling,
    task_flow_cali: flowCali,
    task_vibration_cali: false,
    task_layer_inspect: true,
    task_record_timelapse: !!options.timelapse,
    task_timelapse_use_internal: false,
    task_use_ams: !!options.useAms,
    task_bed_type: 'auto',
    extra_options: '',
    // Bambu Studio's options read 0 off, 1 on, 2 auto. Glass offers on and off; the hidden
    // nozzle offset option stays on its default, auto, and the pressure advance switch on its
    // default, which sends 0.
    auto_bed_leveling: levelling ? 1 : 0,
    auto_flow_cali: flowCali ? 1 : 0,
    auto_offset_cali: 2,
    extruder_cali_manual_mode: 0,
    task_ext_change_assist: false,
    try_emmc_print: false,
    svc_context: '',
    slicer_uid: '',
    queue_plate_id: '',
  };
}

// What a plugin result code means for the person.
function describeCode(code) {
  switch (code) {
    case -4010: case -2040: case -3090: return 'The file is too large for the printer (over 1 GB).';
    case -4020: case -5010: case -2130: return 'The file could not be uploaded to the printer.';
    case -4030: return 'The file was uploaded, but the start command could not be sent.';
    case -6010: return 'The connection to the printer failed.';
    case -6020: return 'The connection to the Bambu Lab server failed.';
    case -18: return 'The print was cancelled.';
    case -26: return 'The plugin refused the job because the file is not signed as the printer expects.';
    default: return `The Bambu network plugin could not start the print (code ${code}).`;
  }
}

const CHECK_FILE_TEXT = 'just a test file';   // Bambu Studio's resources/check_access_code.txt

function createPluginSender({ getHost, tmpdir = os.tmpdir(), connectWaitMs = 15000, printTimeoutMs = 30 * 60 * 1000 } = {}) {
  let busy = false;

  // Returns { used: false, reason } when the direct route should be used instead, or
  // { used: true, route, code } after the plugin started the print. Throws when the plugin may
  // have uploaded or started something, so the caller never sends a second time.
  return async function sendThroughPlugin({ serial, ip, accessCode, model, file, name, plate, options = {}, connectionType = 'lan', ready, onProgress }) {
    const host = typeof getHost === 'function' ? getHost() : null;
    const caps = host?.printCaps;
    if (!host || !host.ready) return { used: false, reason: 'The Bambu network plugin is not installed or not running.' };
    if (connectionType === 'lan' && !(caps?.connect && caps?.local)) return { used: false, reason: 'This version of the Bambu network plugin cannot print over the local network.' };
    if (connectionType === 'cloud' && !caps?.cloud) return { used: false, reason: 'This version of the Bambu network plugin cannot print through Bambu Lab\'s servers.' };
    if (busy) return { used: false, reason: 'The Bambu network plugin is busy with another print.' };
    busy = true;
    let connected = false;
    let checkDir = null;
    const previous = host.onEvent;
    try {
      if (connectionType === 'lan') {
        const c = await host.call('connect_printer', JSON.stringify({ dev_id: String(serial).toUpperCase(), dev_ip: ip, password: accessCode, use_ssl: true, wait_ms: connectWaitMs }), { timeoutMs: connectWaitMs + 5000 });
        if (!c?.ok) return { used: false, reason: 'The Bambu network plugin could not connect to the printer.' };
        connected = true;
        // PrintJob checks the access code by uploading a small file first.
        if (caps.verify) {
          checkDir = fs.mkdtempSync(path.join(tmpdir, 'bsg-check-'));
          const check = path.join(checkDir, 'check_access_code.txt');
          fs.writeFileSync(check, CHECK_FILE_TEXT);
          const v = await host.call('print', JSON.stringify({ route: 'verify', dev_id: String(serial).toUpperCase(), project_name: 'verify_job', filename: check, connection_type: 'lan', dev_ip: ip, username: 'bblp', password: accessCode, use_ssl_for_ftp: true, use_ssl_for_mqtt: true }), { timeoutMs: 120000 });
          if (!v?.ok) return { used: false, reason: 'The Bambu network plugin could not upload to the printer with this access code.' };
        }
      }
      // Checks that must pass before anything is sent; a failure here sends nothing.
      if (ready) await ready();
      const params = buildPrintParams({ serial, ip, accessCode, model, file, name, plate, connectionType, options });
      const size = (() => { try { return fs.statSync(file).size; } catch { return 0; } })();
      host.onEvent = (e) => {
        if (e.event !== 'print_progress') return;
        if (e.stage === 1 && e.code >= 0 && e.code <= 100 && size) onProgress?.(Math.round((size * e.code) / 100), size);
      };
      let r;
      try {
        r = await host.call('print', JSON.stringify({ route: connectionType === 'cloud' ? 'cloud' : 'local', ...params }), { timeoutMs: printTimeoutMs });
      } catch {
        throw Object.assign(new Error('The Bambu network plugin stopped answering while sending. Check the printer before sending again.'), { code: 'start-uncertain' });
      }
      if (!r?.ok) {
        const code = Number(r?.code);
        const error = new Error(Number.isFinite(code) ? describeCode(code) : (r?.error || 'The Bambu network plugin could not start the print.'));
        if (code === -4030) error.code = 'start-uncertain';
        else if (!Number.isFinite(code)) error.code = 'start-uncertain';
        error.pluginCode = Number.isFinite(code) ? code : null;
        throw error;
      }
      onProgress?.(size, size);
      return { used: true, route: connectionType === 'cloud' ? 'plugin-cloud' : 'plugin-lan', code: r.code };
    } finally {
      host.onEvent = previous;
      if (checkDir) fs.rmSync(checkDir, { recursive: true, force: true });
      if (connected) await host.call('disconnect_printer').catch(() => {});
      busy = false;
    }
  };
}

module.exports = { createPluginSender, buildPrintParams, mappingStrings, ftpFolderFor, describeCode };
