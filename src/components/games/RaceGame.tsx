import { useEffect, useRef, useState } from "react";
import type { GamePlayer, RaceProg } from "./types";
import { engineSound, sfx } from "./sfx";
import { startHaunted } from "./haunted";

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

type Engine = { stop: () => void; key: (k: string) => void; swipe: (dx: number, dy: number) => void; drag?: (frac: number) => void };

// ───────────────────────── Highway Rush (car race) ─────────────────────────
interface HPart { x: number; y: number; vx: number; vy: number; size: number; life: number; color: string }
interface HCar { lane: number; y: number; color: string }

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string) {
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
}

function hTree(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.arc(x + 5, y + 7, size, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#694b2c"; ctx.fillRect(x - 3, y, size * 0.12, size * 0.8);
  ctx.fillStyle = "#0d6335"; ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#178c49"; ctx.beginPath(); ctx.arc(x - 4, y - 5, size * 0.7, 0, Math.PI * 2); ctx.fill();
}

function hCar(ctx: CanvasRenderingContext2D, W: number, x: number, y: number, color: string, isPlayer: boolean) {
  const w = W * 0.14, h = w * 1.7;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "rgba(0,0,0,.42)"; ctx.beginPath(); ctx.ellipse(4, h * 0.55, w * 0.52, h * 0.58, 0, 0, Math.PI * 2); ctx.fill();
  rr(ctx, -w * 0.51, h * 0.16, w * 0.16, h * 0.22, 3, "#090b10");
  rr(ctx, w * 0.35, h * 0.16, w * 0.16, h * 0.22, 3, "#090b10");
  rr(ctx, -w * 0.51, h * 0.66, w * 0.16, h * 0.22, 3, "#090b10");
  rr(ctx, w * 0.35, h * 0.66, w * 0.16, h * 0.22, 3, "#090b10");
  const body = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  body.addColorStop(0, "#343a40"); body.addColorStop(0.2, color); body.addColorStop(0.7, color); body.addColorStop(1, "#20252b");
  ctx.fillStyle = body; roundRect(ctx, -w * 0.43, 0, w * 0.86, h, 12); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.19)"; ctx.fillRect(-w * 0.12, 5, w * 0.24, h * 0.2);
  const glass = ctx.createLinearGradient(0, h * 0.2, 0, h * 0.45);
  glass.addColorStop(0, "#17283a"); glass.addColorStop(1, "#7896ad");
  rr(ctx, -w * 0.32, h * 0.2, w * 0.64, h * 0.2, 7, glass as unknown as string);
  rr(ctx, -w * 0.31, h * 0.59, w * 0.62, h * 0.19, 6, "#17283a");
  ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fillRect(-w * 0.04, h * 0.24, w * 0.08, h * 0.32);
  rr(ctx, -w * 0.35, 2, w * 0.19, 5, 2, "#fff3b2");
  rr(ctx, w * 0.16, 2, w * 0.19, 5, 2, "#fff3b2");
  ctx.fillStyle = "#ff2929"; ctx.fillRect(-w * 0.35, h - 5, w * 0.2, 5); ctx.fillRect(w * 0.15, h - 5, w * 0.2, 5);
  if (isPlayer) { ctx.fillStyle = "#222"; ctx.fillRect(-w * 0.38, h * 0.94, w * 0.76, 4); }
  ctx.restore();
}

