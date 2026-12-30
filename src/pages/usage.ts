import type { MakePage } from '../app.ts';
import { ControllerView } from '../ui/controller.ts';
import { h, refs, int, hours, duration, pct } from '../ui/dom.ts';
import { buttonIcon } from '../ui/icons.ts';
import { livePresses, totalPresses } from '../core/session.ts';
import { IFIXIT_HOURS, hoursToRating, stickWear, usePosition, worstWear } from '../core/telemetry.ts';
import { EDGE_ONLY, LABEL, type Counter } from '../core/model.ts';
import { HEAT_CSS, NONE, box, heat as heatColor, hourScale, levelColor, number, put, rest, rows, setBar, wearScale, type Row } from '../ui/kit.ts';

/** what each step of the hours scale is called, and what it means */
export const SAY: [string, string][] = [
  ['like new', 'barely used so far'],
  ['light use', 'little use for a controller that was played'],
  ['normal use', 'played regularly, with plenty of life left'],
  ['heavy use', 'played a lot, check the sticks before you buy it'], ['very heavy use', 'years of play'],
];
const ORDER: Counter[] = ['cross', 'circle', 'square', 'triangle', 'up', 'down', 'left', 'right', 'l1', 'r1', 'l2', 'r2',
  'l3', 'r3', 'touchpad', 'touch', 'options', 'create', 'ps', 'mute', 'fnL', 'fnR', 'backL',
  'backR'
];
const EASE = 0.6,
  short = (n: number) =>
  (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : int(n));

