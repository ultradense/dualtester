// DualSense driver over WebHID. USB: reports 0x01 (in) and 0x02 (out). Bluetooth: 0x31 both ways, with a CRC32.
// Report layout follows the Linux hid-playstation driver; diagnostic commands (0x80/0x81) follow daidr/dualsense-tester (MIT).
import { seal } from './crc32.ts';
import { parseUsage, type Usage } from './telemetry.ts';
import { BatteryTracker } from './battery.ts';
import { LinkMeter } from './link.ts';
import { PressLog } from './session.ts';
import { BUTTONS, COLORS, boardOf, emptyInput, type Calibration, type Counter, type Firmware, type Info, type Link, type RGB, type Vec3 } from './model.ts';

export const SONY = 0x054c;
export const PIDS: Record<number, string> = { 0x0ce6: 'DualSense', 0x0df2: 'DualSense Edge' };
export const isDualSense = (d: HIDDevice) => d.vendorId === SONY && d.productId in PIDS;

export interface Output {
  rgb: RGB;
  leds: number;
  ledLevel: 0 | 1 | 2;
  muteLed: 'auto' | 'off' | 'on' | 'blink';
  micMuted: boolean;
}
export const BLUE: RGB = [0, 64, 255];
export const defaults = (): Output => ({
  rgb: [...BLUE], leds: 0x04, ledLevel: 0, muteLed: 'auto', micMuted: false,
});

type Part = 'light' | 'leds' | 'ledLevel' | 'mute' | 'triggers' | 'takeLight';
const PART_OF: Record<keyof Output, Part> = {
  rgb: 'light', leds: 'leds', ledLevel: 'ledLevel', muteLed: 'mute', micMuted: 'mute',
};
const RESET: Part[] = ['light', 'leds', 'ledLevel', 'mute'];

type Events = { state: []; press: [Counter] };
class Emitter {
  private map: { [K in keyof Events]?: Set<(...a: Events[K]) => void> } = {};
  on<K extends keyof Events>(ev: K, fn: (...a: Events[K]) => void) {
    const set =
      ((this.map[ev] as Set<(...a: Events[K]) => void> | undefined) ??= new Set() as never) as Set<(...a: Events[K]) => void>;
    set.add(fn);
    return () => void set.delete(fn);
  }
  emit<K extends keyof Events>(ev: K, ...a: Events[K]) {
    (this.map[ev] as Set<(...x: Events[K]) => void> | undefined)?.forEach((f) => f(...a));
  }
}

const NTC = { range: 4096, beta: 3950 }; // as measured by dualshock-tools
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const hex = (v: number, n = 2) => (v >>> 0).toString(16).toUpperCase().padStart(n, '0');
const HAT = [
  [1, 0, 0, 0], [1, 1, 0, 0], [0, 1, 0, 0], [0, 1, 1, 0], [0, 0, 1, 0], [0, 0, 1, 1], [0, 0, 0, 1],
  [1, 0, 0, 1]
];

export class DualSense extends Emitter {
  device: HIDDevice | null = null;
  link: Link | null = null;
  input = emptyInput();
  out = defaults();
  info: Info | null = null;
  battery = new BatteryTracker();
  meter = new LinkMeter();
  presses: PressLog;
  /** grows with every change of state or information, so pages know when to repaint static data */
  version = 0;
  rawId = 0;
  raw: DataView | null = null;

  private gen = 0;
  private seqOut = 0;
  private dirty = new Set<Part>();
  private busy: Promise<void> | null = null;
  private timer = 0;
  private lastSend = 0;
  private lock: Promise<unknown> = Promise.resolve();
  private prev = emptyInput().btn;
  private wasTouching = false;

  constructor() {
    super();
    let store: Storage | null = null;
    try { store = localStorage; } catch { /* blocked */ }
    this.presses = new PressLog(store);
  }

  get ready() { return !!this.link; }
  /** everything beyond buttons and sticks needs the real protocol */
  get complete() { return this.link === 'usb' || this.link === 'bt' || this.link === 'demo'; }
  changed() {
    this.version++;
    this.emit('state');
  }

  // ───────── open / close ─────────

