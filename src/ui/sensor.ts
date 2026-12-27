// The battery sensor, read again every few seconds while a page shows it. It is a measurement of this moment, not the
// 3.7 V written on the battery.
import type { DualSense } from '../core/hid.ts';

type Reading = Awaited<ReturnType<DualSense['batterySensor']>>;
const EVERY = 4000;
let value: Reading, owner: unknown, at = 0, fails = 0, busy = false;
/** The latest reading. Asks for a new one when it is time; gives up on controllers that do not answer. */
export function batteryNow(ds: DualSense, now: number): Reading {
  if (!ds.ready || ds.info !== owner) {
    value = undefined;
    owner = ds.ready ? ds.info : null;
    at = 0;
    fails = 0;
  }
  if (ds.ready && ds.info && !ds.info.loading && !busy && fails < 3 && (!at || now - at > EVERY)) {
    at = now;
    busy = true;
    const info = ds.info;
    void ds.batterySensor().then((x) => {
      if (ds.info === info) {
        if (x) {
          value = x;
          fails = 0;
        } else fails++;
      }
    }).finally(() => {
      busy = false;
    });
  }
  return value;
}
