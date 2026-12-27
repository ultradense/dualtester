// Shared vocabulary: buttons, input state and device information.

export const BUTTONS = [
  'up', 'down', 'left', 'right', 'square', 'cross', 'circle', 'triangle',
  'l1', 'r1', 'l2', 'r2', 'create', 'options', 'l3', 'r3', 'ps', 'touchpad', 'mute',
  'fnL', 'fnR', 'backL', 'backR',
] as const;
export type Btn = (typeof BUTTONS)[number];
/** Lifetime counters: every button plus finger touches on the touchpad. */
export type Counter = Btn | 'touch';
export const EDGE_ONLY: readonly Btn[] = ['fnL', 'fnR', 'backL', 'backR'];

export const LABEL: Record<Counter, string> = {
  up: 'D-pad up', down: 'D-pad down', left: 'D-pad left', right: 'D-pad right',
  square: 'Square', cross: 'Cross', circle: 'Circle', triangle: 'Triangle',
  l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', create: 'Create', options: 'Options', l3: 'L3', r3: 'R3',
  ps: 'PS', touchpad: 'Touchpad click', touch: 'Touchpad touch', mute: 'Mute',
  fnL: 'Fn left', fnR: 'Fn right', backL: 'Back left', backR: 'Back right',
};

export type Link = 'usb' | 'bt' | 'gamepad' | 'demo';
export const LINK_LABEL: Record<Link, string> = {
  usb: 'USB',
  bt: 'Bluetooth',
  gamepad: 'Basic mode',
  demo: 'Sample data'
};

export type Charge = 'discharging' | 'charging' | 'full' | 'voltage' | 'temperature' | 'error' | 'unknown';
export const CHARGE_LABEL: Record<Charge, string> = {
  discharging: 'On battery', charging: 'Charging', full: 'Fully charged',
  voltage: 'Voltage out of range',
  temperature: 'Too hot or too cold to charge',
  error: 'Charging error',
  unknown: 'Not reported',
};

export type Vec3 = [number, number, number];
export type RGB = [number, number, number];
export interface Touch { on: boolean; id: number; x: number; y: number }

export interface Input {
  /** sticks as raw 0..255 */
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  l2: number;
  r2: number;
  btn: Record<Btn, boolean>;
  gyro: Vec3;
  accel: Vec3;
  sensorTs: number;
  touch: [Touch, Touch];
  /** 0..10 as sent by the controller; -1 when unknown */
  level: number;
  charge: Charge;
  headphones: boolean;
  headsetMic: boolean;
  seq: number;
  /** true when the report carries motion, touch and battery data */
  full: boolean;
}

export const emptyInput = (): Input => ({
  lx: 128, ly: 128, rx: 128, ry: 128, l2: 0, r2: 0,
  btn: Object.fromEntries(BUTTONS.map((b) => [b, false])) as Record<Btn, boolean>,
  gyro: [0, 0, 0], accel: [0, 0, 0], sensorTs: 0,
  touch: [{ on: false, id: 0, x: 0, y: 0 }, { on: false, id: 0, x: 0, y: 0 }],
  level: -1, charge: 'unknown', headphones: false, headsetMic: false, seq: 0, full: false,
});

/** Stick value as -1..1. */
export const axis = (v: number) => Math.max(-1, (v - 128) / 127);

export interface Firmware {
  build: string;
  type: number;
  series: number;
  hardware: number;
  main: number;
  update: number;
  sbl: number;
  dsp: number;
  spider: number;
}
export interface Factory {
  serial?: string;
  colorCode?: string;
  color?: string;
  board?: string;
  revision?: number;
  touchpad?: string;
  touchpadFw?: string;
  host?: string;
  pcba?: string;
  uid?: string;
  mac?: string;
  btPatch?: string;
  battery?: string;
  vcmL?: string;
  vcmR?: string;
  triggerL?: string;
  triggerR?: string;
  motorL?: string;
  motorR?: string;
}
export interface Calibration { gyroScale: Vec3; accelBias: Vec3; accelScale: Vec3; valid: boolean }

export interface Info {
  model: string;
  edge: boolean;
  product: string;
  vid: number;
  pid: number;
  fw?: Firmware;
  factory: Factory;
  calib?: Calibration;
  usage?: import('./telemetry.ts').Usage | null;
  loading: boolean;
  errors: string[];
}

/** Main board, from the hardware code (mapping by dualshock-tools, MIT). */
const BOARDS: Record<number, [string, number]> = {
  3: ['BDM-010', 1],
  4: ['BDM-020', 2],
  5: ['BDM-030', 3],
  6: ['BDM-040', 4],
  7: ['BDM-050', 5],
  8: ['BDM-050', 5],
  9: ['BDM-060R', 6],
  0x11: ['BDM-060M', 6],
  0x13: ['BDM-060X', 6]
};
export const boardOf = (hardware: number): [string, number] | undefined => BOARDS[(hardware >> 8) & 0xff];
export const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;

export const COLORS: Record<string, string> = {
  '00': 'White', '01': 'Midnight Black', '02': 'Cosmic Red', '03': 'Nova Pink', '04': 'Galactic Purple',
  '05': 'Starlight Blue',
  '06': 'Grey Camouflage',
  '07': 'Volcanic Red',
  '08': 'Sterling Silver',
  '09': 'Cobalt Blue',
  '10': 'Chroma Teal',
  '11': 'Chroma Indigo',
  '12': 'Chroma Pearl',
  '13': 'Techno Red',
  '30': '30th Anniversary',
  Z1: 'God of War Ragnarök', Z2: 'Spider-Man 2', Z3: 'Astro Bot', Z4: 'Fortnite', Z5: 'Monster Hunter Wilds',
  Z6: 'The Last of Us', Z7: 'Ghost of Yōtei', ZB: 'Icon Blue', ZC: 'Astro Bot Joyful', ZE: 'Genshin Impact',
};
