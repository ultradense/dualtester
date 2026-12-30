// The controller drawing, live. One inline SVG: pressing a button only toggles a class and moving a stick only changes a
// transform, so it stays smooth on phones too.
import art from '../assets/dualsense-svg.ts';
import type { Btn, Counter, Input, RGB } from '../core/model.ts';

// in the drawing the names of the left and right arrows are swapped
const PART: Record<string, Counter> = {
  'dpad-up': 'up',
  'dpad-down': 'down',
  'dpad-right': 'left',
  'dpad-left': 'right',
  cross: 'cross',
  rect: 'square',
  circle: 'circle',
  triangle: 'triangle',
  l1: 'l1',
  r1: 'r1',
  l2: 'l2',
  r2: 'r2',
  l3: 'l3',
  r3: 'r3',
  create: 'create',
  options: 'options',
  ps: 'ps',
  mute: 'mute',
  touchpad: 'touchpad',
};
const SYMBOLS: Counter[] = ['cross', 'square', 'triangle', 'circle'];
const PAD = { x: 340, y: 160, w: 430, h: 235 }, STICK_TRAVEL = 26, TRIG = { y: 6, h: 111 };
/**
 * The lit channel around the touchpad: its centre line, as offsets from the middle of the controller. On the real thing it
 * is one frosted strip. The color comes in from both sides and ends just past the lower corners; the player lights
 * shine into the part below the touchpad.
 */
const SIDE =
  '254.6,179 253.9,188.3 250,210 244.5,239.5 238.9,269 233.1,298.5 227.3,328 226.1,333.8 225,339.2 224,344.6 222.6,350.5 220.8,356.4 218.6,362.1 215.8,367.7 212.6,373.1 208.9,378.2 204.7,382.9 200.1,387.2 195.2,391.1 189.9,394.5 184.4,397.4 178.8,399.8 172.9,401.8 167,403.3 161,404.5 155,405.2 148.9,405.5 143.3,405.5'.split(' ').map((p) => p.split(',').map(Number));
const MID = 559.08, STRIP_Y = 405.4;
/** The same line moved sideways by `d`: positive is away from the touchpad. */
const beside = (d: number) => SIDE.map(([x, y], i) => {
  const [ax, ay] = SIDE[Math.max(0, i - 1)],
    [bx, by] = SIDE[Math.min(SIDE.length - 1, i + 1)],
    l = Math.hypot(bx - ax, by - ay);
  return [x + ((by - ay) / l) * d, y - ((bx - ax) / l) * d];
});
const pts = (p: number[][], dir: 1 | -1) =>
  p.map(([x, y]) => `${(MID + dir * x).toFixed(1)},${y.toFixed(1)}`);
const around = (p: number[][]) => [...pts(p, 1), ...pts(p, -1).reverse()].join('L');
/** The lit shape itself. Everything that shines is cut to it, so no light can reach the shell or the touchpad. */
const HALF = 4.6, END = `A${HALF} ${HALF} 0 0 1 `, OUTER = around(beside(HALF));
const CHANNEL = `M${OUTER}${END}${[
  ...pts(beside(-HALF), -1),
  ...pts(beside(-HALF), 1).reverse()
].join('L')}${END}${OUTER.slice(0, OUTER.indexOf('L'))}Z`;
const CORE = `M${around(SIDE)}`;
/** The shell on the other side of the channel. The drawing only had it on the sides. */
const LIP = `M${around(beside(8.8).filter((_, i) => SIDE[i][1] > 338))}`;
/** The lights are wired in pairs: the two outer ones share a signal, and so do the two inner ones. */
const LED_AT: [number, number][] = [
  [-136, 0b10001],
  [-40, 0b01010],
  [0, 0b00100],
  [40, 0b01010],
  [136, 0b10001]
];
const NS = 'http://www.w3.org/2000/svg';
let serial = 0;

/** Strength of the mute button's light: the controller pulses it, it never goes fully dark. */
export const muteGlow = (mode: 'auto' | 'off' | 'on' | 'blink', muted: boolean, now = performance.now()) =>
  (mode === 'on' || (mode === 'auto' && muted)
      ? 1
      : mode === 'blink'
      ? Math.round((0.62 + 0.38 * Math.sin(now / 320)) * 25) / 25
      : 0);