  async open(dev: HIDDevice) {
    const gen = ++this.gen;
    if (!dev.opened) await dev.open();
    if (gen !== this.gen) throw new Error('Connection interrupted');
    this.begin(dev, linkOf(dev), {
      model: PIDS[dev.productId] ?? 'DualSense',
      edge: dev.productId === 0x0df2,
      product: dev.productName,
      vid: dev.vendorId,
      pid: dev.productId,
      factory: {}, loading: true, errors: [],
    });
    dev.addEventListener('inputreport', this.onReport);
    // over Bluetooth, reading the calibration also switches the controller to its complete report
    const info = this.info!;
    info.calib = await this.attempt('Calibration', async () => parseCalibration(await this.feature(0x05)), 3);
    info.fw = await this.attempt('Firmware', async () => parseFirmware(await this.feature(0x20)));
    info.factory.mac = await this.attempt('Address', async () => {
      const b = await this.feature(0x09),
        at = (o: number) => [5, 4, 3, 2, 1, 0].map((i) => hex(b[o + i])).join(':');
      if (b.length >= 16 && b.subarray(10, 16).some(Boolean)) info.factory.host = at(10);
      return at(1);
    });
    if (info.fw && !info.edge) {
      const b = boardOf(info.fw.hardware);
      if (b) [info.factory.board, info.factory.revision] = b;
    }
    if (gen !== this.gen) throw new Error('Connection interrupted');
    if (!info.calib && !info.fw) throw new Error('The controller is not answering');
    // after a Bluetooth connection the firmware keeps running its own blue animation until it is told to let go
    if (this.link === 'bt') {
      this.mark('takeLight');
      await this.flush();
    }
    // a game may have left an effect on the triggers
    this.mark(...RESET, 'triggers');
    void this.flush();
    this.changed();
    void this.readDetails(gen).finally(() => {
      if (gen === this.gen && this.info) {
        this.info.loading = false;
        this.changed();
      }
    });
  }

  /** Shared by the real, demo and gamepad sources. */
  begin(dev: HIDDevice | null, link: Link, info: Info) {
    this.device = dev;
    this.link = link;
    this.info = info;
    this.input = emptyInput();
    this.prev = emptyInput().btn;
    this.wasTouching = false;
    this.battery.reset();
    this.meter.reset(performance.now());
    this.out = defaults();
    this.dirty.clear();
  }

  /** Puts the lights back the way they were and lets go of the controller. */
  async close(tellController = true) {
    const dev = this.device;
    if (tellController && dev?.opened) {
      this.resetOutputs();
      await Promise.race([this.flush(), sleep(300)]);
    }
    this.gen++;
    clearTimeout(this.timer);
    this.timer = 0;
    if (dev) {
      dev.removeEventListener('inputreport', this.onReport);
      if (dev.opened) await dev.close().catch(() => {});
    }
    this.presses.unbind();
    this.device = null;
    this.link = null;
    this.info = null;
    this.raw = null;
    this.busy = null;
    this.input = emptyInput();
    this.changed();
  }

  // ───────── output ─────────

  set(patch: Partial<Output>) {
    Object.assign(this.out, patch);
    for (const k in patch) this.dirty.add(PART_OF[k as keyof Output]);
    this.schedule();
  }
  /** Names of the settings that are not at their default. */
  changes(): string[] {
    const o = this.out,
      d = defaults(),
      list: [string, (keyof Output)[]][] = [
        ['Light bar', ['rgb']],
        ['Player lights', ['leds', 'ledLevel']],
        ['Mute light', ['muteLed']],
        ['Microphone', ['micMuted']]
      ];
    return list.filter(([, k]) => k.some((x) => String(o[x]) !== String(d[x]))).map(([n]) => n);
  }
  resetOutputs() {
    this.out = defaults();
    this.mark(...RESET);
    this.schedule();
  }
  private mark(...p: Part[]) { p.forEach((x) => this.dirty.add(x)); }

