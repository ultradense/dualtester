// Color conversions for the light bar.
import type { RGB } from './model.ts';

export function hsv([r, g, b]: RGB): [number, number, number] {
  const M = Math.max(r, g, b), d = M - Math.min(r, g, b);
  const hue = !d ? 0 : M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, M ? d / M : 0, M / 255];
}

export function rgb(hue: number, s: number, v: number): RGB {
  const f = (n: number) => {
    const k = (n + hue / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return [f(5), f(3), f(1)];
}
