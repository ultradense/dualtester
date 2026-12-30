// The two windows that explain where the numbers of the scales come from, with the numbers of the connected controller.
import type { DualSense } from '../core/hid.ts';
import { IFIXIT_HOURS, LEVELS, RATED_CLICKS, RATED_CYCLES, stickWear, usePosition } from '../core/telemetry.ts';
import { h, hours, int, pct } from './dom.ts';
import { NAMES, NONE } from './kit.ts';

const ALPS = 'https://tech.alpsalpine.com/e/products/detail/RKJXV122400R/',
  IFIXIT = 'https://www.ifixit.com/News/48944/heres-why-ps5-joysticks-drift-and-why-theyll-only-get-worse';
const link = (url: string, name: string) =>
  `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`;
const sources = (list: [string, string][]) =>
  `<div class="src"><h3>sources</h3><dl>${list.map(([what, from]) => `<dt>${what}</dt><dd>${from}</dd>`).join('')}</dl></div>`;

export type Topic = 'hours' | 'sticks';

function aboutHours(ds: DualSense) {
  const u = ds.info?.usage, at = u ? Math.floor(usePosition(u)) : -1;
  const range = (i: number) =>
    i === 0
      ? `under ${LEVELS[1]} h`
      : i === LEVELS.length - 1
      ? `over ${int(LEVELS[i])} h`
      : `${int(LEVELS[i])} to ${int(LEVELS[i + 1])} h`;
  return `<h2 id="how-t" tabindex="-1" autofocus>how hours of use is calculated</h2>
    <div class="ways">
      <div><h3>the hours</h3><ol>
        <li>the controller counts the time it is turned on and keeps the total in its own memory</li>
        <li>this page reads that total. nothing is estimated</li>
        <li>time in menus or left on without playing counts too</li>
        <li>time charging is a separate counter</li>
      </ol></div>
      <div><h3>the scale</h3><div class="tb">${NAMES.map((n, i) =>
        `<div class="rw${i === at ? ' on' : ''}" style="--l:var(--l${i})"><span>${n}</span><b>${range(i)}</b></div>`).join('')}
        <div class="rw sum"><span>this controller</span><b>${u ? `${hours(u.activeTime)} h` : NONE}</b></div></div></div>
    </div>${sources([
      ['the hours', 'usage counter in the memory of the controller'],
      ['the scale', 'our own guide. at 10 hours a week, 250 h is about half a year']
    ])}`;
}

function aboutSticks(ds: DualSense) {
  const u = ds.info?.usage, s = u && !u.hoursOnly ? u.sticks : undefined;
  const line = (name: string, of: number, get: (x: { x: number; y: number; click: number }) => number) =>
    `<tr><th>${name}</th>${[s?.l, s?.r].map((x) =>
      `<td>${x ? pct(get(x) / of) : NONE}<em>${x ? int(get(x)) : NONE}</em></td>`).join('')}</tr>`;
  return `<h2 id="how-t" tabindex="-1" autofocus>how stick wear is calculated</h2>
    <div class="ways">
      <div><h3>the percentage</h3><ol>
        <li>the controller counts the moves and clicks of each stick</li>
        <li>each count is divided by what the stick is rated for: ${int(RATED_CYCLES)} moves each way or ${int(RATED_CLICKS)} clicks</li>
        <li>the highest of the three is the wear of that stick</li>
        <li>hours of use divided by the wear gives the hours at which this controller reaches 100%</li>
      </ol></div>
      <div><h3>this controller</h3><table>
        <tr><td></td><th>left</th><th>right</th></tr>
        ${line('horizontal', RATED_CYCLES, (x) => x.x)}${line('vertical', RATED_CYCLES, (x) => x.y)}${line('clicks', RATED_CLICKS, (x) => x.click)}
        <tr class="sum"><th>wear</th><td>${s ? pct(stickWear(s.l)) : NONE}</td><td>${s ? pct(stickWear(s.r)) : NONE}</td></tr>
      </table></div>
    </div>
    <div class="note"><h3>100% is not when a stick fails</h3>
      <p>it is the use the maker rates the part for. some sticks drift long before it, others keep working well past it. this page counts use, it does not test for drift.</p>
      <p>ifixit is not part of the percentage. its ${IFIXIT_HOURS} h is one example of how soon the rating can be reached, not a limit for your controller.</p>
    </div>${sources([
      ['moves and clicks', 'usage counters in the memory of the controller'],
      ['rated life', `${link(ALPS, 'alps alpine, rkjxv stick')}, the part ifixit found in the dualsense`],
      [`${IFIXIT_HOURS} h`, `${link(IFIXIT, 'ifixit, why ps5 joysticks drift')}. assumes 80 turns a minute without a break`],
      ['the colors', 'our own guide, to make the number easier to read']
    ])}`;
}

let open: HTMLDialogElement | null = null;
export const closeHow = () => open?.close();
/** Opens inside `host`, so it has the same size as everything else on the page. */
export function explain(topic: Topic, ds: DualSense, host: HTMLElement) {
  closeHow();
  const d = h<HTMLDialogElement>(`<dialog class="how" aria-labelledby="how-t">${topic === 'hours'
    ? aboutHours(ds)
    : aboutSticks(ds)}<div class="go"><button type="button" class="main">close</button></div></dialog>`);
  d.querySelector('button')!.onclick = () => d.close();
  // a click next to the window lands on the dialog itself
  d.onclick = (e) => {
    const b = d.getBoundingClientRect();
    if (e.target === d && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) d.close();
  };
  d.onclose = () => {
    d.remove();
    if (open === d) open = null;
  };
  host.append(d);
  open = d;
  d.showModal();
}
