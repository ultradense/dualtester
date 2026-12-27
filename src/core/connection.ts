// Finds, opens and follows the controller. The rules:
//  - a controller that was allowed before connects by itself when the page opens or when it is plugged in;
//  - after pressing Disconnect it stays disconnected, even after a reload, until Connect is pressed;
//  - if the link drops, the app waits and picks it up again by itself;
//  - if the reports stop without the system saying that the controller left (out of range, computer back from sleep),
//    that counts as a drop too.
import { DualSense, PIDS, SONY, isDualSense, linkOf, sleep } from './hid.ts';

export type Phase = 'off' | 'connecting' | 'on' | 'lost' | 'waiting-gamepad';
const HOLD = 'dt:stay-disconnected', SILENT = 5000;

export class Connection {
  phase: Phase = 'off';
  problem = '';
  /** a controller that can be reopened without asking the browser again */
  known: HIDDevice | null = null;
  readonly hid = 'hid' in navigator;
  onchange: () => void = () => {};
  private stopSource: (() => void) | null = null;
  /** grows with every attempt and every drop: an older attempt that is still running then gives up */
  private turn = 0;
  /** a cable plugged in while a connection was being made */
  private cable: HIDDevice | null = null;
  private listening = false;
  private watch: ReturnType<typeof setInterval> | undefined;

  private ds: DualSense;
  constructor(ds: DualSense) { this.ds = ds; }

  private go(phase: Phase, problem = '') {
    this.phase = phase;
    this.problem = problem;
    this.onchange();
  }
  private get held() { try { return localStorage.getItem(HOLD) === '1'; } catch { return false; } }
  private set held(v: boolean) {
    try {
      v ? localStorage.setItem(HOLD, '1') : localStorage.removeItem(HOLD);
    } catch { /* private mode */ }
  }

  async start() {
    if (this.hid) this.listen();
    if (new URLSearchParams(location.search).has('demo')) {
      const { startDemo } = await import('./demo.ts');
      this.stopSource = startDemo(this.ds);
      this.go('on');
      return;
    }
    if (!this.hid) {
      void this.waitGamepad();
      return;
    }
    this.known = await this.find();
    if (this.known && !this.held) void this.open(this.known); else this.onchange();
  }

  /** Once, also when the page opens with sample data: a real controller may follow. */
  private listen() {
    if (this.listening) return;
    this.listening = true;
    navigator.hid.addEventListener('connect', async (e) => {
      if (!isDualSense(e.device)) return;
      this.known = e.device;
      if (this.phase === 'connecting') {
        if (linkOf(e.device) === 'usb') this.cable = e.device;
        this.onchange();
        return;
      }
      if (this.held) {
        this.onchange();
        return;
      }
      // a cable was plugged in while on Bluetooth: the cable wins
      if (this.phase === 'on') {
        if (linkOf(e.device) !== 'usb' || this.ds.link !== 'bt') return;
        await this.ds.close(true);
      }
      const turn = ++this.turn;
      await sleep(250); // Windows needs a moment before the device accepts requests
      if (turn === this.turn) void this.open(e.device);
    });
    navigator.hid.addEventListener('disconnect', async (e) => {
      if (this.known === e.device) this.known = null;
      if (this.cable === e.device) this.cable = null;
      if (e.device !== this.ds.device) {
        this.onchange();
        return;
      }
      const turn = ++this.turn;
      await this.ds.close(false);
      if (turn !== this.turn) return;
      this.go('lost');
      const other = await this.find();
      if (other && turn === this.turn) void this.open(other);
    });
  }

  private async find() {
    const list = (await navigator.hid.getDevices()).filter(isDualSense);
    return list.find((d) => linkOf(d) === 'usb') ?? list[0] ?? null;
  }

  /** From a click: reuse the known controller, or let the browser ask which one. */
  async connect(choose = false) {
    if (this.phase === 'connecting') return;
    if (!this.hid) {
      void this.waitGamepad();
      return;
    }
    // with more than one allowed controller, the one used last comes first
    let dev = choose
      ? null
      : this.known && (await navigator.hid.getDevices()).includes(this.known)
      ? this.known
      : await this.find();
    try {
      dev ??= (await navigator.hid.requestDevice({
        filters: Object.keys(PIDS).map((p) => ({ vendorId: SONY, productId: +p }))
      }))[0]
        ?? null;
    } catch (e) {
      this.go('off', (e as Error).message);
      return;
    }
    // closing the browser's list without picking anything changes nothing, so a disconnected controller stays so
    if (dev) {
      this.held = false;
      await this.open(dev);
    }
  }

  private async open(dev: HIDDevice) {
    const turn = ++this.turn;
    this.known = dev;
    this.go('connecting');
    for (let i = 0; i < 2; i++) {
      try {
        await this.ds.open(dev);
        if (turn !== this.turn) return;
        this.go('on');
        this.guard();
        const c = this.cable;
        this.cable = null;
        if (c && c !== dev && this.ds.link === 'bt') {
          await this.ds.close(true);
          void this.open(c);
        }
        return;
      } catch (e) {
        if (turn !== this.turn) return;
        console.warn('connect', e);
        await this.ds.close(false);
        if (i === 0) {
          await sleep(500);
          if (turn !== this.turn) return;
          continue;
        }
        this.go('off', /open|access/i.test((e as Error).message)
            ? 'Another program is holding the controller. Close Steam, DS4Windows or DSX and try again.'
            : 'The controller did not answer. Turn it off (hold PS for 10 seconds), turn it on and try again.');
      }
    }
  }

  /** Notices a link that went quiet. Some systems keep the device listed after the controller is gone. */
  private guard() {
    clearInterval(this.watch);
    let quiet = 0;
    this.watch = setInterval(async () => {
      if (this.phase !== 'on') {
        clearInterval(this.watch);
        return;
      }
      // three checks in a row, so a page that was asleep gets the time to catch up first
      quiet = this.ds.input.full && this.ds.meter.silence(performance.now()) > SILENT ? quiet + 1 : 0;
      if (quiet < 3) return;
      clearInterval(this.watch);
      const turn = ++this.turn;
      await this.ds.close(false);
      if (turn !== this.turn) return;
      this.go('lost');
      while (turn === this.turn) {
        const d = await this.find();
        if (d && turn === this.turn && await this.answers(d)) {
          if (turn === this.turn) void this.open(d);
          return;
        }
        await sleep(2000);
      }
    }, 1000);
    (this.watch as { unref?: () => void }).unref?.();
  }
  /** Asks quietly, so the page does not flicker while the controller is away. */
  private async answers(d: HIDDevice) {
    try {
      if (!d.opened) await d.open();
      await d.receiveFeatureReport(0x05);
      return true;
    } catch {
      return false;
    } finally {
      if (d.opened && this.ds.device !== d) await d.close().catch(() => {});
    }
  }

  async disconnect() {
    this.turn++;
    clearInterval(this.watch);
    this.cable = null;
    this.held = true;
    this.stopSource?.();
    this.stopSource = null;
    await this.ds.close(true);
    this.go('off');
  }

  private async waitGamepad() {
    const { followGamepad } = await import('./gamepad.ts');
    this.stopSource?.();
    this.go('waiting-gamepad');
    this.stopSource = followGamepad(this.ds, (on) => this.go(on ? 'on' : 'waiting-gamepad'));
  }
}
