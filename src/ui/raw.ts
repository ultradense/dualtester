// The report the controller sends, byte by byte, with what each group of bytes means.
import type { DualSense } from '../core/hid.ts';
import { hex } from '../core/hid.ts';
import { BUTTONS, LABEL, axis, type Input } from '../core/model.ts';
import { h } from './dom.ts';
import { NONE, put } from './kit.ts';

const deg = (v: number[], n: number) => v.map((x) => (+x.toFixed(n) || 0).toFixed(n)).join('  ');
/** name, first byte, last byte, what it says now */
const FIELDS: [string, number, number, (s: Input) => string][] = [
  ['left stick', 0, 1, (s) => `x ${axis(s.lx).toFixed(2)}  y ${axis(s.ly).toFixed(2)}`],
  ['right stick', 2, 3, (s) => `x ${axis(s.rx).toFixed(2)}  y ${axis(s.ry).toFixed(2)}`],
  ['l2 and r2', 4, 5, (s) => `${Math.round(s.l2 / 2.55)}%  ${Math.round(s.r2 / 2.55)}%`],
  ['report number', 6, 6, (s) => String(s.seq)],
  ['buttons', 7, 9, (s) => {
    const on = BUTTONS.filter((b) => s.btn[b]);
    return on.length > 2 ? `${on.length} pressed` : on.map((b) => LABEL[b]).join(', ') || 'none pressed';
  }],
  ['gyroscope, °/s', 15, 20, (s) => deg(s.gyro, 0)],
  ['accelerometer, g', 21, 26, (s) => deg(s.accel, 2)],
  ['sensor clock', 27, 30, (s) => String(s.sensorTs)],
  ['touchpad, finger 1', 32, 35, (s) => (s.touch[0].on ? `${s.touch[0].x}, ${s.touch[0].y}` : 'no finger')],
  ['touchpad, finger 2', 36, 39, (s) => (s.touch[1].on ? `${s.touch[1].x}, ${s.touch[1].y}` : 'no finger')],
  ['battery',
    52,
    52,
    (s) => (s.level < 0 ? NONE : `${s.level} of 10, ${s.charge === 'discharging' ? 'on battery' : s.charge}`)
  ],
  ['headset',
    53,
    53,
    (s) => (s.headphones ? (s.headsetMic ? 'headset with microphone' : 'headphones') : 'nothing plugged in')
  ],
];
const WIDE = 16, LEN = 63;

/** The demo has no controller, so its report is put together from what it pretends to do. */
function fake(s: Input) {
  const d = new DataView(new ArrayBuffer(LEN)),
    b = s.btn,
    bits = (...k: boolean[]) => k.reduce((n, v, i) => n | (+v << i), 0);
  [s.lx, s.ly, s.rx, s.ry, s.l2, s.r2, s.seq].forEach((v, i) => d.setUint8(i, v));
  d.setUint8(
    7,
    (b.up
        ? 0
        : b.right
        ? 2
        : b.down
        ? 4
        : b.left
        ? 6
        : 8) | (bits(b.square, b.cross, b.circle, b.triangle) << 4)
  );
  d.setUint8(8, bits(b.l1, b.r1, b.l2, b.r2, b.create, b.options, b.l3, b.r3));
  d.setUint8(9, bits(b.ps, b.touchpad, b.mute));
  s.gyro.forEach((v, i) => d.setInt16(15 + i * 2, v * 16, true));
  s.accel.forEach((v, i) => d.setInt16(21 + i * 2, v * 8192, true));
  d.setUint32(27, s.sensorTs, true);
  s.touch.forEach((t, i) => {
    const o = 32 + i * 4;
    d.setUint8(o, (t.on ? 0 : 0x80) | t.id);
    d.setUint8(o + 1, t.x & 255);
    d.setUint8(o + 2, (t.x >> 8) | ((t.y & 15) << 4));
    d.setUint8(o + 3, t.y >> 4);
  });
  d.setUint8(52, Math.max(0, s.level));
  d.setUint8(53, +s.headphones | (+s.headsetMic << 1));
  return d;
}

export function rawView(ds: DualSense) {
  const el =
    h(`<div class="raw"><div class="hx"></div><div class="fd">${FIELDS.map(([n]) =>
        `<button type="button" class="rw"><span>${n}</span><b></b></button>`).join('')}</div></div>`);
  const grid = el.firstElementChild!, fields = [...el.lastElementChild!.children] as HTMLElement[];
  let bytes: HTMLElement[] = [], shift = 0, sel = -1;
  const of = (i: number) => FIELDS.findIndex((f) => i - shift >= f[1] && i - shift <= f[2]);
  const look = (f: number) => {
    if (f === sel) return;
    sel = f;
    fields.forEach((e, i) => e.classList.toggle('look', i === f));
    bytes.forEach((e, i) => e.classList.toggle('look', f >= 0 && of(i) === f));
  };
  const build = (n: number) => {
    const line = (k: number) =>
      `<div><em>${hex(k * WIDE)}</em>${Array.from({ length: Math.min(WIDE, n - k * WIDE) }, () => `<i>${NONE}</i>`).join('')}</div>`;
    grid.innerHTML = Array.from({ length: Math.ceil(n / WIDE) }, (_, k) => line(k)).join('');
    bytes = [...grid.querySelectorAll('i')];
    bytes.forEach((e, i) => {
      const f = of(i);
      e.classList.toggle('un', f < 0);
      e.onpointerenter = () => look(f);
    });
  };
  grid.addEventListener('pointerleave', () => look(-1));
  fields.forEach((e, i) => {
    e.onpointerenter = e.onfocus = () => look(i);
    e.onpointerleave = e.onblur = () => look(-1);
  });
  build(LEN);
  return {
    el,
    /** which report this is, or "--" */
    draw(): string {
      const d = !ds.ready ? null : ds.link === 'demo' ? fake(ds.input) : ds.raw;
      if (!d) {
        bytes.forEach((e) => {
          e.textContent = NONE;
          e.classList.remove('ch');
        });
        fields.forEach((e) => put(e.lastElementChild!, NONE));
        return NONE;
      }
      const id = ds.link === 'demo' ? 1 : ds.rawId, at = id === 0x31 ? 1 : 0;
      if (d.byteLength !== bytes.length || at !== shift) {
        shift = at;
        build(d.byteLength);
      }
      for (let i = 0; i < d.byteLength; i++) {
        const e = bytes[i], t = hex(d.getUint8(i)), c = e.textContent !== t;
        if (c) e.textContent = t;
        if (e.classList.contains('ch') !== c) e.classList.toggle('ch', c);
      }
      fields.forEach((e, i) => put(e.lastElementChild!, ds.input.full ? FIELDS[i][3](ds.input) : NONE));
      return `report 0x${hex(id)}, ${d.byteLength} bytes`;
    },
    text: () => bytes.map((e) => e.textContent).join(' '),
  };
}
