import { useEffect, useMemo } from "react";
import type { GamePlayer } from "./types";

// Colours: 0 red, 1 green, 2 yellow, 3 blue (clockwise from top-left)
const COLORS = ["#ef4444", "#22c55e", "#eab308", "#3b82f6"];
const SEATS: Record<number, number[]> = { 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] };
const START = [0, 13, 26, 39];
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const FINISH = 56;

const TRACK: [number, number][] = [];
(() => {
  const add = (c: number, r: number) => TRACK.push([c, r]);
  for (let c = 1; c <= 5; c++) add(c, 6);
  for (let r = 5; r >= 0; r--) add(6, r);
  add(7, 0); add(8, 0);
  for (let r = 1; r <= 5; r++) add(8, r);
  for (let c = 9; c <= 14; c++) add(c, 6);
  add(14, 7); add(14, 8);
  for (let c = 13; c >= 9; c--) add(c, 8);
  for (let r = 9; r <= 14; r++) add(8, r);
  add(7, 14); add(6, 14);
  for (let r = 13; r >= 9; r--) add(6, r);
  for (let c = 5; c >= 0; c--) add(c, 8);
  add(0, 7); add(0, 6);
})();

const LANES: [number, number][][] = [
  [1, 2, 3, 4, 5, 6].map((c) => [c, 7] as [number, number]),
  [1, 2, 3, 4, 5, 6].map((r) => [7, r] as [number, number]),
  [13, 12, 11, 10, 9, 8].map((c) => [c, 7] as [number, number]),
  [13, 12, 11, 10, 9, 8].map((r) => [7, r] as [number, number]),
];
const YARD_ORIGIN: [number, number][] = [[0, 0], [9, 0], [9, 9], [0, 9]];
const YARD_SLOTS: [number, number][] = [[2, 2], [4, 2], [2, 4], [4, 4]];

export interface LudoState {
  tokens: number[][]; // per player index, 4 tokens: -1 yard, 0..56
  turn: number;
  dice: number | null;
  winners: number[]; // player indexes in finishing order
  log: string;
  over: boolean;
}

export function ludoInit(n: number): LudoState {
  return { tokens: Array.from({ length: n }, () => [-1, -1, -1, -1]), turn: 0, dice: null, winners: [], log: "", over: false };
}

function colorOf(n: number, pi: number) { return SEATS[Math.min(4, Math.max(2, n))][pi]; }
function absIdx(color: number, pos: number) { return (START[color] + pos) % 52; }

function cellOf(n: number, pi: number, ti: number, pos: number): [number, number] {
  const color = colorOf(n, pi);
  if (pos < 0) {
    const o = YARD_ORIGIN[color];
    const s = YARD_SLOTS[ti];
    return [o[0] + s[0], o[1] + s[1]];
  }
  if (pos <= 50) { const [c, r] = TRACK[absIdx(color, pos)]; return [c + 0.5, r + 0.5]; }
  const [c, r] = LANES[color][pos - 51];
  return [c + 0.5, r + 0.5];
}

function legal(s: LudoState, pi: number): number[] {
  if (s.dice == null) return [];
  const out: number[] = [];
  s.tokens[pi].forEach((p, i) => {
    if (p === FINISH) return;
    if (p === -1) { if (s.dice === 6) out.push(i); return; }
    if (p + s.dice! <= FINISH) out.push(i);
  });
  return out;
}

function nextTurn(s: LudoState, from: number): number {
  const n = s.tokens.length;
  for (let k = 1; k <= n; k++) {
    const t = (from + k) % n;
    if (!s.winners.includes(t)) return t;
  }
  return from;
}

interface Props {
  me: string;
  players: GamePlayer[];
  state: LudoState;
  push: (s: LudoState) => void;
  hi: boolean;
}

