import { useCallback, useEffect, useRef, useState } from "react";
import type { GamePlayer } from "./types";

const W = 600;
const CR = 14; // coin radius
const SR = 18; // striker radius
const PR = 27; // pocket radius
const POCKETS: [number, number][] = [[PR - 6, PR - 6], [W - PR + 6, PR - 6], [PR - 6, W - PR + 6], [W - PR + 6, W - PR + 6]];
const MAX_V = 30;

interface Coin { x: number; y: number; t: "w" | "b" | "q" }
export interface CarromState {
  coins: Coin[];
  scores: [number, number];
  turn: 0 | 1;
  phase: "aim" | "moving";
  shot: { x: number; vx: number; vy: number; id: number } | null;
  over: boolean;
  log: string;
  sid: number;
}

export function carromInit(): CarromState {
  const coins: Coin[] = [{ x: W / 2, y: W / 2, t: "q" }];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6;
    coins.push({ x: W / 2 + Math.cos(a) * 31, y: W / 2 + Math.sin(a) * 31, t: i % 2 ? "w" : "b" });
  }
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI * 2 * i) / 12 + 0.26;
    coins.push({ x: W / 2 + Math.cos(a) * 62, y: W / 2 + Math.sin(a) * 62, t: i % 2 ? "w" : "b" });
  }
  return { coins, scores: [0, 0], turn: 0, phase: "aim", shot: null, over: false, log: "", sid: 0 };
}

interface Body { x: number; y: number; vx: number; vy: number; r: number; m: number; t: "w" | "b" | "q" | "s"; out: boolean }

function stepBodies(bs: Body[]) {
  for (const b of bs) {
    if (b.out) continue;
    b.x += b.vx; b.y += b.vy;
    b.vx *= 0.989; b.vy *= 0.989;
    if (b.x < b.r) { b.x = b.r; b.vx = -b.vx * 0.82; }
    if (b.x > W - b.r) { b.x = W - b.r; b.vx = -b.vx * 0.82; }
    if (b.y < b.r) { b.y = b.r; b.vy = -b.vy * 0.82; }
    if (b.y > W - b.r) { b.y = W - b.r; b.vy = -b.vy * 0.82; }
    if (Math.abs(b.vx) + Math.abs(b.vy) < 0.05) { b.vx = 0; b.vy = 0; }
    for (const [px, py] of POCKETS) {
      const dx = b.x - px, dy = b.y - py;
      if (dx * dx + dy * dy < PR * PR) { b.out = true; b.vx = 0; b.vy = 0; break; }
    }
  }
  for (let i = 0; i < bs.length; i++) {
    const a = bs[i];
    if (a.out) continue;
    for (let j = i + 1; j < bs.length; j++) {
      const b = bs[j];
      if (b.out) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const min = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, ny = dy / d;
      const overlap = (min - d) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn > 0) continue;
      const imp = (-(1 + 0.9) * vn) / (1 / a.m + 1 / b.m);
      a.vx -= (imp * nx) / a.m; a.vy -= (imp * ny) / a.m;
      b.vx += (imp * nx) / b.m; b.vy += (imp * ny) / b.m;
    }
  }
}

function moving(bs: Body[]) {
  return bs.some((b) => !b.out && (b.vx !== 0 || b.vy !== 0));
}

const POINTS = { w: 20, b: 10, q: 50 } as const;

interface Props {
  me: string;
  players: GamePlayer[];
  state: CarromState;
  push: (s: CarromState) => void;
  hi: boolean;
}

