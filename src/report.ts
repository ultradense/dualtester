// Everything known about the controller, for the exported file.
import type { DualSense } from './core/hid.ts';
import { rangeText } from './core/battery.ts';
import { livePresses } from './core/session.ts';

export function report(ds: DualSense) {
  const i = ds.info, s = ds.meter.stats(performance.now());
  return {
    app: 'dualtester', made: new Date().toISOString(),
    controller: i
      && { model: i.model, link: ds.link, firmware: i.fw, factory: i.factory, calibration: i.calib },
    usage: i?.usage && { ...i.usage, presses: livePresses(ds) },
    battery: { level: rangeText(ds.input.level, ds.input.charge), state: ds.input.charge },
    connection: {
      grade: s.grade,
      reportsPerSecond: s.rate,
      lostPercent: +s.lossPct.toFixed(3),
      longestGapMs: Math.round(s.worstGap)
    },
  };
}
function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const saveJson = (ds: DualSense) =>
  save(
    new Blob([JSON.stringify(report(ds), null, 2)], { type: 'application/json' }),
    'dualsense-report.json'
  );
