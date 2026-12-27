// The driver and the connection rules, against a simulated controller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from '../src/core/crc32.ts';

type Fn = (e: unknown) => void;
class Bus {
  m = new Map<string, Set<Fn>>();
  addEventListener(t: string, f: Fn) {
    if (!this.m.has(t)) this.m.set(t, new Set());
    this.m.get(t)!.add(f);
  }
  removeEventListener(t: string, f: Fn) {
    this.m.get(t)?.delete(f);
  }
  fire(t: string, e: unknown) {
    [...(this.m.get(t) ?? [])].forEach((f) => f(e));
  }
}

const mem = new Map<string, string>();
const hid = Object.assign(new Bus(), { list: [] as Pad[], asked: 0, async getDevices() {
  return this.list;
}, async requestDevice() {
  this.asked++;
  return this.list.slice(0, 1);
} });
Object.assign(globalThis, {
  window: globalThis,
  location: { search: '' },
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k)
  }
});
Object.defineProperty(globalThis, 'navigator', { value: { hid }, configurable: true });
const { DualSense } = await import('../src/core/hid.ts');
const { Connection } = await import('../src/core/connection.ts');

class Pad extends Bus {
  vendorId = 0x054c;
  productId = 0x0ce6;
  productName = 'DualSense Wireless Controller';
  opened = false;
  collections: unknown[];
  sent: { id: number; d: Uint8Array }[] = [];
  failOpen = 0;
  silent = false;
  records = 5;
  seq = 0;
  private page = 0;
  bt: boolean;
  constructor(bt: boolean) {
    super();
    this.bt = bt;
    this.collections = [{
      inputReports: [{ reportId: bt ? 0x31 : 0x01 }],
      featureReports: [{ reportId: 0x80, items: [{ reportCount: 63 }] }]
    }];
  }
  async open() {
    if (this.failOpen-- > 0) throw new Error('Failed to open the device.');
    this.opened = true;
  }
  async close() { this.opened = false; }
  async sendReport(id: number, d: Uint8Array) { this.sent.push({ id, d: new Uint8Array(d) }); }
  async sendFeatureReport() { this.page = 0; }
  async receiveFeatureReport(id: number) {
    if (this.silent) throw new Error('no answer');
    const u = new Uint8Array(id === 0x81 ? 64 : id === 0x09 ? 20 : id === 0x05 ? 41 : 64);
    u[0] = id;
    const d = new DataView(u.buffer);
    if (id === 0x05) {
      [7, 11, 15].forEach((o) => {
        d.setInt16(o, 8800, true);
        d.setInt16(o + 2, -8800, true);
      });
      d.setInt16(19, 540, true);
      d.setInt16(21, 540, true);
      [23, 27, 31].forEach((o) => {
        d.setInt16(o, 8192, true);
        d.setInt16(o + 2, -8192, true);
      });
    }
    if (id === 0x20) {
      d.setUint16(20, 4, true);
      d.setUint16(44, 0x0630, true);
    }
    if (id === 0x81) {
      const p = this.page++;
      u[1] = 0x70;
      u[2] = 1;
      u[3] = p < 3 ? 3 : 2;
      if (p === 0) {
        d.setUint32(4 + 1 + 17, this.records, true);
        d.setUint32(4 + 1 + 21, 7200, true);
      } else if (p === 2) {
        const cross = 1 + 110 + 5 * 4 - 112;
        d.setUint32(4 + cross, 70_000, true);
      }
    }
    return d;
  }
  /** one input report */
  input(p: { cross?: boolean; mute?: boolean; status?: number } = {}) {
    const o = this.bt ? 1 : 0, u = new Uint8Array(this.bt ? 77 : 63);
    if (this.bt) u[0] = 0x01;
    u.fill(128, o, o + 4);
    u[o + 6] = this.seq++ & 255;
    u[o + 7] = 8 | (p.cross ? 32 : 0);
    u[o + 9] = p.mute ? 4 : 0;
    u[o + 32] = u[o + 36] = 0x80;
    u[o + 52] = p.status ?? 3;
    this.fire('inputreport', { reportId: this.bt ? 0x31 : 0x01, data: new DataView(u.buffer) });
  }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean) => {
  for (let i = 0; i < 300 && !f(); i++) await wait(10);
  assert.ok(f(), f.toString());
};
const setup = (...pads: Pad[]) => {
  mem.clear();
  hid.m.clear();
  hid.list = pads;
  hid.asked = 0;
  const ds = new DualSense(), c = new Connection(ds);
  return { ds, c };
};