export function Carrom({ me, players, state, push, hi }: Props) {
  const myIdx = players.findIndex((p) => p.id === me);
  const flip = myIdx === 1;
  const myTurn = myIdx === state.turn && state.phase === "aim" && !state.over;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bodies = useRef<Body[]>([]);
  const simId = useRef(-1);
  const [sx, setSx] = useState(W / 2);
  const aim = useRef<{ x: number; y: number } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const sxRef = useRef(sx);
  sxRef.current = sx;

  const baselineY = (turn: number) => (turn === 0 ? W - 80 : 80);

  // (re)build bodies whenever a new authoritative state arrives
  useEffect(() => {
    if (state.phase === "aim") {
      bodies.current = state.coins.map((c) => ({ x: c.x, y: c.y, vx: 0, vy: 0, r: CR, m: 1, t: c.t, out: false }));
      simId.current = -1;
    } else if (state.shot && simId.current !== state.shot.id) {
      simId.current = state.shot.id;
      const bs: Body[] = state.coins.map((c) => ({ x: c.x, y: c.y, vx: 0, vy: 0, r: CR, m: 1, t: c.t, out: false }));
      bs.push({ x: state.shot.x, y: baselineY(state.turn), vx: state.shot.vx, vy: state.shot.vy, r: SR, m: 2.2, t: "s", out: false });
      bodies.current = bs;
    }
  }, [state]);

  const finishShot = useCallback(() => {
    const s = stateRef.current;
    if (players[s.turn]?.id !== me) return; // only the shooter publishes the result
    const bs = bodies.current;
    const coins: Coin[] = [];
    let gain = 0, potted = 0, strikerOut = false;
    for (const b of bs) {
      if (b.t === "s") { strikerOut = b.out; continue; }
      if (b.out) { potted++; gain += POINTS[b.t]; } else coins.push({ x: b.x, y: b.y, t: b.t });
    }
    const scores: [number, number] = [s.scores[0], s.scores[1]];
    let log = "";
    if (strikerOut) { scores[s.turn] = Math.max(0, scores[s.turn] - 10); log = hi ? "स्ट्राइकर पॉकेट में −10" : "Striker pocketed −10"; }
    else if (potted) { scores[s.turn] += gain; log = `+${gain}`; }
    const over = coins.length === 0;
    const again = potted > 0 && !strikerOut && !over;
    push({ coins, scores, turn: over || again ? s.turn : ((1 - s.turn) as 0 | 1), phase: "aim", shot: null, over, log, sid: s.sid + 1 });
  }, [me, players, push, hi]);

  // render + simulate loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let finished = false;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      acc += Math.min(64, now - last);
      last = now;
      const s = stateRef.current;
      if (s.phase === "moving") {
        while (acc >= 16.67) {
          acc -= 16.67;
          if (!finished) {
            stepBodies(bodies.current);
            if (!moving(bodies.current)) { finished = true; finishShot(); }
          }
        }
      } else { acc = 0; finished = false; }
      draw();
    };
    const draw = () => {
      const cv = canvasRef.current;
      if (!cv) return;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      const s = stateRef.current;
      ctx.save();
      ctx.clearRect(0, 0, W, W);
      if (flip) { ctx.translate(W, W); ctx.rotate(Math.PI); }
      ctx.fillStyle = "#c58b4a"; ctx.fillRect(0, 0, W, W);
      ctx.fillStyle = "#e8c48a"; ctx.fillRect(14, 14, W - 28, W - 28);
      ctx.strokeStyle = "#7a4a1c"; ctx.lineWidth = 3; ctx.strokeRect(14, 14, W - 28, W - 28);
      ctx.beginPath(); ctx.arc(W / 2, W / 2, 80, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(W / 2, W / 2, 14, 0, Math.PI * 2); ctx.fillStyle = "#b91c1c"; ctx.fill();
      ctx.strokeStyle = "#7a4a1c"; ctx.lineWidth = 2;
      for (const y of [80, W - 80]) { ctx.beginPath(); ctx.moveTo(110, y); ctx.lineTo(W - 110, y); ctx.stroke(); }
      ctx.fillStyle = "#111";
      for (const [px, py] of POCKETS) { ctx.beginPath(); ctx.arc(px, py, PR, 0, Math.PI * 2); ctx.fill(); }
      const drawBody = (x: number, y: number, r: number, t: string) => {
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = t === "w" ? "#fff7e6" : t === "b" ? "#222" : t === "q" ? "#e11d48" : "#3b82f6";
        ctx.fill();
        ctx.strokeStyle = t === "s" ? "#fff" : "#00000055"; ctx.lineWidth = t === "s" ? 3 : 2; ctx.stroke();
        if (t === "s") { ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, Math.PI * 2); ctx.stroke(); }
      };
      const bs = bodies.current;
      if (s.phase === "aim") {
        for (const b of bs) if (!b.out) drawBody(b.x, b.y, b.r, b.t);
        const y = baselineY(s.turn);
        const x = myTurn ? sxRef.current : W / 2;
        drawBody(x, y, SR, "s");
        const a = aim.current;
        if (myTurn && a) {
          const dx = x - a.x, dy = y - a.y;
          const len = Math.min(150, Math.hypot(dx, dy));
          if (len > 4) {
            const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
            ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 4; ctx.setLineDash([10, 8]);
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ux * (60 + len * 2.2), y + uy * (60 + len * 2.2)); ctx.stroke();
            ctx.setLineDash([]); ctx.strokeStyle = "#ffffff99"; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - ux * len, y - uy * len); ctx.stroke();
          }
        }
      } else {
        for (const b of bs) if (!b.out) drawBody(b.x, b.y, b.r, b.t);
      }
      ctx.restore();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [flip, myTurn, finishShot]);

  const toLogical = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * W;
    let y = ((e.clientY - r.top) / r.height) * W;
    if (flip) { x = W - x; y = W - y; }
    return { x, y };
  };

  const onDown = (e: React.PointerEvent) => {
    if (!myTurn) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    aim.current = toLogical(e);
  };
  const onMove = (e: React.PointerEvent) => { if (aim.current) aim.current = toLogical(e); };
  const onUp = () => {
    const a = aim.current;
    aim.current = null;
    if (!a || !myTurn) return;
    const y = baselineY(state.turn);
    const dx = sxRef.current - a.x, dy = y - a.y;
    const d = Math.hypot(dx, dy);
    if (d < 12) return;
    const p = Math.min(150, d) / 150;
    const v = MAX_V * p * p * 0.6 + MAX_V * 0.4 * p;
    push({ ...state, phase: "moving", shot: { x: sxRef.current, vx: (dx / d) * v, vy: (dy / d) * v, id: state.sid + 1 }, log: "" });
  };

  const names = players.map((p) => p.name);
  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <div className="w-full max-w-md grid grid-cols-2 gap-2 text-sm">
        {[0, 1].map((i) => (
          <div key={i} className={"rounded-xl px-3 py-2 border-2 " + (state.turn === i && !state.over ? "border-primary bg-primary/15" : "border-border")}>
            <div className="truncate font-semibold">{names[i]}{players[i]?.id === me ? (hi ? " (आप)" : " (you)") : ""}</div>
            <div className="text-lg font-bold">{state.scores[i]}</div>
          </div>
        ))}
      </div>
      <canvas
        ref={canvasRef}
        width={W}
        height={W}
        className="w-full max-w-md rounded-xl shadow-lg touch-none select-none"
        style={{ aspectRatio: "1" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => { aim.current = null; }}
      />
      {myTurn && (
        <input type="range" min={110} max={W - 110} value={flip ? W - sx : sx} onChange={(e) => setSx(flip ? W - Number(e.target.value) : Number(e.target.value))} className="w-full max-w-md" aria-label="striker position" />
      )}
      <div className="text-sm text-center">
        {state.over ? (
          <b>🏆 {state.scores[0] === state.scores[1] ? (hi ? "बराबरी!" : "Draw!") : names[state.scores[0] > state.scores[1] ? 0 : 1]}</b>
        ) : myTurn ? (
          <b>{hi ? "स्लाइडर से स्ट्राइकर रखो, फिर पीछे खींचकर छोड़ो" : "Slide striker, then drag back & release"}</b>
        ) : state.phase === "moving" ? (
          <span>…</span>
        ) : (
          <span>{hi ? `${names[state.turn]} की बारी` : `${names[state.turn]}'s turn`}</span>
        )}
        {state.log && <div className="text-xs text-muted-foreground">{state.log}</div>}
      </div>
    </div>
  );
}
