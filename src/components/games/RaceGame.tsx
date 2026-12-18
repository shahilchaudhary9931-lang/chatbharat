import { useEffect, useRef, useState } from "react";
import type { GamePlayer, RaceProg } from "./types";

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
function startCar(cv: HTMLCanvasElement, seed: number, report: (d: number, done: boolean, s: number) => void, getCount: () => number): Engine {
  const ctx = cv.getContext("2d")!;
  const LANES = 3, LW = 90, RX = (CW - LANES * LW) / 2;
  const laneX = (l: number) => RX + LW * l + LW / 2;
  const SEG = 260;
  let lane = 1, x = laneX(1), world = 0, t0 = performance.now(), last = t0, dead = false, lastRep = 0, raf = 0;
  const cars = (i: number) => {
    const r = rngFor(seed, i);
    const out: { lane: number; c: string }[] = [];
    if (i < 3) return out;
    const n = r() < 0.45 ? 2 : 1;
    const a = Math.floor(r() * 3);
    out.push({ lane: a, c: ["#ef4444", "#f59e0b", "#a855f7", "#10b981", "#ec4899"][Math.floor(r() * 5)] });
    if (n === 2) out.push({ lane: (a + 1 + Math.floor(r() * 2)) % 3, c: "#94a3b8" });
    return out;
  };
  const PY = 500, CWd = 44, CHt = 78;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const el = (now - t0) / 1000;
    if (!dead) {
      const speed = Math.min(900, 380 + el * 14);
      world += speed * dt;
      x += (laneX(lane) - x) * Math.min(1, dt * 14);
      // collisions
      const base0 = Math.floor((world - 100) / SEG);
      for (let i = Math.max(0, base0 - 1); i <= base0 + 2; i++) {
        for (const c of cars(i)) {
          const sy = world - (i * SEG + 100) + PY;
          if (Math.abs(sy - PY) < CHt - 8 && Math.abs(laneX(c.lane) - x) < CWd - 4) dead = true;
        }
      }
      const dist = Math.floor(world / 12);
      if (dead) report(dist, true, dist);
      else if (now - lastRep > 400) { lastRep = now; report(dist, false, dist); }
    }
    // draw
    ctx.fillStyle = "#14532d"; ctx.fillRect(0, 0, CW, CH);
    ctx.fillStyle = "#374151"; ctx.fillRect(RX, 0, LANES * LW, CH);
    ctx.fillStyle = "#fff"; ctx.fillRect(RX - 4, 0, 4, CH); ctx.fillRect(RX + LANES * LW, 0, 4, CH);
    ctx.fillStyle = "#e5e7ebcc";
    const off = world % 60;
    for (let l = 1; l < LANES; l++) for (let y = -60; y < CH + 60; y += 60) ctx.fillRect(RX + l * LW - 2, y + off, 4, 30);
    const base = Math.floor(world / SEG) - 1;
    for (let i = base; i <= base + 4; i++) {
      for (const c of cars(i)) {
        const sy = world - (i * SEG + 100) + PY;
        if (sy < -120 || sy > CH + 120) continue;
        drawCar(ctx, laneX(c.lane), sy, c.c, true);
      }
    }
    drawCar(ctx, x, PY, dead ? "#555" : "#38bdf8", false);
    ctx.fillStyle = "#fff"; ctx.font = "bold 22px system-ui"; ctx.textAlign = "left";
    ctx.fillText(`${Math.floor(world / 12)} m`, 12, 30);
    const cd = 3 - el;
    if (cd > -0.4 && !dead) { /* started already at t0 */ }
    void getCount;
    if (dead) { ctx.fillStyle = "#000a"; ctx.fillRect(0, CH / 2 - 50, CW, 100); ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "bold 34px system-ui"; ctx.fillText("💥 Crash!", CW / 2, CH / 2 + 10); }
  };
  raf = requestAnimationFrame(frame);
  return {
    stop: () => cancelAnimationFrame(raf),
    key: (k) => { if (k === "ArrowLeft") lane = Math.max(0, lane - 1); if (k === "ArrowRight") lane = Math.min(LANES - 1, lane + 1); },
    swipe: (dx, dy) => { void dy; if (dx < 0) lane = Math.max(0, lane - 1); else if (dx > 0) lane = Math.min(LANES - 1, lane + 1); },
  };
}

