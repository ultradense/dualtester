// One small drawing per button, all on the same 16 by 16 grid, so names in a list line up.
import art from '../assets/dualsense-svg.ts';
import type { Counter } from '../core/model.ts';

const flip = (s: string) => `<g transform="matrix(-1 0 0 1 16 0)">${s}</g>`;
/** the whole pad as an outline, with one arm filled */
const dpad = (x: number, y: number) =>
  `<path d="M6 2h4v4h4v4h-4v4H6v-4H2V6h4z"/><path class="f" d="M${x} ${y}h4v4h-4z"/>`;
const bumper = '<path d="M2.5 11.5V9A4.5 4.5 0 0 1 7 4.5h6.5v7z"/>',
  trigger = '<path d="M3.5 13.5V8A5.5 5.5 0 0 1 9 2.5h3.5v11z"/>';
const stick = '<circle cx="8" cy="8" r="6"/><circle class="f" cx="8" cy="8" r="2.5"/>',
  paddle = '<path d="M5 2.5h6l-1.5 11h-3z"/>',
  pill = '<rect x="2" y="5.5" width="12" height="5" rx="2.5"/>';
const pad = '<path d="M2 3.5h12l-1.5 9h-9z"/>';

const SHAPE: Record<Counter, string> = {
  cross: '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>',
  circle: '<circle cx="8" cy="8" r="5.5"/>',
  square: '<path d="M3 3h10v10H3z"/>',
  triangle: '<path d="M8 2.5l6 10.5H2z"/>',
  up: dpad(6, 2), down: dpad(6, 10), left: dpad(2, 6), right: dpad(10, 6),
  l1: bumper, r1: flip(bumper), l2: trigger, r2: flip(trigger), l3: stick, r3: stick,
  create: '<path d="M8 3v4.5M3.5 4.5l2 4M12.5 4.5l-2 4M5 12.5h6"/>',
  options: '<path d="M3 4.5h10M3 8h10M3 11.5h10"/>',
  ps: `<svg x="1" y="1" width="14" height="14" viewBox="516 474 88 82"><path class="f" d="${/data-p="ps" d="([^"]+)"/.exec(art)?.[1]}"/></svg>`,
  touchpad: `${pad}<circle class="f" cx="8" cy="8" r="2"/>`, touch: `${pad}<circle cx="8" cy="8" r="2"/>`,
  mute: '<path d="M8 2a2 2 0 0 1 2 2v3a2 2 0 0 1-4 0V4a2 2 0 0 1 2-2zM4 7.5a4 4 0 0 0 8 0M8 11.5V14M2.5 2.5l11 11"/>',
  fnL: pill, fnR: pill, backL: paddle, backR: flip(paddle),
};
export const buttonIcon = (k: Counter) =>
  `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${SHAPE[k]}</svg>`;
