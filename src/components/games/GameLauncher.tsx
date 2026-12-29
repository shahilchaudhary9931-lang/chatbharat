import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Ic } from "@/components/AppIcon";
import { supabase } from "@/integrations/supabase/client";
import { GAMES, type GameKind, type GamePlayer, type LiveGame, type RaceProg } from "./types";
import { Ludo, ludoInit, type LudoState } from "./Ludo";
import { Carrom, carromInit, type CarromState } from "./Carrom";
import { RaceGame } from "./RaceGame";
import { fetchScores, submitScore, type ScoreRow } from "./scores";

interface Table { game: GameKind; host: string; players: GamePlayer[] }

function Leaderboard({ room, game, myId, hi, tick }: { room: string; game: string; myId: string; hi: boolean; tick: number }) {
  const [rows, setRows] = useState<ScoreRow[] | null>(null);
  useEffect(() => {
    let on = true;
    void fetchScores(room, game).then((r) => on && setRows(r));
    return () => { on = false; };
  }, [room, game, tick]);
  const medals = ["🥇", "🥈", "🥉"];
  return (
    <div className="w-full rounded-2xl border border-border bg-card overflow-hidden">
      <div className="px-4 py-2.5 text-sm font-semibold border-b border-border bg-primary/10 flex items-center gap-2"><Ic e="🏆" /> {hi ? "दोस्तों में बेस्ट स्कोर" : "Best scores among friends"}</div>
      {rows === null ? (
        <div className="px-4 py-4 text-xs text-muted-foreground text-center">…</div>
      ) : rows.length === 0 ? (
        <div className="px-4 py-4 text-xs text-muted-foreground text-center">{hi ? "अभी कोई स्कोर नहीं — पहले बनो!" : "No scores yet — be the first!"}</div>
      ) : (
        <div className="divide-y divide-border">
          {rows.slice(0, 10).map((r, i) => (
            <div key={r.user_id} className={"flex items-center gap-3 px-4 py-2 text-sm " + (r.user_id === myId ? "bg-primary/10" : "")}>
              <span className="w-7 text-center text-lg">{medals[i] ?? i + 1}</span>
              <span className="flex-1 truncate">{r.name || "Player"}{r.user_id === myId ? (hi ? " (आप)" : " (you)") : ""}</span>
              <b className="tabular-nums">{r.best}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface Props {
  roomKey: string;
  myId: string;
  myName: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  hi: boolean;
}

export function GameLauncher({ roomKey, myId, myName, open, onOpenChange, hi }: Props) {
  const [table, setTable] = useState<Table | null>(null);
  const [live, setLive] = useState<LiveGame | null>(null);
  const [progs, setProgs] = useState<Record<string, RaceProg>>({});
  const [mounted, setMounted] = useState(false);
  const [hub, setHub] = useState(false);
  const chRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const tableRef = useRef(table); tableRef.current = table;
  const liveRef = useRef(live); liveRef.current = live;
  const progsRef = useRef(progs); progsRef.current = progs;
  const lastRep = useRef(0);
  const [lbTick, setLbTick] = useState(0);

  useEffect(() => setMounted(true), []);

  const send = useCallback((payload: Record<string, unknown>) => {
    void chRef.current?.send({ type: "broadcast", event: "g", payload });
  }, []);

  useEffect(() => {
    const ch = supabase.channel(`game-${roomKey}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "g" }, ({ payload }) => {
      const m = payload as Record<string, any>;
      switch (m.t) {
        case "table": setTable(m.table ?? null); break;
        case "join": {
          const t = tableRef.current;
          if (t && t.host === myId && !t.players.some((p) => p.id === m.p.id)) {
            const meta = GAMES.find((g) => g.kind === t.game)!;
            if (t.players.length < meta.max) {
              const nt = { ...t, players: [...t.players, m.p] };
              setTable(nt);
              send({ t: "table", table: nt });
            }
          }
          break;
        }
        case "unjoin": {
          const t = tableRef.current;
          if (t && t.host === myId) {
            const nt = { ...t, players: t.players.filter((p) => p.id !== m.id) };
            setTable(nt);
            send({ t: "table", table: nt });
          }
          break;
        }
        case "start": setLive(m.live); setTable(null); setProgs({}); break;
        case "state": {
          const l = liveRef.current;
          if (l && m.v > l.v) setLive({ ...l, data: m.data, v: m.v });
          break;
        }
        case "prog": setProgs((p) => ({ ...p, [m.id]: m.g })); break;
        case "stop": setLive(null); setTable(null); setProgs({}); break;
        case "sync":
          if (tableRef.current || liveRef.current) send({ t: "snap", table: tableRef.current, live: liveRef.current, progs: progsRef.current });
          break;
        case "snap":
          if (!liveRef.current && m.live) { setLive(m.live); setProgs(m.progs ?? {}); }
          else if (liveRef.current && m.live && m.live.v > liveRef.current.v && m.live.startAt === liveRef.current.startAt) setLive(m.live);
          if (!tableRef.current && !liveRef.current && m.table) setTable(m.table);
          break;
      }
    });
    ch.subscribe((status) => { if (status === "SUBSCRIBED") void ch.send({ type: "broadcast", event: "g", payload: { t: "sync" } }); });
    chRef.current = ch;
    return () => { chRef.current = null; void supabase.removeChannel(ch); };
  }, [roomKey, myId, send]);

  const me: GamePlayer = { id: myId, name: myName };
  const iAmIn = !!table?.players.some((p) => p.id === myId);
  const iPlay = !!live?.players.some((p) => p.id === myId);

  const pickGame = (kind: GameKind) => {
    if (liveRef.current) { setHub(false); return; }
    const t: Table = { game: kind, host: myId, players: [me] };
    setTable(t); setHub(false);
    send({ t: "table", table: t });
  };
  const join = () => { setTable((t) => (t ? { ...t, players: [...t.players, me] } : t)); send({ t: "join", p: me }); };
  const leave = () => { setTable((t) => (t ? { ...t, players: t.players.filter((p) => p.id !== myId) } : t)); send({ t: "unjoin", id: myId }); };
  const cancelTable = () => { setTable(null); send({ t: "table", table: null }); };

  const begin = (game: GameKind, players: GamePlayer[]) => {
    const meta = GAMES.find((g) => g.kind === game)!;
    const data = game === "ludo" ? ludoInit(players.length) : game === "carrom" ? carromInit() : null;
    const l: LiveGame = { game, players, seed: (Math.random() * 2 ** 31) | 0, startAt: Date.now(), data, v: 0 };
    void meta;
    setLive(l); setTable(null); setProgs({}); setHub(false);
    send({ t: "start", live: l });
  };
  const start = () => { if (table) begin(table.game, table.players); };
  const stop = () => { setLive(null); setTable(null); setProgs({}); send({ t: "stop" }); };

  const pushState = useCallback((data: unknown) => {
    const l = liveRef.current;
    if (!l) return;
    const v = l.v + 1;
    setLive({ ...l, data, v });
    send({ t: "state", data, v });
  }, [send]);

  const report = useCallback((dist: number, done: boolean, score: number) => {
    const g: RaceProg = { dist, done, score };
    setProgs((p) => ({ ...p, [myId]: g }));
    const now = Date.now();
    if (done || now - lastRep.current > 350) { lastRep.current = now; send({ t: "prog", id: myId, g }); }
    const lg = liveRef.current;
    if (done && lg) void submitScore(roomKey, lg.game, score, myName).then(() => setLbTick((x) => x + 1));
  }, [myId, send, roomKey, myName]);

  const banner = !open && mounted && (table || live) && createPortal(
    <button
      onClick={() => onOpenChange(true)}
      className="fixed left-3 right-3 top-16 z-[60] max-w-md mx-auto rounded-xl bg-primary text-primary-foreground text-sm font-semibold px-4 py-2.5 shadow-lg press flex items-center justify-between anim-fade"
    >
      <span className="flex items-center gap-2">
        <Ic e="🎮" /> {live
          ? (hi ? `${GAMES.find((g) => g.kind === live.game)?.titleHi} चालू है` : `${GAMES.find((g) => g.kind === live.game)?.title} is on`)
          : (hi ? `${GAMES.find((g) => g.kind === table!.game)?.titleHi} खेलने आओ` : `Join ${GAMES.find((g) => g.kind === table!.game)?.title}`)}
      </span>
      <span>{iPlay || iAmIn ? (hi ? "खोलें" : "Open") : (hi ? "जुड़ें" : "Join")} ›</span>
    </button>,
    document.body,
  );

  // Back: game screen -> game collection -> close. Also wired to the phone's back button.
  const hubRef = useRef(hub); hubRef.current = hub;
  const inGameRef = useRef(false); inGameRef.current = !!(live || table);
  const goBack = useCallback(() => {
    if (inGameRef.current && !hubRef.current) setHub(true);
    else { setHub(false); onOpenChange(false); }
  }, [onOpenChange]);
  const goBackRef = useRef(goBack); goBackRef.current = goBack;
  useEffect(() => {
    if (!open) return;
    window.history.pushState({ gameOverlay: true }, "");
    const onPop = () => {
      const leaving = !(inGameRef.current && !hubRef.current);
      goBackRef.current();
      if (!leaving) window.history.pushState({ gameOverlay: true }, "");
      else listening = false;
    };
    let listening = true;
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (listening && window.history.state?.gameOverlay) window.history.back();
    };
  }, [open]);

  const showPicker = hub || (!live && !table);
  const meta = live ? GAMES.find((g) => g.kind === live.game)! : table ? GAMES.find((g) => g.kind === table.game)! : null;

  const overlay = open && mounted && createPortal(
    <div className="fixed inset-0 z-[80] bg-background flex flex-col anim-fade" data-game-overlay>
      <div className="flex items-center gap-2 px-3 py-3 border-b border-border">
        <button onClick={goBack} className="p-2 -ml-1 rounded-full hover:bg-muted press" aria-label="back"><Ic e="←" size={20} /></button>
        <div className="font-semibold flex-1 flex items-center gap-2"><Ic e="🎮" size={20} /> {meta ? (hi ? meta.titleHi : meta.title) : (hi ? "गेम्स" : "Games")}</div>
        {live && <button onClick={stop} className="text-xs px-3 py-1.5 rounded-full border border-destructive text-destructive press">{hi ? "गेम बंद" : "End game"}</button>}
      </div>
      <div className={"flex-1 overflow-y-auto flex flex-col items-center " + (live && (live.game === "ludo" || live.game === "carrom") ? "px-1 py-2" : "px-4 py-4")}>
        {showPicker && (
          <div className="w-full max-w-md grid grid-cols-2 gap-3">
            {GAMES.map((g) => (
              <button key={g.kind} onClick={() => pickGame(g.kind)} className="rounded-2xl border border-border bg-card text-left press shadow-sm overflow-hidden">
                {g.poster ? <img src={g.poster} alt="" loading="lazy" className="w-full aspect-square object-cover" /> : <div className="p-4 pb-0"><Ic e={g.emoji} size={48} /></div>}
                <div className="p-3 pt-2">
                  <div className="font-semibold flex items-center gap-2"><Ic e={g.emoji} size={20} className="text-primary shrink-0" /> {hi ? g.titleHi : g.title}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{g.desc}</div>
                </div>
              </button>
            ))}
            {(live || table) && (
              <button onClick={() => setHub(false)} className="col-span-2 py-3 rounded-full bg-primary text-primary-foreground font-semibold press">
                <span className="inline-flex items-center gap-2"><Ic e="▶" size={16} /> {hi ? "चालू गेम पर वापस जाएँ" : "Back to current game"}</span>
              </button>
            )}
            <div className="col-span-2 text-xs text-center text-muted-foreground mt-2">
              {hi ? "गेम चुनो, दोस्त \"जुड़ें\" दबाएँगे, फिर शुरू करो" : "Pick a game, friends tap Join, then start"}
            </div>
          </div>
        )}
        {!showPicker && !live && table && meta && (
          <div className="w-full max-w-md flex flex-col items-center gap-4">
            {meta.poster ? <img src={meta.poster} alt="" className="w-full max-w-xs aspect-square object-cover rounded-2xl shadow-lg" /> : <Ic e={meta.emoji} size={64} />}
            <div className="text-sm text-muted-foreground">{meta.min === meta.max ? `${meta.max}` : `${meta.min}–${meta.max}`} {hi ? "खिलाड़ी" : "players"}</div>
            <div className="w-full rounded-xl border border-border divide-y divide-border bg-card">
              {table.players.map((p) => (
                <div key={p.id} className="px-4 py-2.5 text-sm flex items-center justify-between">
                  <span>{p.name}{p.id === myId ? (hi ? " (आप)" : " (you)") : ""}</span>
                  {p.id === table.host && <span className="text-xs text-muted-foreground">host</span>}
                </div>
              ))}
            </div>
            {meta.race && <Leaderboard room={roomKey} game={table.game} myId={myId} hi={hi} tick={lbTick} />}
            {table.host === myId ? (
              <>
                <button
                  onClick={start}
                  disabled={table.players.length < meta.min}
                  className="w-full py-3 rounded-full bg-primary text-primary-foreground font-semibold press disabled:opacity-50"
                >
                  {table.players.length < meta.min ? (hi ? "दोस्तों का इंतज़ार…" : "Waiting for friends…") : (hi ? "शुरू करें" : "Start game")}
                </button>
                <button onClick={cancelTable} className="text-sm text-muted-foreground press">{hi ? "रद्द करें" : "Cancel"}</button>
              </>
            ) : iAmIn ? (
              <>
                <div className="text-sm text-muted-foreground">{hi ? "host के शुरू करने का इंतज़ार…" : "Waiting for the host to start…"}</div>
                <button onClick={leave} className="text-sm text-muted-foreground press">{hi ? "बाहर निकलें" : "Leave"}</button>
              </>
            ) : (
              <button
                onClick={join}
                disabled={table.players.length >= meta.max}
                className="w-full py-3 rounded-full bg-primary text-primary-foreground font-semibold press disabled:opacity-50"
              >
                {table.players.length >= meta.max ? (hi ? "टेबल भरी है" : "Table is full") : (hi ? "जुड़ें" : "Join")}
              </button>
            )}
          </div>
        )}
        {!showPicker && live && !iPlay && <div className="text-sm text-muted-foreground mb-3 flex items-center gap-2"><Ic e="👀" size={16} /> {hi ? "आप देख रहे हैं" : "You are watching"}</div>}
        {!showPicker && live && live.game === "ludo" && <Ludo me={myId} players={live.players} state={live.data as LudoState} push={pushState} hi={hi} />}
        {!showPicker && live && live.game === "carrom" && <Carrom me={myId} players={live.players} state={live.data as CarromState} push={pushState} hi={hi} />}
        {!showPicker && live && (live.game === "car" || live.game === "temple") && (
          iPlay ? (
            <RaceGame
              kind={live.game}
              seed={live.seed}
              me={myId}
              players={live.players}
              progs={progs}
              report={report}
              hi={hi}
              onExit={goBack}
              onRematch={live.players[0]?.id === myId ? () => begin(live.game, live.players) : undefined}
            />
          ) : (
            <div className="w-full max-w-xs rounded-xl border border-border bg-card divide-y divide-border">
              {live.players.map((p) => (
                <div key={p.id} className="flex justify-between px-3 py-2 text-sm"><span>{p.name}</span><b>{progs[p.id]?.score ?? 0}</b></div>
              ))}
            </div>
          )
        )}
        {!showPicker && live && (live.game === "car" || live.game === "temple") && iPlay && (
          <div className="w-full max-w-xs mt-3"><Leaderboard room={roomKey} game={live.game} myId={myId} hi={hi} tick={lbTick} /></div>
        )}
      </div>
    </div>,
    document.body,
  );

  return (
    <>
      {banner}
      {overlay}
    </>
  );
}
