import type { MakePage } from '../app.ts';
import { ControllerView, muteGlow } from '../ui/controller.ts';
import { h, refs, int, hours, pct, plural } from '../ui/dom.ts';
import { buttonIcon } from '../ui/icons.ts';
import { livePresses, totalPresses } from '../core/session.ts';
import { rangeText } from '../core/battery.ts';
import { IFIXIT_HOURS, firmwareDate, hoursToRating, stickWear, usePosition, worstWear } from '../core/telemetry.ts';
import { CHARGE_LABEL, LABEL, ordinal, type Counter } from '../core/model.ts';
import { batteryNow } from '../ui/sensor.ts';
import { NONE, box, hourScale, levelColor, number, put, rest, rows, wearScale, type Row } from '../ui/kit.ts';
import { SAY } from './usage.ts';
import { lightName, playerName } from './lights.ts';

/** the more a button was pressed, the lighter its bar */
const grey = (v: number) => {
  const g = Math.round(112 + 96 * v);
  return `rgb(${g},${g},${g})`;
};
const name = (k: Counter) => buttonIcon(k) + LABEL[k];
const EMPTY: Counter[] = ['cross', 'circle', 'square', 'triangle', 'r2', 'l2'];

const make: MakePage = (app) => {
  const { ds } = app;
  const el = number(h(`<div class="page ov">
    <div class="c1">
      ${box(
        { title: 'hours of use', link: ['view full usage', '#usage'], how: 'hours', cls: 'life' },
        '<div class="fig"><b class="big" data-r="hours"></b><strong data-r="name"></strong><p data-r="note"></p></div><div data-r="scale"></div>'
      )}
      <div class="two">
        ${box(
          { title: 'presses', link: ['view all presses', '#usage/presses'] },
          '<div class="rw"><span>total presses</span><b data-r="total"></b></div><div data-r="top"></div>'
        )}
        ${box(
          { title: 'stick wear', link: ['full stick data', '#usage/sticks'], how: 'sticks' },
          '<div data-r="wear"></div><div data-r="pace"></div>'
        )}
      </div>
      <div class="two">
        ${box({
          title: 'battery',
          link: ['battery details', '#device/battery']
        }, `<div class="rw"><span data-r="state"></span><b data-r="level"></b></div><div class="cells" data-r="cells">${'<i></i>'.repeat(10)}</div><p class="tip" data-r="bnote">the controller only reports steps of 10%</p><div data-r="batt"></div>`)}
        ${box(
          { title: 'connections', link: ['view connections', '#usage/connections'] },
          '<div class="rw"><span>total connections</span><b data-r="conns"></b></div><div data-r="links"></div>'
        )}
      </div>
    </div>
    <div class="c2">
      ${box(
        { title: 'controller', link: ['change lights', '#lights'], cls: 'ctl' },
        '<div data-r="view"></div><div data-r="lights"></div>'
      )}
      ${box({ title: 'device', link: ['view raw data', '#device'], cls: 'idb' }, '<div data-r="id"></div>')}
    </div>
  </div>`));
  const r = refs(el), view = new ControllerView(), hs = hourScale(), ws = wearScale();
  r.view.append(view.el);
  r.scale.append(hs.el);
  r.wear.append(ws.el);
  const F = Object.fromEntries(['top', 'pace', 'batt', 'links', 'lights', 'id'].map((k) => [k, rows(r[k])]));
  let last = 0, slow = 0;

  const counts = () => {
    const p = livePresses(ds), any = Object.keys(p).length > 0;
    put(r.total, any ? int(totalPresses(p)) : NONE);
    const top =
      (Object.entries(p) as [Counter, number][]).filter(([k]) => k !== 'touch').sort((a, b) => b[1] - a[1]).slice(
        0,
        6
      );
    F.top(
      any
        ? top.map(([k, v]): Row => [name(k), int(v), v / (top[0][1] || 1), grey(v / (top[0][1] || 1))])
        : EMPTY.map((k): Row => [name(k), NONE, 0])
    );
  };
  const lights = () => {
    const on = ds.ready;
    F.lights([
      ['light bar', on ? lightName(ds.out.rgb) : NONE],
      ['player lights', on ? playerName(ds.out.leds) : NONE]
    ]);
  };

  const battery = (now: number) => {
    const s = ds.input,
      u = ds.info?.usage,
      full = !!u && !u.hoursOnly,
      v = batteryNow(ds, now)?.volts,
      left = ds.ready ? ds.battery.hoursLeft(now) : null;
    F.batt([
      ['voltage now', v ? `${v.toFixed(2)} V` : NONE],
      ['total charges', full ? int(u.charges) : NONE],
      left === null
        ? ['charged to full', full ? int(u.fullCharges) : NONE]
        : [
          s.charge === 'charging' ? 'full in' : 'time left',
          `about ${plural(Math.max(1, Math.round(left)), 'hour')}`
        ]
    ]);
  };

  return {
    el,
    data() {
      const on = ds.ready,
        i = ds.info,
        u = i?.usage,
        full = !!u && !u.hoursOnly,
        s = ds.input,
        pos = u ? usePosition(u) : null;
      if (!on) rest(view);
      put(r.hours, u ? `${hours(u.activeTime)} h` : NONE);
      put(r.name, pos === null ? NONE : SAY[Math.floor(pos)][0]);
      put(r.note, pos === null ? NONE : SAY[Math.floor(pos)][1]);
      r.name.style.color = levelColor(pos);
      hs.set(pos, u ? hours(u.activeTime) : NONE);
      ws.set(full && u.sticks ? [stickWear(u.sticks.l), stickWear(u.sticks.r)] : null, pct);
      const wear = full ? worstWear(u) : null, end = wear !== null && u ? hoursToRating(u, wear) : null;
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
      put(r.level, on ? rangeText(s.level, s.charge) : NONE);
      put(r.state, on ? CHARGE_LABEL[s.charge] : NONE);
      [...r.cells.children].forEach((c, k) => {
        c.className = !on || s.level < 0
          ? ''
          : k < s.level || s.level >= 10 || s.charge === 'full'
          ? 'on'
          : k === s.level
          ? 'part'
          : '';
      });
      r.cells.classList.toggle('low', on && s.level >= 0 && s.level < 2 && s.charge === 'discharging');
      battery(performance.now());
      put(r.conns, full ? int(u.btConnects + u.usbConnects) : NONE);
      const c = (v: number | undefined) => (full ? int(v!) : NONE),
        all = full ? Math.max(1, u.btConnects + u.usbConnects) : 1;
      F.links([
        ['bluetooth', c(u?.btConnects), full ? u.btConnects / all : 0, 'var(--bt-bar)'],
        ['usb', c(u?.usbConnects), full ? u.usbConnects / all : 0, 'var(--usb)'],
        ['bluetooth timeouts', c(u?.btTimeouts)],
        ['headsets plugged in', full ? int(u.headsets + u.headphones) : NONE],
        ['start-up errors', full ? (u.startErrors ? int(u.startErrors) : 'none') : NONE]
      ]);
      const f = i?.factory;
      F.id([
        ['model', i?.model ?? NONE],
        ['color', f?.color ?? NONE],
        ['main board', f?.board ? `${f.board}${f.revision ? `, ${ordinal(f.revision)} gen` : ''}` : NONE],
        ['firmware', i?.fw ? i.fw.update.toString(16).padStart(4, '0') : NONE],
        ['firmware date', (i?.fw && firmwareDate(i.fw.build).replace(/\0/g, "").trim()) || NONE]
      ]);
      counts();
      lights();
    },
    frame(now) {
      view.update(ds.input);
      view.light(ds.out.rgb, ds.out.leds, ds.out.ledLevel, muteGlow(ds.out.muteLed, ds.out.micMuted, now));
      if (now - last > 120) {
        last = now;
        counts();
        lights();
      }
      if (now - slow > 500) {
        slow = now;
        battery(now);
      }
    },
  };
};
export default make;
