// The controller only saves its lifetime counters now and then (usually when it turns off), so the stored numbers stay
// still while you play. This keeps the presses made since that last save, so totals go up live and survive a page reload.
import type { DualSense } from './hid.ts';
import type { Counter } from './model.ts';

interface Saved { records: number; activeTime: number; presses: Partial<Record<Counter, number>> }
export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void }

export class PressLog {
  /** since the page was opened */
  session: Partial<Record<Counter, number>> = {};
  /** seen by this browser since the controller last saved its counters */
  pending: Partial<Record<Counter, number>> = {};
  private key = '';
  private mark = { records: -1, activeTime: -1 };
  private dirty = false;
  private store: Store | null;
  constructor(store: Store | null) { this.store = store; }

  /** A controller was identified: bring back what is still missing from its stored counters. */
  bind(id: string, records: number, activeTime: number) {
    const key = 'dt:presses:' + id, before = this.pending;
    if (key === this.key) {
      // read again during the same connection: start over only if the controller saved in between
      if (this.mark.records !== records || this.mark.activeTime !== activeTime) {
        this.pending = {};
        this.mark = { records, activeTime };
        this.dirty = true;
      }
      return;
    }
    this.key = key;
    this.mark = { records, activeTime };
    let saved: Saved | null = null;
    try { saved = JSON.parse(this.store?.getItem(this.key) ?? 'null'); } catch { /* unreadable */ }
    // once the controller saved, those presses are already inside its own total
    const same = saved && saved.records === records && saved.activeTime === activeTime;
    this.pending = same ? { ...saved!.presses } : {};
    for (const k in before)
      this.pending[k as Counter] = (this.pending[k as Counter] ?? 0) + before[k as Counter]!;
    this.dirty = true;
  }
  unbind() {
    this.save();
    this.key = '';
    this.session = {};
    this.pending = {};
  }

  press(b: Counter) {
    this.session[b] = (this.session[b] ?? 0) + 1;
    this.pending[b] = (this.pending[b] ?? 0) + 1;
    this.dirty = true;
  }
  sessionTotal() { return Object.values(this.session).reduce((a, b) => a + (b ?? 0), 0); }

  save() {
    if (!this.dirty || !this.key) return;
    this.dirty = false;
    try {
      this.store?.setItem(this.key, JSON.stringify({ ...this.mark, presses: this.pending } satisfies Saved));
    } catch { /* private mode */ }
  }
}

/** Stored counters plus what was pressed since the controller last saved them. */
export function livePresses(ds: DualSense): Partial<Record<Counter, number>> {
  const out = { ...ds.info?.usage?.presses };
  if (!Object.keys(out).length) return out;
  const p = ds.presses.pending;
  for (const k in p) if (k in out) out[k as Counter] = out[k as Counter]! + p[k as Counter]!;
  return out;
}
/** Finger touches are not button presses, so they are left out of the total. */
export const totalPresses = (p: Partial<Record<Counter, number>>) =>
  Object.entries(p).reduce((n, [k, v]) => n + (k === 'touch' ? 0 : v!), 0);
