/** Host-authoritative snack brawler. Inputs in, events out. No DOM. */

export const WORLD = { w: 640, h: 400 };
export const ISLAND = { cx: 320, cy: 205, rx: 265, ry: 150 };
export const BITE = { x: 530, y: 265, r: 58 };
export const ROCKS = [
  { x: 230, y: 148, w: 86, h: 48 },
  { x: 390, y: 118, w: 40, h: 40 },
  { x: 400, y: 230, w: 28, h: 64 },
  { x: 270, y: 248, w: 58, h: 32 },
];
export const DAMPS = [
  { x: 345, y: 200, r: 24 },
  { x: 455, y: 165, r: 16 },
];
export const SPAWNS: [number, number][] = [
  [160, 200],
  [450, 190],
  [320, 118],
  [230, 300],
  [200, 145],
  [470, 230],
];

export const TARGET = 5;
export const PLAYER_R = 18;
export const RANG_R = 9;
const BASE_SPEED = 132;
const ZIP_SPEED = 170;

export type Power = "zip" | "shield" | "blast" | "extra" | "fire";

export const POWER_LABEL: Record<Power, string> = {
  zip: "Zip",
  shield: "Shield",
  blast: "Pop",
  extra: "Twin",
  fire: "Sear",
};

export const SNACKS = [
  { name: "Mochi", fill: "#f3c1d3", cut: "#e07aa8", ink: "#6a3148" },
  { name: "Chili", fill: "#ef4b3a", cut: "#8f1d14", ink: "#3f0e0a" },
  { name: "Yuzu", fill: "#f2c84b", cut: "#e0941a", ink: "#6a4a10" },
  { name: "Ube", fill: "#8d6adf", cut: "#4c2f86", ink: "#2a1848" },
  { name: "Dumpling", fill: "#f6ead2", cut: "#e0c49a", ink: "#6a5436" },
  { name: "Lychee", fill: "#f7f3ee", cut: "#e48b98", ink: "#6a3a42" },
] as const;

const BOT_NAMES = ["Nori", "Gyoza", "Fig", "Olive", "Peach", "Taro"];

export interface Input {
  mx: number;
  my: number;
  aim: number | null;
  slash: boolean;
  dash: boolean;
  throwHeld: boolean;
}

export const IDLE: Input = { mx: 0, my: 0, aim: null, slash: false, dash: false, throwHeld: false };

export type EvType = "slash" | "throw" | "dash" | "die" | "parry" | "block" | "pickup" | "blast";

export interface GameEvent {
  type: EvType;
  x: number;
  y: number;
  slot: number;
  by?: number;
  color?: string;
}

export type Phase = "lobby" | "fight" | "over" | "match";
type RangState = "hand" | "fly" | "stuck" | "return";

export interface Player {
  slot: number;
  name: string;
  snack: number;
  bot: boolean;
  present: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  alive: boolean;
  shield: boolean;
  powers: Power[];
  dashT: number;
  dashCd: number;
  dashX: number;
  dashY: number;
  slashT: number;
  slashCd: number;
  charge: number;
  burn: number;
  flash: number;
  spawnT: number;
  score: number;
  throwPrev: boolean;
  slashPrev: boolean;
  dashPrev: boolean;
  aim0: number;
  recallT: number;
  ai: Input;
  aiCool: number;
}

interface Rang {
  id: number;
  owner: number;
  state: RangState;
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  age: number;
  turn: number;
  turnT: number;
  fuse: number;
  grace: number;
  graceSlot: number;
  fireAcc: number;
}

interface Book {
  x: number;
  y: number;
  kind: Power;
  life: number;
}

interface Flame {
  x: number;
  y: number;
  life: number;
}

export interface PView {
  slot: number;
  name: string;
  snack: number;
  bot: boolean;
  x: number;
  y: number;
  facing: number;
  alive: boolean;
  shield: boolean;
  powers: Power[];
  slash: number;
  dash: number;
  charge: number;
  flash: number;
  burn: number;
  score: number;
}

export interface RView {
  id: number;
  owner: number;
  x: number;
  y: number;
  state: RangState;
  spin: number;
}