const make: MakePage = (app) => {
  const { ds } = app;
  const el = number(h(`<div class="page us">
    <div class="two">
      ${box(
        {
          title: 'hours of use',
          how: 'hours',
          id: 'hours',
          cls: 'life'
        },
        '<div class="fig"><b class="big" data-r="hours"></b><strong data-r="name"></strong><p data-r="days"></p></div><div data-r="scale"></div>'
      )}
      ${box(
        { title: 'stick wear', id: 'sticks', how: 'sticks' },
        '<div data-r="wear"></div><div data-r="pace"></div>'
      )}
    </div>
    <div class="three">
      ${box(
        { title: 'presses', right: '<span class="more" data-r="total"></span>', id: 'presses' },
        '<div class="cnt" data-r="counts"></div>'
      )}
      <div class="col">
        ${box({
          title: 'heatmap',
          right: '<span class="more" data-r="hint"></span>',
          cls: 'heatb'
        }, `<div data-r="view"></div><div class="legend"><i style="background:${HEAT_CSS}"></i><div data-r="marks">${'<b></b>'.repeat(5)}</div></div>`)}
        ${box({ title: 'plugged in at' }, '<div data-r="from"></div>')}
      </div>
      <div class="col">
        ${box({ title: 'charging', id: 'charging' }, '<div data-r="charge"></div>')}
        ${box({ title: 'connections', id: 'connections' }, '<div data-r="conns"></div>')}
        ${box({ title: 'vibration and triggers' }, '<div data-r="feel"></div>')}
      </div>
    </div>
  </div>`));
  const r = refs(el),
    view = new ControllerView(),
    hs = hourScale(),
    ws = wearScale(['horizontal moves', 'vertical moves', 'clicks']);
  r.view.append(view.el);
  r.scale.append(hs.el);
  r.wear.append(ws.el);
  const F = Object.fromEntries(['pace', 'from', 'charge', 'conns', 'feel'].map((k) => [k, rows(r[k])]));
  const list = new Map<Counter, HTMLElement>();
  let off = () => {}, last = 0, over: Counter | null = null, sorted = '';
  const look = (k: Counter | null) => {
    over = ds.ready ? k : null;
    view.focus(over);
    list.forEach((e, x) => e.classList.toggle('look', x === over));
    hint();
  };
  for (const k of ORDER) {
    const e =
      h(`<div class="rw hasbar"><span>${buttonIcon(k)}${LABEL[k]}</span><i class="br"></i><b></b></div>`);
    list.set(k, e);
    r.counts.append(e);
    e.onpointerenter = () => look(k);
    e.onpointerleave = () => look(null);
  }
  view.onHover(look);
  const flash = (k: Counter) => {
    const e = list.get(k)!;
    e.classList.remove('hit');
    void e.offsetWidth;
    e.classList.add('hit');
  };
  const hint = () => {
    const p = livePresses(ds), v = over ? p[over] ?? 0 : 0;
    put(
      r.hint,
      !ds.ready
        ? NONE
        : over
        ? `${LABEL[over]} ${int(v)}${over === 'touch' ? '' : `, ${pct(v / (totalPresses(p) || 1))}`}`
        : 'point at a button'
    );
  };

  const counts = () => {
    const p = livePresses(ds),
      any = Object.keys(p).length > 0,
      shown =
      ORDER.filter((k) => (any ? k in p : true) && !(EDGE_ONLY.includes(k as never) && !ds.info?.edge));
    const top = Math.max(1, ...shown.filter((k) => k !== 'touch').map((k) => p[k] ?? 0)),
      heat: Partial<Record<Counter, number>> = {};
    put(r.total, any ? `${int(totalPresses(p))}, this session ${int(ds.presses.sessionTotal())}` : NONE);
    [...r.marks.children].forEach((e, i) => put(e, any ? short(top * (i / 4) ** (1 / EASE)) : NONE));
    for (const [k, e] of list) {
      const v = p[k] ?? 0, part = Math.min(1, v / top);
      e.hidden = !shown.includes(k);
      put(e.children[2], any ? int(v) : NONE);
      heat[k] = part ** EASE;
      setBar(e, any ? part : 0);
      if (any) e.style.setProperty('--c', heatColor(heat[k]!));
    }
    // the clicks of the sticks are the l3 and r3 presses, counted live like every other button
    const st = ds.info?.usage?.sticks;
    ws.fill(
      st && any
        ? [[int(st.l.x), int(st.l.y), int(p.l3 ?? 0)], [int(st.r.x), int(st.r.y), int(p.r3 ?? 0)]]
        : null
    );
    view.heat(any ? heat : null, heatColor);
    const order = any ? [...shown].sort((a, b) => p[b]! - p[a]!).join() : '';
    if (order && order !== sorted && !over) {
      sorted = order;
      order.split(',').forEach((k) => r.counts.append(list.get(k as Counter)!));
    }
    if (over) hint();
  };

  return {
    el,
    show() {
      off = ds.on('press', flash);
      hint();
    },
    hide() {
      off();
      look(null);
    },
    data() {
      if (!ds.ready) rest(view);
      const u = ds.info?.usage,
        full = !!u && !u.hoursOnly,
        pos = u ? usePosition(u) : null,
        v = (n: number | undefined) => (full ? int(n!) : NONE);
      put(r.hours, u ? `${hours(u.activeTime)} h` : NONE);
      put(r.name, pos === null ? NONE : SAY[Math.floor(pos)][0]);
      put(r.days, u ? `${duration(u.activeTime).replace(' days', ' full days')} turned on` : NONE);
      r.name.style.color = levelColor(pos);
      hs.set(pos, u ? hours(u.activeTime) : NONE);
      const st = full ? u.sticks : undefined,
        wear = full ? worstWear(u) : null,
        end = wear !== null && u ? hoursToRating(u, wear) : null;
      ws.set(st ? [stickWear(st.l), stickWear(st.r)] : null, pct);
      F.pace([
        ['100% at this pace',
          wear === null
            ? NONE
            : wear >= 1
            ? 'already passed'
            : end
            ? `about ${int(Math.round(end / 50) * 50)} h`
            : 'too early to tell'
        ],
        ['example by ifixit', wear === null ? NONE : `about ${IFIXIT_HOURS} h`]
      ]);
      const src = u?.sources, e = u?.chargeErrors, faults = e ? e.voltage + e.temperature + e.circuit : 0;
      const parts =
        ([
          ['computer or console', full ? src!.pc + src!.pcFast : 0],
          ['wall charger', full ? src!.charger : 0],
          ['usb-c, 1.5 a', full ? src!.c15 : 0],
          ['usb-c, 3 a', full ? src!.c30 : 0],
          ['unknown', full ? src!.unknown : 0]
        ] as [string, number][]).filter((x) => x[0] !== 'unknown' || x[1]),
        all = Math.max(1, parts.reduce((n, x) => n + x[1], 0));
      F.from(parts.map(([n, c]): Row => [n, full ? int(c) : NONE, c / all]));
      F.charge([
        ['total charges', v(u?.charges)],
        ['charged to full', v(u?.fullCharges)],
        ['total time charging', full ? `${hours(u.chargeTime)} h` : NONE],
        ['average charge', full && u.charges ? duration(u.chargeTime / u.charges) : NONE],
        ['faults', full ? (faults ? int(faults) : 'none') : NONE]
      ]);
      const links = full ? u.btConnects + u.usbConnects : 0;
      F.conns([
        ['total connections', full ? int(links) : NONE],
        ['bluetooth', v(u?.btConnects), full ? u.btConnects / Math.max(1, links) : 0],
        ['usb', v(u?.usbConnects), full ? u.usbConnects / Math.max(1, links) : 0],
        ['bluetooth timeouts', v(u?.btTimeouts)],
        ['headsets plugged in', full ? int(u.headsets + u.headphones) : NONE],
        ['start-up errors', full ? (u.startErrors ? int(u.startErrors) : 'none') : NONE]
      ]);
      const share = (s: number | undefined): string =>
        (full ? `${hours(s!)} h, ${pct(u.activeTime ? s! / u.activeTime : 0)} of use` : NONE);
      F.feel([
        ['time spent vibrating', share(u?.hapticTime)],
        ['time with l2 effects', share(u?.triggerTimeL)],
        ['time with r2 effects', share(u?.triggerTimeR)]
      ]);
      counts();
      hint();
    },
    frame(now) {
      view.update(ds.input);
      if (now - last > 80) {
        last = now;
        counts();
      }
    },
  };
};
export default make;
