// The pieces every page is made of. A page is always on screen, also without a controller: then each value is
// "--" and everything is grey. A value that arrives settles from left to right, once.
import { h } from './dom.ts';
import { privacy } from './controls.ts';
import { LEVELS } from '../core/telemetry.ts';
import { emptyInput } from '../core/model.ts';
import type { ControllerView } from './controller.ts';
import type { Topic } from './how.ts';

export const NONE = '--';

/** Colors of the button map, from hardly used to most used. One hue, from near white to deep green. */
const RAMP = [[247, 249, 240], [208, 232, 198], [148, 206, 152], [88, 170, 108], [38, 124, 70]];
export const heat = (v: number) => {
  const x = Math.max(0, Math.min(1, v)) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x));
  return `rgb(${RAMP[i].map((c, k) => Math.round(c + (RAMP[i + 1][k] - c) * (x - i))).join()})`;
};
export const HEAT_CSS = `linear-gradient(90deg,${RAMP.map((c) => `rgb(${c})`).join()})`;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
type Val = HTMLElement & { goal?: string; from?: number };
const moving = new Set<Val>();
let quiet = false;
/** Values set inside `fn` appear at once: used when a page opens, so only a new connection is animated. */
export function quietly(fn: () => void) {
  quiet = true;
  try { fn(); } finally { quiet = false; }
}

export function put(el: Element, value: string | number) {
  const e = el as Val, v = String(value), was = e.goal ?? NONE;
  if (e.goal === v) return;
  e.goal = v;
  if (v === NONE) {
    moving.delete(e);
    e.textContent = v;
    return;
  }
  if (was === NONE && !quiet && !calm.matches) {
    // boxes start one after the other, from the top left
    e.from = performance.now() + 45 * +(e.closest<HTMLElement>('.bx')?.dataset.i ?? 0);
    moving.add(e);
    return;
  }
  if (!moving.has(e)) e.textContent = v;
}
const LASTS = 460;
export function settle(now: number) {
  for (const e of moving) {
    const t = (now - e.from!) / LASTS, v = e.goal!;
    if (t < 0) continue;
    if (t >= 1) {
      e.textContent = v;
      moving.delete(e);
      continue;
    }
    const done = Math.floor(t * v.length);
    e.textContent = v.slice(0, done) + v.slice(done).replace(/\d/g, () =>
        String(Math.floor(Math.random() * 10))).replace(/[a-z]/gi,
          '·'
        );
  }
}

/** the drawing without a controller: nothing pressed, nothing lit */
export const rest = (v: ControllerView) => {
  v.update(emptyInput());
  v.light([0, 0, 0], 0);
};

export interface BoxOptions {
  title: string;
  link?: [string, string];
  right?: string;
  /** adds the link to the window that explains the number */
  how?: Topic;
  id?: string;
  cls?: string
}
export const box = (o: BoxOptions, body: string) => `<section class="bx ${o.cls ?? ''}"${o.id ? ` id="${o.id}"` : ''}><h2>${o.title}</h2>${o.how || o.link
  ? `<div class="more">${o.how
    ? `<button type="button" class="ask" data-how="${o.how}">how it is calculated</button>`
    : ''}${o.link ? `<a href="${o.link[1]}">${o.link[0]} <i>→</i></a>` : ''}</div>`
  : o.right ?? ''}${body}</section>`;
/** Numbers the boxes in reading order, for the animation. */
export function number(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>('.bx').forEach((b, i) => {
    b.dataset.i = String(i);
    b.style.setProperty('--i', String(i));
  });
  return el;
}

export type Row = [label: string, value: string, extra?: 'private' | number, color?: string] | null;
/** Label and value lines. A number as third item draws a bar of that length, 0..1, in the color of the fourth. */
export function rows(el: HTMLElement) {
  let sig = '';
  return (list: Row[]) => {
    const r = list.filter((x): x is NonNullable<Row> => !!x), s = r.map((x) => x[0] + typeof x[2]).join('|');
    if (s !== sig) {
      sig = s;
      el.replaceChildren(...r.map(([k, , x]) => {
        const e =
          h(`<div class="rw${typeof x === 'number' ? ' hasbar' : ''}"><span>${k}</span>${typeof x === 'number'
              ? '<i class="br"></i>'
              : ''}${x === 'private'
              ? '<button type="button" class="priv"><b></b></button>'
              : '<b></b>'}</div>`);
        const b = e.querySelector('button');
        if (b) b.onclick = () => privacy.toggle();
        return e;
      }));
    }
    r.forEach(([, v, x, c], i) => {
      const e = el.children[i] as HTMLElement,
        b = e.querySelector('b')!,
        covered = x === 'private' && !privacy.open && v !== NONE;
      // covered values are replaced, not just hidden, so a screenshot gives nothing away
      put(b, covered ? '8'.repeat(Math.min(17, v.length)) : v);
      if (x === 'private') {
        const p = b.parentElement!;
        p.classList.toggle('shut', covered);
        p.setAttribute('aria-label', covered ? 'Show private numbers' : 'Hide private numbers');
      }
      if (typeof x === 'number') {
        setBar(e, x);
        if (c && e.style.getPropertyValue('--c') !== c) e.style.setProperty('--c', c);
      }
    });
  };
}
export const setBar = (e: HTMLElement, v: number) => {
  const s = v > 0 ? Math.max(0.006, Math.min(1, v)).toFixed(4) : '0';
  if (e.style.getPropertyValue('--v') !== s) e.style.setProperty('--v', s);
};

