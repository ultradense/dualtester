import type { MakePage } from '../app.ts';
import { slider } from '../ui/controls.ts';
import { ControllerView, muteGlow } from '../ui/controller.ts';
import { h, refs } from '../ui/dom.ts';
import { BLUE, defaults } from '../core/hid.ts';
import { hsv, rgb } from '../core/color.ts';
import type { RGB } from '../core/model.ts';
import { NONE, box, number, pick, rest, rows } from '../ui/kit.ts';

const COLORS: [string, string][] = [
  ['playstation blue', '#0040ff'], ['ice', '#40b0ff'], ['teal', '#00d0a0'], ['green', '#00ff30'],
  ['yellow', '#ffb400'], ['orange', '#ff5000'], ['red', '#ff0000'], ['pink', '#ff2070'],
  ['purple', '#8000ff'], ['white', '#ffffff']
];
/** The five lights are wired in pairs, so these are all the combinations that make sense. */
const PLAYERS: [number, string][] = [
  [0, 'off'], [0x04, 'player 1'], [0x0a, 'player 2'], [0x15, 'player 3'], [0x1b, 'player 4'],
  [0x1f, 'all']
];
const DOTS = [0b10001, 0b01010, 0b00100, 0b01010, 0b10001];
const MUTE = { auto: 'lit while muted', off: 'off', on: 'always lit', blink: 'pulsing' };
type Effect = 'steady' | 'breathe' | 'blink' | 'rainbow';
const toHex = (c: RGB) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const fromHex = (s: string): RGB | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as RGB : null;
};
export const lightName = (c: RGB) => {
  const x = toHex(c);
  return x === '#000000' ? 'off' : COLORS.find((k) => k[1] === x)?.[0] ?? x;
};
export const playerName = (m: number) => PLAYERS.find((p) => p[0] === m)?.[1] ?? 'custom';

