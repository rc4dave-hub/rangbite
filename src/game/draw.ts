import {
  BITE,
  DAMPS,
  ISLAND,
  POWER_LABEL,
  ROCKS,
  SNACKS,
  WORLD,
  type Power,
  type View,
} from "./sim";

export interface Cam {
  scale: number;
  ox: number;
  oy: number;
}

export interface Speck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  r: number;
}

export function frameCamera(w: number, h: number): Cam {
  const pad = 18;
  const scale = Math.min((w - pad) / WORLD.w, (h - pad) / WORLD.h);
  return {
    scale,
    ox: (w - WORLD.w * scale) / 2,
    oy: (h - WORLD.h * scale) / 2,
  };
}

export function screenToWorld(clientX: number, clientY: number, rect: DOMRect, cam: Cam) {
  const x = (clientX - rect.left - cam.ox) / cam.scale;
  const y = (clientY - rect.top - cam.oy) / cam.scale;
  return { x, y };
}

export function drawWorld(
  ctx: CanvasRenderingContext2D,
  view: View,
  cam: Cam,
  cssW: number,
  cssH: number,
  specks: Speck[],
  mySlot: number,
  time: number,
  shakeX: number,
  shakeY: number,
  reduced: boolean,
) {
  ctx.clearRect(0, 0, cssW, cssH);
  const g = ctx.createLinearGradient(0, 0, 0, cssH);
  g.addColorStop(0, "#163f4e");
  g.addColorStop(1, "#0e2a34");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, cssW, cssH);

  ctx.save();
  ctx.translate(cam.ox + shakeX, cam.oy + shakeY);
  ctx.scale(cam.scale, cam.scale);

  drawWater(ctx, time);
  drawIsland(ctx, view.shrink, time);
  for (const d of DAMPS) drawDamp(ctx, d.x, d.y, d.r);
  for (const r of ROCKS) drawRock(ctx, r.x, r.y, r.w, r.h);
  for (const f of view.fires) drawFire(ctx, f.x, f.y, f.life);
  for (const b of view.books) drawBook(ctx, b.x, b.y, b.kind, time);

  for (const p of view.players) {
    if (!p.alive) continue;
    drawActor(ctx, p.x, p.y + Math.sin(time * 6 + p.slot) * 1.4, p.facing, p.snack, {
      shield: p.shield,
      slash: p.slash,
      charge: p.charge,
      flash: reduced ? 0 : p.flash,
      burn: p.burn,
      dash: p.dash,
      mine: p.slot === mySlot,
    });
  }
  for (const r of view.rangs) {
    if (r.state === "hand") continue;
    drawRang(ctx, r.x, r.y, r.spin, r.state === "stuck" ? 0.55 : 1);
  }
  for (const p of view.players) {
    if (!p.alive) continue;
    const held = view.rangs.filter((r) => r.owner === p.slot && r.state === "hand");
    for (const r of held) drawRang(ctx, r.x, r.y, r.spin, 1);
    drawName(ctx, p.x, p.y - 28, p.name, p.powers, p.slot === mySlot);
  }
  for (const s of specks) {
    const a = Math.max(0, s.life / s.max);
    ctx.globalAlpha = a;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * (0.6 + a), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
  drawHud(ctx, view, cssW, cssH, mySlot);
}

