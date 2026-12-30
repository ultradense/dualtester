import './style.css';
import { DualSense } from './core/hid.ts';
import { Connection } from './core/connection.ts';
import { LINK_LABEL, emptyInput } from './core/model.ts';
import { ControllerView } from './ui/controller.ts';
import { rangeText } from './core/battery.ts';
import { h, refs, duration, int, toast } from './ui/dom.ts';
import type { App, MakePage, Page } from './app.ts';
import { NONE, quietly, rows, settle } from './ui/kit.ts';
import { closeHow, explain, type Topic } from './ui/how.ts';
import overview from './pages/overview.ts';
import usage from './pages/usage.ts';
import lights from './pages/lights.ts';
import device, { GRADE } from './pages/device.ts';

// the font is fetched from the start but never holds the page back
const font = document.querySelector<HTMLLinkElement>('link[as=style]');
if (font) font.rel = 'stylesheet';

const ds = new DualSense(), conn = new Connection(ds);
const app: App = { ds };
const PAGES: Record<string, MakePage> = { overview, usage, lights, device };

const BT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7.5l10 9-5 4.5V3l5 4.5-10 9"/></svg>',
  USB =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v7M7 9h10v7a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3zM10 19v3h4v-3"/></svg>';
const shell = h(`<div class="shell off intro">
  <header>
    <a class="logo" href="#overview">dual<b>tester</b></a>
    <nav aria-label="Pages">${Object.keys(PAGES).map((id) => `<a href="#${id}">${id}</a>`).join('')}</nav>
    <button class="cn" type="button" data-r="cn" aria-expanded="false" aria-controls="menu"></button>
    <div class="menu" id="menu" data-r="menu" hidden>
      <strong data-r="mt"></strong>
      <div data-r="mf"></div>
      <p data-r="mc"></p>
      <button type="button" data-r="reset">reset controller settings</button>
      <button type="button" data-r="more">connection details</button>
      <button type="button" class="red" data-r="bye">disconnect</button>
    </div>
  </header>
  <p class="say" role="status" data-r="say" hidden></p>
  <div class="stage">
    <section class="gate" data-r="gate" aria-label="Connection" hidden>
      <h2 data-r="gt"></h2>
      <p class="gm" role="status" data-r="gm"></p>
      <div class="ways" data-r="ways">
        <div><h3>${BT}bluetooth</h3><div class="pic" data-r="pbt"></div><ol><li>hold <kbd>create</kbd> and <kbd>ps</kbd> until the light blinks fast</li><li>add the controller in the bluetooth settings of this device</li><li>press connect controller</li></ol></div>
        <div><h3>${USB}usb cable</h3><div class="pic" data-r="pusb"></div><ol><li>plug the controller into this device with a usb-c cable</li><li>press connect controller</li></ol></div>
      </div>
      <div class="go"><button type="button" class="main" data-r="go"></button><button type="button" class="btn" data-r="other">choose another controller</button><button type="button" class="btn" data-r="demo">see it with sample data</button></div>
    </section>
    <main data-r="main"></main>
  </div>
</div>`);
const r = refs(shell), nav = [...shell.querySelectorAll<HTMLAnchorElement>('nav a')], menu = rows(r.mf);
document.getElementById('app')!.append(shell);
// what to do, drawn: the two buttons to hold, and where the cable goes
{
  const a = new ControllerView(), b = new ControllerView(), s = emptyInput();
  s.btn.create = s.btn.ps = true;
  a.update(s);
  a.light([0, 64, 255], 0);
  b.update(emptyInput());
  b.light([0, 0, 0], 0);
  b.svg.insertAdjacentHTML('beforeend',
    '<g class="plug"><path d="M559 6V66"/><rect x="541" y="66" width="36" height="44" rx="8"/><path d="M549 110v24h20v-24"/></g>'
  );
  r.pbt.append(a.el);
  r.pusb.append(b.el);
}

