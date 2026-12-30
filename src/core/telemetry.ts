// Usage counters the controller keeps in its own memory (diagnostic block 0x70/1).
// Layout documented by daidr/dualsense-tester (MIT). Times are in seconds.
import type { Counter } from './model.ts';

export interface StickUse { x: number; y: number; click: number; serial?: string }
export interface Usage {
  /** entries written so far; grows each time the controller saves its counters */
  records: number;
  activeTime: number;
  chargeTime: number;
  hapticTime: number;
  triggerTimeL: number;
  triggerTimeR: number;
  charges: number;
  fullCharges: number;
  powerConnects: number;
  chargeErrors: { voltage: number; temperature: number; circuit: number };
  sources: { pc: number; pcFast: number; charger: number; c15: number; c30: number; unknown: number };
  headsets: number;
  headphones: number;
  usbConnects: number;
  btConnects: number;
  btTimeouts: number;
  startErrors: number;
  sticks?: { l: StickUse; r: StickUse };
  presses?: Partial<Record<Counter, number>>;
  /** old firmware: only the hours of use are available */
  hoursOnly: boolean;
}

/**
 * Button counters are 32-bit. Cells that were never written hold 0xFF.., and some carry leftover bytes in the upper half.
 * A small upper half is a real count above 65,535 (a well-used Cross button gets there), so it must be kept.
 */
export function readCount(d: DataView, i: number): number {
  const v = d.getUint32(i, true), lo = v & 0xffff, hi = v >>> 16;
  if (hi < 0x0200) return v;
  return hi >= 0xff00 && lo >= 0xff00 ? 0 : lo;
}
const countHigh = (d: DataView, i: number) => {
  const v = d.getUint16(i + 2, true);
  return v < 0xff00 ? v : 0;
};
const time = (d: DataView, i: number) => {
  const v = d.getUint32(i, true) & 0xffffff;
  return v < 0xffff00 ? v : 0;
};
const u16 = (d: DataView, i: number) => {
  const v = d.getUint16(i, true);
  return v === 0xffff ? 0 : v;
};
const u16or8 = (d: DataView, i: number) => (d.getUint8(i + 1) < 0xe0 ? d.getUint16(i, true) : d.getUint8(i));
const u8 = (d: DataView, i: number) => {
  const v = d.getUint8(i);
  return v === 0xff ? 0 : v;
};
const u32 = (d: DataView, i: number) => {
  const v = d.getUint32(i, true);
  return v === 0xffffffff ? 0 : v;
};
/** Edge trigger strokes: low half may be offset by 0xFF00 */
const stroke = (d: DataView, i: number) => {
  const v = d.getUint32(i, true), lo = v & 0xffff, hi = v >>> 16;
  if (lo >= 0xff00) return lo - 0xff00;
  return hi < 0x0200 ? v : lo;
};
const text = (d: DataView, off: number, max: number) => {
  let s = '';
  for (let i = 0; i < max; i++) {
    const c = String.fromCharCode(d.getUint8(off + i));
    if (!/[0-9A-Z]/.test(c)) break;
    s += c;
  }
  return s || undefined;
};

const ORDER: Counter[] = ['up', 'down', 'left', 'right', 'triangle', 'cross', 'square', 'circle', 'l1', 'l2', 'l3', 'r1',
  'r2', 'r3', 'touch', 'touchpad', 'options', 'create', 'ps', 'mute'
];
const EDGE: [Counter, number][] = [['up', 86],
  ['down', 90],
  ['left', 94],
  ['right', 98],
  ['triangle', 102],
  ['cross', 106],
  ['square', 110],
  ['circle', 114],
  ['l1', 118],
  ['r1', 134],
  ['touch', 150],
  ['touchpad', 154],
  ['options', 158],
  ['create', 162],
  ['ps', 166]];