function drawWater(ctx: CanvasRenderingContext2D, time: number) {
  ctx.save();
  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = `rgba(186, 230, 220, ${0.05 + i * 0.015})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const y = 80 + i * 140;
    for (let x = 0; x <= WORLD.w; x += 20) {
      const yy = y + Math.sin(x * 0.02 + time * 1.4 + i) * 6;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawIsland(ctx: CanvasRenderingContext2D, shrink: number, time: number) {
  const rx = ISLAND.rx * shrink;
  const ry = ISLAND.ry * shrink;
  const bx = BITE.x - ISLAND.cx;
  const by = BITE.y - ISLAND.cy;
  ctx.save();
  ctx.translate(ISLAND.cx, ISLAND.cy);
  ctx.fillStyle = "rgba(12, 40, 48, 0.35)";
  ctx.beginPath();
  ctx.ellipse(18, 26, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.moveTo(bx + BITE.r, by);
  ctx.arc(bx, by, BITE.r, 0, Math.PI * 2);
  const grd = ctx.createRadialGradient(-rx * 0.2, -ry * 0.35, 40, 0, 0, rx);
  grd.addColorStop(0, "#e4ef8a");
  grd.addColorStop(0.55, "#c5d45f");
  grd.addColorStop(1, "#a9c24a");
  ctx.fillStyle = grd;
  ctx.fill("evenodd");

  ctx.save();
  ctx.clip("evenodd");
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  for (let i = 0; i < 14; i++) {
    const a = i * 1.7 + time * 0.05;
    const px = Math.cos(a) * rx * (0.3 + (i % 5) * 0.1);
    const py = Math.sin(a * 1.3) * ry * 0.55;
    ctx.beginPath();
    ctx.ellipse(px, py, 10, 4, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (shrink < 0.98) {
    ctx.strokeStyle = "rgba(226, 162, 58, 0.9)";
    ctx.lineWidth = 6;
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawDamp(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.fillStyle = "rgba(90, 170, 180, 0.35)";
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(220, 245, 240, 0.4)";
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const rad = Math.min(w, h) * 0.35;
  ctx.fillStyle = "rgba(20, 24, 28, 0.25)";
  roundRect(ctx, x + 6, y + 10, w, h, rad);
  ctx.fill();
  ctx.fillStyle = "#667680";
  roundRect(ctx, x, y, w, h, rad);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  roundRect(ctx, x + 8, y + 8, w * 0.45, h * 0.28, rad * 0.6);
  ctx.fill();
}

function drawFire(ctx: CanvasRenderingContext2D, x: number, y: number, life: number) {
  ctx.globalAlpha = Math.min(1, life);
  ctx.fillStyle = life > 0.8 ? "#ffe08a" : "#e25822";
  ctx.beginPath();
  ctx.ellipse(x, y, 14, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawBook(ctx: CanvasRenderingContext2D, x: number, y: number, kind: Power, time: number) {
  const bob = Math.sin(time * 4 + x) * 3;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.fillStyle = "#2f6fe0";
  ctx.fillRect(-11, -14, 22, 28);
  ctx.fillStyle = "#f6edd9";
  ctx.fillRect(-3, -14, 4, 28);
  ctx.fillStyle = "#e2a23a";
  ctx.font = "700 9px Outfit, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(POWER_LABEL[kind].slice(0, 1), 4, 4);
  ctx.restore();
}

function drawRang(ctx: CanvasRenderingContext2D, x: number, y: number, spin: number, alpha: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = "#f6edd9";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0.4, Math.PI * 1.7);
  ctx.stroke();
  ctx.strokeStyle = "#e23b2b";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0.5, Math.PI * 1.55);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawActor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  facing: number,
  snack: number,
  fx: { shield: boolean; slash: number; charge: number; flash: number; burn: number; dash: number; mine: boolean },
) {
  const s = SNACKS[snack] ?? SNACKS[0];
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "rgba(20, 30, 20, 0.28)";
  ctx.beginPath();
  ctx.ellipse(0, 16, 16, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  if (fx.slash > 0) {
    ctx.strokeStyle = "rgba(246, 237, 217, 0.85)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 46, facing - 1, facing + 1);
    ctx.stroke();
  }
  if (fx.charge > 0.04) {
    ctx.strokeStyle = `rgba(226, 162, 58, ${0.35 + fx.charge * 0.5})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(Math.cos(facing) * 20, Math.sin(facing) * 20);
    ctx.lineTo(Math.cos(facing) * (20 + fx.charge * 70), Math.sin(facing) * (20 + fx.charge * 70));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.rotate(facing);
  const stretch = fx.dash > 0 ? 1.18 : 1;
  ctx.scale(stretch, 1 / stretch);
  ctx.fillStyle = fx.flash > 0.04 ? "#fffaf2" : s.fill;
  snackBody(ctx, snack);
  ctx.fillStyle = s.ink;
  ctx.beginPath();
  ctx.arc(10, -4, 2.1, 0, Math.PI * 2);
  ctx.arc(10, 4, 2.1, 0, Math.PI * 2);
  ctx.fill();
  if (fx.burn > 0.2) {
    ctx.fillStyle = "#e25822";
    ctx.globalAlpha = Math.min(0.8, fx.burn);
    ctx.beginPath();
    ctx.arc(0, -16, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  if (fx.shield) {
    ctx.strokeStyle = "rgba(140, 190, 255, 0.9)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 28, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (fx.mine) {
    ctx.strokeStyle = "rgba(246, 237, 217, 0.8)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 32, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function snackBody(ctx: CanvasRenderingContext2D, snack: number) {
  ctx.beginPath();
  if (snack === 1) {
    ctx.ellipse(0, 0, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(24, -6);
    ctx.lineTo(24, 6);
    ctx.fill();
  } else if (snack === 4) {
    ctx.ellipse(0, 2, 16, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (snack === 3) {
    roundRect(ctx, -15, -15, 30, 30, 10);
    ctx.fill();
  } else {
    ctx.arc(0, 0, snack === 2 ? 16 : 17, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawName(ctx: CanvasRenderingContext2D, x: number, y: number, name: string, powers: Power[], mine: boolean) {
  ctx.font = "650 13px Outfit, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(28, 20, 16, 0.72)";
  ctx.strokeText(name, x, y);
  ctx.fillStyle = mine ? "#e2a23a" : "#f6edd9";
  ctx.fillText(name, x, y);
  if (powers.length) {
    ctx.font = "560 10px Outfit, system-ui, sans-serif";
    const label = powers.map((p) => POWER_LABEL[p]).join(" · ");
    ctx.lineWidth = 3;
    ctx.strokeText(label, x, y + 12);
    ctx.fillStyle = "#f6edd9";
    ctx.fillText(label, x, y + 12);
  }
}

function drawHud(ctx: CanvasRenderingContext2D, view: View, w: number, h: number, mySlot: number) {
  const row = [...view.players].sort((a, b) => a.slot - b.slot);
  let x = 16;
  const y = 16;
  for (const p of row) {
    const s = SNACKS[p.snack] ?? SNACKS[0];
    const label = `${p.name} ${p.score}`;
    ctx.font = "650 14px Outfit, system-ui, sans-serif";
    const tw = ctx.measureText(label).width;
    const bw = tw + 36;
    ctx.fillStyle = "rgba(28, 20, 16, 0.72)";
    roundRect(ctx, x, y, bw, 28, 14);
    ctx.fill();
    ctx.fillStyle = p.alive ? s.fill : "#5c5148";
    ctx.beginPath();
    ctx.arc(x + 14, y + 14, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f6edd9";
    ctx.textAlign = "left";
    ctx.fillText(label, x + 26, y + 19);
    x += bw + 8;
    if (x > w - 80) break;
  }

  if (view.phase === "lobby") {
    centerBanner(ctx, w, h, "Waiting on the table", "Walk it off. The host starts the toss.");
  } else if (view.phase === "fight") {
    const me = view.players.find((p) => p.slot === mySlot);
    if (me && !me.alive) centerBanner(ctx, w, h * 0.72, "Sliced", "Watch the rest of the toss");
    else if (view.phaseT > 0 && view.banner) centerBanner(ctx, w, h * 0.42, view.banner, "");
  } else if (view.phase === "over") {
    centerBanner(ctx, w, h, view.banner, "Next toss in a moment");
  } else if (view.phase === "match" && view.winner >= 0) {
    const winner = view.players.find((p) => p.slot === view.winner);
    centerBanner(ctx, w, h, `${winner?.name ?? "Someone"} clears the table`, "First to five");
  }
}

function centerBanner(ctx: CanvasRenderingContext2D, w: number, h: number, title: string, sub: string) {
  ctx.textAlign = "center";
  ctx.font = "700 34px Fraunces, Georgia, serif";
  ctx.lineWidth = 8;
  ctx.strokeStyle = "rgba(28, 20, 16, 0.78)";
  ctx.strokeText(title, w / 2, h / 2);
  ctx.fillStyle = "#f6edd9";
  ctx.fillText(title, w / 2, h / 2);
  if (sub) {
    ctx.font = "560 15px Outfit, system-ui, sans-serif";
    ctx.fillStyle = "#e2a23a";
    ctx.fillText(sub, w / 2, h / 2 + 28);
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function lerpView(a: View, b: View, u: number): View {
  const players = b.players.map((bp) => {
    const ap = a.players.find((p) => p.slot === bp.slot) ?? bp;
    return {
      ...bp,
      x: ap.x + (bp.x - ap.x) * u,
      y: ap.y + (bp.y - ap.y) * u,
      facing: lerpAng(ap.facing, bp.facing, u),
    };
  });
  const rangs = b.rangs.map((br) => {
    const ar = a.rangs.find((r) => r.id === br.id);
    if (!ar || ar.state === "hand" || br.state === "hand") return br;
    return {
      ...br,
      x: ar.x + (br.x - ar.x) * u,
      y: ar.y + (br.y - ar.y) * u,
      spin: ar.spin + (br.spin - ar.spin) * u,
    };
  });
  return { ...b, players, rangs };
}

function lerpAng(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
