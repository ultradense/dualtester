// Sample data: a simulated controller, so every page can be seen without hardware.
import type { DualSense } from './hid.ts';
import { BUTTONS, type Btn } from './model.ts';

export function startDemo(ds: DualSense) {
  ds.begin(null, 'demo', {
    model: 'DualSense',
    edge: false,
    product: 'DualSense Wireless Controller',
    vid: 0x054c,
    pid: 0x0ce6,
    loading: false,
    errors: [],
    fw: {
      build: 'Jan  1 2025 12:00:00',
      type: 3,
      series: 0x10,
      hardware: 0x1308,
      main: 0x0110002a,
      update: 0x0630,
      sbl: 0x10004,
      dsp: 0xac00d3,
      spider: 0x101000a
    },
    factory: {
      serial: 'SAMPLE00000000',
      colorCode: '01',
      color: 'Midnight Black',
      board: 'BDM-060X',
      revision: 6,
      touchpad: '0000000000000000',
      touchpadFw: '0.6.1.3',
      mac: '00:00:00:00:00:01',
      uid: '0x0000000000000001',
      battery: 'SAMPLE',
      motorL: 'SAMPLE',
      motorR: 'SAMPLE'
    },
    calib: {
      valid: true,
      gyroScale: [1 / 16, 1 / 16, 1 / 16],
      accelBias: [0, 0, 0],
      accelScale: [1 / 8192, 1 / 8192, 1 / 8192]
    },
    usage: {
      records: 640,
      activeTime: 1_260_000,
      chargeTime: 1_080_000,
      hapticTime: 162_000,
      triggerTimeL: 90_000,
      triggerTimeR: 126_000,
      charges: 240,
      fullCharges: 150,
      powerConnects: 280,
      chargeErrors: { voltage: 0, temperature: 0, circuit: 0 },
      sources: { pc: 140, pcFast: 0, charger: 90, c15: 35, c30: 15, unknown: 0 },
      headsets: 10,
      headphones: 25,
      usbConnects: 250,
      btConnects: 750,
      btTimeouts: 4,
      startErrors: 0,
      hoursOnly: false,
      sticks: { l: { x: 360_000, y: 300_000, click: 6200 }, r: { x: 240_000, y: 210_000, click: 2400 } },
      presses: {
        up: 6000,
        down: 9000,
        left: 5200,
        right: 8400,
        triangle: 24000,
        cross: 96000,
        square: 38000,
        circle: 27000,
        l1: 21000,
        l2: 32000,
        l3: 6200,
        r1: 29000,
        r2: 54000,
        r3: 2400,
        touch: 3600,
        touchpad: 1500,
        options: 1800,
        create: 700,
        ps: 1100,
        mute: 250
      },
    },
  });
  ds.presses.bind('demo-' + Date.now(), 640, 1_260_000);
  const t0 = performance.now(), s = ds.input;
  s.full = true;
  s.level = 6;
  s.charge = 'discharging';
  const timer = setInterval(() => {
    const now = performance.now(), t = (now - t0) / 1000;
    const a = (v: number) => Math.round(128 + v * 127);
    s.lx = a(Math.cos(t * 1.3) * Math.abs(Math.sin(t * 0.4)));
    s.ly = a(Math.sin(t * 1.3) * Math.abs(Math.sin(t * 0.4)));
    s.rx = a(Math.cos(t * -2.1) * 0.9);
    s.ry = a(Math.sin(t * -2.1) * 0.9);
    s.l2 = Math.round((Math.sin(t * 1.7) * 0.5 + 0.5) ** 2 * 255);
    s.r2 = Math.round((Math.sin(t * 1.1 + 1) * 0.5 + 0.5) * 255);
    const k = Math.floor(t * 2) % 19;
    BUTTONS.forEach((b: Btn, i) => (s.btn[b] = i === k && b !== 'mute' && (t * 2) % 1 < 0.5));
    s.btn.l2 = s.l2 > 40;
    s.btn.r2 = s.r2 > 40;
    s.gyro = [Math.sin(t * 0.9) * 40, Math.cos(t * 0.6) * 30, Math.sin(t * 1.4) * 25];
    s.touch[0].on = Math.sin(t * 0.8) > -0.2;
    s.touch[0].x = Math.round(960 + Math.cos(t * 1.6) * 700);
    s.touch[0].y = Math.round(540 + Math.sin(t * 2.2) * 380);
    s.accel = [0.02, 0.99, 0.1];
    s.sensorTs = Math.round(t * 3e6) >>> 0;
    s.seq = (s.seq + 1) & 255;
    ds.commit(now);
  }, 4);
  ds.changed();
  return () => clearInterval(timer);
}
