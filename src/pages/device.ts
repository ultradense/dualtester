import type { MakePage } from '../app.ts';
import { privacy } from '../ui/controls.ts';
import { h, refs, int, duration, toast, tryDo } from '../ui/dom.ts';
import { hex } from '../core/hid.ts';
import { STALL_MS } from '../core/link.ts';
import { rangeText } from '../core/battery.ts';
import { firmwareDate } from '../core/telemetry.ts';
import { CHARGE_LABEL, LINK_LABEL, ordinal } from '../core/model.ts';
import { report, saveJson } from '../report.ts';
import { NONE, box, number, put, rows, type Row } from '../ui/kit.ts';
import { rawView } from '../ui/raw.ts';
import { batteryNow } from '../ui/sensor.ts';

const ver = (v: number) => `${v >>> 24}.${(v >>> 16) & 255}.${v & 0xffff}`;
export const GRADE = {
  measuring: 'measuring',
  good: 'stable',
  fair: 'small interruptions',
  poor: 'stuttering'
};
const SECONDS = 90, tall = (ms: number) => Math.min(1, Math.sqrt(ms / 120));

const make: MakePage = (app) => {
  const { ds } = app;
  const eye = '<button class="more" type="button" data-eye></button>';
  const el = number(h(`<div class="page dv">
    <div class="d1">
      ${box({
        title: 'connection',
        right: '<span class="more" data-r="grade"></span>',
        cls: 'link'
      }, `<div class="gap"><div class="gp" data-r="gap" style="--lim:${tall(STALL_MS)}">${'<i></i>'.repeat(SECONDS)}</div><div class="ends"><span>90 seconds ago</span><span>longest gap each second, noticeable above the dots</span><span>now</span></div></div><div data-r="link"></div>`)}
      ${box({ title: 'battery', id: 'battery' }, '<div data-r="batt"></div>')}
    </div>
    ${box(
      {
        title: 'raw data',
        right: '<span class="more"><span data-r="rawid"></span><button type="button" data-r="hold">pause</button><button type="button" data-r="copyraw">copy</button></span>',
        id: 'raw'
      },
      '<div data-r="raw"></div>'
    )}
    <div class="d3">
      ${box({ title: 'identity', right: eye }, '<div data-r="id"></div>')}
      ${box({ title: 'factory parts', right: eye }, '<div data-r="parts"></div>')}
      ${box({ title: 'firmware' }, '<div data-r="fw"></div>')}
      <div class="col">
        ${box({ title: 'sensor calibration' }, '<div data-r="cal"></div>')}
        ${box(
          { title: 'export' },
          '<p class="tip">usage and device data</p><div class="acts"><button class="btn" type="button" data-r="copy">copy</button><button class="btn" type="button" data-r="save">download json</button></div>'
        )}
      </div>
    </div>
  </div>`));
  const r = refs(el),
    raw = rawView(ds),
    F = Object.fromEntries(['link', 'batt', 'id', 'parts', 'fw', 'cal'].map((k) => [k, rows(r[k])]));
  r.raw.append(raw.el);
  const eyes = [...el.querySelectorAll<HTMLElement>('[data-eye]')],
    gaps = [...r.gap.children] as HTMLElement[];
  let slow = 0, fast = 0, held = false;
  const cover = () => {
    eyes.forEach((b) => (b.textContent = privacy.open ? 'hide private data' : 'show all data'));
    paint();
  };
  eyes.forEach((b) => (b.onclick = () => privacy.toggle()));
  r.copy.onclick = tryDo(async () => {
    await navigator.clipboard.writeText(JSON.stringify(report(ds), null, 2));
    toast('copied');
  });
  r.copyraw.onclick = tryDo(async () => {
    await navigator.clipboard.writeText(raw.text());
    toast('copied');
  });
  r.save.onclick = () => saveJson(ds);
  r.hold.onclick = () => {
    held = !held;
    r.hold.textContent = held ? 'resume' : 'pause';
  };

  function paint() {
    const i = ds.info,
      f = i?.factory,
      w = i?.fw,
      c = i?.calib,
      v = (x?: string) => x || (!i || i.loading ? NONE : 'not available');
    const secret = (k: string, x?: string): Row => (x ? [k, x, 'private'] : [k, v()]);
    F.id([
      ['model', v(i?.model)],
      ['color', f?.color ? `${f.color} (${f.colorCode})` : f?.colorCode ? `code ${f.colorCode}` : v()],
      ['main board', f?.board ? `${f.board}${f.revision ? `, ${ordinal(f.revision)} gen` : ''}` : v()],
      secret('serial number', f?.serial),
      secret('bluetooth address', f?.mac),
      secret('paired with', f?.host),
      secret('chip id', f?.uid),
      ['usb id', i ? `${hex(i.vid, 4)}:${hex(i.pid, 4)}` : NONE]
    ]);
    F.parts([
      secret('battery', f?.battery),
      secret('main board', f?.pcba),
      secret('left motor', f?.vcmL),
      secret('right motor', f?.vcmR),
      secret('l2 module', f?.triggerL),
      secret('r2 module', f?.triggerR),
      secret('l2 motor', f?.motorL),
      secret('r2 motor', f?.motorR)
    ]);
    F.fw([
      ['version', v(w && hex(w.update, 4))],
      ['built by sony on', v(w && firmwareDate(w.build))],
      ['touchpad', v(f?.touchpadFw)],
      ['main', v(w && ver(w.main))],
      ['hardware', v(w && `0x${hex(w.hardware, 4)}`)],
      ['bootloader', v(w && ver(w.sbl))],
      ['sound chip', v(w && `${hex(w.dsp >>> 16, 4)}_${hex(w.dsp & 0xffff, 4)}`)],
      ['bluetooth patch', v(f?.btPatch)]
    ]);
    F.cal([
      ['status', c ? (c.valid ? 'valid' : 'invalid, using defaults') : v()],
      ['gyro, °/s a step', v(c?.gyroScale.map((x) => x.toFixed(3)).join(' '))],
      ['accel, steps a g', v(c?.accelScale.map((x) => (x ? (1 / x).toFixed(0) : NONE)).join(' '))]
    ]);
  }
  /** what is measured all the time */
  function measure(now: number) {
    const on = ds.ready,
      sensor = batteryNow(ds, now),
      s = ds.meter.stats(now),
      i = ds.input,
      rate = on ? ds.battery.rate() : null,
      x = (v: string) => (on ? v : NONE),
      h90 = on ? ds.meter.history : [];
    gaps.forEach((e, k) => {
      const v = h90[k - (SECONDS - h90.length)] ?? 0;
      const y = v ? tall(v).toFixed(3) : '0';
      if (e.style.getPropertyValue('--y') !== y) {
        e.style.setProperty('--y', y);
        e.className = v > STALL_MS ? 'bad' : '';
      }
    });
    put(r.grade, x(innerWidth < 480 ? GRADE[s.grade] : `${LINK_LABEL[ds.link ?? 'usb']}, ${GRADE[s.grade]}`));
    r.grade.dataset.g = on ? s.grade : '';
    F.link([
      ['reports per second', x(int(s.rate))],
      ['usual interval', x(`${s.interval.toFixed(1)} ms`)],
      ['variation', x(`${s.jitter.toFixed(1)} ms`)],
      ['longest gap, last 10 s', x(`${Math.round(s.worstGap)} ms`)],
      ['lost reports', x(`${int(s.lost)} (${s.lossPct.toFixed(2)}%)`)],
      ['connected for', x(duration((now - ds.meter.since) / 1000))]
    ]);
    F.batt([
      ['charge', x(rangeText(i.level, i.charge))],
      ['state', x(CHARGE_LABEL[i.charge])],
      ['reported level', on && i.level >= 0 ? `${i.level} of 10` : NONE],
      ['speed',
        on ? (rate === null ? 'after 10% of change' : `${Math.abs(rate).toFixed(0)}% per hour`) : NONE
      ],
      ['voltage now', on && sensor ? `${sensor.volts.toFixed(3)} V` : NONE],
      ['temperature now', on && sensor?.celsius != null ? `${sensor.celsius.toFixed(0)} °C` : NONE]
    ]);
  }
  return {
    el,
    show() {
      privacy.listeners.add(cover);
      cover();
    },
    hide() { privacy.listeners.delete(cover); },
    data() {
      if (!ds.ready) {
        if (held) r.hold.click();
      }
      paint();
      measure(performance.now());
      put(r.rawid, raw.draw());
    },
    frame(now) {
      if (now - slow > 250) {
        slow = now;
        measure(now);
      }
      if (!held && now - fast > 90) {
        fast = now;
        put(r.rawid, raw.draw());
      }
    },
  };
};
export default make;