export class ControllerView {
  readonly el: HTMLElement;
  readonly svg: SVGSVGElement;
  private parts = new Map<Counter, Element[]>();
  private fill: Record<'l2' | 'r2', SVGElement>;
  private stick: Record<'l' | 'r', SVGElement>;
  private touch: SVGElement[];
  private glow: SVGGElement;
  private core: SVGElement;
  private leds: SVGElement[];
  private heatSig = '';
  private lightSig = '';
  private seen = new Map<Btn, boolean>();
  private pos = '';

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'ds';
    this.el.innerHTML = art;
    const s = (this.svg = this.el.querySelector('svg')!),
      n = ++serial,
      get = (k: string) => s.querySelector<SVGElement>(`[data-p="${k}"]`)!;
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', 'Controller');
    const add = (k: Counter, e: Element) => {
      if (!this.parts.has(k)) this.parts.set(k, []);
      this.parts.get(k)!.push(e);
    };
    [...s.children].slice(0, 4).forEach((e, i) => {
      e.classList.add('sym');
      add(SYMBOLS[i], e);
    });
    for (const p in PART) {
      const e = get(p);
      e.classList.add('btn');
      add(PART[p], e);
    }
    // symbols were drawn below the buttons: bring them above their fill
    s.append(...[...s.children].slice(0, 4));