/** Hours of use on five steps, with a marker that carries the number. */
export const NAMES = ['like new', 'light', 'normal', 'heavy', 'very heavy'];
/** each step has its own calm color, used for the bar, the marker and the word next to the number */
export const levelColor = (at: number | null) =>
  (at === null ? '' : `var(--l${Math.min(4, Math.floor(at))})`);
export function hourScale() {
  const el =
    h(`<div class="hs"><div class="hs-b">${NAMES.map((_, i) =>
        `<i style="--l:var(--l${i})"></i>`).join('')}<b class="mk"><span></span></b></div><div class="hs-l">${LEVELS.map((l, i) =>
            `<span style="--l:var(--l${i})">${NAMES[i]}<em>${l.toLocaleString('en-US')} h</em></span>`).join('')}</div></div>`);
  const flag = el.querySelector('.mk span')!,
    segs = [...el.querySelectorAll<HTMLElement>('.hs-b i')],
    labels = [...el.querySelectorAll('.hs-l span')];
  return {
    el,
    /** `at` is 0..5, or null without a controller */
    set(at: number | null, hours: string) {
      el.classList.toggle('none', at === null);
      put(flag, at === null ? NONE : `${hours} h`);
      el.style.setProperty('--at', String((at ?? 0) / 5));
      el.style.setProperty('--now', levelColor(at));
      segs.forEach((s, i) => s.style.setProperty('--p', String(Math.max(0, Math.min(1, (at ?? 0) - i)))));
      labels.forEach((s, i) => s.classList.toggle('on', at !== null && Math.floor(at) === i));
    },
  };
}

/**
 * Wear of both sticks against the life their maker rates them for. Three equal zones of 50% each, so the line runs to 150%.
 * A marker cuts the line at the exact point and carries the number.
 */
const ZONES = [
  ['healthy', '0%', 'var(--ok)'],
  ['may drift', 'from 50%', 'var(--l3)'],
  ['worn out', 'over 100%', 'var(--bad)']
];
/** `columns` adds numbers next to each stick: one line is always one stick. */
export function wearScale(columns: string[] = []) {
  const wide = columns.length > 0;
  const el =
    h(`<div class="ws${wide ? ' wide' : ''}">${wide
        ? `<div class="ws-h">${columns.map((c) => `<span>${c}</span>`).join('')}</div>`
        : ''}${['left', 'right'].map((n) =>
            `<div class="ws-r"><span>${n}${wide ? ' stick' : ''}</span><div class="ws-b">${ZONES.map((z) => `<i style="--l:${z[2]}"></i>`).join('')}<b class="wm"><em></em></b></div>${columns.map((c) =>
                `<b class="num" data-l="${n} stick, ${c}"></b>`).join('')}</div>`).join('')}<div class="ws-a">${ZONES.map((z) =>
                    `<span style="--l:${z[2]}">${z[0]}<em>${z[1]}</em></span>`).join('')}</div></div>`);
  const r = [...el.querySelectorAll<HTMLElement>('.ws-r')], labels = [...el.querySelectorAll('.ws-a span')];
  const zone = (x: number) => Math.min(2, Math.floor(x * 2));
  return {
    el,
    /** the numbers of the columns, for the left and the right stick */
    fill(v: [string[], string[]] | null) {
      r.forEach((e, i) => e.querySelectorAll('.num').forEach((b, k) => put(b, v ? v[i][k] : NONE)));
    },
    set(v: [number, number] | null, show: (n: number) => string) {
      el.classList.toggle('none', !v);
      r.forEach((e, i) => {
        const x = Math.min(1.5, v ? v[i] : 0);
        put(e.querySelector('em')!, v ? show(v[i]) : NONE);
        e.style.setProperty('--at', String(x / 1.5));
        e.style.setProperty('--now', ZONES[zone(x)][2]);
        e.querySelectorAll<HTMLElement>('i').forEach((s, k) =>
            s.style.setProperty('--p', String(Math.max(0, Math.min(1, x * 2 - k)))));
      });
      labels.forEach((s, k) => s.classList.toggle('on', !!v && zone(Math.max(...v)) === k));
    },
  };
}

/** One choice out of a few, as words in a line. */
export function pick<T extends string | number>(label: string, options: [T, string][], onpick: (v: T) => void) {
  const el = h(`<div class="pk" role="radiogroup" aria-label="${label}"></div>`);
  const items = options.map(([v, t]) => {
    const b = h<HTMLButtonElement>(`<button type="button" role="radio">${t}</button>`);
    b.onclick = () => {
      set(v);
      onpick(v);
    };
    el.append(b);
    return [v, b] as const;
  });
  const set = (v: T) => items.forEach(([k, b]) => {
    b.classList.toggle('on', k === v);
    b.setAttribute('aria-checked', String(k === v));
  });
  return { el, set };
}
