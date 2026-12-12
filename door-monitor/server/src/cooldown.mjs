// Cool down after a print: when a print ends, every fan is turned to full and stays there
// until the bed and the chamber are cool enough to open the door and take the part out, or
// until five minutes have passed. The same rule as the Cool down card in Bambu Studio MD3,
// run here so that it works while every computer with Bambu Studio is closed.

// Cool enough to handle, for the bed and for the chamber air.
export const TARGET_C = 40;
// The fans never run longer than this, whatever the temperatures say.
export const TIMEOUT_MS = 5 * 60 * 1000;

const state = (gcodeState) => String(gcodeState || '').toUpperCase();

export function isPrinting(gcodeState) {
  return ['RUNNING', 'PAUSE', 'PREPARE', 'SLICING'].includes(state(gcodeState));
}

// A print that finished and one that failed or was stopped both leave a hot printer behind.
export function hasEnded(gcodeState) {
  return ['FINISH', 'FAILED'].includes(state(gcodeState));
}

// A printer without a chamber sensor reports nothing (or zero), so only the bed decides. An
// unknown bed temperature never counts as cool.
export function coolEnough(bed, chamber) {
  return typeof bed === 'number' && bed <= TARGET_C && (!(chamber > 0) || chamber <= TARGET_C);
}

// The part cooling (P1), auxiliary (P2) and chamber (P3) fans, all to full or all off, as
// live commands. A printer without one of these fans ignores its line.
export function fansGcode(on) {
  const speed = on ? 255 : 0;
  return [1, 2, 3].map((fan) => `M106 P${fan} S${speed}\n`).join('');
}

// Follows the printer's reports and says when to turn the fans on ('on') and off ('off').
// A cool down starts only on a change from printing to ended that this session saw happen, so
// starting the monitor beside a printer that finished hours ago starts nothing.
export class CooldownSession {
  constructor() { this.reset(); }

  reset() {
    this.wasPrinting = false;
    this.phase = 'idle';
    this.startedMs = 0;
  }

  observe({ gcodeState, bed, chamber }, nowMs, enabled) {
    if (this.phase === 'cooling') {
      if (isPrinting(gcodeState)) {
        // A new print owns the fans from here on; leave them alone.
        this.wasPrinting = true;
        this.phase = 'idle';
        return null;
      }
      if (!enabled) { this.phase = 'idle'; return 'off'; }
      if (coolEnough(bed, chamber)) { this.phase = 'cooled'; return 'off'; }
      if (nowMs - this.startedMs >= TIMEOUT_MS) { this.phase = 'timed-out'; return 'off'; }
      return null;
    }
    if (isPrinting(gcodeState)) {
      this.wasPrinting = true;
      this.phase = 'idle';
      return null;
    }
    const justEnded = this.wasPrinting && hasEnded(gcodeState);
    this.wasPrinting = false;
    if (!justEnded || !enabled) return null;
    // Already cool (a short print on a cold bed): nothing to blow at.
    if (coolEnough(bed, chamber)) { this.phase = 'cooled'; return null; }
    this.phase = 'cooling';
    this.startedMs = nowMs;
    return 'on';
  }

  remainingMs(nowMs) {
    return this.phase === 'cooling' ? Math.max(0, TIMEOUT_MS - (nowMs - this.startedMs)) : 0;
  }
}
