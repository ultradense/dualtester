// Basic mode for browsers without WebHID (iPhone, iPad, Safari, Firefox, older Android): the standard Gamepad API.
// Buttons, sticks and triggers work; usage, lights and the rest need Chrome or Edge.
import type { DualSense } from './hid.ts';
import type { Btn } from './model.ts';

const MAP: (Btn | null)[] = ['cross', 'circle', 'square', 'triangle', 'l1', 'r1', 'l2', 'r2', 'create', 'options', 'l3', 'r3',
  'up', 'down', 'left', 'right', 'ps', 'touchpad'
];

export function followGamepad(ds: DualSense, onlink: (on: boolean) => void) {
  let raf = 0, index = -1, stamp = -1;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const pad = [...navigator.getGamepads()].find((p) => p?.connected && (index < 0 || p.index === index))
      ?? null;
    if (!pad) {
      if (index >= 0) {
        index = -1;
        void ds.close(false);
        onlink(false);
      }
      return;
    }
    if (index < 0) {
      index = pad.index;
      const m = /dualsense|0ce6|0df2/i.test(pad.id);
      ds.begin(null, 'gamepad', {
        model: m ? 'DualSense' : 'Controller',
        edge: false,
        product: pad.id,
        vid: 0,
        pid: 0,
        factory: {},
        loading: false,
        errors: []
      });
      ds.changed();
      onlink(true);
    }
    if (pad.timestamp === stamp && pad.timestamp) return;
    stamp = pad.timestamp;
    const s = ds.input, a = (v = 0) => Math.round(128 + v * 127);
    [s.lx, s.ly, s.rx, s.ry] = [a(pad.axes[0]), a(pad.axes[1]), a(pad.axes[2]), a(pad.axes[3])];
    MAP.forEach((k, i) => { if (k) s.btn[k] = !!pad.buttons[i]?.pressed; });
    s.l2 = Math.round((pad.buttons[6]?.value ?? 0) * 255);
    s.r2 = Math.round((pad.buttons[7]?.value ?? 0) * 255);
    ds.commit(now);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}
