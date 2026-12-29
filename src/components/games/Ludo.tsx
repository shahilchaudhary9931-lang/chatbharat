import { Ic } from "@/components/AppIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GamePlayer } from "./types";
import { sfx } from "./sfx";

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
  // animated token positions (walk square by square)
  const [shown, setShown] = useState<number[][]>(() => state.tokens.map((a) => a.slice()));
  const shownRef = useRef(shown); shownRef.current = shown;
  const animating = shown.some((a, pi) => a.some((p, ti) => p !== state.tokens[pi]?.[ti]));
  useEffect(() => {
    if (state.tokens.length !== shownRef.current.length) { setShown(state.tokens.map((a) => a.slice())); return; }
    const iv = setInterval(() => {
      let changed = false;
      const next = shownRef.current.map((a, pi) => a.map((p, ti) => {
        const t = state.tokens[pi][ti];
        if (p === t) return p;
        changed = true;
        if (t === -1) { sfx.capture(); return -1; }
        const np = p === -1 ? 0 : p + 1;
        if (np === 56 && t === 56) sfx.home(); else sfx.step();
        return np;
      }));
      if (!changed) { clearInterval(iv); return; }
      shownRef.current = next;
      setShown(next);
    }, 150);
    return () => clearInterval(iv);
  }, [state.tokens]);

  // dice: shake animation + sound on every device
  const [rolling, setRolling] = useState(false);
  const [face, setFace] = useState(0);
  useEffect(() => {
    if (state.dice == null) { return; }
    setRolling(true); sfx.dice();
    let n = 0;
    const iv = setInterval(() => {
      n++;
      setFace(1 + Math.floor(Math.random() * 6));
      if (n >= 9) { clearInterval(iv); setRolling(false); setFace(state.dice!); }
    }, 70);
    return () => clearInterval(iv);
  }, [state.dice]);
  const prevTurn = useRef(state.turn);
  useEffect(() => { if (prevTurn.current !== state.turn && state.turn === myIdx) sfx.turn(); prevTurn.current = state.turn; }, [state.turn, myIdx]);
  useEffect(() => { if (state.over) sfx.win(); }, [state.over]);

  const moves = useMemo(() => (myTurn && !animating && !rolling ? legal(state, myIdx) : []), [state, myTurn, myIdx, animating, rolling]);

  // roller has no legal move: pass the turn after a short pause
  useEffect(() => {
    if (!myTurn || state.dice == null || moves.length > 0 || animating || rolling) return;
    const t = setTimeout(() => {
      push({ ...state, dice: null, turn: nextTurn(state, state.turn), log: hi ? "कोई चाल नहीं" : "No move" });
    }, 1100);
    return () => clearTimeout(t);
  }, [myTurn, state, moves.length, push, hi, animating, rolling]);

  const roll = () => {
    if (!myTurn || state.dice != null || animating) return;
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
  shown.forEach((arr, pi) =>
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
  void rolling;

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

      <svg viewBox="-0.3 -0.3 15.6 15.6" className="rounded-2xl touch-manipulation" style={{ aspectRatio: "1", width: "min(100%, 66dvh)", filter: "saturate(1.4) contrast(1.05)", background: "linear-gradient(135deg,#7c4a1e,#4a2a0e)", boxShadow: "0 14px 30px #0006, inset 0 0 0 2px #d9a35a" }}>
        <defs>
          {COLORS.map((c, i) => (
            <radialGradient key={i} id={`pg${i}`} cx="0.35" cy="0.3" r="0.85">
              <stop offset="0" stopColor="#fff" />
              <stop offset="0.55" stopColor={c} />
              <stop offset="1" stopColor="#000" stopOpacity="0.55" />
            </radialGradient>
          ))}
          <linearGradient id="boardbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fffdf5" /><stop offset="1" stopColor="#f1e6c8" /></linearGradient>
        </defs>
        <rect x={0} y={0} width={15} height={15} fill="url(#boardbg)" />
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
        {[...drawn].sort((u, v) => u.y - v.y).map(({ pi, ti, x, y }) => {
          const ci = colorOf(n, pi);
          const color = COLORS[ci];
          const can = pi === myIdx && moves.includes(ti);
          return (
            <g key={`${pi}_${ti}`} onClick={() => move(ti)} style={{ cursor: can ? "pointer" : "default", transition: "transform .14s linear" }} transform={`translate(${x} ${y})`}>
              {can && <circle r={0.62} cy={0.05} fill="none" stroke={color} strokeWidth={0.1}><animate attributeName="r" values="0.5;0.72;0.5" dur="0.9s" repeatCount="indefinite" /></circle>}
              <ellipse cx={0.05} cy={0.3} rx={0.34} ry={0.11} fill="#000" opacity={0.3} />
              <path d="M-0.3 0.28 Q-0.3 0.18 -0.14 0.1 Q-0.1 -0.05 -0.08 -0.1 L0.08 -0.1 Q0.1 -0.05 0.14 0.1 Q0.3 0.18 0.3 0.28 Z" fill={`url(#pg${ci})`} stroke="#0003" strokeWidth={0.03} />
              <circle cy={-0.2} r={0.19} fill={`url(#pg${ci})`} stroke="#0003" strokeWidth={0.03} />
              <ellipse cx={-0.06} cy={-0.27} rx={0.06} ry={0.04} fill="#fff" opacity={0.8} />
            </g>
          );
        })}
      </svg>

      <div className="flex items-center gap-4">
        <button
          onClick={roll}
          disabled={!myTurn || state.dice != null || animating}
          className="relative w-20 h-20 press disabled:opacity-70"
          aria-label="Roll dice"
          style={{ perspective: 300 }}
        >
          <div
            className="w-full h-full rounded-2xl grid place-items-center"
            style={{
              background: "linear-gradient(145deg,#fff,#d8d8d8)",
              boxShadow: "0 8px 16px #0005, inset 0 -4px 6px #0002, inset 0 3px 4px #fff",
              transform: rolling ? `rotate(${(face * 47) % 360}deg) scale(1.08)` : "rotate(0deg)",
              transition: rolling ? "none" : "transform .25s ease",
            }}
          >
            {(rolling ? face : dieFace) ? <Pips n={rolling ? face : dieFace} /> : <Ic e="🎲" size={32} />}
          </div>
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

const PIPS: Record<number, number[]> = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};
function Pips({ n }: { n: number }) {
  return (
    <div className="grid grid-cols-3 grid-rows-3 gap-1.5 w-14 h-14">
      {Array.from({ length: 9 }).map((_, i) => (
        <div key={i} className="grid place-items-center">
          {PIPS[n]?.includes(i) && <div className="w-3.5 h-3.5 rounded-full" style={{ background: n === 1 ? "radial-gradient(#ef4444,#991b1b)" : "radial-gradient(#444,#000)", boxShadow: "inset 0 1px 2px #0008" }} />}
        </div>
      ))}
    </div>
  );
}