test('Bluetooth: sealed reports, light bar taken over, usage read, live presses', async () => {
  const p = new Pad(true), { ds, c } = setup(p);
  await c.start();
  await until(() => c.phase === 'on');
  await until(() => !ds.info!.loading);
  assert.equal(ds.link, 'bt');
  assert.equal(hid.asked, 0);
  for (const { id, d } of p.sent)
    assert.equal(
      new DataView(d.buffer).getUint32(d.length - 4, true),
      crc32([0xa2, id], d.subarray(0, -4)) >>> 0
    );
  assert.ok(p.sent[0].d[2 + 38] & 0x02 && p.sent[0].d[2 + 41] === 2, 'releases the firmware light');
  assert.ok(
    p.sent.every(({ d }) => !(d[2] & 0x03)),
    'no rumble flags on connect: they would switch HD vibration off'
  );
  assert.equal(ds.info!.usage!.activeTime, 7200);
  assert.equal(ds.info!.usage!.presses!.cross, 70_000);
  p.input();
  p.input({ cross: true });
  p.input();
  p.input({ cross: true });
  assert.equal(ds.presses.pending.cross, 2);
  assert.equal(ds.input.level, 3);
  assert.equal(ds.meter.lostTotal, 0);
  p.seq += 4;
  p.input();
  assert.equal(ds.meter.lostTotal, 4);
  p.fire('inputreport', {
    reportId: 0x31,
    data: new DataView(new Uint8Array([0x02, ...new Array(76).fill(255)]).buffer)
  });
  assert.equal(ds.input.btn.cross, false, 'sound from the microphone is not read as buttons');
  p.sent = [];
  ds.set({ rgb: [9, 9, 9] });
  ds.set({ rgb: [10, 20, 30] });
  await wait(60);
  assert.equal(p.sent.length, 1, 'changes are merged');
  assert.deepEqual([...p.sent[0].d.subarray(2 + 44, 2 + 47)], [10, 20, 30]);
  p.input({ mute: true });
  await wait(40);
  assert.equal(p.sent.at(-1)!.d[2 + 9], 0x10);
  assert.equal(p.sent.at(-1)!.d[2 + 8], 1);
  ds.set({ leds: 0x15 });
  assert.ok(ds.changes().length, 'a changed setting is listed');
  ds.resetOutputs();
  assert.deepEqual(ds.changes(), []);
  await c.disconnect();
});

test('Disconnect stays disconnected after a reload, and one click brings it back', async () => {
  const p = new Pad(false), { ds, c } = setup(p);
  await c.start();
  await until(() => c.phase === 'on');
  assert.ok(p.sent.some(({ d }) => d[10] === 0x05 && d[21] === 0x05), 'triggers left free');
  ds.set({ rgb: [255, 0, 0] });
  await wait(30);
  await c.disconnect();
  assert.equal(p.opened, false);
  assert.equal(c.phase, 'off');
  assert.deepEqual([...p.sent.at(-1)!.d.subarray(44, 47)], [0, 64, 255], 'the light is back to its default');
  const again = new DualSense(), c2 = new Connection(again);
  hid.m.clear(); // same storage: a reload
  await c2.start();
  await wait(80);
  assert.equal(c2.phase, 'off');
  assert.equal(c2.known, p);
  assert.equal(p.opened, false);
  hid.fire('connect', { device: p });
  await wait(350);
  assert.equal(c2.phase, 'off', 'plugging it in does not override the choice');
  await c2.connect();
  assert.equal(c2.phase, 'on');
  assert.equal(hid.asked, 0, 'no need to ask again');
  await c2.disconnect();
});

test('A dropout waits and reconnects by itself; the cable wins over Bluetooth', async () => {
  const p = new Pad(true), { ds, c } = setup(p);
  await c.start();
  await until(() => c.phase === 'on');
  hid.list = [];
  p.opened = false;
  hid.fire('disconnect', { device: p });
  await until(() => c.phase === 'lost');
  hid.list = [p];
  hid.fire('connect', { device: p });
  await until(() => c.phase === 'on');
  assert.equal(ds.link, 'bt');
  const usb = new Pad(false);
  hid.list = [p, usb];
  hid.fire('connect', { device: usb });
  await until(() => ds.link === 'usb' && c.phase === 'on');
  assert.equal(p.opened, false);
  await c.disconnect();
});

test('Closing the browser list without choosing keeps it disconnected, also after a reload', async () => {
  const p = new Pad(true), { c } = setup(p), ask = hid.requestDevice;
  await c.start();
  await until(() => c.phase === 'on');
  await c.disconnect();
  hid.requestDevice = async () => [];
  await c.connect(true);
  hid.requestDevice = ask;
  assert.equal(c.phase, 'off');
  const c2 = new Connection(new DualSense());
  hid.m.clear();
  await c2.start();
  await wait(80);
  assert.equal(c2.phase, 'off');
  assert.equal(p.opened, false);
  await c2.connect(true);
  assert.equal(c2.phase, 'on');
  await c2.disconnect();
});