const make: MakePage = (app) => {
  const { ds } = app;
  const el = number(h(`<div class="page li">
    ${box(
      {
        title: 'controller',
        right: '<button class="more" type="button" data-r="reset">reset the lights</button>',
        cls: 'ctl'
      },
      '<div data-r="view"></div><div class="now" data-r="now"></div>'
    )}
    <div class="col">
      ${box(
        {
          title: 'light bar',
          right: '<input class="more hex" data-r="hex" maxlength="7" spellcheck="false" aria-label="Color code">'
        },
        '<div class="sw" data-r="sw" role="group" aria-label="Colors"></div><div class="sl" data-r="sl"></div><div class="ln"><span>effect</span><div data-r="fx"></div></div>'
      )}
      ${box(
        { title: 'player lights' },
        '<div class="pl" data-r="pl" role="radiogroup" aria-label="Player lights"></div><div class="ln"><span>strength</span><div data-r="lv"></div></div>'
      )}
      ${box({ title: 'mute button' }, '<div class="mu" data-r="mu"></div>')}
    </div>
  </div>`));
  const r = refs(el), view = new ControllerView(), hex = r.hex as HTMLInputElement, facts = rows(r.now);
  r.view.append(view.el);
  let [hue, sat, val] = hsv(BLUE), fx: Effect = 'steady', last = 0, phase = 0, speed = 1;
  const push = (c = rgb(hue, sat, val)) => ds.set({ rgb: c });
  const paint = () => {
    const c = rgb(hue, sat, val), code = toHex(c);
    H.set(Math.round(hue));
    S.set(Math.round(sat * 100));
    V.set(Math.round(val * 100));
    el.style.setProperty('--hue', toHex(rgb(hue, 1, 1)));
    if (document.activeElement !== hex) hex.value = !ds.ready ? NONE : fx === 'rainbow' ? 'rainbow' : code;
    [...r.sw.children].forEach((b, i) =>
        b.classList.toggle('on', ds.ready && fx !== 'rainbow' && COLORS[i][1] === code));
    sync();
  };
  const take = (c: RGB) => {
    const [a, b, d] = hsv(c);
    if (b && d) hue = a;
    sat = b;
    val = d;
    push();
    paint();
  };
  const pc = (v: number) => `${v}%`;
  const H = slider({ label: 'color', min: 0, max: 359, value: 0, oninput: (v) => {
    hue = v;
    if (!sat) sat = 1;
    push();
    paint();
  } }, 'hue');
  const S = slider({ label: 'saturation', min: 0, max: 100, value: 100, show: pc, oninput: (v) => {
    sat = v / 100;
    push();
    paint();
  } });
  const V = slider({ label: 'brightness', min: 0, max: 100, value: 100, show: pc, oninput: (v) => {
    val = v / 100;
    push();
    paint();
  } });
  r.sl.append(H.el, S.el, V.el);
  for (const [n, c] of COLORS) {
    const b = h(`<button type="button" aria-label="${n}" title="${n}" style="--c:${c}"></button>`);
    b.onclick = () => take(fromHex(c)!);
    r.sw.append(b);
  }
  hex.oninput = () => {
    const c = fromHex(hex.value);
    if (c) take(c);
  };
  hex.onblur = () => paint();
  const fxs = pick<Effect>('Effect', [
    ['steady', 'steady'], ['breathe', 'breathe'], ['blink', 'blink'], ['rainbow', 'rainbow']
  ], (v) => {
    fx = v;
    phase = 0;
    if (v === 'steady') push();
    paint();
  });
  const lv = pick<number>('Strength', [[2, 'dim'], [1, 'medium'], [0, 'bright']], (v) => {
    ds.set({ ledLevel: v as 0 | 1 | 2 });
    sync();
  });
  const lamp = (k: string, t: string) => `<i class="lamp ${k}"></i>${t}`;
  const mu = pick<'auto' | 'off' | 'on' | 'blink'>('Mute button light', [
    ['auto', lamp('auto', 'default')],
    ['off', lamp('', 'off')],
    ['on', lamp('lit', 'on')],
    ['blink', lamp('lit pulse', 'pulse')]
  ], (v) => {
    ds.set({ muteLed: v });
    sync();
  });
  const P = slider({ label: 'speed',
    min: 0.25,
    max: 3,
    step: 0.25,
    value: 1,
    show: (v) => `${v}x`, oninput: (v) => {
      speed = v;
    } });
  r.fx.parentElement!.after(P.el);
  r.fx.append(fxs.el);
  r.lv.append(lv.el);
  r.mu.append(mu.el);
  const players = PLAYERS.map(([m, n]) => {
    const b =
      h(`<button type="button" role="radio"><span class="d5">${DOTS.map((d) =>
          `<i${m & d ? ' class="on"' : ''}></i>`).join('')}</span>${n}</button>`);
    b.onclick = () => {
      ds.set({ leds: m });
      sync();
    };
    r.pl.append(b);
    return b;
  });

  function sync() {
    const o = ds.out, on = ds.ready, none = '' as never, auto = on && fx === 'rainbow';
    // rainbow runs through the colors by itself: only its brightness can be changed
    for (const e of [r.sw, H.el, S.el]) {
      e.inert = auto;
      e.classList.toggle('idle', auto);
    }
    const still = on && fx === 'steady';
    P.el.inert = still;
    P.el.classList.toggle('idle', still);
    hex.disabled = auto;
    hex.classList.toggle('idle', auto);
    fxs.set(on ? fx : none);
    lv.set(on ? o.ledLevel : none);
    mu.set(on ? o.muteLed : none);
    players.forEach((b, i) => {
      const x = on && PLAYERS[i][0] === o.leds;
      b.classList.toggle('on', x);
      b.setAttribute('aria-checked', String(x));
    });
    facts([
      ['light bar',
        on ? (auto ? 'rainbow' : `${lightName(rgb(hue, sat, val))}${fx === 'steady' ? '' : `, ${fx}`}`) : NONE
      ],
      ['player lights',
        on ? `${playerName(o.leds)}${o.leds ? `, ${['bright', 'medium', 'dim'][o.ledLevel]}` : ''}` : NONE
      ],
      ['mute button', on ? MUTE[o.muteLed] : NONE]
    ]);
    (r.reset as HTMLButtonElement).disabled = !on
      || (fx === 'steady' && !ds.changes().some((c) => /light/i.test(c)));
  }
  r.reset.onclick = () => {
    const d = defaults();
    fx = 'steady';
    [hue, sat, val] = hsv(d.rgb);
    ds.set({ rgb: d.rgb, leds: d.leds, ledLevel: d.ledLevel, muteLed: d.muteLed });
    paint();
  };
  const load = () => {
    [hue, sat, val] = hsv(ds.out.rgb);
    paint();
  };

  return {
    el,
    show: load,
    hide() {
      if (fx !== 'steady') {
        fx = 'steady';
        if (ds.ready) push();
      }
    },
    data() {
      if (!ds.ready) {
        fx = 'steady';
        rest(view);
      }
      if (fx === 'steady') load();
    },
    frame(now) {
      if (fx !== 'steady' && now - last > 33) {
        // the speed only changes how fast time passes, so moving the slider never makes the light jump
        phase += (Math.min(100, now - last) / 1000) * speed;
        last = now;
        const t = phase;
        push(
          fx === 'rainbow'
            ? rgb((t * 60) % 360, 1, Math.max(0.3, val))
            : rgb(hue, sat, val * (fx === 'blink' ? +(t % 1 < 0.5) : 0.5 + 0.5 * Math.cos(t * 2)))
        );
      }
      view.update(ds.input);
      view.light(ds.out.rgb, ds.out.leds, ds.out.ledLevel, muteGlow(ds.out.muteLed, ds.out.micMuted, now));
    },
  };
};
export default make;
