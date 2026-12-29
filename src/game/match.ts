import { Sfx } from "./audio";
import { drawWorld, frameCamera, lerpView, type Speck } from "./draw";
import {
  IDLE,
  Sim,
  sanitizeInput,
  type GameEvent,
  type Input,
  type Phase,
  type Snap,
  type View,
} from "./sim";

export interface HudPlayer {
  slot: number;
  name: string;
  snack: number;
  score: number;
  alive: boolean;
  bot: boolean;
}

export interface Hud {
  phase: Phase;
  banner: string;
  winner: number;
  players: HudPlayer[];
  slot: number;
  waiting: boolean;
  full: boolean;
}

type NetOut = (msg: unknown, reliable: boolean, to?: string) => void;

interface Sample {
  at: number;
  snap: Snap;
}

interface Remote {
  at: number;
  input: Input;
}

export class Match {
  readonly mode: "local" | "host" | "client";
  sim: Sim | null;
  view: View | null = null;
  mySlot = 0;
  waiting = false;
  full = false;
  onHud: ((hud: Hud) => void) | null = null;
  onNet: NetOut | null = null;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private raf = 0;
  private acc = 0;
  private last = 0;
  private sendAcc = 0;
  private keys = new Set<string>();
  private probe: Set<string> | null = null;
  private prevSlash = false;
  private prevDash = false;
  private slashQueued = false;
  private dashQueued = false;
  private throwHeld = false;
  private stickX = 0;
  private stickY = 0;
  private aim: number | null = null;
  private fine = false;
  private specks: Speck[] = [];
  private trauma = 0;
  private sfx = new Sfx();
  private reduced = false;
  private samples: Sample[] = [];
  private remote = new Map<number, Remote>();
  private announced = new Set<string>();
  private hostFrom: string | null = null;
  private hudSig = "";
  private alive = true;
  private cam = { scale: 1, ox: 0, oy: 0 };
  private vis: number;

  constructor(opts: { mode: "local" | "host" | "client"; name: string; snack: number; bots: number }) {
    this.mode = opts.mode;
    this.sim =
      opts.mode === "client"
        ? null
        : new Sim({
            name: opts.name,
            snack: opts.snack,
            bots: opts.mode === "local" ? opts.bots : Math.max(1, opts.bots),
            fight: opts.mode === "local",
          });
    if (opts.mode === "client") this.mySlot = -1;
    this.vis = window.setInterval(() => this.publishHud(), 250);
  }

  start(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.fine = window.matchMedia("(pointer: fine)").matches;
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.last = performance.now();
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    this.installProbe();
    this.loop(this.last);
  }

  stop() {
    this.alive = false;
    cancelAnimationFrame(this.raf);
    window.clearInterval(this.vis);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    if (window.__controlsTest) delete window.__controlsTest;
  }

  unlock() {
    this.sfx.unlock();
  }

  setMuted(muted: boolean) {
    this.sfx.muted = muted;
  }

  setStick(x: number, y: number) {
    this.stickX = x;
    this.stickY = y;
  }

  setThrow(held: boolean) {
    this.throwHeld = held;
  }

  tapSlash() {
    this.slashQueued = true;
  }

  tapDash() {
    this.dashQueued = true;
  }

  setAim(angle: number | null) {
    this.aim = angle;
  }

  pos() {
    if (this.sim) {
      const p = this.sim.players[this.mySlot];
      return p ? { x: p.x, y: p.y } : { x: 320, y: 205 };
    }
    const p = this.view?.players.find((q) => q.slot === this.mySlot);
    return p ? { x: p.x, y: p.y } : { x: 640, y: 410 };
  }

  camera() {
    return this.cam;
  }

  startFight() {
    this.sim?.startFight();
  }

  rematch() {
    this.sim?.rematch();
  }

