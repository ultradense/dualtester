// What every page receives and returns.
import type { DualSense } from './core/hid.ts';

export interface App { ds: DualSense }
export interface Page {
  el: HTMLElement;
  show?(): void;
  /** leaving the page: stop whatever it was doing on the controller */
  hide?(): void;
  /** called once per screen refresh while visible */
  frame?(now: number): void;
  /** the stored information changed (counters read, battery step, connection) */
  data?(): void;
}
export type MakePage = (app: App) => Page;
