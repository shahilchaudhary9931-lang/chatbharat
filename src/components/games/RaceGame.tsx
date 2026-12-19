import { useEffect, useRef, useState } from "react";
import type { GamePlayer, RaceProg } from "./types";
import { engineSound, sfx } from "./sfx";

function rngFor(seed: number, i: number) {
  let a = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CW = 360;
const CH = 640;

interface Props {
  kind: "car" | "temple";
  seed: number;
  me: string;
  players: GamePlayer[];
  progs: Record<string, RaceProg>;
  report: (dist: number, done: boolean, score: number) => void;
  onRematch?: () => void;
  hi: boolean;
}

type Engine = { stop: () => void; key: (k: string) => void; swipe: (dx: number, dy: number) => void };

// ───────────────────────── Car race (top view) ─────────────────────────
interface Particle { x: number; y: number; vx: number; vy: number; life: number; c: string; r: number }

function startCar(cv: HTMLCanvasElement, seed: number, report: (d: number, done: boolean, s: number) => void, getCount: () => number): Engine {
  const ctx = cv.getContext("2d")!;
  const LANES = 3, LW = 90, RX = (CW - LANES * LW) / 2;
  const laneX = (l: number) => RX + LW * l + LW / 2;
  const SEG = 260;
  let lane = 1, x = laneX(1), world = 0, t0 = performance.now(), last = t0, dead = false, lastRep = 0, raf = 0, shake = 0, tilt = 0;
  const parts: Particle[] = [];
  const eng = engineSound();
  const cars = (i: number) => {
    const r = rngFor(seed, i);
    const out: { lane: number; c: string; kind: number }[] = [];
    if (i < 3) return out;
    const n = r() < 0.45 ? 2 : 1;
    const a = Math.floor(r() * 3);
    out.push({ lane: a, c: ["#ef4444", "#f59e0b", "#a855f7", "#10b981", "#ec4899"][Math.floor(r() * 5)], kind: r() < 0.25 ? 1 : 0 });
    if (n === 2) out.push({ lane: (a + 1 + Math.floor(r() * 2)) % 3, c: "#94a3b8", kind: 0 });
    return out;
  };
  const PY = 500, CWd = 44;
  const burst = (bx: number, by: number, n: number, colors: string[], sp: number) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = Math.random() * sp;
      parts.push({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.6, c: colors[i % colors.length], r: 2 + Math.random() * 4 });
    }
  };
  let wasDead = false;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const el = (now - t0) / 1000;
    let speed = 0;
    if (!dead) {
      speed = Math.min(900, 380 + el * 14);
      world += speed * dt;
      const prevX = x;
      x += (laneX(lane) - x) * Math.min(1, dt * 14);
      tilt = Math.max(-0.35, Math.min(0.35, (x - prevX) * 0.08));
      eng.update((speed - 380) / 520);
      const base0 = Math.floor((world - 100) / SEG);
      for (let i = Math.max(0, base0 - 1); i <= base0 + 2; i++) {
        for (const c of cars(i)) {
          const sy = world - (i * SEG + 100) + PY;
          if (Math.abs(sy - PY) < 40 + (c.kind === 1 ? 55 : 40) - 8 && Math.abs(laneX(c.lane) - x) < CWd - 4) dead = true;
        }
      }
      if (Math.random() < 0.5) parts.push({ x: x + (Math.random() - 0.5) * 20, y: PY + 42, vx: (Math.random() - 0.5) * 20, vy: 60 + speed * 0.15, life: 0.35, c: "#cbd5e155", r: 3 });
      const dist = Math.floor(world / 12);
      if (dead) report(dist, true, dist);
      else if (now - lastRep > 400) { lastRep = now; report(dist, false, dist); }
    }
    if (dead && !wasDead) {
      wasDead = true; shake = 1; eng.stop(); sfx.crash();
      burst(x, PY, 40, ["#f97316", "#facc15", "#ef4444", "#444"], 260);
    }
    shake = Math.max(0, shake - dt * 1.6);
    for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);

    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * 14 * shake, (Math.random() - 0.5) * 14 * shake);
    // grass with mowing stripes
    const off = world % 120;
    for (let y = -120; y < CH + 120; y += 120) {
      ctx.fillStyle = "#166534"; ctx.fillRect(0, y + off, CW, 60);
      ctx.fillStyle = "#15803d"; ctx.fillRect(0, y + off + 60, CW, 60);
    }
    // trees (deterministic by index)
    for (let k = Math.floor((world - 80) / 140) - 1; k < Math.floor((world + CH) / 140) + 2; k++) {
      const rr = rngFor(seed, k + 90000);
      for (const side of [0, 1]) {
        const ty = world - k * 140 - rr() * 100 + CH - 200;
        const tx = side ? CW - 12 - rr() * 30 : 12 + rr() * 30;
        if (ty < -40 || ty > CH + 40) continue;
        ctx.fillStyle = "#00000033"; ctx.beginPath(); ctx.ellipse(tx + 6, ty + 8, 16, 11, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#14532d"; ctx.beginPath(); ctx.arc(tx, ty, 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#22c55e"; ctx.beginPath(); ctx.arc(tx - 4, ty - 4, 10, 0, Math.PI * 2); ctx.fill();
      }
    }
    // kerbs
    const kOff = world % 40;
    for (let y = -40; y < CH + 40; y += 40) {
      ctx.fillStyle = "#ef4444"; ctx.fillRect(RX - 9, y + kOff, 9, 20); ctx.fillRect(RX + LANES * LW, y + kOff, 9, 20);
      ctx.fillStyle = "#f8fafc"; ctx.fillRect(RX - 9, y + kOff + 20, 9, 20); ctx.fillRect(RX + LANES * LW, y + kOff + 20, 9, 20);
    }
    // asphalt
    const ag = ctx.createLinearGradient(RX, 0, RX + LANES * LW, 0);
    ag.addColorStop(0, "#2b323d"); ag.addColorStop(0.5, "#3a4250"); ag.addColorStop(1, "#2b323d");
    ctx.fillStyle = ag; ctx.fillRect(RX, 0, LANES * LW, CH);
    ctx.fillStyle = "#ffffff0d";
    for (let k = 0; k < 40; k++) { const rr = rngFor(seed, k + 777); ctx.fillRect(RX + rr() * LANES * LW, ((rr() * CH + world) % CH), 3, 8); }
    ctx.fillStyle = "#e5e7ebdd";
    const dOff = world % 70;
    for (let l = 1; l < LANES; l++) for (let y = -70; y < CH + 70; y += 70) ctx.fillRect(RX + l * LW - 2, y + dOff, 4, 36);
    // traffic
    const base = Math.floor(world / SEG) - 1;
    for (let i = base; i <= base + 4; i++) {
      for (const c of cars(i)) {
        const sy = world - (i * SEG + 100) + PY;
        if (sy < -140 || sy > CH + 140) continue;
        drawCar(ctx, laneX(c.lane), sy, c.c, true, c.kind === 1);
      }
    }
    // speed lines
    if (!dead && speed > 600) {
      ctx.strokeStyle = "#ffffff22"; ctx.lineWidth = 2;
      for (let k = 0; k < 10; k++) { const rr = rngFor(seed, k + Math.floor(now / 60)); const lx = RX + rr() * LANES * LW; const ly = rr() * CH; ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx, ly + 50 + speed * 0.05); ctx.stroke(); }
    }
    // headlight glow + player
    if (!dead) {
      const hg = ctx.createLinearGradient(0, PY - 40, 0, PY - 230);
      hg.addColorStop(0, "#fef9c355"); hg.addColorStop(1, "#fef9c300");
      ctx.fillStyle = hg; ctx.beginPath(); ctx.moveTo(x - 18, PY - 40); ctx.lineTo(x - 55, PY - 230); ctx.lineTo(x + 55, PY - 230); ctx.lineTo(x + 18, PY - 40); ctx.closePath(); ctx.fill();
    }
    ctx.save(); ctx.translate(x, PY); ctx.rotate(tilt); ctx.translate(-x, -PY);
    if (!dead) drawCar(ctx, x, PY, "#38bdf8", false, false);
    ctx.restore();
    // particles
    for (const p of parts) { ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2)); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.restore();
    // HUD
    ctx.fillStyle = "#0008"; roundRect(ctx, 8, 8, 120, 40, 10); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "bold 22px system-ui"; ctx.textAlign = "left";
    ctx.fillText(`${Math.floor(world / 12)} m`, 18, 36);
    ctx.fillStyle = "#0008"; roundRect(ctx, CW - 108, 8, 100, 40, 10); ctx.fill();
    ctx.fillStyle = "#fbbf24"; ctx.textAlign = "right"; ctx.font = "bold 18px system-ui";
    ctx.fillText(`${Math.round((dead ? 0 : speed) / 4)} km/h`, CW - 16, 34);
    void getCount;
    if (dead) { ctx.fillStyle = "#000a"; ctx.fillRect(0, CH / 2 - 50, CW, 100); ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "bold 34px system-ui"; ctx.fillText("💥 Crash!", CW / 2, CH / 2 + 10); }
  };
  sfx.go();
  raf = requestAnimationFrame(frame);
  return {
    stop: () => { cancelAnimationFrame(raf); eng.stop(); },
    key: (k) => { if (k === "ArrowLeft") { lane = Math.max(0, lane - 1); sfx.lane(); } if (k === "ArrowRight") { lane = Math.min(LANES - 1, lane + 1); sfx.lane(); } },
    swipe: (dx, dy) => { void dy; const o = lane; if (dx < 0) lane = Math.max(0, lane - 1); else if (dx > 0) lane = Math.min(LANES - 1, lane + 1); if (o !== lane) sfx.lane(); },
  };
}