  ingest(from: string, msg: unknown) {
    if (!msg || typeof msg !== "object") return;
    const m = msg as { t?: string; name?: string; snack?: number; slot?: number; wait?: boolean; snap?: Snap };
    if (this.mode === "host" && this.sim) {
      if (m.t === "hello" && typeof m.name === "string") {
        const res = this.sim.hello(from, m.name, m.snack ?? 0);
        if (res === "full") this.onNet?.({ t: "full" }, true, from);
        else if (res === "wait") this.onNet?.({ t: "welcome", slot: -1, wait: true }, true, from);
        else this.announce(from);
      } else if (m.t === "input") {
        const slot = this.sim.peerSlot.get(from);
        if (slot != null) {
          this.remote.set(slot, { at: performance.now(), input: sanitizeInput(m as Partial<Input>) });
        }
      }
    } else if (this.mode === "client") {
      if (m.t === "welcome") {
        this.hostFrom = from;
        this.mySlot = typeof m.slot === "number" ? m.slot : -1;
        this.waiting = !!m.wait;
        this.full = false;
      } else if (m.t === "full") {
        this.full = true;
      } else if (m.t === "snap" && m.snap && from === this.hostFrom) {
        this.samples.push({ at: performance.now(), snap: m.snap });
        if (this.samples.length > 12) this.samples.shift();
        if (m.snap.players.some((p) => p.slot === this.mySlot)) this.waiting = false;
      }
    }
  }

  dropPeer(id: string) {
    this.sim?.dropPeer(id);
    this.announced.delete(id);
  }

  private announce(id: string) {
    const slot = this.sim?.peerSlot.get(id);
    if (slot == null || this.announced.has(id)) return;
    this.announced.add(id);
    this.onNet?.({ t: "welcome", slot, wait: false }, true, id);
  }

