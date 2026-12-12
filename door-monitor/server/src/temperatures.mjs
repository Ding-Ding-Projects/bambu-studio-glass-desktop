// Bed and chamber temperatures from a Bambu Lab printer report, decoded the way Bambu Studio
// does. Older reports give plain degrees in `print.bed_temper` and `print.chamber_temper`.
// Newer printers pack the current and target temperature into one integer, with the current
// one in the low 16 bits: `print.device.bed.info.temp` or `print.device.bed_temp`, and
// `print.device.ctc.info.temp` for the chamber. A value is null when this report says nothing
// about it.

const plain = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const packed = (value) => (Number.isInteger(value) && value >= 0 ? value % 65536 : null);

export function readTemperatures(print) {
  if (!print || typeof print !== 'object') return { bed: null, chamber: null };
  const device = print.device && typeof print.device === 'object' ? print.device : {};
  const bed = packed(device.bed_temp) ?? packed(device.bed?.info?.temp) ?? plain(print.bed_temper);
  const chamber = packed(device.ctc?.info?.temp) ?? plain(print.chamber_temper);
  return { bed, chamber };
}
