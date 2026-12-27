import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, seal } from '../src/core/crc32.ts';
import { firmwareDate, hoursToRating, parseUsage, readCount, usePosition } from '../src/core/telemetry.ts';
import { BatteryTracker, rangeText } from '../src/core/battery.ts';
import { LinkMeter } from '../src/core/link.ts';
import { PressLog } from '../src/core/session.ts';

test('crc32 matches the reference value and seals a report', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')) >>> 0, 0xcbf43926);
  const d = new Uint8Array(8);
  d[0] = 5;
  seal(d, 0xa2, 0x31);
  assert.equal(new DataView(d.buffer).getUint32(4, true), crc32([0xa2, 0x31], d.subarray(0, 4)) >>> 0);
});

test('usage counters above 65,535 are kept, unwritten cells read as zero', () => {
  const b = new Uint8Array(4 * 56 - 1), d = new DataView(b.buffer);
  d.setUint32(17, 300, true);
  d.setUint32(21, 1_080_000, true);
  d.setUint32(110 + 5 * 4, 100_000, true);
  d.setUint32(110, 0xffffffff, true);
  d.setUint32(86, 80_000, true);
  const u = parseUsage(d, true, false);
  assert.equal(u.presses!.cross, 100_000);
  assert.equal(u.presses!.up, 0);
  assert.equal(u.activeTime, 1_080_000);
  assert.equal(u.sticks!.l.x, 80_000);
  const worn = { ...u, sticks: { l: { x: 1_200_000, y: 0, click: 0 }, r: { x: 0, y: 0, click: 0 } } };
  assert.equal(Math.round(hoursToRating(worn, 0.6)!), 500);
  assert.equal(hoursToRating({ ...u, activeTime: 3600 }, 0.5), null);
  for (const [hours, step] of [[0, 0], [25, 1], [250, 2], [1000, 3], [2500, 4], [9000, 4]])
    assert.equal(Math.floor(usePosition({ ...u, activeTime: hours * 3600 })), step);
  assert.ok(usePosition({ ...u, activeTime: 1e9 }) < 5);
  assert.equal(firmwareDate('Jul  4 2025 10:10:32'), '4 July 2025');
  d.setUint32(0, 0x12340005, true);
  assert.equal(readCount(d, 0), 5);
  assert.equal(parseUsage(d, false, false).hoursOnly, true);
});

test('battery shows a range and only estimates after a full step', () => {
  assert.equal(rangeText(3), '30–40%');
  assert.equal(rangeText(10), '100%');
  assert.equal(rangeText(-1), '—');
  assert.equal(rangeText(9, 'full'), '100%');
  const t = new BatteryTracker(), h = 3_600_000;
  assert.ok(t.update(5, 'discharging', 0));
  assert.ok(!t.update(5, 'discharging', 10));
  t.update(4, 'discharging', h);
  assert.equal(t.rate(), null);
  t.update(3, 'discharging', 2 * h);
  assert.equal(t.rate(), -10);
  assert.equal(t.hoursLeft(2 * h), 4);
  assert.equal(t.hoursLeft(3 * h), 3);
  t.update(3, 'charging', 3 * h);
  assert.equal(t.rate(), null);
});

test('link quality tells a clean stream from a stuttering one', () => {
  const run = (gap: (i: number) => number, skip = 0) => {
    const m = new LinkMeter();
    let t = 0, seq = 0;
    m.reset(0);
    for (let i = 0; t < 8000; i++) {
      t += gap(i);
      seq = (seq + 1 + (skip && i % skip === 0 ? 1 : 0)) & 255;
      m.report(t, seq);
    }
    return m.stats(t);
  };
  assert.equal(run(() => 4).grade, 'good');
  assert.equal(run(() => 4).lost, 0);
  assert.equal(run((i) => (i % 150 === 149 ? 120 : 4)).grade, 'poor');
  assert.equal(run(() => 4, 20).grade, 'poor');
  const m = new LinkMeter();
  m.reset(0);
  m.report(4, 1);
  assert.equal(m.stats(5).grade, 'measuring');
});

test('presses survive a reload until the controller saves them itself', () => {
  const mem = new Map<string, string>(),
    store = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v)
    };
  const a = new PressLog(store);
  a.press('cross');
  a.bind('x', 10, 100);
  a.press('cross');
  a.save();
  const b = new PressLog(store);
  b.bind('x', 10, 100);
  assert.equal(b.pending.cross, 2);
  assert.equal(b.session.cross, undefined);
  b.bind('x', 11, 160);
  assert.equal(b.pending.cross, undefined);
  b.save();
  const c = new PressLog(store);
  c.bind('x', 11, 160);
  assert.equal(c.pending.cross, undefined);
  c.press('up');
  c.unbind();
  const d = new PressLog(store);
  d.bind('other', 1, 1);
  assert.equal(d.pending.up, undefined);
});