function startCar(cv: HTMLCanvasElement, seed: number, report: (d: number, done: boolean, s: number) => void, getCount: () => number): Engine {
  void getCount;
  const ctx = cv.getContext("2d")!;
  const W = CW, H = CH;
  const lanes = [0.25, 0.5, 0.75];
  const laneX = (l: number) => W * lanes[l];
  const rnd = rngFor(seed, 424242); // same traffic for every player
  const eng = engineSound();
  const COLORS = ["#d6dce5", "#dc3434", "#2879d1", "#e4b52b", "#a855f7", "#303d4c"];
  let best = 0;
  try { best = Number(localStorage.getItem("highwayBest")) || 0; } catch { /* ignore */ }
  let running = true, score = 0, speed = 6, roadMove = 0, spawn = 0, shake = 0, raf = 0, lastRep = 0;
  let dragging = false;
  let cars: HCar[] = [];
  let parts: HPart[] = [];
  const player = { lane: 1, x: laneX(1), target: laneX(1), y: H * 0.74 };
  let last = performance.now(), acc = 0;
  const STEP = 1000 / 60;

  const spawnCar = () => {
    const free = [0, 1, 2].filter((l) => !cars.some((c) => c.lane === l && c.y < 160));
    if (!free.length) { rnd(); rnd(); return; }
    const lane = free[Math.floor(rnd() * free.length)];
    cars.push({ lane, y: -120, color: COLORS[Math.floor(rnd() * COLORS.length)] });
  };

  const crash = () => {
    if (!running) return;
    running = false; shake = 12; sfx.crash(); eng.stop();
    try { navigator.vibrate?.([150, 70, 250]); } catch { /* ignore */ }
    for (let i = 0; i < 30; i++) {
      parts.push({ x: player.x, y: player.y + 45, vx: (Math.random() - 0.5) * 9, vy: (Math.random() - 0.5) * 9, size: Math.random() * 5 + 2, life: 1, color: ["#ff9f00", "#ff3333", "#ffe45c"][i % 3] });
    }
    best = Math.max(best, Math.floor(score));
    try { localStorage.setItem("highwayBest", String(best)); } catch { /* ignore */ }
    report(Math.floor(score), true, Math.floor(score));
  };

  const update = (dt: number) => {
    if (running) {
      speed = Math.min(11, 6 + score * 0.0035);
      score += dt * 0.014 * speed;
      if (!dragging) player.target = laneX(player.lane);
      player.x += (player.target - player.x) * Math.min(1, dt * (dragging ? 0.03 : 0.014));
      spawn += dt;
      if (spawn > Math.max(520, 1150 - score * 0.7)) { spawnCar(); spawn = 0; }
      for (const c of cars) {
        c.y += dt * (0.16 + speed * 0.03);
        if (Math.abs(laneX(c.lane) - player.x) < W * 0.11 && Math.abs(c.y - player.y) < W * 0.14) crash();
      }
      cars = cars.filter((c) => c.y < H + 130);
      eng.update((speed - 6) / 5);
    }
    for (const p of parts) { p.x += p.vx; p.y += p.vy; p.life -= dt * 0.002; }
    parts = parts.filter((p) => p.life > 0);
    roadMove += dt * speed * 0.35;
  };

  const draw = () => {
    ctx.save();
    if (shake > 0) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.8; if (shake < 0.3) shake = 0; }
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#0b6d37"); g.addColorStop(1, "#14552e");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#d8d9d8"; ctx.fillRect(W * 0.105, 0, 5, H); ctx.fillRect(W * 0.895 - 5, 0, 5, H);
    ctx.fillStyle = "#303945"; ctx.fillRect(W * 0.12, 0, W * 0.76, H);
    for (let i = 0; i < 65; i++) {
      const y = ((i * 97 + roadMove * 0.8) % (H + 20)) - 10;
      const x = W * 0.13 + ((i * 61) % Math.floor(W * 0.74));
      ctx.fillStyle = "rgba(255,255,255,.035)"; ctx.fillRect(x, y, 2, 4);
    }
    ctx.fillStyle = "#f0f1ed";
    for (let l = 1; l <= 2; l++) {
      const x = W * (0.12 + l * 0.253);
      for (let y = -65 + (roadMove % 95); y < H; y += 95) ctx.fillRect(x - 2, y, 4, 48);
    }
    for (let y = -40 + (roadMove % 75); y < H; y += 75) {
      ctx.fillStyle = "#f3f3ed"; ctx.fillRect(W * 0.105, y, 7, 35); ctx.fillRect(W * 0.888, y, 7, 35);
      ctx.fillStyle = "#e44343"; ctx.fillRect(W * 0.105, y + 35, 7, 35); ctx.fillRect(W * 0.888, y + 35, 7, 35);
    }
    for (let i = 0; i < 10; i++) {
      const y = ((i * 105 + roadMove * 1.25) % (H + 100)) - 50;
      hTree(ctx, W * 0.055, y, 12); hTree(ctx, W * 0.945, y + 45, 12);
    }
    for (const c of cars) hCar(ctx, W, laneX(c.lane), c.y, c.color, false);
    hCar(ctx, W, player.x, player.y, "#ffb000", true);
    for (const p of parts) {
      ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // HUD
    ctx.fillStyle = "#000a"; roundRect(ctx, 8, 8, W - 16, 44, 12); ctx.fill();
    ctx.textAlign = "center"; ctx.fillStyle = "#9eafc2"; ctx.font = "11px system-ui";
    ctx.fillText("SCORE", 60, 24); ctx.fillText("SPEED", W / 2, 24); ctx.fillText("BEST", W - 60, 24);
    ctx.fillStyle = "#ffc400"; ctx.font = "bold 17px system-ui";
    ctx.fillText(String(Math.floor(score)), 60, 44);
    ctx.fillText(`${running ? Math.floor(speed * 20) : 0} km/h`, W / 2, 44);
    ctx.fillText(String(best), W - 60, 44);
    if (!running) {
      ctx.fillStyle = "#000b"; ctx.fillRect(0, H / 2 - 55, W, 110);
      ctx.fillStyle = "#ffc400"; ctx.font = "bold 34px system-ui"; ctx.fillText("💥 CRASH!", W / 2, H / 2 + 2);
      ctx.fillStyle = "#fff"; ctx.font = "bold 18px system-ui"; ctx.fillText(`Score ${Math.floor(score)}`, W / 2, H / 2 + 32);
    }
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    acc += Math.min(100, now - last); last = now;
    while (acc >= STEP) { update(STEP); acc -= STEP; }
    draw();
    if (running && now - lastRep > 400) { lastRep = now; report(Math.floor(score), false, Math.floor(score)); }
  };
  sfx.go();
  raf = requestAnimationFrame(frame);

  const move = (dir: number) => {
    if (!running) return;
    const o = player.lane;
    player.lane = Math.max(0, Math.min(2, player.lane + dir));
    if (o !== player.lane) sfx.lane();
  };
  return {
    stop: () => { cancelAnimationFrame(raf); eng.stop(); },
    key: (k) => { if (k === "ArrowLeft") move(-1); else if (k === "ArrowRight") move(1); },
    swipe: (dx) => { dragging = false; if (dx < 0) move(-1); else if (dx > 0) move(1); },
    drag: (frac) => {
      if (!running) return;
      dragging = true;
      const x = Math.max(laneX(0), Math.min(laneX(2), frac * W));
      player.target = x;
      // keep the lane in sync with the nearest road lane so a later tap/swipe starts from there
      player.lane = Math.round((x - laneX(0)) / (laneX(1) - laneX(0)));
    },
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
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
    eng.current = kind === "car" ? startCar(cvRef.current, seed, r, () => 0) : startHaunted(cvRef.current, seed, r);
    const onKey = (e: KeyboardEvent) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(e.key)) { e.preventDefault(); eng.current?.key(e.key); } };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); eng.current?.stop(); eng.current = null; };
  }, [count, kind, seed]);

  const dragged = useRef(false);
  const onDown = (e: React.PointerEvent) => {
    startPt.current = { x: e.clientX, y: e.clientY };
    dragged.current = false;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const s0 = startPt.current;
    if (kind !== "car" || !s0 || !eng.current?.drag) return;
    if (!dragged.current && Math.abs(e.clientX - s0.x) < 8) return;
    dragged.current = true;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    eng.current.drag((e.clientX - r.left) / r.width);
  };
  const onUp = (e: React.PointerEvent) => {
    const s = startPt.current; startPt.current = null;
    if (!s || !eng.current) return;
    if (dragged.current) { dragged.current = false; eng.current.swipe(0, 0); return; }
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 24 || Math.abs(dy) > 24) { eng.current.swipe(dx, dy); return; }
    // tap: car → left/right half, temple → jump
    if (kind === "car") {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      eng.current.swipe(e.clientX < r.left + r.width / 2 ? -1 : 1, 0);
    } else {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      eng.current.swipe(e.clientX < r.left + r.width / 2 ? -1 : 1, 0);
    }
  };

  const rows = players.map((p) => ({ p, g: progs[p.id] })).sort((a, b) => (b.g?.score ?? 0) - (a.g?.score ?? 0));
  const allDone = players.every((p) => progs[p.id]?.done);
  const helpText = kind === "car"
    ? (hi ? "उँगली से गाड़ी खींचो, या बाएँ/दाएँ टैप करो" : "Drag the car with your finger, or tap left/right")
    : (hi ? "बाएँ/दाएँ टैप या स्वाइप · ऊपर=कूदो · नीचे=स्लाइड" : "Tap or swipe ◀ ▶ lanes · ▲ jump · ▼ slide");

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
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => { startPt.current = null; if (dragged.current) { dragged.current = false; eng.current?.swipe(0, 0); } }}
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
