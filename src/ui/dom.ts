// Small helpers for building and updating the page.
export function h<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as T;
}
/** Elements marked with data-r, by name. */
export function refs(root: HTMLElement): Record<string, HTMLElement> {
  const r: Record<string, HTMLElement> = {};
  root.querySelectorAll<HTMLElement>('[data-r]').forEach((e) => (r[e.dataset.r!] = e));
  return r;
}
/** Touches the page only when the text is different. */
export function text(e: Element, s: string | number) {
  const v = String(s);
  if (e.textContent !== v) e.textContent = v;
}

const nf = new Intl.NumberFormat('en-US');
export const int = (n: number) => nf.format(Math.round(n));
export const one = (n: number) => (n >= 100 ? int(n) : n.toFixed(1));
export const pct = (v: number) => {
  const p = v * 100;
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
};
export const hours = (s: number) => (s < 3.6e6 ? (s / 3600).toFixed(1) : int(s / 3600));
/** 3 min, 2 h 05 min, 10.9 days */
export function duration(s: number) {
  if (s < 60) return `${Math.floor(s)} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 172_800)
    return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
  return `${one(s / 86_400)} days`;
}
export const plural = (n: number, w: string) => `${int(n)} ${w}${n === 1 ? '' : 's'}`;

let host: HTMLElement | null = null;
export function toast(msg: string, bad = false) {
  host ??= document.body.appendChild(h('<div class="toasts" role="status"></div>'));
  const t = h(`<div class="toast${bad ? ' bad' : ''}"></div>`);
  t.textContent = msg;
  host.replaceChildren(t);
  setTimeout(() => t.classList.add('out'), bad ? 6000 : 2600);
  setTimeout(() => t.remove(), bad ? 6300 : 2900);
}
/** Runs something from a click and shows the problem if it fails. */
export const tryDo = (fn: () => Promise<unknown> | unknown) => async () => {
  try {
    await fn();
  } catch (e) {
    console.warn(e);
    toast((e as Error).message || 'That did not work', true);
  }
};