export interface View {
  phase: Phase;
  banner: string;
  phaseT: number;
  roundAge: number;
  shrink: number;
  winner: number;
  players: PView[];
  rangs: RView[];
  books: { x: number; y: number; kind: Power }[];
  fires: { x: number; y: number; life: number }[];
}

export interface Snap extends View {}

const POWERS: Power[] = ["zip", "shield", "blast", "extra", "fire"];

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

export function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function angDiff(a: number, b: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function hypot(x: number, y: number) {
  return Math.hypot(x, y);
}

export function sanitizeInput(raw: Partial<Input> | undefined): Input {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, -1, 1) : 0);
  const aim = raw?.aim;
  return {
    mx: n(raw?.mx),
    my: n(raw?.my),
    aim: typeof aim === "number" && Number.isFinite(aim) ? aim : null,
    slash: !!raw?.slash,
    dash: !!raw?.dash,
    throwHeld: !!raw?.throwHeld,
  };
}

function hitsRock(x: number, y: number, r: number) {
  for (const b of ROCKS) {
    const cx = Math.max(b.x, Math.min(x, b.x + b.w));
    const cy = Math.max(b.y, Math.min(y, b.y + b.h));
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

function handPoint(p: Player, index: number) {
  const side = index === 0 ? 0.7 : -0.7;
  const ang = p.facing + side;
  return { x: p.x + Math.cos(ang) * 22, y: p.y + Math.sin(ang) * 22 };
}

export class Sim {
  players: Player[] = [];
  private rangs: Rang[] = [];
  private books: Book[] = [];
  private fires: Flame[] = [];
  phase: Phase = "lobby";
  banner = "Claim a spot";
  phaseT = 0;
  roundAge = 0;
  shrink = 1;
  winner = -1;
  time = 0;
  fillBots = true;
  events: GameEvent[] = [];
  private nextRang = 1;
  private bookT = 2.5;
  private queue: { id: string; name: string; snack: number }[] = [];
  /** peer id → slot, owned by the match wrapper via these maps */
  peerSlot = new Map<string, number>();

  constructor(opts: { name: string; snack: number; bots: number; fight: boolean }) {
    const bots = clamp(opts.bots, 0, 5);
    for (let i = 0; i < 6; i++) {
      const human = i === 0;
      const bot = !human && i <= bots;
      this.players.push(this.makePlayer(i, human ? opts.name : BOT_NAMES[i - 1] ?? "Bot", human ? opts.snack : (opts.snack + i) % 6, bot, human || bot));
    }
    this.place(false);
    if (opts.fight) this.startFight();
  }

  private makePlayer(slot: number, name: string, snack: number, bot: boolean, present: boolean): Player {
    const s = SPAWNS[slot] ?? SPAWNS[0];
    return {
      slot,
      name,
      snack,
      bot,
      present,
      x: s[0],
      y: s[1],
      vx: 0,
      vy: 0,
      facing: Math.atan2(ISLAND.cy - s[1], ISLAND.cx - s[0]),
      alive: present,
      shield: false,
      powers: [],
      dashT: 0,
      dashCd: 0,
      dashX: 0,
      dashY: 0,
      slashT: 0,
      slashCd: 0,
      charge: 0,
      burn: 0,
      flash: 0,
      spawnT: 0,
      score: 0,
      throwPrev: false,
      slashPrev: false,
      dashPrev: false,
      aim0: 0,
      recallT: 0,
      ai: { ...IDLE },
      aiCool: 0,
    };
  }

  onIsland(x: number, y: number, shrink = this.shrink) {
    const rx = ISLAND.rx * shrink;
    const ry = ISLAND.ry * shrink;
    const nx = (x - ISLAND.cx) / rx;
    const ny = (y - ISLAND.cy) / ry;
    if (nx * nx + ny * ny > 1) return false;
    const bx = x - BITE.x;
    const by = y - BITE.y;
    if (bx * bx + by * by < BITE.r * BITE.r) return false;
    return true;
  }

  private clear(x: number, y: number) {
    return this.onIsland(x, y) && !hitsRock(x, y, PLAYER_R);
  }

  private place(keepScore: boolean) {
    this.rangs = [];
    this.fires = [];
    this.roundAge = 0;
    this.shrink = 1;
    let n = 0;
    for (const p of this.players) {
      if (!p.present) continue;
      const s = SPAWNS[n % SPAWNS.length];
      n++;
      p.x = s[0];
      p.y = s[1];
      p.vx = 0;
      p.vy = 0;
      p.facing = Math.atan2(ISLAND.cy - s[1], ISLAND.cx - s[0]);
      p.alive = true;
      p.dashT = 0;
      p.slashT = 0;
      p.charge = 0;
      p.burn = 0;
      p.flash = 0;
      p.spawnT = 0.65;
      p.throwPrev = false;
      p.slashPrev = false;
      p.dashPrev = false;
      if (!keepScore) {
        p.score = 0;
        p.powers = [];
        p.shield = false;
      }
      this.rangs.push(this.makeRang(p.slot));
      if (p.powers.includes("extra")) this.rangs.push(this.makeRang(p.slot));
    }
  }

  private makeRang(owner: number): Rang {
    return {
      id: this.nextRang++,
      owner,
      state: "hand",
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      spin: 0,
      age: 0,
      turn: 0,
      turnT: 0,
      fuse: -1,
      grace: 0,
      graceSlot: -1,
      fireAcc: 0,
    };
  }

  startFight() {
    this.winner = -1;
    this.banner = "Toss!";
    this.phase = "fight";
    this.phaseT = 0.9;
    this.bookT = 3;
    this.books = [];
    this.place(true);
  }

  rematch() {
    for (const p of this.players) {
      p.score = 0;
      p.powers = [];
      p.shield = false;
    }
    this.winner = -1;
    this.startFight();
  }

  /** A friend is here. In a live round they wait so they don't erase a bot mid-point. */
  hello(peerId: string, name: string, snack: number): "in" | "wait" | "full" {
    if (this.peerSlot.has(peerId)) return "in";
    const clean = name.replace(/[^\w .'-]/g, "").trim().slice(0, 14) || SNACKS[snack]?.name || "Guest";
    if (this.phase === "lobby") {
      return this.takeSlot(peerId, clean, snack) ? "in" : "full";
    }
    if (this.queue.some((q) => q.id === peerId)) return "wait";
    const room = this.players.some((p) => (p.bot && p.present) || !p.present);
    if (!room && this.players.every((p) => p.present && !p.bot)) return "full";
    this.queue.push({ id: peerId, name: clean, snack });
    return "wait";
  }

  private takeSlot(peerId: string, name: string, snack: number) {
    let slot = this.players.findIndex((p) => p.present && p.bot);
    if (slot < 0) slot = this.players.findIndex((p) => !p.present);
    if (slot < 0) return false;
    const p = this.players[slot];
    p.present = true;
    p.bot = false;
    p.name = name;
    p.snack = snack;
    p.alive = this.phase !== "fight";
    this.peerSlot.set(peerId, slot);
    if (this.phase === "lobby") {
      const s = SPAWNS[slot];
      p.x = s[0];
      p.y = s[1];
      p.alive = true;
      if (!this.rangs.some((r) => r.owner === slot)) this.rangs.push(this.makeRang(slot));
    }
    return true;
  }

  dropPeer(peerId: string) {
    const slot = this.peerSlot.get(peerId);
    this.queue = this.queue.filter((q) => q.id !== peerId);
    if (slot == null) return;
    this.peerSlot.delete(peerId);
    const p = this.players[slot];
    if (this.fillBots) {
      p.bot = true;
      p.name = BOT_NAMES[slot - 1] ?? "Bot";
      p.snack = (p.snack + 1) % 6;
    } else {
      p.present = false;
      p.alive = false;
      p.bot = false;
    }
  }

  presentCount() {
    return this.players.filter((p) => p.present).length;
  }

  humanCount() {
    return this.players.filter((p) => p.present && !p.bot).length;
  }

  step(dt: number, human: Map<number, Input>) {
    this.events = [];
    this.time += dt;
    for (const p of this.players) {
      p.flash = Math.max(0, p.flash - dt);
      p.spawnT = Math.max(0, p.spawnT - dt);
      p.slashT = Math.max(0, p.slashT - dt);
      p.slashCd = Math.max(0, p.slashCd - dt);
      p.dashCd = Math.max(0, p.dashCd - dt);
    }

    if (this.phase === "over") {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        if (this.winner >= 0) this.phase = "match";
        else this.flushQueueAndRound();
      }
      this.syncHands();
      return this.events;
    }
    if (this.phase === "match") {
      this.syncHands();
      return this.events;
    }

    const combat = this.phase === "fight";
    if (combat) {
      this.roundAge += dt;
      const shrinkStart = 34;
      this.shrink =
        this.roundAge < shrinkStart ? 1 : clamp(1 - (this.roundAge - shrinkStart) * 0.035, 0.52, 1);
      this.phaseT = Math.max(0, this.phaseT - dt);
    }

    for (const p of this.players) {
      if (!p.present) continue;
      let input = IDLE;
      if (p.bot) {
        if (combat && p.alive) {
          p.aiCool -= dt;
          if (p.aiCool <= 0) {
            p.ai = this.decide(p);
            p.aiCool = 0.1;
          }
          input = p.ai;
        }
      } else {
        input = human.get(p.slot) ?? IDLE;
      }
      this.control(p, input, dt, combat);
    }

    if (combat) {
      this.separate();
      for (const p of this.players) {
        if (!p.present || !p.alive || p.dashT > 0) continue;
        if (!this.onIsland(p.x, p.y)) this.kill(p, -1);
      }
      for (const r of this.rangs) this.stepRang(r, dt);
      this.stepHazards(dt);
      this.maybeRoundEnd();
    }
    this.syncHands();
    return this.events;
  }

  private flushQueueAndRound() {
    for (const q of this.queue) this.takeSlot(q.id, q.name, q.snack);
    this.queue = [];
    this.books = [];
    this.bookT = 2.2;
    this.banner = "Toss!";
    this.phaseT = 0.8;
    this.place(true);
    this.phase = "fight";
  }

  private control(p: Player, input: Input, dt: number, combat: boolean) {
    const slashEdge = input.slash && !p.slashPrev;
    const dashEdge = input.dash && !p.dashPrev;
    const released = p.throwPrev && !input.throwHeld;
    const pressed = !p.throwPrev && input.throwHeld;
    p.slashPrev = input.slash;
    p.dashPrev = input.dash;
    p.throwPrev = input.throwHeld;

    if (pressed) p.aim0 = input.aim ?? p.facing;

    if (input.aim != null) p.facing = lerpAngle(p.facing, input.aim, 1 - Math.exp(-16 * dt));

    if (!p.alive) {
      p.vx = 0;
      p.vy = 0;
      return;
    }

    if (combat && slashEdge && p.slashCd <= 0) this.slash(p);
    if (combat && dashEdge && p.dashCd <= 0 && p.dashT <= 0) this.startDash(p, input);

    const mine = this.rangs.filter((r) => r.owner === p.slot);
    const inHand = mine.filter((r) => r.state === "hand");
    const out = mine.filter((r) => r.state !== "hand");

    if (combat && input.throwHeld && inHand.length) p.charge = Math.min(1, p.charge + dt / 0.42);
    if (combat && released && inHand[0]) this.throwRang(p, inHand[0], input);
    if (!input.throwHeld) p.charge = 0;

    if (combat && input.throwHeld && inHand.length === 0 && out.length) {
      p.recallT += dt;
      if (p.recallT > 0.1) {
        for (const r of out) {
          if (r.state !== "return") r.state = "return";
        }
      }
    } else p.recallT = 0;

    if (p.dashT > 0) {
      p.dashT -= dt;
      this.moveDash(p, dt);
      p.vx = p.dashX;
      p.vy = p.dashY;
      if (p.dashT <= 0 && combat && !this.onIsland(p.x, p.y)) this.kill(p, -1);
      return;
    }

    const speed = p.powers.includes("zip") ? ZIP_SPEED : BASE_SPEED;
    let mx = input.mx;
    let my = input.my;
    const len = hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    if (len > 0.18 && input.aim == null) {
      p.facing = lerpAngle(p.facing, Math.atan2(my, mx), 1 - Math.exp(-14 * dt));
    }
    const nx = p.x + mx * speed * dt;
    const ny = p.y + my * speed * dt;
    const px = p.x;
    const py = p.y;
    if (this.clear(nx, ny)) {
      p.x = nx;
      p.y = ny;
    } else if (this.clear(nx, p.y)) p.x = nx;
    else if (this.clear(p.x, ny)) p.y = ny;
    p.vx = (p.x - px) / dt;
    p.vy = (p.y - py) / dt;
  }

  private moveDash(p: Player, dt: number) {
    const nx = p.x + p.dashX * dt;
    const ny = p.y + p.dashY * dt;
    const rock = (x: number, y: number) => hitsRock(x, y, PLAYER_R);
    if (!rock(nx, ny)) {
      p.x = nx;
      p.y = ny;
    } else if (!rock(nx, p.y)) p.x = nx;
    else if (!rock(p.x, ny)) p.y = ny;
  }

  private startDash(p: Player, input: Input) {
    let dx = input.mx;
    let dy = input.my;
    if (hypot(dx, dy) < 0.2) {
      dx = Math.cos(p.facing);
      dy = Math.sin(p.facing);
    } else {
      const l = hypot(dx, dy);
      dx /= l;
      dy /= l;
    }
    const sp = 680;
    p.dashX = dx * sp;
    p.dashY = dy * sp;
    p.dashT = 0.13;
    p.dashCd = p.powers.includes("zip") ? 0.48 : 0.8;
    this.events.push({ type: "dash", x: p.x, y: p.y, slot: p.slot });
  }

  private slash(p: Player) {
    p.slashT = 0.12;
    p.slashCd = 0.34;
    this.events.push({ type: "slash", x: p.x, y: p.y, slot: p.slot });
    for (const o of this.players) {
      if (o.slot === p.slot || !o.present || !o.alive) continue;
      if (inArc(p, o.x, o.y, 40, 1.0)) this.kill(o, p.slot);
    }
    for (const r of this.rangs) {
      if (r.state === "hand" || r.state === "stuck") continue;
      if (r.owner === p.slot && r.age < 0.12) continue;
      if (!inArc(p, r.x, r.y, 46, 1.05)) continue;
      const sp = Math.max(520, hypot(r.vx, r.vy));
      const dx = r.x - p.x;
      const dy = r.y - p.y;
      const d = hypot(dx, dy) || 1;
      r.vx = (dx / d) * sp * 1.08;
      r.vy = (dy / d) * sp * 1.08;
      r.state = "fly";
      r.age = 0.22;
      r.turnT = 0;
      r.graceSlot = p.slot;
      r.grace = 0.28;
      this.events.push({ type: "parry", x: r.x, y: r.y, slot: p.slot });
    }
  }

  private throwRang(p: Player, r: Rang, input: Input) {
    const aim = input.aim ?? p.facing;
    p.facing = aim;
    const hp = handPoint(p, 0);
    r.x = hp.x;
    r.y = hp.y;
    r.state = "fly";
    r.age = 0;
    const speed = 300 + p.charge * 220;
    r.vx = Math.cos(aim) * speed;
    r.vy = Math.sin(aim) * speed;
    r.turn = clamp(angDiff(p.aim0, aim) * 2.4, -1.4, 1.4);
    r.turnT = 0.28;
    r.fuse = p.powers.includes("blast") ? 0.58 : -1;
    r.grace = 0;
    r.fireAcc = 0;
    this.events.push({ type: "throw", x: p.x, y: p.y, slot: p.slot });
  }

  private stepRang(r: Rang, dt: number) {
    const owner = this.players[r.owner];
    if (!owner?.present) return;
    r.spin += dt * (r.state === "hand" || r.state === "stuck" ? 3 : 18);
    if (r.state === "hand") return;
    r.age += dt;
    r.grace = Math.max(0, r.grace - dt);
    if (r.fuse > 0) {
      r.fuse -= dt;
      if (r.fuse <= 0) {
        this.explode(r);
        return;
      }
    }
    if (r.state === "stuck") {
      if (owner.alive && hypot(owner.x - r.x, owner.y - r.y) < 24) this.catchRang(r);
      return;
    }
    if (r.state === "fly" && r.turnT > 0) {
      const ovx = r.vx;
      const ovy = r.vy;
      const len = hypot(ovx, ovy) || 1;
      r.vx += (-ovy / len) * r.turn * 980 * dt;
      r.vy += (ovx / len) * r.turn * 980 * dt;
      r.turnT -= dt;
      const sp = hypot(r.vx, r.vy);
      if (sp > 560) {
        r.vx = (r.vx / sp) * 560;
        r.vy = (r.vy / sp) * 560;
      }
    }
    if (r.state === "return") {
      const tx = owner.x + Math.cos(owner.facing) * 18;
      const ty = owner.y + Math.sin(owner.facing) * 18;
      const dx = tx - r.x;
      const dy = ty - r.y;
      const d = hypot(dx, dy) || 1;
      const sp = 460;
      r.vx = (dx / d) * sp;
      r.vy = (dy / d) * sp;
      if (d < 22) {
        this.catchRang(r);
        return;
      }
    }
    if (r.state === "fly" && r.age > 0.46) r.state = "return";

    if (owner.powers.includes("fire") && (r.state === "fly" || r.state === "return")) {
      r.fireAcc += dt;
      if (r.fireAcc > 0.075) {
        r.fireAcc = 0;
        this.fires.push({ x: r.x, y: r.y, life: 1.45 });
        if (this.fires.length > 50) this.fires.shift();
      }
    }

    const n = 3;
    const h = dt / n;
    for (let s = 0; s < n; s++) {
      if (r.state !== "fly" && r.state !== "return") break;
      const nx = r.x + r.vx * h;
      const ny = r.y + r.vy * h;
      if (hitsRock(nx, ny, RANG_R)) {
        r.state = "stuck";
        r.vx = 0;
        r.vy = 0;
        break;
      }
      if (nx < -30 || ny < -30 || nx > WORLD.w + 30 || ny > WORLD.h + 30) {
        r.state = "return";
        break;
      }
      r.x = nx;
      r.y = ny;
      this.rangHits(r);
    }
  }

  private rangHits(r: Rang) {
    if (r.state !== "fly" && r.state !== "return") return;
    for (const p of this.players) {
      if (!p.present || !p.alive) continue;
      if (r.grace > 0 && r.graceSlot === p.slot) continue;
      if (p.slot === r.owner && (r.state === "return" || r.age < 0.2)) continue;
      if (hypot(p.x - r.x, p.y - r.y) > PLAYER_R + RANG_R) continue;
      const died = this.kill(p, r.owner);
      if (!died && p.shield === false && p.flash > 0) {
        /* blocked — rang keeps flying */
      }
      if (p.spawnT > 0) continue;
      r.graceSlot = p.slot;
      r.grace = 0.18;
    }
  }

  private explode(r: Rang) {
    this.events.push({ type: "blast", x: r.x, y: r.y, slot: r.owner });
    for (const p of this.players) {
      if (!p.present || !p.alive) continue;
      if (hypot(p.x - r.x, p.y - r.y) < 52) this.kill(p, r.owner);
    }
    r.state = "hand";
    r.fuse = -1;
    r.vx = 0;
    r.vy = 0;
  }

  private catchRang(r: Rang) {
    const owner = this.players[r.owner];
    r.state = "hand";
    r.vx = 0;
    r.vy = 0;
    r.fuse = -1;
    if (owner && !owner.powers.includes("extra")) {
      const hands = this.rangs.filter((o) => o.owner === r.owner && o.state === "hand");
      if (hands.length > 1 && hands[hands.length - 1] === r) {
        this.rangs = this.rangs.filter((o) => o !== r);
      }
    }
  }

  /** @returns true if they actually went down */
  private kill(p: Player, by: number) {
    if (!p.alive || !p.present || p.spawnT > 0) return false;
    if (p.shield) {
      p.shield = false;
      p.powers = p.powers.filter((x) => x !== "shield");
      p.flash = 0.16;
      this.events.push({ type: "block", x: p.x, y: p.y, slot: p.slot });
      return false;
    }
    p.alive = false;
    p.flash = 0.22;
    p.charge = 0;
    const snack = SNACKS[p.snack] ?? SNACKS[0];
    this.events.push({ type: "die", x: p.x, y: p.y, slot: p.slot, by, color: snack.fill });
    return true;
  }

  private separate() {
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.present || !a.alive) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.present || !b.alive) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = hypot(dx, dy);
        const min = PLAYER_R * 1.7;
        if (d > 0 && d < min) {
          const push = (min - d) / 2;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }
  }

  private stepHazards(dt: number) {
    this.bookT -= dt;
    if (this.bookT <= 0 && this.books.length < 2) {
      this.bookT = 6.2;
      const spot = this.bookSpot();
      if (spot) {
        const kind = POWERS[Math.floor(Math.random() * POWERS.length)];
        this.books.push({ x: spot.x, y: spot.y, kind, life: 16 });
      }
    }
    for (const b of this.books) b.life -= dt;
    this.books = this.books.filter((b) => b.life > 0);

    for (const p of this.players) {
      if (!p.present || !p.alive) continue;
      for (let i = this.books.length - 1; i >= 0; i--) {
        const b = this.books[i];
        if (hypot(p.x - b.x, p.y - b.y) < 22) {
          this.give(p, b.kind);
          this.books.splice(i, 1);
          this.events.push({ type: "pickup", x: p.x, y: p.y, slot: p.slot });
        }
      }
    }

    for (const f of this.fires) {
      f.life -= dt;
      if (DAMPS.some((d) => hypot(f.x - d.x, f.y - d.y) < d.r)) f.life = 0;
    }
    this.fires = this.fires.filter((f) => f.life > 0);

    for (const p of this.players) {
      if (!p.present || !p.alive) continue;
      const wet = DAMPS.some((d) => hypot(p.x - d.x, p.y - d.y) < d.r);
      const hot = this.fires.some((f) => hypot(p.x - f.x, p.y - f.y) < 14);
      if (wet) p.burn = 0;
      else if (hot) p.burn += dt;
      else p.burn = Math.max(0, p.burn - dt * 0.75);
      if (p.burn > 1.05) this.kill(p, -1);
    }
  }

  private bookSpot() {
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * 0.72;
      const x = ISLAND.cx + Math.cos(a) * ISLAND.rx * rad;
      const y = ISLAND.cy + Math.sin(a) * ISLAND.ry * rad;
      if (!this.clear(x, y)) continue;
      if (this.players.some((p) => p.present && hypot(p.x - x, p.y - y) < 50)) continue;
      return { x, y };
    }
    return null;
  }

  private give(p: Player, kind: Power) {
    if (kind === "shield" && p.shield) return;
    if (p.powers.includes(kind)) return;
    if (p.powers.length >= 3) {
      const old = p.powers.shift();
      if (old === "shield") p.shield = false;
      if (old === "extra") {
        const extras = this.rangs.filter((r) => r.owner === p.slot && r.state === "hand");
        if (extras.length > 1) this.rangs = this.rangs.filter((r) => r !== extras[extras.length - 1]);
      }
    }
    p.powers.push(kind);
    if (kind === "shield") p.shield = true;
    if (kind === "extra" && this.rangs.filter((r) => r.owner === p.slot).length < 2) {
      this.rangs.push(this.makeRang(p.slot));
    }
  }

  private maybeRoundEnd() {
    if (this.roundAge < 0.45) return;
    const present = this.players.filter((p) => p.present);
    if (present.length < 2) return;
    const living = present.filter((p) => p.alive);
    if (living.length >= present.length) return;
    if (living.length > 1) return;
    const w = living[0];
    if (w) {
      w.score += 1;
      this.banner = `${w.name} takes the round`;
      if (w.score >= TARGET) this.winner = w.slot;
    } else this.banner = "Everybody's sliced";
    this.phase = "over";
    this.phaseT = 2.25;
  }

  private syncHands() {
    for (const p of this.players) {
      const hands = this.rangs.filter((r) => r.owner === p.slot && r.state === "hand");
      hands.forEach((r, i) => {
        const hp = handPoint(p, i);
        r.x = hp.x;
        r.y = hp.y;
      });
    }
  }

  private decide(p: Player): Input {
    const foes = this.players.filter((o) => o.present && o.alive && o.slot !== p.slot);
    let foe: Player | null = null;
    let best = 1e9;
    for (const o of foes) {
      const d = hypot(o.x - p.x, o.y - p.y);
      if (d < best) {
        best = d;
        foe = o;
      }
    }
    const mine = this.rangs.filter((r) => r.owner === p.slot);
    const inHand = mine.some((r) => r.state === "hand");
    const out = mine.some((r) => r.state !== "hand");

    let threat: Rang | null = null;
    let td = 1e9;
    for (const r of this.rangs) {
      if (r.owner === p.slot || r.state === "hand" || r.state === "stuck") continue;
      const d = hypot(r.x - p.x, r.y - p.y);
      if (d > 110 || d > td) continue;
      const dx = p.x - r.x;
      const dy = p.y - r.y;
      if (r.vx * dx + r.vy * dy > 0) {
        threat = r;
        td = d;
      }
    }

    let mx = 0;
    let my = 0;
    let slash = false;
    let dash = false;
    let throwHeld = false;

    if (threat && td < 96) {
      const dx = p.x - threat.x;
      const dy = p.y - threat.y;
      const d = hypot(dx, dy) || 1;
      mx = -dy / d;
      my = dx / d;
      if (td < 48 && p.dashCd <= 0) dash = true;
      if (td < 40 && p.slashCd <= 0) slash = true;
    } else if (!inHand && out) {
      throwHeld = true;
      if (foe) {
        mx = (p.x - foe.x) / (best || 1);
        my = (p.y - foe.y) / (best || 1);
      }
    } else if (foe) {
      const d = best || 1;
      const nx = (foe.x - p.x) / d;
      const ny = (foe.y - p.y) / d;
      const wobble = Math.sin(this.time * 2.1 + p.slot * 1.7);
      const approach = d > 140 ? 1 : d < 52 ? -0.3 : 0.1;
      mx = nx * approach + -ny * wobble * 0.9;
      my = ny * approach + nx * wobble * 0.9;
      const book = this.books[0];
      if (book && p.powers.length < 3 && hypot(book.x - p.x, book.y - p.y) < 90) {
        mx = book.x - p.x;
        my = book.y - p.y;
      }
      if (inHand && d < 200 && d > 40) {
        const need = 0.16 + (p.slot % 3) * 0.1;
        throwHeld = p.charge < need;
      }
      if (d < 36 && p.slashCd <= 0) slash = true;
    }

    for (const o of this.players) {
      if (o === p || !o.alive || !o.present) continue;
      const dx = p.x - o.x;
      const dy = p.y - o.y;
      const d = hypot(dx, dy);
      if (d > 0 && d < 28) {
        mx += (dx / d) * 0.9;
        my += (dy / d) * 0.9;
      }
    }
    let len = hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const aheadX = p.x + mx * 28;
    const aheadY = p.y + my * 28;
    if (len > 0.05 && (!this.onIsland(aheadX, aheadY) || hitsRock(aheadX, aheadY, PLAYER_R))) {
      mx += (ISLAND.cx - p.x) * 0.01;
      my += (ISLAND.cy - p.y) * 0.01;
      len = hypot(mx, my) || 1;
      mx /= len;
      my /= len;
    }
    return {
      mx,
      my,
      aim: foe ? Math.atan2(foe.y - p.y, foe.x - p.x) : null,
      slash,
      dash,
      throwHeld,
    };
  }

  capture(): View {
    return {
      phase: this.phase,
      banner: this.banner,
      phaseT: this.phaseT,
      roundAge: this.roundAge,
      shrink: this.shrink,
      winner: this.winner,
      players: this.players
        .filter((p) => p.present)
        .map((p) => ({
          slot: p.slot,
          name: p.name,
          snack: p.snack,
          bot: p.bot,
          x: p.x,
          y: p.y,
          facing: p.facing,
          alive: p.alive,
          shield: p.shield,
          powers: [...p.powers],
          slash: p.slashT,
          dash: p.dashT,
          charge: p.charge,
          flash: p.flash,
          burn: p.burn,
          score: p.score,
        })),
      rangs: this.rangs.map((r) => ({
        id: r.id,
        owner: r.owner,
        x: r.x,
        y: r.y,
        state: r.state,
        spin: r.spin,
      })),
      books: this.books.map((b) => ({ x: b.x, y: b.y, kind: b.kind })),
      fires: this.fires.map((f) => ({ x: f.x, y: f.y, life: f.life })),
    };
  }
}

function inArc(p: Player, x: number, y: number, reach: number, half: number) {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = hypot(dx, dy);
  if (d > reach || d < 6) return false;
  return Math.abs(angDiff(p.facing, Math.atan2(dy, dx))) < half;
}
