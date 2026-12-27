// The few controls every page shares, so they all look and behave the same.
import { h, text } from './dom.ts';

export interface Slider { el: HTMLElement; set(v: number): void }
interface SliderOptions {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  show?: (v: number) => string;
  oninput: (v: number) => void
}
/** A bar that fills up, with its name and value. `kind`: "hue" is the color strip. */
export function slider(o: SliderOptions, kind: '' | 'hue' = ''): Slider {
  const el =
    h(`<label class="slider ${kind}"><input type="range" min="${o.min}" max="${o.max}" step="${o.step ?? 1}" aria-label="${o.label}"><span>${o.label}</span><output></output></label>`);
  const inp = el.querySelector('input')!,
    out = el.querySelector('output')!,
    at = (v: number) => String((v - o.min) / (o.max - o.min));
  const paint = () => {
    const v = +inp.value;
    text(out, (o.show ?? String)(v));
    el.style.setProperty('--p', at(v));
  };
  inp.oninput = () => {
    paint();
    o.oninput(+inp.value);
  };
  const set = (v: number) => {
    inp.value = String(v);
    paint();
  };
  set(o.value);
  return { el, set };
}

/** Private values: covered until the person asks to see them. All of them open and close together. */
export const privacy = { open: false, listeners: new Set<() => void>(), toggle() {
  this.open = !this.open;
  this.listeners.forEach((f) => f());
} };