export function Ludo({ me, players, state, push, hi }: Props) {
  const n = players.length;
  const myIdx = players.findIndex((p) => p.id === me);
  const myTurn = myIdx === state.turn && !state.over;
  const moves = useMemo(() => (myTurn ? legal(state, myIdx) : []), [state, myTurn, myIdx]);

  // roller has no legal move: pass the turn after a short pause
  useEffect(() => {
    if (!myTurn || state.dice == null || moves.length > 0) return;
    const t = setTimeout(() => {
      push({ ...state, dice: null, turn: nextTurn(state, state.turn), log: hi ? "कोई चाल नहीं" : "No move" });
    }, 1100);
    return () => clearTimeout(t);
  }, [myTurn, state, moves.length, push, hi]);

  const roll = () => {
    if (!myTurn || state.dice != null) return;
    const d = 1 + Math.floor(Math.random() * 6);
    push({ ...state, dice: d, log: "" });
  };

  const move = (ti: number) => {
    if (!myTurn || !moves.includes(ti) || state.dice == null) return;
    const d = state.dice;
    const tokens = state.tokens.map((a) => a.slice());
    const cur = tokens[myIdx][ti];
    const np = cur === -1 ? 0 : cur + d;
    tokens[myIdx][ti] = np;
    let captured = false;
    if (np <= 50) {
      const ab = absIdx(colorOf(n, myIdx), np);
      if (!SAFE.has(ab)) {
        for (let o = 0; o < n; o++) {
          if (o === myIdx) continue;
          const oc = colorOf(n, o);
          tokens[o] = tokens[o].map((p) => {
            if (p >= 0 && p <= 50 && absIdx(oc, p) === ab) { captured = true; return -1; }
            return p;
          });
        }
      }
    }
    const finished = np === FINISH;
    let winners = state.winners;
    if (tokens[myIdx].every((p) => p === FINISH)) winners = [...winners, myIdx];
    const remaining = n - winners.length;
    const over = n === 2 ? winners.length >= 1 : remaining <= 1;
    if (over && remaining === 1) {
      const last = Array.from({ length: n }, (_, i) => i).find((i) => !winners.includes(i));
      if (last != null) winners = [...winners, last];
    }
    const extra = (d === 6 || captured || finished) && !winners.includes(myIdx);
    push({
      tokens,
      winners,
      over,
      dice: null,
      turn: over ? state.turn : extra ? myIdx : nextTurn({ ...state, winners }, myIdx),
      log: captured ? (hi ? "💥 गोटी कटी!" : "💥 Captured!") : "",
    });
  };

  // draw order: tokens sharing a cell are offset a bit
  const drawn: { pi: number; ti: number; x: number; y: number }[] = [];
  const seen = new Map<string, number>();
  state.tokens.forEach((arr, pi) =>
    arr.forEach((pos, ti) => {
      const [x, y] = cellOf(n, pi, ti, pos);
      const key = `${x}_${y}`;
      const k = seen.get(key) ?? 0;
      seen.set(key, k + 1);
      const off = pos < 0 ? 0 : k * 0.16;
      drawn.push({ pi, ti, x: x + off - (pos < 0 ? 0 : 0.0), y: y - off });
    }),
  );

  const turnName = players[state.turn]?.name ?? "";
  const dieFace = state.dice ?? 0;

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <div className="w-full max-w-md flex flex-wrap gap-2 justify-center">
        {players.map((p, i) => (
          <div
            key={p.id}
            className="px-3 py-1 rounded-full text-xs font-semibold border-2"
            style={{
              borderColor: COLORS[colorOf(n, i)],
              background: state.turn === i && !state.over ? COLORS[colorOf(n, i)] : "transparent",
              color: state.turn === i && !state.over ? "#fff" : "inherit",
            }}
          >
            {p.name}{p.id === me ? (hi ? " (आप)" : " (you)") : ""}
            {state.winners.includes(i) ? ` 🏆${state.winners.indexOf(i) + 1}` : ""}
          </div>
        ))}
      </div>

      <svg viewBox="0 0 15 15" className="w-full max-w-md rounded-xl shadow-lg bg-white touch-manipulation" style={{ aspectRatio: "1" }}>
        {YARD_ORIGIN.map((o, c) => (
          <g key={c}>
            <rect x={o[0]} y={o[1]} width={6} height={6} fill={COLORS[c]} opacity={SEATS[Math.max(2, n)].includes(c) ? 1 : 0.25} />
            <rect x={o[0] + 1} y={o[1] + 1} width={4} height={4} rx={0.6} fill="#fff" />
          </g>
        ))}
        {TRACK.map(([c, r], i) => {
          const startOf = START.indexOf(i);
          return (
            <g key={i}>
              <rect x={c} y={r} width={1} height={1} fill={startOf >= 0 ? COLORS[startOf] : "#fff"} stroke="#9ca3af" strokeWidth={0.04} />
              {SAFE.has(i) && startOf < 0 && <text x={c + 0.5} y={r + 0.72} fontSize={0.7} textAnchor="middle" fill="#9ca3af">★</text>}
            </g>
          );
        })}
        {LANES.map((lane, c) => lane.map(([cc, r], i) => (
          <rect key={`${c}_${i}`} x={cc} y={r} width={1} height={1} fill={COLORS[c]} opacity={i === 5 ? 1 : 0.55} stroke="#9ca3af" strokeWidth={0.04} />
        )))}
        <polygon points="6,6 9,6 7.5,7.5" fill={COLORS[1]} />
        <polygon points="9,6 9,9 7.5,7.5" fill={COLORS[2]} />
        <polygon points="6,9 9,9 7.5,7.5" fill={COLORS[3]} />
        <polygon points="6,6 6,9 7.5,7.5" fill={COLORS[0]} />
        {drawn.map(({ pi, ti, x, y }) => {
          const color = COLORS[colorOf(n, pi)];
          const can = pi === myIdx && moves.includes(ti);
          return (
            <g key={`${pi}_${ti}`} onClick={() => move(ti)} style={{ cursor: can ? "pointer" : "default", transition: "transform .35s ease" }} transform={`translate(${x} ${y})`}>
              {can && <circle r={0.62} fill="none" stroke={color} strokeWidth={0.1}><animate attributeName="r" values="0.5;0.72;0.5" dur="0.9s" repeatCount="indefinite" /></circle>}
              <circle r={0.4} fill={color} stroke="#fff" strokeWidth={0.1} />
              <circle r={0.16} fill="#fff" opacity={0.7} />
            </g>
          );
        })}
      </svg>

      <div className="flex items-center gap-4">
        <button
          onClick={roll}
          disabled={!myTurn || state.dice != null}
          className="w-20 h-20 rounded-2xl bg-card border-2 border-border shadow-lg grid place-items-center text-4xl font-bold press disabled:opacity-60"
          aria-label="Roll dice"
        >
          {dieFace ? ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"][dieFace] : "🎲"}
        </button>
        <div className="text-sm max-w-[11rem]">
          {state.over ? (
            <b>🏆 {players[state.winners[0]]?.name}</b>
          ) : myTurn ? (
            <b>{state.dice == null ? (hi ? "पासा फेंको!" : "Roll the dice!") : moves.length ? (hi ? "गोटी चुनो" : "Tap a token") : (hi ? "कोई चाल नहीं…" : "No move…")}</b>
          ) : (
            <span>{hi ? `${turnName} की बारी` : `${turnName}'s turn`}</span>
          )}
          {state.log && <div className="text-xs text-muted-foreground mt-0.5">{state.log}</div>}
        </div>
      </div>
    </div>
  );
}