  private schedule() {
    if (!this.link || this.timer || this.busy) return;
    const gap = this.link === 'bt' ? 16 : 8; // keeps the radio free for input reports
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      void this.flush();
    }, Math.max(0, gap - (performance.now() - this.lastSend)));
  }

  /** Sends whatever changed. Never queues: changes made while sending are merged into the next report. */
  async flush(): Promise<void> {
    if (this.busy) await this.busy;
    if (!this.dirty.size) return;
    const parts = new Set(this.dirty);
    this.dirty.clear();
    if (!this.device?.opened) return;
    this.lastSend = performance.now();
    this.busy = this.sendState(this.compose(parts)).catch((e) => console.warn('output', e));
    await this.busy;
    this.busy = null;
    if (this.dirty.size) this.schedule();
  }

  private compose(p: Set<Part>): Uint8Array<ArrayBuffer> {
    const o = this.out, c = new Uint8Array(47);
    if (p.has('triggers')) {
      c[0] |= 0x0c;
      c[10] = c[21] = 0x05;
    } // 0x05: no effect
    if (p.has('mute')) {
      c[1] |= 0x03;
      c[8] = o.muteLed === 'auto' ? (o.micMuted ? 1 : 0) : { off: 0, on: 1, blink: 2 }[o.muteLed];
      c[9] = o.micMuted ? 0x10 : 0;
    }
    if (p.has('light')) {
      c[1] |= 0x04;
      c.set(o.rgb, 44);
    }
    if (p.has('leds')) {
      c[1] |= 0x10;
      c[43] = (o.leds & 0x1f) | 0x20;
    } // 0x20: change at once instead of fading
    if (p.has('ledLevel')) {
      c[38] |= 0x01;
      c[42] = o.ledLevel;
    }
    if (p.has('takeLight')) {
      c[38] |= 0x02;
      c[41] = 0x02;
    }
    return c;
  }

  private async sendState(c: Uint8Array<ArrayBuffer>) {
    if (this.link === 'usb') return this.device!.sendReport(0x02, c);
    const d = new Uint8Array(77);
    d[0] = this.nextSeq();
    d[1] = 0x10;
    d.set(c, 2);
    seal(d, 0xa2, 0x31);
    return this.device!.sendReport(0x31, d);
  }
  private nextSeq() {
    const s = (this.seqOut & 0x0f) << 4;
    this.seqOut++;
    return s;
  }

  // ───────── reading the controller's memory ─────────

  private async feature(id: number): Promise<Uint8Array> {
    const dev = this.device;
    if (!dev?.opened) throw new Error('not connected');
    const dv = await dev.receiveFeatureReport(id),
      u = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    if (u[0] === id && u.length !== 63) return u.slice();
    const r = new Uint8Array(u.length + 1);
    r[0] = id;
    r.set(u, 1); // some platforms leave the id out
    return r;
  }

  private async attempt<T>(what: string, fn: () => Promise<T>, tries = 2): Promise<T | undefined> {
    const gen = this.gen;
    for (let i = 1; ; i++) {
      try { return await fn(); } catch (e) {
        if (gen !== this.gen) return undefined;
        if (i >= tries) {
          this.info?.errors.push(`${what}: ${(e as Error).message}`);
          return undefined;
        }
        await sleep(120);
      }
    }
  }

  /** Runs one diagnostic command and collects its 56-byte pages. */
  private command(dev: number, act: number, pages = 1, params: number[] = []): Promise<Uint8Array | undefined> {
    const run = async () => {
      const gen = this.gen, d = this.device;
      if (!d?.opened) return undefined;
      const meta = d.collections.flatMap((c) => c.featureReports ?? []).find((r) => r.reportId === 0x80);
      const req = new Uint8Array(meta?.items?.[0]?.reportCount ?? 63);
      req.set([dev, act, ...params]);
      if (this.link === 'bt') seal(req, 0x53, 0x80);
      await d.sendFeatureReport(0x80, req);
      const res = new Uint8Array(pages * 56), t0 = performance.now();
      let n = 0;
      while (gen === this.gen && n < pages && performance.now() - t0 < 1200) {
        const r = await this.feature(0x81);
        if (r[1] === dev && r[2] === act && (r[3] === 2 || r[3] === 3)) {
          res.set(r.subarray(4, 60), n++ * 56);
          if (r[3] === 2) break;
        } else if (n) break;
        else await sleep(10);
      }
      return n ? res : undefined;
    };
    const p = this.lock.then(run, run);
    this.lock = p.catch(() => {});
    return p;
  }

  private async readUsage(): Promise<Usage | null> {
    const { fw, edge } = this.info!;
    const b = await this.command(0x70, 1, edge ? 6 : 4);
    return b && fw ? parseUsage(new DataView(b.buffer, 1), fw.update > (edge ? 374 : 1106), edge) : null;
  }
  private bindPresses() {
    const i = this.info, u = i?.usage;
    if (u && !u.hoursOnly) this.presses.bind(i!.factory.mac ?? 'one', u.records, u.activeTime);
  }
  async refreshUsage() {
    if (!this.device) return;
    const gen = this.gen, u = await this.attempt('Usage', () => this.readUsage());
    if (gen !== this.gen || !u || !this.info) return;
    this.info.usage = u;
    this.bindPresses();
    this.changed();
  }

  private async readDetails(gen: number) {
    const info = this.info!, f = info.factory, fw = info.fw;
    info.usage = (await this.attempt('Usage', () => this.readUsage())) ?? null;
    if (gen !== this.gen) return;
    this.bindPresses();
    this.changed();
    if (!fw) return;
    const get = async (d: number, a: number, p?: number[]) =>
      (gen === this.gen ? this.attempt(`Command ${d}/${a}`, () => this.command(d, a, 1, p), 1) : undefined);
    const txt = (b?: Uint8Array, n = 32) => b && (decode(b.subarray(0, n)) || undefined);
    const hw = fw.hardware & 0xffff;
    if ((fw.type === 2 || fw.type === 3) && hw >= 777 && fw.main >= 65655) {
      f.serial = txt(await get(1, 19));
      if (f.serial) {
        f.colorCode = f.serial.slice(4, 6);
        f.color = COLORS[f.colorCode];
        const b = f.serial[1];
        if (!f.board && !info.edge && '123456'.includes(b)) {
          f.board = `BDM-0${b}0`;
          f.revision = +b;
        }
        if (gen === this.gen) this.changed();
      }
      f.battery = txt(await get(1, 24));
      f.vcmL = txt(await get(1, 26));
      f.vcmR = txt(await get(1, 28));
      f.pcba = txt(await get(1, 17), 24)?.split('').reverse().join('');
      const patch = await this.attempt('Bluetooth patch', () => this.feature(0x22), 1);
      if (patch && patch.length >= 35)
        f.btPatch = '0x' + hex(new DataView(patch.buffer).getUint32(31, true), 8);
      if (patch && patch.length >= 53) {
        const id = patch.subarray(45, 53), v = patch.subarray(39, 43);
        if (id.some((x) => x && x !== 255)) {
          f.touchpad = [...id].map((x) => hex(x)).join('');
          f.touchpadFw = v.join('.');
        }
      }
    }
    const uid = await get(1, 9);
    if (uid && uid[0] === 0) f.uid = '0x' + [...uid.subarray(1, 9)].reverse().map((v) => hex(v)).join('');
    if (hw >= 777) for (const side of [1, 2]) {
      const r = await get(7, 37, [side]);
      if (!r || r[0] !== 0) continue;
      const s = [...r.subarray(12, 19)].map((v) => hex(v)).join(''), m = decode(r.subarray(19, 27));
      if (side === 1) {
        f.triggerL = s;
        f.motorL = m;
      } else {
        f.triggerR = s;
        f.motorR = m;
      }
    }
  }

  /** Battery voltage, and its temperature estimated from the sensor next to it. */
  async batterySensor(): Promise<{ volts: number; celsius: number | null } | undefined> {
    if (this.link === 'demo') return { volts: 3.78, celsius: 24 };
    const r = await this.attempt('Battery sensor', () => this.command(4, 3), 1);
    if (!r) return undefined;
    const mv = r[0] | (r[1] << 8), raw = r[2] | (r[3] << 8);
    if (mv < 2500 || mv > 4500) return undefined;
    return {
      volts: mv / 1000,
      celsius: raw > 0 && raw < NTC.range
        ? 1 / (1 / 298.15 + Math.log(raw / (NTC.range - raw)) / NTC.beta) - 273.15
        : null
    };
  }

  // ───────── input ─────────

  private onReport = (e: HIDInputReportEvent) => {
    const dv = e.data, now = performance.now();
    if (e.reportId === 0x31) {
      if (dv.getUint8(0) & 0x02) return; // sound from the microphone, not buttons
      this.parse(dv, 1);
    } else if (e.reportId === 0x01 && dv.byteLength >= 60) this.parse(dv, 0);
    else if (e.reportId === 0x01) this.parseBasic(dv);
    else return;
    this.rawId = e.reportId;
    this.raw = dv;
    this.commit(now);
  };

  /** Call after `input` was filled in. */
  commit(now: number) {
    const s = this.input;
    this.meter.report(now, s.full ? s.seq : -1);
    if (s.full && this.battery.update(s.level, s.charge, now)) this.changed();
    for (const k of BUTTONS) {
      const v = s.btn[k];
      if (v === this.prev[k]) continue;
      this.prev[k] = v;
      if (v) {
        this.presses.press(k);
        this.emit('press', k);
      }
      if (k === 'mute' && v && this.complete) {
        this.set({ micMuted: !this.out.micMuted });
        this.changed();
      }
    }
    const t = s.touch[0].on || s.touch[1].on;
    if (t && !this.wasTouching) {
      this.presses.press('touch');
      this.emit('press', 'touch');
    }
    this.wasTouching = t;
  }

  private parse(dv: DataView, o: number) {
    const s = this.input, u8 = (i: number) => dv.getUint8(o + i);
    s.full = true;
    s.lx = u8(0);
    s.ly = u8(1);
    s.rx = u8(2);
    s.ry = u8(3);
    s.l2 = u8(4);
    s.r2 = u8(5);
    s.seq = u8(6);
    this.buttons(u8(7), u8(8), u8(9));
    const c = this.info?.calib, ok = !!c?.valid;
    for (let i = 0; i < 3; i++) {
      const g = dv.getInt16(o + 15 + i * 2, true), a = dv.getInt16(o + 21 + i * 2, true);
      s.gyro[i] = g * (ok ? c!.gyroScale[i] : 1 / 16);
      s.accel[i] = ok ? (a - c!.accelBias[i]) * c!.accelScale[i] : a / 8192;
    }
    s.sensorTs = dv.getUint32(o + 27, true);
    for (let t = 0; t < 2; t++) {
      const b = 32 + t * 4, tp = s.touch[t], c0 = u8(b), mid = u8(b + 2);
      tp.on = !(c0 & 0x80);
      tp.id = c0 & 0x7f;
      tp.x = u8(b + 1) | ((mid & 15) << 8);
      tp.y = (mid >> 4) | (u8(b + 3) << 4);
    }
    const st = u8(52), jack = u8(53);
    s.level = Math.min(10, st & 15);
    s.charge = ({
      0: 'discharging',
      1: 'charging',
      2: 'full',
      10: 'voltage',
      11: 'temperature'
    } as const)[st >> 4 as 0]
      ?? 'error';
    s.headphones = !!(jack & 1);
    s.headsetMic = !!(jack & 2);
  }

  private parseBasic(dv: DataView) {
    const s = this.input;
    s.full = false;
    s.lx = dv.getUint8(0);
    s.ly = dv.getUint8(1);
    s.rx = dv.getUint8(2);
    s.ry = dv.getUint8(3);
    this.buttons(dv.getUint8(4), dv.getUint8(5), dv.getUint8(6) & 3);
    s.l2 = dv.getUint8(7);
    s.r2 = dv.getUint8(8);
  }

  private buttons(a: number, b: number, c: number) {
    const k = this.input.btn, h = HAT[a & 15];
    k.up = !!h?.[0];
    k.right = !!h?.[1];
    k.down = !!h?.[2];
    k.left = !!h?.[3];
    k.square = !!(a & 16);
    k.cross = !!(a & 32);
    k.circle = !!(a & 64);
    k.triangle = !!(a & 128);
    k.l1 = !!(b & 1);
    k.r1 = !!(b & 2);
    k.l2 = !!(b & 4);
    k.r2 = !!(b & 8);
    k.create = !!(b & 16);
    k.options = !!(b & 32);
    k.l3 = !!(b & 64);
    k.r3 = !!(b & 128);
    k.ps = !!(c & 1);
    k.touchpad = !!(c & 2);
    k.mute = !!(c & 4);
    k.fnL = !!(c & 16);
    k.fnR = !!(c & 32);
    k.backL = !!(c & 64);
    k.backR = !!(c & 128);
  }
}

