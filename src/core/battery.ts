// The controller reports its charge as one digit, 0 to 10: "3" means somewhere from 30 to 40%. There is no exact value.
// Showing the middle (35%) made the number seem to drop 10% at once, so the app shows the range instead and only
// narrows it down when it sees the digit change, because at that instant the charge is known.
import type { Charge } from './model.ts';

export interface Range { lo: number; hi: number }
export const rangeOf = (level: number): Range | null =>
  level < 0 ? null : level >= 10 ? { lo: 100, hi: 100 } : { lo: level * 10, hi: level * 10 + 10 };
export const rangeText = (level: number, charge: Charge = 'unknown') => {
  if (charge === 'full') return '100%';
  const r = rangeOf(level);
  return !r ? '—' : r.lo === r.hi ? `${r.lo}%` : `${r.lo}–${r.hi}%`;
};

export class BatteryTracker {
  level = -1;
  charge: Charge = 'unknown';
  since = 0;
  /** times at which the digit changed while the charging state stayed the same */
  private edges: { t: number; level: number }[] = [];

  reset() {
    this.level = -1;
    this.charge = 'unknown';
    this.edges = [];
    this.since = 0;
  }

  /** Returns true when something changed. */
  update(level: number, charge: Charge, now: number): boolean {
    if (level === this.level && charge === this.charge) return false;
    if (charge !== this.charge) {
      this.edges = [];
      this.since = now;
    }
    else if (this.level >= 0) this.edges.push({ t: now, level });
    this.level = level;
    this.charge = charge;
    return true;
  }

  /** Percent per hour, once two changes were seen (one full step of 10%). Null until then. */
  rate(): number | null {
    const e = this.edges;
    if (e.length < 2) return null;
    const a = e[0], b = e[e.length - 1], h = (b.t - a.t) / 3_600_000;
    return h > 0 ? ((b.level - a.level) * 10) / h : null;
  }

  /** Hours until empty (or full while charging). Null when not measurable yet. */
  hoursLeft(now: number): number | null {
    const r = this.rate(), e = this.edges[this.edges.length - 1];
    if (!r || !e) return null;
    // at the change the charge sat exactly on the boundary between the two digits
    const at = r < 0 ? (e.level + 1) * 10 : e.level * 10;
    const pct = at + (r * (now - e.t)) / 3_600_000;
    return Math.max(0, r < 0 ? pct / -r : (100 - pct) / r);
  }
}