/** `d` starts after the status byte. */
export function parseUsage(d: DataView, complete: boolean, edge: boolean): Usage {
  const u: Usage = {
    records: 0,
    activeTime: time(d, 21),
    chargeTime: 0,
    hapticTime: 0,
    triggerTimeL: 0,
    triggerTimeR: 0,
    charges: 0,
    fullCharges: 0,
    powerConnects: 0,
    chargeErrors: { voltage: 0, temperature: 0, circuit: 0 },
    sources: { pc: 0, pcFast: 0, charger: 0, c15: 0, c30: 0, unknown: 0 },
    headsets: 0,
    headphones: 0,
    usbConnects: 0,
    btConnects: 0,
    btTimeouts: 0,
    startErrors: 0,
    hoursOnly: !complete,
  };
  if (!complete) return u;
  const rec = d.getUint32(17, true);
  u.records = rec === 0xffffffff ? 0 : edge ? Math.max(0, rec - 0xedf00000) : rec;
  u.chargeTime = time(d, 25);
  u.hapticTime = time(d, 29);
  u.triggerTimeL = readCount(d, 33);
  u.triggerTimeR = readCount(d, 37);
  u.charges = u16or8(d, 41);
  u.fullCharges = u16(d, 60);
  u.powerConnects = u16(d, 55);
  u.sources = {
    pc: u16(d, 43),
    pcFast: u16or8(d, 45),
    charger: u16(d, 47),
    c15: u16(d, 49),
    c30: u16(d, 51),
    unknown: u16(d, 53)
  };
  u.chargeErrors = { voltage: u8(d, 57), temperature: u8(d, 58), circuit: u8(d, 59) };
  u.headsets = u16(d, 62);
  u.headphones = u16(d, 64);
  u.usbConnects = u16(d, 66);
  u.btConnects = u16(d, 68);
  u.btTimeouts = u16(d, 70);
  u.startErrors = u16(d, 72);
  const p: Partial<Record<Counter, number>> = {};
  if (edge) {
    for (const [k, off] of EDGE) p[k] = readCount(d, off);
    p.l2 = stroke(d, 122) + stroke(d, 126) + stroke(d, 130);
    p.r2 = stroke(d, 138) + stroke(d, 142) + stroke(d, 146);
    p.mute = countHigh(d, 170);
    p.backL = countHigh(d, 174);
    p.backR = countHigh(d, 178);
    if (d.byteLength >= 256) {
      p.l3 = u32(d, 211);
      p.r3 = u32(d, 248);
      p.fnL = u32(d, 215);
      p.fnR = u32(d, 252);
      u.sticks = {
        l: { x: u32(d, 199), y: u32(d, 205), click: p.l3, serial: text(d, 182, 17) },
        r: { x: u32(d, 236), y: u32(d, 242), click: p.r3, serial: text(d, 219, 17) },
      };
    }
  } else {
    ORDER.forEach((k, i) => (p[k] = readCount(d, 110 + i * 4)));
    u.sticks = {
      l: { x: u32(d, 86), y: u32(d, 92), click: p.l3! },
      r: { x: u32(d, 98), y: u32(d, 104), click: p.r3! }
    };
  }
  u.presses = p;
  return u;
}

/** Rated life of the Alps RKJXV, the part iFixit found in this controller: https://tech.alpsalpine.com/e/products/detail/RKJXV122400R/ */
export const RATED_CYCLES = 2_000_000;
export const RATED_CLICKS = 500_000;

/** Share of the rated life already used by the busiest axis or click, 0..1+. */
export function stickWear(s: StickUse): number {
  return Math.max(s.x / RATED_CYCLES, s.y / RATED_CYCLES, s.click / RATED_CLICKS);
}

/** Worn by the busiest of the two sticks. */
export const worstWear = (u: Usage) =>
  (u.sticks ? Math.max(stickWear(u.sticks.l), stickWear(u.sticks.r)) : null);

/**
 * Hours at which each step of the scale starts: like new, light, normal, heavy, very heavy.
 * For somebody who plays about 10 hours a week, 250 is half a year, 1,000 two years and 2,500 five.
 */
export const LEVELS = [0, 25, 250, 1000, 2500];
/** iFixit's estimate of the hours to the rated life, at 80 turns a minute. They measured about 100 in a shooter. */
export const IFIXIT_HOURS = 417;
/** At the pace so far: total hours at which the stick reaches its rated life. Null when there is too little to go by. */
export const hoursToRating = (u: Usage, wear: number) => {
  const h = u.activeTime / 3600;
  return h >= 10 && wear > 0.002 ? h / wear : null;
};
/** Position on the scale, 0..5: the whole part is the step. */
export function usePosition(u: Usage): number {
  const h = u.activeTime / 3600;
  let i = LEVELS.length - 1;
  while (h < LEVELS[i]) i--;
  const from = LEVELS[i], to = LEVELS[i + 1] ?? from * 2;
  return i + Math.min(0.98, (h - from) / (to - from));
}

/** "Jul  4 2025 10:10:32" as "4 July 2025": when Sony built this firmware, not when the controller was made. */
export function firmwareDate(build: string) {
  const m = /^(\w{3})\s+(\d+)\s+(\d{4})/.exec(build),
    i = m ? 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3 : -1;
  return m && i >= 0
    ? `${+m[2]} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
      'November', 'December'
    ][i]} ${m[3]}`
    : build;
}