function drawCar(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, enemy: boolean, truck: boolean) {
  ctx.save();
  ctx.translate(x, y);
  const len = truck ? 110 : 80, top = -len / 2;
  ctx.fillStyle = "#0000004d"; roundRect(ctx, -20, top + 8, 48, len, 10); ctx.fill();
  const g = ctx.createLinearGradient(-22, 0, 22, 0);
  g.addColorStop(0, color); g.addColorStop(0.5, "#ffffffaa"); g.addColorStop(0.6, color); g.addColorStop(1, color);
  ctx.fillStyle = "#111"; ctx.fillRect(-27, top + 12, 6, 16); ctx.fillRect(21, top + 12, 6, 16); ctx.fillRect(-27, top + len - 28, 6, 16); ctx.fillRect(21, top + len - 28, 6, 16);
  ctx.fillStyle = g; roundRect(ctx, -22, top, 44, len, 11); ctx.fill();
  ctx.strokeStyle = "#00000055"; ctx.lineWidth = 1.5; ctx.stroke();
  if (truck) {
    ctx.fillStyle = "#e5e7eb"; roundRect(ctx, -19, top + 30, 38, len - 36, 4); ctx.fill();
    ctx.fillStyle = "#93c5fd"; roundRect(ctx, -15, top + 6, 30, 18, 5); ctx.fill();
  } else {
    ctx.fillStyle = "#0f172acc"; roundRect(ctx, -15, enemy ? top + 40 : top + 22, 30, 20, 6); ctx.fill();
    ctx.fillStyle = "#0f172acc"; roundRect(ctx, -14, enemy ? top + 12 : top + 52, 28, 10, 4); ctx.fill();
  }
  // lights
  if (enemy) { ctx.fillStyle = "#fef08a"; ctx.fillRect(-18, top + len - 5, 8, 4); ctx.fillRect(10, top + len - 5, 8, 4); ctx.fillStyle = "#ef4444"; ctx.fillRect(-18, top + 1, 8, 3); ctx.fillRect(10, top + 1, 8, 3); }
  else { ctx.fillStyle = "#fef08a"; ctx.fillRect(-18, top + 1, 8, 4); ctx.fillRect(10, top + 1, 8, 4); ctx.fillStyle = "#ef4444"; ctx.fillRect(-18, top + len - 4, 8, 3); ctx.fillRect(10, top + len - 4, 8, 3); }
  ctx.restore();
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ───────────────────────── Temple run (3D-ish runner) ─────────────────────────
function startTemple(cv: HTMLCanvasElement, seed: number, report: (d: number, done: boolean, s: number) => void): Engine {
  const ctx = cv.getContext("2d")!;
  const HZ = CH * 0.3, GY = CH * 0.86, LANEW = CW * 0.3, SEG = 7;
  let lane = 1, lx = 1, dist = 0, coins = 0, jumpT = -1, slideT = -1, dead = false, raf = 0, lastRep = 0;
  const t0 = performance.now();
  let last = t0;
  const taken = new Set<string>();
  const sparks: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
  let shake = 0, wasDead = false;
  const pattern = (i: number) => {
    const r = rngFor(seed, i + 5000);
    const out: { lane: number; type: "block" | "bar" | "wall" | "coin" }[] = [];
    if (i < 4) return out;
    const v = r();
    const a = Math.floor(r() * 3);
    if (v < 0.22) out.push({ lane: a, type: "block" });
    else if (v < 0.36) for (let l = 0; l < 3; l++) out.push({ lane: l, type: "bar" });
    else if (v < 0.54) { out.push({ lane: a, type: "wall" }); out.push({ lane: (a + 1) % 3, type: "wall" }); }
    else if (v < 0.86) out.push({ lane: a, type: "coin" });
    return out;
  };
  const proj = (dz: number) => 1 / (1 + dz * 0.16);
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const el = (now - t0) / 1000;
    if (!dead) {
      dist += Math.min(22, 8 + el * 0.22) * dt;
      lx += (lane - lx) * Math.min(1, dt * 14);
      if (jumpT >= 0) { jumpT += dt; if (jumpT > 0.7) jumpT = -1; }
      if (slideT >= 0) { slideT += dt; if (slideT > 0.6) slideT = -1; }
      const jumpY = jumpT >= 0 ? Math.sin((jumpT / 0.7) * Math.PI) : 0;
      const i0 = Math.floor((dist - 1) / SEG);
      for (let i = i0; i <= i0 + 1; i++) {
        for (const o of pattern(i)) {
          const dz = i * SEG - dist;
          if (dz > 0.5 || dz < -0.6) continue;
          const key = `${i}_${o.lane}_${o.type}`;
          if (o.type === "coin") {
            if (Math.round(lane) === o.lane && !taken.has(key)) { taken.add(key); coins++; sfx.coin(); for (let q = 0; q < 8; q++) sparks.push({ x: CW / 2 + (o.lane - 1) * LANEW, y: GY - 60, vx: (Math.random() - 0.5) * 160, vy: -Math.random() * 160, life: 0.5 }); }
          } else if (!taken.has(key)) {
            const here = Math.abs(lx - o.lane) < 0.55;
            if (o.type === "block" && here && jumpY < 0.45) dead = true;
            if (o.type === "bar" && !(slideT >= 0)) dead = true;
            if (o.type === "wall" && here) dead = true;
          }
        }
      }
      const score = Math.floor(dist * 3) + coins * 10;
      if (dead && !wasDead) { wasDead = true; shake = 1; sfx.crash(); }
      if (dead) report(Math.floor(dist * 3), true, score);
      else if (now - lastRep > 400) { lastRep = now; report(Math.floor(dist * 3), false, score); }
    }
    shake = Math.max(0, shake - dt * 1.8);
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * 16 * shake, (Math.random() - 0.5) * 16 * shake);
    // sky + ground
    const g = ctx.createLinearGradient(0, 0, 0, HZ);
    g.addColorStop(0, "#312e81"); g.addColorStop(1, "#f59e0b");
    ctx.fillStyle = g; ctx.fillRect(0, 0, CW, HZ);
    ctx.fillStyle = "#1c1917"; ctx.fillRect(0, HZ, CW, CH - HZ);
    // road
    const rl = (dz: number, edge: number) => CW / 2 + edge * LANEW * proj(dz);
    const yAt = (dz: number) => HZ + (GY - HZ) * proj(dz);
    ctx.fillStyle = "#78716c";
    ctx.beginPath(); ctx.moveTo(rl(60, -1.5), yAt(60)); ctx.lineTo(rl(60, 1.5), yAt(60)); ctx.lineTo(rl(-1.5, 1.5), yAt(-1.5)); ctx.lineTo(rl(-1.5, -1.5), yAt(-1.5)); ctx.closePath(); ctx.fill();
    // stripes
    for (let k = 0; k < 40; k++) {
      const z = (Math.floor(dist / 2) * 2 + k * 2) - dist;
      if (z < 0) continue;
      ctx.fillStyle = (Math.floor(dist / 2) + k) % 2 ? "#a8a29e" : "#78716c";
      const y1 = yAt(z), y2 = yAt(z + 2);
      ctx.beginPath(); ctx.moveTo(rl(z, -1.5), y1); ctx.lineTo(rl(z, 1.5), y1); ctx.lineTo(rl(z + 2, 1.5), y2); ctx.lineTo(rl(z + 2, -1.5), y2); ctx.closePath(); ctx.fill();
      // side pillars
      if ((Math.floor(dist / 2) + k) % 4 === 0) {
        const s = proj(z);
        ctx.fillStyle = "#57534e";
        ctx.fillRect(rl(z, -1.9) - 14 * s, y1 - 120 * s, 28 * s, 120 * s);
        ctx.fillRect(rl(z, 1.9) - 14 * s, y1 - 120 * s, 28 * s, 120 * s);
      }
    }
    // objects far → near
    const items: { dz: number; lane: number; type: string; key: string }[] = [];
    const i0 = Math.floor(dist / SEG);
    for (let i = i0; i <= i0 + 9; i++) for (const o of pattern(i)) { const dz = i * SEG - dist; if (dz > -0.6 && dz < 60) items.push({ dz, lane: o.lane, type: o.type, key: `${i}_${o.lane}_${o.type}` }); }
    items.sort((a, b) => b.dz - a.dz);
    for (const it of items) {
      const s = proj(Math.max(0, it.dz));
      const cx = CW / 2 + (it.lane - 1) * LANEW * s;
      const y = yAt(Math.max(0, it.dz));
      const u = LANEW * s;
      ctx.globalAlpha = Math.max(0.15, 1 - it.dz / 55);
      if (it.type === "block") { ctx.fillStyle = "#7c2d12"; ctx.fillRect(cx - u * 0.4, y - u * 0.45, u * 0.8, u * 0.45); ctx.fillStyle = "#9a3412"; ctx.fillRect(cx - u * 0.4, y - u * 0.45, u * 0.8, u * 0.1); }
      else if (it.type === "bar") { ctx.fillStyle = "#3f3f46"; ctx.fillRect(CW / 2 - 1.5 * LANEW * s, y - u * 1.05, 3 * LANEW * s, u * 0.3); ctx.fillRect(CW / 2 - 1.5 * LANEW * s, y - u * 1.05, u * 0.12, u * 1.05); ctx.fillRect(CW / 2 + 1.5 * LANEW * s - u * 0.12, y - u * 1.05, u * 0.12, u * 1.05); }
      else if (it.type === "wall") { ctx.fillStyle = "#44403c"; ctx.fillRect(cx - u * 0.5, y - u * 1.0, u, u * 1.0); ctx.strokeStyle = "#292524"; ctx.lineWidth = Math.max(1, 2 * s); ctx.strokeRect(cx - u * 0.5, y - u * 1.0, u, u * 1.0); }
      else if (!taken.has(it.key)) { ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.arc(cx, y - u * 0.3, u * 0.17, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#b45309"; ctx.lineWidth = 2; ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    // runner
    const jumpY = jumpT >= 0 ? Math.sin((jumpT / 0.7) * Math.PI) : 0;
    const px = CW / 2 + (lx - 1) * LANEW;
    const sliding = slideT >= 0;
    const py = GY - jumpY * 90;
    ctx.fillStyle = "#0006"; ctx.beginPath(); ctx.ellipse(px, GY + 4, 24, 8, 0, 0, Math.PI * 2); ctx.fill();
    const bh = sliding ? 38 : 78;
    ctx.fillStyle = dead ? "#64748b" : "#2563eb"; roundRect(ctx, px - 18, py - bh, 36, bh - 18, 8); ctx.fill();
    ctx.fillStyle = "#fcd34d"; ctx.beginPath(); ctx.arc(px, py - bh - 6 + (sliding ? 6 : 0), 14, 0, Math.PI * 2); ctx.fill();
    const leg = Math.sin(now / 90) * 8;
    ctx.fillStyle = "#1e3a8a"; ctx.fillRect(px - 14 + leg * (jumpY > 0 ? 0 : 1), py - 18, 11, 18); ctx.fillRect(px + 3 - leg * (jumpY > 0 ? 0 : 1), py - 18, 11, 18);
    for (const sp of sparks) { sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vy += 300 * dt; sp.life -= dt; ctx.globalAlpha = Math.max(0, sp.life * 2); ctx.fillStyle = "#fde047"; ctx.fillRect(sp.x, sp.y, 4, 4); }
    ctx.globalAlpha = 1;
    for (let q = sparks.length - 1; q >= 0; q--) if (sparks[q].life <= 0) sparks.splice(q, 1);
    // atmospheric fog near the horizon
    const fg = ctx.createLinearGradient(0, HZ, 0, HZ + 130);
    fg.addColorStop(0, "#f59e0bcc"); fg.addColorStop(1, "#f59e0b00");
    ctx.fillStyle = fg; ctx.fillRect(0, HZ, CW, 130);
    ctx.restore();
    // HUD
    ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.font = "bold 22px system-ui";
    ctx.fillText(`${Math.floor(dist * 3)} m`, 12, 30);
    ctx.textAlign = "right"; ctx.fillText(`🪙 ${coins}`, CW - 12, 30);
    if (dead) { ctx.fillStyle = "#000a"; ctx.fillRect(0, CH / 2 - 50, CW, 100); ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "bold 32px system-ui"; ctx.fillText("😵 Game over", CW / 2, CH / 2 + 10); }
  };
  raf = requestAnimationFrame(frame);
  const jump = () => { if (jumpT < 0 && slideT < 0) { jumpT = 0; sfx.jump(); } };
  const slide = () => { if (slideT < 0 && jumpT < 0) { slideT = 0; sfx.slide(); } };
  return {
    stop: () => cancelAnimationFrame(raf),
    key: (k) => { if (k === "ArrowLeft") { lane = Math.max(0, lane - 1); sfx.lane(); } else if (k === "ArrowRight") { lane = Math.min(2, lane + 1); sfx.lane(); } else if (k === "ArrowUp" || k === " ") jump(); else if (k === "ArrowDown") slide(); },
    swipe: (dx, dy) => {
      if (Math.abs(dx) > Math.abs(dy)) { lane = dx < 0 ? Math.max(0, lane - 1) : Math.min(2, lane + 1); sfx.lane(); }
      else if (dy < 0) jump(); else slide();
    },
  };
}

// ───────────────────────── Shell ─────────────────────────
export function RaceGame({ kind, seed, me, players, progs, report, onRematch, hi }: Props) {
  const cvRef = useRef<HTMLCanvasElement | null>(null);
  const eng = useRef<Engine | null>(null);
  const [count, setCount] = useState(3);
  const reportRef = useRef(report);
  reportRef.current = report;
  const startPt = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setCount(3);
    sfx.count();
    const iv = setInterval(() => setCount((c) => { if (c > 1) sfx.count(); return c > 0 ? c - 1 : 0; }), 1000);
    return () => clearInterval(iv);
  }, [seed]);

  useEffect(() => {
    if (count > 0 || !cvRef.current) return;
    const r = (d: number, done: boolean, s: number) => reportRef.current(d, done, s);
    eng.current = kind === "car" ? startCar(cvRef.current, seed, r, () => 0) : startTemple(cvRef.current, seed, r);
    const onKey = (e: KeyboardEvent) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(e.key)) { e.preventDefault(); eng.current?.key(e.key); } };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); eng.current?.stop(); eng.current = null; };
  }, [count, kind, seed]);

  const onDown = (e: React.PointerEvent) => { startPt.current = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: React.PointerEvent) => {
    const s = startPt.current; startPt.current = null;
    if (!s || !eng.current) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 24 || Math.abs(dy) > 24) { eng.current.swipe(dx, dy); return; }
    // tap: car → left/right half, temple → jump
    if (kind === "car") {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      eng.current.swipe(e.clientX < r.left + r.width / 2 ? -1 : 1, 0);
    } else eng.current.swipe(0, -1);
  };

  const rows = players.map((p) => ({ p, g: progs[p.id] })).sort((a, b) => (b.g?.score ?? 0) - (a.g?.score ?? 0));
  const allDone = players.every((p) => progs[p.id]?.done);
  const helpText = kind === "car"
    ? (hi ? "बाएँ/दाएँ टैप या स्वाइप करो" : "Tap left/right or swipe to change lane")
    : (hi ? "स्वाइप: बाएँ/दाएँ, ऊपर=कूदो, नीचे=स्लाइड" : "Swipe ◀ ▶ lanes · ▲ jump · ▼ slide");

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <div className="relative w-full max-w-xs">
        <canvas
          ref={cvRef}
          width={CW}
          height={CH}
          className="w-full rounded-xl shadow-lg touch-none select-none bg-black"
          style={{ aspectRatio: `${CW}/${CH}` }}
          onPointerDown={onDown}
          onPointerUp={onUp}
        />
        {count > 0 && (
          <div className="absolute inset-0 grid place-items-center bg-black/55 rounded-xl text-white">
            <div className="text-center">
              <div className="text-7xl font-black">{count}</div>
              <div className="text-xs mt-3 px-6 opacity-90">{helpText}</div>
            </div>
          </div>
        )}
      </div>
      <div className="w-full max-w-xs rounded-xl border border-border bg-card/70 divide-y divide-border">
        {rows.map(({ p, g }, i) => (
          <div key={p.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span className="w-5 text-center">{allDone && i === 0 ? "🏆" : i + 1}</span>
            <span className="flex-1 truncate">{p.name}{p.id === me ? (hi ? " (आप)" : " (you)") : ""}</span>
            <span className="text-xs text-muted-foreground">{g?.done ? "✔" : g ? "🏁…" : ""}</span>
            <b className="tabular-nums">{g?.score ?? 0}</b>
          </div>
        ))}
      </div>
      {allDone && onRematch && (
        <button onClick={onRematch} className="px-5 py-2.5 rounded-full bg-primary text-primary-foreground text-sm font-semibold press">
          {hi ? "फिर से खेलें" : "Play again"}
        </button>
      )}
    </div>
  );
}