  private installProbe() {
    window.__controlsTest = {
      getYaw: () => this.sim?.players[0]?.facing ?? 0,
      getSpeed: () => {
        const p = this.sim?.players[0];
        return p ? Math.hypot(p.vx, p.vy) : 0;
      },
      getX: () => this.sim?.players[0]?.x ?? 0,
      getY: () => this.sim?.players[0]?.y ?? 0,
      setKeys: (codes: string[]) => {
        this.probe = new Set(codes);
      },
    };
  }

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
    this.throwHeld = false;
    this.stickX = 0;
    this.stickY = 0;
  };

  private readInput(): Input {
    const keys = this.probe ?? this.keys;
    let mx = 0;
    let my = 0;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) mx -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) mx += 1;
    if (keys.has("KeyW") || keys.has("ArrowUp")) my -= 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) my += 1;
    const sl = Math.hypot(this.stickX, this.stickY);
    if (sl > 0.14) {
      mx = this.stickX;
      my = this.stickY;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const slashDown = keys.has("KeyK") || keys.has("KeyL");
    const dashDown = keys.has("Space") || keys.has("ShiftLeft");
    const slash = (slashDown && !this.prevSlash) || this.slashQueued;
    const dash = (dashDown && !this.prevDash) || this.dashQueued;
    this.prevSlash = slashDown;
    this.prevDash = dashDown;
    this.slashQueued = false;
    this.dashQueued = false;
    const throwHeld = this.throwHeld || keys.has("KeyJ") || keys.has("KeyF");
    return { mx, my, aim: this.fine ? this.aim : null, slash, dash, throwHeld };
  }

  private loop = (now: number) => {
    if (!this.alive) return;
    const raw = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    let dt = raw;
    if (this.mode === "local" && this.trauma > 0.45) {
      /* hitstop is applied as a short freeze via trauma threshold below */
    }
    if (this.mode === "local") {
      const freeze = this.hitstop;
      if (freeze > 0) {
        this.hitstop = Math.max(0, freeze - raw);
        dt = 0;
      }
    }

    if (this.sim && dt > 0) {
      this.acc += dt;
      const step = 1 / 60;
      const input = this.readInput();
      let guard = 0;
      while (this.acc >= step && guard++ < 5) {
        const map = new Map<number, Input>();
        if (this.mySlot >= 0) map.set(this.mySlot, input);
        const t = performance.now();
        for (const [slot, remote] of this.remote) {
          if (t - remote.at < 400) map.set(slot, remote.input);
        }
        const events = this.sim.step(step, map);
        if (this.mode !== "client") this.feel(events);
        this.acc -= step;
      }
    } else if (this.mode === "client") {
      this.view = this.sampleView(now);
      this.diffJuice();
      const input = this.readInput();
      this.sendAcc += raw;
      if (this.sendAcc >= 0.05 && this.hostFrom && this.mySlot >= 0) {
        this.sendAcc = 0;
        this.onNet?.({ t: "input", ...input }, false);
      }
    }

    if (this.sim) this.view = this.sim.capture();

    if (this.mode === "host" && this.sim) {
      for (const id of this.sim.peerSlot.keys()) this.announce(id);
      this.sendAcc += raw;
      if (this.sendAcc >= 0.05 && this.view) {
        this.sendAcc = 0;
        this.onNet?.({ t: "snap", snap: this.view }, false);
      }
    }

    this.trauma = Math.max(0, this.trauma - raw * 1.7);
    if (this.hitstop <= 0) {
      for (const s of this.specks) {
        s.x += s.vx * raw;
        s.y += s.vy * raw;
        s.vy += 280 * raw;
        s.life -= raw;
      }
      this.specks = this.specks.filter((s) => s.life > 0);
    }

    this.draw(now);
    this.publishHud();
    this.raf = requestAnimationFrame(this.loop);
  };

  private hitstop = 0;
  private prevAlive = new Map<number, boolean>();

  private feel(events: GameEvent[]) {
    for (const e of events) {
      this.sfx.play(e.type);
      if (e.type === "die") {
        this.trauma = Math.min(1, this.trauma + (this.reduced ? 0.1 : 0.55));
        this.hitstop = this.reduced ? 0 : 0.045;
        this.burst(e.x, e.y, e.color ?? "#f6edd9", 16);
      } else if (e.type === "blast") {
        this.trauma = Math.min(1, this.trauma + 0.7);
        this.burst(e.x, e.y, "#e2a23a", 18);
      } else if (e.type === "parry") {
        this.trauma = Math.min(1, this.trauma + 0.28);
        this.burst(e.x, e.y, "#f6edd9", 6);
      } else if (e.type === "slash" || e.type === "throw" || e.type === "dash") {
        this.trauma = Math.min(1, this.trauma + 0.06);
      }
    }
  }

  private diffJuice() {
    if (!this.view) return;
    for (const p of this.view.players) {
      const was = this.prevAlive.get(p.slot);
      if (was === true && !p.alive) {
        this.sfx.play("die");
        this.trauma = Math.min(1, this.trauma + 0.4);
        this.burst(p.x, p.y, "#f6edd9", 12);
      }
      this.prevAlive.set(p.slot, p.alive);
    }
  }

  private burst(x: number, y: number, color: string, n: number) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const sp = 80 + Math.random() * 220;
      this.specks.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.3,
        max: 0.65,
        color,
        r: 3 + Math.random() * 4,
      });
    }
    if (this.specks.length > 180) this.specks.splice(0, this.specks.length - 180);
  }

  private sampleView(now: number): View | null {
    const s = this.samples;
    if (!s.length) return this.view;
    const t = now - 80;
    if (s.length === 1 || t <= s[0].at) return s[0].snap;
    const last = s[s.length - 1];
    if (t >= last.at) return last.snap;
    let i = 1;
    while (i < s.length && s[i].at < t) i++;
    const a = s[i - 1];
    const b = s[i];
    const u = (t - a.at) / Math.max(1, b.at - a.at);
    return lerpView(a.snap, b.snap, u);
  }

  private draw(now: number) {
    const canvas = this.canvas;
    const ctx = this.ctx;
    if (!canvas || !ctx || !this.view) return;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (cssW < 2 || cssH < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const bw = Math.round(cssW * dpr);
    const bh = Math.round(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cam = frameCamera(cssW, cssH);
    const mag = this.reduced ? 0 : this.trauma * this.trauma;
    const sx = Math.sin(now * 0.04) * 12 * mag;
    const sy = Math.cos(now * 0.05) * 8 * mag;
    drawWorld(ctx, this.view, this.cam, cssW, cssH, this.specks, this.mySlot, now / 1000, sx, sy, this.reduced);
  }

  private publishHud() {
    const view = this.view;
    if (!view || !this.onHud) return;
    const sig = `${view.phase}|${view.banner}|${view.winner}|${this.mySlot}|${this.waiting}|${this.full}|${view.players
      .map((p) => `${p.slot}:${p.name}:${p.score}:${p.alive}:${p.bot}`)
      .join(",")}`;
    if (sig === this.hudSig) return;
    this.hudSig = sig;
    this.onHud({
      phase: view.phase,
      banner: view.banner,
      winner: view.winner,
      slot: this.mySlot,
      waiting: this.waiting,
      full: this.full,
      players: view.players.map((p) => ({
        slot: p.slot,
        name: p.name,
        snack: p.snack,
        score: p.score,
        alive: p.alive,
        bot: p.bot,
      })),
    });
  }
}

declare global {
  interface Window {
    __controlsTest?: {
      getYaw: () => number;
      getSpeed: () => number;
      getX: () => number;
      getY: () => number;
      setKeys: (codes: string[]) => void;
    };
  }
}