// pages
const made = new Map<string, Page>();
let current: Page | null = null, currentId = '';
const isOn = () => conn.phase === 'on';
function route() {
  const [want, part] = location.hash.slice(1).split('/'), id = Object.hasOwn(PAGES, want) ? want : 'overview';
  if (id !== currentId) {
    closeHow();
    current?.hide?.();
    let page = made.get(id);
    if (!page) {
      page = PAGES[id](app);
      made.set(id, page);
    }
    current = page;
    currentId = id;
    nav.forEach((a) => {
      const on = a.hash === '#' + id;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    // everything is in place before the page is shown, so opening a page never replays the animation
    quietly(() => {
      page.show?.();
      page.data?.();
    });
    r.main.replaceChildren(page.el);
    window.scrollTo(0, 0);
    const on = nav.find((a) => a.classList.contains('on')), bar = on?.parentElement;
    if (on && bar) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - 60;
  }
  const e = part && document.getElementById(part);
  if (e) {
    e.scrollIntoView({ block: 'nearest' });
    e.classList.remove('here');
    void e.offsetWidth;
    e.classList.add('here');
  }
}
addEventListener('hashchange', route);
r.main.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLElement>('[data-how]');
  if (b) explain(b.dataset.how as Topic, ds, shell);
});

// connection: the button on top connects, and becomes the menu
let wasOn = false, booting = 0, started = false, ways = false;
function status() {
  const p = conn.phase,
    on = p === 'on',
    b = r.cn as HTMLButtonElement,
    busy = p === 'connecting',
    known = !!conn.known;
  b.disabled = r.go.toggleAttribute('disabled', busy || p === 'waiting-gamepad');
  const act = busy
    ? '<i class="spin"></i>connecting'
    : p === 'waiting-gamepad'
    ? 'waiting for a button'
    : known && p === 'off'
    ? 'reconnect'
    : 'connect controller';
  const label = on
    ? `<i class="dot"></i>${LINK_LABEL[ds.link!]}${ds.input.level < 0
    ? ''
    : ` ${rangeText(ds.input.level, ds.input.charge)}`}<u></u>`
    : act;
  if (b.dataset.l !== label) {
    b.dataset.l = label;
    b.innerHTML = label;
  }
  if (!on && r.go.dataset.l !== act) {
    r.go.dataset.l = act;
    r.go.innerHTML = act;
  }
  // the instructions are for a first connection; while connecting they stay as they were, so nothing jumps
  if (!busy && !on) ways = !known && p !== 'lost';
  r.gate.hidden = !started;
  r.ways.hidden = !ways;
  r.gate.classList.toggle('slim', !ways);
  r.other.hidden = !(p === 'off' && known);
  r.demo.hidden = p !== 'off';
  if (!on) {
    const [title, text] = conn.problem ? ['could not connect', conn.problem] : busy ? ['connecting', ''] : p === 'lost' ? ['connection lost', 'the controller went away. it reconnects by itself as soon as it is back'
    ]
      : p === 'waiting-gamepad' ? ['basic mode', 'connect the controller to this device and press any of its buttons'
      ] : known ? ['disconnected', 'your controller is ready to connect again'
      ] : ['connect your controller', ''];
    r.gt.textContent = title;
    r.gm.textContent = text;
    r.gm.classList.toggle('bad', !!conn.problem);
  }
  say();
}
/** Only what explains missing values takes a line of its own. How the link is doing is in the menu. */
function say() {
  const t = conn.phase !== 'on' ? '' : ds.link === 'gamepad' ? 'this browser only offers a basic mode. use chrome or edge on a computer to read the controller'
    : ds.info?.usage?.hoursOnly ? 'this controller has old firmware that only shares its hours of use. updating it on a ps5 adds the rest' : '';
  if (r.say.textContent !== t) {
    r.say.textContent = t;
    r.say.hidden = !t;
  }
}
conn.onchange = () => {
  const on = isOn();
  if (on && !wasOn) {
    shell.classList.add('boot');
    clearTimeout(booting);
    booting = window.setTimeout(() => shell.classList.remove('boot'), 1600);
  }
  shell.classList.toggle('off', !on);
  shell.classList.toggle('wait', conn.phase === 'connecting');
  if (on !== wasOn) {
    wasOn = on;
    if (on) current?.show?.(); else {
      open(false);
      closeHow();
      shell.classList.remove('boot');
      current?.hide?.();
    }
    current?.data?.();
    if (!on && new URLSearchParams(location.search).has('demo')) leaveDemo();
  }
  r.main.inert = !on;
  if (on) wake();
  status();
};
ds.on('state', () => {
  status();
  if (isOn()) current?.data?.();
});