test('A drop while connecting, and a cable plugged in while connecting', async () => {
  const p = new Pad(true), { ds, c } = setup(p), read = p.receiveFeatureReport.bind(p);
  p.receiveFeatureReport = async (id) => {
    await wait(60);
    return read(id);
  };
  void c.start();
  await until(() => c.phase === 'connecting' && ds.link === 'bt');
  hid.list = [];
  p.opened = false;
  hid.fire('disconnect', { device: p });
  await until(() => c.phase === 'lost');
  await wait(800);
  assert.equal(c.phase, 'lost', 'the attempt that was cut off does not report a problem later');
  hid.list = [p];
  hid.fire('connect', { device: p });
  await until(() => c.phase === 'connecting' && ds.link === 'bt');
  const usb = new Pad(false);
  hid.list = [p, usb];
  hid.fire('connect', { device: usb });
  await until(() => c.phase === 'on' && ds.link === 'usb');
  assert.equal(p.opened, false);
  await c.disconnect();
});

test('A link that goes quiet counts as a drop and comes back by itself', async () => {
  const p = new Pad(true), { ds, c } = setup(p);
  await c.start();
  await until(() => c.phase === 'on');
  await until(() => !ds.info!.loading);
  p.input();
  await wait(1200);
  assert.equal(c.phase, 'on');
  p.silent = true;
  const real = ds.meter.silence;
  ds.meter.silence = () => 9000;
  const hold = setInterval(() => {}, 50);
  for (let i = 0; i < 60 && c.phase === 'on'; i++) await wait(100);
  assert.equal(c.phase, 'lost');
  ds.meter.silence = real;
  p.silent = false;
  for (let i = 0; i < 60 && (c.phase as string) !== 'on'; i++) await wait(100);
  assert.equal(c.phase, 'on');
  clearInterval(hold);
  await c.disconnect();
});

test('Different controllers: Edge, old firmware, no address, and the one that was chosen comes back', async () => {
  const edge = new Pad(false);
  edge.productId = 0x0df2;
  let s = setup(edge);
  await s.c.start();
  await until(() => s.c.phase === 'on' && !s.ds.info!.loading);
  assert.equal(s.ds.info!.model, 'DualSense Edge');
  assert.ok(s.ds.info!.usage);
  await s.c.disconnect();

  const old = new Pad(true), read = old.receiveFeatureReport.bind(old);
  old.receiveFeatureReport = async (id) => {
    if (id === 0x09) throw new Error('no address');
    const d = await read(id);
    if (id === 0x20) d.setUint16(44, 0x0200, true);
    return d;
  };
  s = setup(old);
  await s.c.start();
  await until(() => s.c.phase === 'on' && !s.ds.info!.loading);
  assert.equal(s.ds.info!.usage!.hoursOnly, true);
  assert.equal(s.ds.info!.usage!.activeTime, 7200);
  await s.c.disconnect();

  const a = new Pad(true), b = new Pad(true), ask = hid.requestDevice;
  s = setup(a, b);
  await s.c.start();
  await until(() => s.c.phase === 'on');
  assert.equal(s.ds.device, a);
  await s.c.disconnect();
  hid.requestDevice = async () => [b];
  await s.c.connect(true);
  hid.requestDevice = ask;
  assert.equal(s.ds.device, b);
  assert.equal(a.opened, false);
  await s.c.disconnect();
  await s.c.connect();
  assert.equal(s.ds.device, b, 'reconnect returns to the chosen one');
  await s.c.disconnect();
});

test('Problems are explained, and one bad start is retried', async () => {
  const p = new Pad(false);
  p.failOpen = 1;
  const { c } = setup(p);
  await c.start();
  await until(() => c.phase === 'on');
  await c.disconnect();
  p.failOpen = 9;
  await c.connect();
  assert.equal(c.phase, 'off');
  assert.match(c.problem, /Steam/);
  p.failOpen = 0;
  p.silent = true;
  await c.connect();
  assert.equal(c.phase, 'off');
  assert.match(c.problem, /did not answer/);
  assert.equal(p.opened, false);
});

test('Stored presses start over once the controller has saved them', async () => {
  const p = new Pad(false), { ds, c } = setup(p);
  await c.start();
  await until(() => c.phase === 'on' && !ds.info!.loading);
  p.input();
  p.input({ cross: true });
  assert.equal(ds.presses.pending.cross, 1);
  await ds.refreshUsage();
  assert.equal(ds.presses.pending.cross, 1);
  p.records++;
  await ds.refreshUsage();
  assert.equal(ds.presses.pending.cross, undefined);
  await c.disconnect();
});