function drawCar(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, enemy: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#0008"; ctx.fillRect(-20, -34, 44, 78);
  ctx.fillStyle = color; roundRect(ctx, -22, -40, 44, 80, 10); ctx.fill();
  ctx.fillStyle = "#e0f2fe"; roundRect(ctx, -15, enemy ? 4 : -20, 30, 22, 5); ctx.fill();
  ctx.fillStyle = "#111"; ctx.fillRect(-26, -28, 5, 16); ctx.fillRect(21, -28, 5, 16); ctx.fillRect(-26, 14, 5, 16); ctx.fillRect(21, 14, 5, 16);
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
            if (Math.round(lane) === o.lane && !taken.has(key)) { taken.add(key); coins++; }
          } else if (!taken.has(key)) {
            const here = Math.abs(lx - o.lane) < 0.55;
            if (o.type === "block" && here && jumpY < 0.45) dead = true;
            if (o.type === "bar" && !(slideT >= 0)) dead = true;
            if (o.type === "wall" && here) dead = true;
          }
        }
      }
      const score = Math.floor(dist * 3) + coins * 10;
      if (dead) report(Math.floor(dist * 3), true, score);
      else if (now - lastRep > 400) { lastRep = now; report(Math.floor(dist * 3), false, score); }
    }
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
      if (it.type === "block") { ctx.fillStyle = "#7c2d12"; ctx.fillRect(cx - u * 0.4, y - u * 0.45, u * 0.8, u * 0.45); ctx.fillStyle = "#9a3412"; ctx.fillRect(cx - u * 0.4, y - u * 0.45, u * 0.8, u * 0.1); }
      else if (it.type === "bar") { ctx.fillStyle = "#3f3f46"; ctx.fillRect(CW / 2 - 1.5 * LANEW * s, y - u * 1.05, 3 * LANEW * s, u * 0.3); ctx.fillRect(CW / 2 - 1.5 * LANEW * s, y - u * 1.05, u * 0.12, u * 1.05); ctx.fillRect(CW / 2 + 1.5 * LANEW * s - u * 0.12, y - u * 1.05, u * 0.12, u * 1.05); }
      else if (it.type === "wall") { ctx.fillStyle = "#44403c"; ctx.fillRect(cx - u * 0.5, y - u * 1.0, u, u * 1.0); ctx.strokeStyle = "#292524"; ctx.lineWidth = Math.max(1, 2 * s); ctx.strokeRect(cx - u * 0.5, y - u * 1.0, u, u * 1.0); }
      else if (!taken.has(it.key)) { ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.arc(cx, y - u * 0.3, u * 0.17, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#b45309"; ctx.lineWidth = 2; ctx.stroke(); }
    }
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
    // HUD
    ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.font = "bold 22px system-ui";
    ctx.fillText(`${Math.floor(dist * 3)} m`, 12, 30);
    ctx.textAlign = "right"; ctx.fillText(`🪙 ${coins}`, CW - 12, 30);
    if (dead) { ctx.fillStyle = "#000a"; ctx.fillRect(0, CH / 2 - 50, CW, 100); ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "bold 32px system-ui"; ctx.fillText("😵 Game over", CW / 2, CH / 2 + 10); }
  };
  raf = requestAnimationFrame(frame);
  const jump = () => { if (jumpT < 0 && slideT < 0) jumpT = 0; };
  const slide = () => { if (slideT < 0 && jumpT < 0) slideT = 0; };
  return {
    stop: () => cancelAnimationFrame(raf),
    key: (k) => { if (k === "ArrowLeft") lane = Math.max(0, lane - 1); else if (k === "ArrowRight") lane = Math.min(2, lane + 1); else if (k === "ArrowUp" || k === " ") jump(); else if (k === "ArrowDown") slide(); },
    swipe: (dx, dy) => {
      if (Math.abs(dx) > Math.abs(dy)) lane = dx < 0 ? Math.max(0, lane - 1) : Math.min(2, lane + 1);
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
    const iv = setInterval(() => setCount((c) => (c > 0 ? c - 1 : 0)), 1000);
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