const open = (v: boolean) => {
  r.menu.hidden = !v;
  r.cn.setAttribute('aria-expanded', String(v));
  if (v) paintMenu();
};
function paintMenu() {
  if (r.menu.hidden || !isOn()) return;
  const s = ds.meter.stats(performance.now()), c = ds.changes();
  r.mt.textContent = ds.info?.model ?? NONE;
  quietly(() =>
      menu([
        ['link', LINK_LABEL[ds.link!]],
        ['connected for', duration((performance.now() - ds.meter.since) / 1000)],
        ['quality', GRADE[s.grade]],
        ['reports', `${int(s.rate)} per second`],
        ds.input.full ? ['lost', `${int(s.lost)} (${s.lossPct.toFixed(2)}%)`] : null,
        ['longest gap', `${Math.round(s.worstGap)} ms`]
      ]));
  r.mc.textContent = ds.link === 'demo'
    ? 'this is sample data. disconnect to use your own controller'
    : s.grade === 'poor' && ds.link !== 'usb'
    ? 'skips you notice now come from bluetooth. move closer or use a cable'
    : c.length
    ? `changed on it now: ${c.join(', ')}. disconnecting puts it back`
    : 'everything on it is at its default';
  (r.reset as HTMLButtonElement).disabled = !c.length;
}
r.go.onclick = () => void conn.connect();
r.cn.onclick = (e) => {
  e.stopPropagation();
  if (isOn()) open(!!r.menu.hidden); else void conn.connect();
};
r.other.onclick = () => void conn.connect(true);
r.more.onclick = () => {
  open(false);
  location.hash = 'device';
};
r.bye.onclick = () => void conn.disconnect();
r.reset.onclick = () => {
  ds.resetOutputs();
  ds.changed();
  current?.show?.();
  paintMenu();
  toast('everything is back to its default');
};
document.addEventListener('click', (e) => {
  if (!r.menu.hidden && !r.menu.contains(e.target as Node)) open(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') open(false); });

// sample data goes through the same steps as a real connection
const HOLD = 'dt:stay-disconnected';
let held: string | null = null;
const url = (q: string) => history.replaceState(null, '', location.pathname + q + location.hash);
r.demo.onclick = () => {
  try { held = localStorage.getItem(HOLD); } catch { /* private mode */ }
  conn.phase = 'connecting';
  conn.problem = '';
  conn.onchange();
  setTimeout(() => {
    url('?demo');
    void conn.start();
  }, 900);
};
function leaveDemo() {
  url('');
  try {
    if (held !== '1') localStorage.removeItem(HOLD);
  } catch { /* private mode */ }
}

// one refresh for everything on screen, stopped while the tab is hidden
let lastSay = 0;
let running = false;
/** Nothing runs without a controller. */
const wake = () => {
  if (!running) {
    running = true;
    requestAnimationFrame(frame);
  }
};
function frame(now: number) {
  if (!ds.ready || !isOn()) {
    running = false;
    return;
  }
  requestAnimationFrame(frame);
  settle(now);
  if (now - lastSay > 500) {
    lastSay = now;
    say();
    paintMenu();
    shell.dataset.g = ds.meter.stats(now).grade;
  }
  current?.frame?.(now);
}
try {
  new PerformanceObserver((l) => l.getEntries().forEach((e) => {
    ds.meter.busyUntil = e.startTime + e.duration + 60;
  })).observe({ entryTypes: ['longtask'] });
} catch { /* not available */ }
setInterval(() => ds.presses.save(), 3000);
// the controller saves its own counters now and then, so they are read again every minute
setInterval(() => { if (isOn() && !document.hidden && !ds.info?.loading) void ds.refreshUsage(); }, 60_000);
addEventListener('pagehide', () => {
  ds.presses.save();
  if (ds.device) {
    ds.resetOutputs();
    void ds.flush();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) ds.presses.save(); });

/** The layout is drawn for 1350 by 782 and grows with the window. Phones get one column at normal size. */
function size() {
  const w = innerWidth, z = w < 1100 ? 1 : Math.max(0.8, Math.min(1.45, w / 1350, innerHeight / 782));
  shell.style.zoom = String(z);
  shell.style.minHeight = `${innerHeight / z}px`;
  shell.style.paddingTop = w < 1100 ? '' : `${Math.max(20, (innerHeight / z - 772) / 2)}px`;
}
addEventListener('resize', size);
size();
route();
conn.onchange();
setTimeout(() => shell.classList.remove('intro'), 1300);
void conn.start().then(() => {
  started = true;
  if (!isOn() && conn.phase === 'connecting') ways = false;
  status();
});
