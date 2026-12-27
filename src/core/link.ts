// Connection quality, measured from the reports themselves: how many arrive, how many are missing (each one is numbered)
// and how long the stream goes silent. This tells a stutter on the wireless link apart from a fault in the controller.

export type Grade = 'measuring' | 'good' | 'fair' | 'poor';
export interface LinkStats {
  rate: number;
  lost: number;
  lossPct: number;
  interval: number;
  jitter: number;
  worstGap: number;
  stalls: number;
  grade: Grade
}

/** silence longer than this is felt as a stutter */
export const STALL_MS = 45;
const WINDOW = 10;

interface Slot { got: number; lost: number; worst: number; stalls: number }
const slot = (): Slot => ({ got: 0, lost: 0, worst: 0, stalls: 0 });

export class LinkMeter {
  total = 0;
  lostTotal = 0;
  since = 0;
  /** one value per second for the graph: the longest silence, in ms */
  history: number[] = [];
  private slots: Slot[] = [];
  private cur = slot();
  private curStart = 0;
  private last = 0;
  private seq = -1;
  private mean = 0;
  private dev = 0;
  /** set by the page: the browser itself was busy until this moment, so a gap ending now is not the link's fault */
  busyUntil = 0;

  reset(now: number) {
    this.total = this.lostTotal = 0;
    this.since = now;
    this.history = [];
    this.slots = [];
    this.cur = slot();
    this.curStart = now;
    this.last = 0;
    this.seq = -1;
    this.mean = this.dev = 0;
  }

  /** How long nothing has arrived, in ms. Zero until the first report. */
  silence(now: number) { return this.last ? now - this.last : 0; }

  /** `seq` is the 8-bit report number, or -1 when the report has none. */
  report(now: number, seq: number) {
    this.roll(now);
    this.total++;
    this.cur.got++;
    if (seq >= 0) {
      if (this.seq >= 0) {
        const gap = (seq - this.seq + 256) & 0xff;
        if (gap > 1 && gap < 128) {
          this.cur.lost += gap - 1;
          this.lostTotal += gap - 1;
        }
      }
      this.seq = seq;
    }
    if (this.last) {
      const dt = now - this.last;
      this.mean += (dt - this.mean) * 0.02;
      this.dev += (Math.abs(dt - this.mean) - this.dev) * 0.02;
      if (now > this.busyUntil) {
        if (dt > this.cur.worst) this.cur.worst = dt;
        if (dt > STALL_MS) this.cur.stalls++;
      }
    }
    this.last = now;
  }

  private roll(now: number) {
    if (now - this.curStart < 1000) return;
    // a hidden tab is throttled: start over instead of blaming the link
    if (now - this.curStart > 5000) {
      this.slots = [];
      this.cur = slot();
      this.curStart = now;
      this.last = 0;
      this.seq = -1;
      return;
    }
    this.slots.push(this.cur);
    if (this.slots.length > WINDOW) this.slots.shift();
    this.history.push(this.cur.worst);
    if (this.history.length > 90) this.history.shift();
    this.cur = slot();
    this.curStart += 1000;
    if (now - this.curStart > 1000) this.curStart = now;
  }

  stats(now: number): LinkStats {
    this.roll(now);
    const s = this.slots, last = s[s.length - 1];
    let got = 0, lost = 0, worst = 0, stalls = 0;
    for (const x of s) {
      got += x.got;
      lost += x.lost;
      worst = Math.max(worst, x.worst);
      stalls += x.stalls;
    }
    const lossPct = got + lost ? (lost / (got + lost)) * 100 : 0;
    const silent = this.last ? now - this.last : 0;
    let grade: Grade = 'measuring';
    if (s.length >= 3)
      grade = silent > 400 || stalls >= 4 || lossPct > 3 || worst > 250
      ? 'poor'
      : stalls >= 1 || lossPct > 0.5
      ? 'fair'
      : 'good';
    return {
      rate: last?.got ?? 0,
      lost: this.lostTotal,
      lossPct,
      interval: this.mean,
      jitter: this.dev,
      worstGap: Math.max(worst, silent > STALL_MS ? silent : 0),
      stalls,
      grade
    };
  }
}