export function linkOf(d: HIDDevice): Link {
  return d.collections.some((c) => c.inputReports?.some((r) => r.reportId === 0x31)) ? 'bt' : 'usb';
}

let sjis: TextDecoder | undefined;
const decode = (b: Uint8Array) =>
  (sjis ??= new TextDecoder('shift_jis')).decode(b).replace(/\0[\s\S]*$/, '').replace(/[^\x20-\x7e]/g,
    ''
  ).trim();

export function parseCalibration(b: Uint8Array): Calibration {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), i16 = (o: number) => d.getInt16(o, true);
  const speed = i16(19) + i16(21);
  const g = (o: number) => {
    const den = Math.abs(i16(o)) + Math.abs(i16(o + 2));
    return den ? speed / den : 0;
  };
  const gyroScale: Vec3 = [g(7), g(11), g(15)];
  const bias = [23, 27, 31].map((o) => (i16(o) + i16(o + 2)) / 2) as Vec3;
  const scale = [23, 27, 31].map((o) => {
    const r = i16(o) - i16(o + 2);
    return r ? 2 / r : 0;
  }) as Vec3;
  return {
    gyroScale,
    accelBias: bias,
    accelScale: scale,
    valid: gyroScale.every((v) => v > 0 && v < 1) && scale.every((v) => v > 0 && v < 0.01)
  };
}

function parseFirmware(b: Uint8Array): Firmware {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength),
    s = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n)).replace(/\0.*$/, '').trim();
  return { build: `${s(1, 11)} ${s(12, 8)}`,
    type: d.getUint16(20, true),
    series: d.getUint16(22, true),
    hardware: d.getUint32(24, true),
    main: d.getUint32(28, true),
    update: d.getUint16(44, true),
    sbl: d.getUint32(48, true),
    dsp: d.getUint32(52, true),
    spider: d.getUint32(56, true) };
}