    const frag = (html: string) => {
      const g = document.createElementNS(NS, 'g');
      g.innerHTML = html;
      return g;
    };
    const pad = get('touchpad');
    // the channel: frosted plastic, the color, a brighter core, and the player lights below the touchpad
    const stops = (a: number[][], c: string) =>
      a.map(([o, v]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${v}"/>`).join('');
    const g = (this.glow = frag(`<defs>
        <linearGradient id="lg${n}" gradientUnits="userSpaceOnUse" x1="0" y1="178" x2="0" y2="408">${stops(
          [[0, 0.45], [0.08, 1], [0.76, 1], [0.88, 0.75], [0.96, 0.35], [1, 0.12]],
          'currentColor'
        )}</linearGradient>
        <linearGradient id="lc${n}" gradientUnits="userSpaceOnUse" x1="0" y1="178" x2="0" y2="408">${stops(
          [[0, 0], [0.12, 0.35], [0.35, 0.75], [0.6, 0.5], [0.8, 0]],
          '#fff'
        )}</linearGradient>
        <radialGradient id="ls${n}">${stops([[0, 1], [0.45, 0.8], [1, 0]], '#c3cfff')}</radialGradient>
        <radialGradient id="lh${n}">${stops([[0, 1], [0.5, 0.9], [1, 0]], '#fff')}</radialGradient>
        <clipPath id="lk${n}"><path d="${CHANNEL}"/></clipPath>
      </defs><path d="${CHANNEL}" style="fill:url(#lg${n})"/><path d="${CORE}" stroke="url(#lc${n})" stroke-width="3.2"/>`));
    g.setAttribute('class', 'light');
    this.core = g.lastElementChild as SVGElement;
    const bed = frag(`<path class="ln" d="${LIP}"/><path class="bed" d="${CHANNEL}"/>`);
    const L =
      frag(`<g clip-path="url(#lk${n})">${LED_AT.map(([x]) =>
          `<ellipse cx="${MID + x}" cy="${STRIP_Y}" rx="60" ry="16" fill="url(#ls${n})"/>`).join('')}${LED_AT.map(([x]) =>
              `<ellipse cx="${MID + x}" cy="${STRIP_Y + 1}" rx="19" ry="7" fill="url(#lh${n})"/>`).join('')}</g>`);
    L.setAttribute('class', 'leds');
    pad.parentElement!.before(bed, g, L);
    this.leds = [...L.firstElementChild!.children] as SVGElement[];

    const defs =
      frag(
        ['l2', 'r2'].map((k) =>
            `<clipPath id="c${k}${n}"><path d="${get(k).getAttribute('d')}"/></clipPath>`).join('')
      );
    s.prepend(defs);
    const trig = (k: 'l2' | 'r2') => {
      const t =
        frag(`<g clip-path="url(#c${k}${n})"><rect class="pull" x="0" y="${TRIG.y}" width="1117" height="${TRIG.h}"/></g>`);
      get(k).after(t);
      return t.querySelector('rect')!;
    };
    this.fill = { l2: trig('l2'), r2: trig('r2') };
    this.stick = { l: get('l3'), r: get('r3') };
    this.touch = [get('t1'), get('t2')];
    this.touch.forEach((t) => {
      t.setAttribute('cx', '0');
      t.setAttribute('cy', '0');
      t.setAttribute('class', 'finger');
    });
  }

  update(s: Input) {
    for (const [k, els] of this.parts) {
      if (k === 'touch') continue;
      const v = k === 'l2' || k === 'r2' ? false : s.btn[k as Btn];
      if (this.seen.get(k as Btn) === v) continue;
      this.seen.set(k as Btn, v);
      els.forEach((e) => e.classList.toggle('on', v));
    }
    const sig = `${s.lx},${s.ly},${s.rx},${s.ry},${s.l2},${s.r2},${s.touch.map((t) => (t.on ? t.x + ':' + t.y : '')).join()}`;
    if (sig === this.pos) return;
    this.pos = sig;
    const mv = (e: SVGElement, x: number, y: number) =>
      e.setAttribute('transform', `translate(${(((x - 128) / 127) * STICK_TRAVEL).toFixed(1)} ${(((y - 128) / 127) * STICK_TRAVEL).toFixed(1)})`);
    mv(this.stick.l, s.lx, s.ly);
    mv(this.stick.r, s.rx, s.ry);
    for (const k of ['l2', 'r2'] as const)
      this.fill[k].setAttribute('transform', `translate(0 ${((1 - s[k] / 255) * TRIG.h).toFixed(1)})`);
    this.touch.forEach((e, i) => {
      const t = s.touch[i];
      e.classList.toggle('on', t.on);
      if (t.on)
        e.setAttribute('transform', `translate(${(PAD.x + (t.x / 1920) * PAD.w).toFixed(1)} ${(PAD.y + (t.y / 1080) * PAD.h).toFixed(1)})`);
    });
  }

  /** `mute`: strength of the light in the mute button, 0..1 */
  light(rgb: RGB, leds: number, level: 0 | 1 | 2 = 0, mute = 0) {
    const sig = `${rgb}|${leds}|${level}|${mute}`;
    if (sig === this.lightSig) return;
    this.lightSig = sig;
    const max = Math.max(...rgb);
    // full color with less strength looks like a dim LED; dark paint would not. the strength is part of the paint: animating
    // the opacity of one piece makes the browser redraw the outlines of the whole drawing, which shows as a flash
    const a = max ? Math.max(0.12, (max / 255) ** 0.6) : 0;
    this.glow.style.color = max
      ? `rgb(${rgb.map((v) => Math.round(Math.min(255, (v / max) * 255 + 14))).join(' ')} / ${a.toFixed(3)})`
      : 'transparent';
    this.core.style.strokeOpacity = a.toFixed(3);
    this.leds.forEach((e, i) =>
        (e.style.fillOpacity = leds & LED_AT[i % 5][1] ? String([1, 0.6, 0.32][level]) : '0'));
    this.parts.get('mute')!.forEach((e) => {
      e.classList.toggle('lit', mute > 0);
      (e as SVGElement).style.setProperty('--m', String(mute));
    });
  }

  /** Colours buttons by how much they were used, 0..1. */
  heat(m: Partial<Record<Counter, number>> | null, color: (v: number) => string) {
    this.el.classList.toggle('heat', !!m);
    const sig = JSON.stringify(m);
    if (!m || sig === this.heatSig) return; // called often, changes rarely
    this.heatSig = sig;
    this.each((e, k) => (e as SVGElement).style.setProperty('--h', color(m[k] ?? 0)));
  }
  /** Tells which button the pointer is on. */
  onHover(fn: (k: Counter | null) => void) {
    this.svg.addEventListener('pointerover', (e) => {
      for (const [k, els] of this.parts) if (els.some((x) => x.contains(e.target as Node))) {
        fn(k);
        return;
      }
      fn(null);
    });
    this.svg.addEventListener('pointerleave', () => fn(null));
  }
  focus(k: Counter | null) { this.each((e, x) => e.classList.toggle('look', x === k)); }
  private each(fn: (e: Element, k: Counter) => void) {
    this.parts.forEach((els, k) => els.forEach((e) => fn(e, k)));
  }
}
