import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Story editor (runs fully inside the phone's browser, nothing is uploaded until you post):
 * photos: crop/rotate, text, draw, stickers & emojis.
 * videos: the same plus cut (trim), speed and volume. Video is re-recorded in real time when you tap Done.
 */

type Tool = "cut" | "speed" | "volume" | "crop" | "text" | "draw" | "stickers";
type Aspect = "orig" | "1:1" | "4:5" | "9:16" | "16:9";
interface Item { id: number; text: string; color: string; size: number; x: number; y: number; bg: string | null }
interface Stroke { color: string; w: number; pts: [number, number][] }

const COLORS = ["#ffffff", "#000000", "#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#00c7be", "#007aff", "#af52de", "#ff2d92"];
const ASPECTS: { k: Aspect; label: string; r?: number }[] = [
  { k: "orig", label: "Original" },
  { k: "1:1", label: "1:1", r: 1 },
  { k: "4:5", label: "4:5", r: 4 / 5 },
  { k: "9:16", label: "9:16", r: 9 / 16 },
  { k: "16:9", label: "16:9", r: 16 / 9 },
];
const EMOJIS = "😀😂🥹😍😎🥳🤩😭😡🤔🙏👍👏🙌💪🔥✨💯❤️💙💜🎉🎂🎁🌹🌸☀️🌙⭐⚡🌈☕🍕🎵🎶📸✈️🏆💰🚀😴🤝👀🙈😘🤗".match(/\p{Extended_Pictographic}(\uFE0F)?/gu) ?? [];
const BADGES = [
  { t: "WOW!", bg: "#ff2d92", c: "#ffffff" },
  { t: "LOL 😂", bg: "#ffcc00", c: "#000000" },
  { t: "LOVE ❤️", bg: "#ff3b30", c: "#ffffff" },
  { t: "GOOD MORNING ☀️", bg: "#ff9500", c: "#ffffff" },
  { t: "GOOD NIGHT 🌙", bg: "#5856d6", c: "#ffffff" },
  { t: "FIRE 🔥", bg: "#000000", c: "#ff9500" },
];

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export function StoryEditor({ file, hi, onCancel, onDone }: {
  file: File;
  hi: boolean;
  onCancel: () => void;
  onDone: (edited: File) => void;
}) {
  const isVideo = file.type.startsWith("video/");
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const [tool, setTool] = useState<Tool | null>(null);
  const [ready, setReady] = useState(false);
  const [src, setSrc] = useState({ w: 0, h: 0 });
  const mediaRef = useRef<HTMLImageElement | HTMLVideoElement | null>(null);

  // geometry
  const [rot, setRot] = useState(0);
  const [aspect, setAspect] = useState<Aspect>("orig");
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 }); // relative to canvas width/height

  // overlays
  const [items, setItems] = useState<Item[]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [textColor, setTextColor] = useState("#ffffff");
  const [brushColor, setBrushColor] = useState("#ff3b30");
  const [brush, setBrush] = useState(0.008);
  const idRef = useRef(1);

  // video
  const [dur, setDur] = useState(0);
  const [trim, setTrim] = useState<[number, number]>([0, 0]);
  const [speed, setSpeed] = useState(1);
  const [vol, setVol] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState("");
  const exporting = useRef(false);
  const audioRef = useRef<{ ac: AudioContext; gain: GainNode; dest: MediaStreamAudioDestinationNode } | null>(null);

  // ---------- derived geometry ----------
  const rotated = rot % 180 !== 0;
  const swr = rotated ? src.h : src.w;
  const shr = rotated ? src.w : src.h;
  const ratio = (() => {
    const a = ASPECTS.find((x) => x.k === aspect);
    return a?.r ?? (swr && shr ? swr / shr : 1);
  })();

  const maxOff = useCallback((z: number) => {
    if (!swr || !shr) return { x: 0, y: 0 };
    const base = Math.max(ratio / swr, 1 / shr);
    const k = base * z;
    return { x: Math.max(0, (swr * k - ratio) / 2) / ratio, y: Math.max(0, (shr * k - 1) / 2) };
  }, [swr, shr, ratio]);

  const clampOff = useCallback((o: { x: number; y: number }, z: number) => {
    const m = maxOff(z);
    return { x: Math.max(-m.x, Math.min(m.x, o.x)), y: Math.max(-m.y, Math.min(m.y, o.y)) };
  }, [maxOff]);

  useEffect(() => { setOff((o) => clampOff(o, zoom)); }, [ratio, rot, zoom, clampOff]);

  // preview box size
  const [vp, setVp] = useState({ w: 360, h: 640 });
  useEffect(() => {
    const f = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    f();
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  const availW = Math.min(vp.w, 520) - 16;
  const availH = Math.max(160, vp.h - 330);
  const dispW = Math.min(availW, availH * ratio);
  const dispH = dispW / ratio;

  // ---------- drawing ----------
  const drawBase = (ctx: CanvasRenderingContext2D, W: number, H: number) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    const el = mediaRef.current;
    if (!el || !src.w) return;
    if (el instanceof HTMLVideoElement && el.readyState < 2) return;
    const base = Math.max(W / swr, H / shr);
    const k = base * zoom;
    ctx.save();
    ctx.translate(W / 2 + off.x * W, H / 2 + off.y * H);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.scale(k, k);
    ctx.drawImage(el, -src.w / 2, -src.h / 2, src.w, src.h);
    ctx.restore();
  };

  const drawStrokes = (ctx: CanvasRenderingContext2D, W: number, H: number) => {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of strokes) {
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = s.w * H;
      if (s.pts.length === 1) {
        ctx.beginPath();
        ctx.arc(s.pts[0][0] * W, s.pts[0][1] * H, (s.w * H) / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
      ctx.stroke();
    }
  };

  const drawItems = (ctx: CanvasRenderingContext2D, W: number, H: number) => {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const it of items) {
      const fs = it.size * H;
      ctx.font = `700 ${fs}px sans-serif`;
      const cx = it.x * W;
      const cy = it.y * H;
      if (it.bg) {
        const w = ctx.measureText(it.text).width + fs * 0.9;
        const h = fs * 1.5;
        ctx.fillStyle = it.bg;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, cy - h / 2, w, h, fs * 0.5);
        ctx.fill();
      } else {
        ctx.shadowColor = "rgba(0,0,0,.6)";
        ctx.shadowBlur = fs * 0.12;
        ctx.shadowOffsetY = fs * 0.04;
      }
      ctx.fillStyle = it.color;
      ctx.fillText(it.text, cx, cy + fs * 0.04);
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
  };

  const previewRef = useRef<HTMLCanvasElement>(null);
  const draw = () => {
    const c = previewRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    drawBase(ctx, c.width, c.height);
    drawStrokes(ctx, c.width, c.height);
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;

  // render loop (keeps video frames fresh; also redraws after any edit)
  useEffect(() => {
    let raf = 0;
    let lastNow = 0;
    const loop = (ts: number) => {
      drawRef.current();
      const el = mediaRef.current;
      if (el instanceof HTMLVideoElement) {
        if (ts - lastNow > 250) { lastNow = ts; setNow(el.currentTime); } // re-render only a few times a second
        if (!exporting.current && !el.paused && el.currentTime >= trimRef.current[1]) el.currentTime = trimRef.current[0];
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const trimRef = useRef<[number, number]>([0, 0]);
  trimRef.current = trim;

  const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const pw = Math.max(2, Math.round(dispW * dpr));
  const ph = Math.max(2, Math.round(dispH * dpr));

  // ---------- load media ----------
  useEffect(() => {
    let cancelled = false;
    if (isVideo) {
      const v = document.createElement("video");
      v.src = url;
      v.playsInline = true;
      v.preload = "auto";
      v.onloadedmetadata = () => {
        if (cancelled) return;
        mediaRef.current = v;
        setSrc({ w: v.videoWidth, h: v.videoHeight });
        setDur(v.duration);
        setTrim([0, Math.min(v.duration, 60)]);
        v.currentTime = 0.01;
      };
      v.onloadeddata = () => !cancelled && setReady(true);
      v.onplay = () => setPlaying(true);
      v.onpause = () => setPlaying(false);
      v.load();
      mediaRef.current = v;
      return () => { cancelled = true; v.pause(); v.removeAttribute("src"); v.load(); };
    }
    const im = new Image();
    im.onload = () => {
      if (cancelled) return;
      mediaRef.current = im;
      setSrc({ w: im.naturalWidth, h: im.naturalHeight });
      setReady(true);
    };
    im.onerror = () => !cancelled && setErr(hi ? "फ़ाइल नहीं खुली" : "Couldn't open this file");
    im.src = url;
    return () => { cancelled = true; };
  }, [url, isVideo, hi]);

  // video preview controls
  useEffect(() => {
    const v = mediaRef.current;
    if (v instanceof HTMLVideoElement) {
      v.playbackRate = speed;
      v.volume = vol;
      v.muted = vol === 0;
    }
  }, [speed, vol, ready]);

  const togglePlay = () => {
    const v = mediaRef.current;
    if (!(v instanceof HTMLVideoElement)) return;
    if (v.paused) {
      if (v.currentTime < trim[0] || v.currentTime >= trim[1] - 0.05) v.currentTime = trim[0];
      void v.play();
    } else v.pause();
  };

  // ---------- pointer handling on preview ----------
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: "item" | "pan" | "draw"; id?: number; sx: number; sy: number; ox: number; oy: number } | null>(null);

  const rel = (e: React.PointerEvent) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const onBoxDown = (e: React.PointerEvent) => {
    if (tool === "draw") {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const p = rel(e);
      setStrokes((s) => [...s, { color: brushColor, w: brush, pts: [[p.x, p.y]] }]);
      drag.current = { kind: "draw", sx: 0, sy: 0, ox: 0, oy: 0 };
    } else if (tool === "crop") {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, ox: off.x, oy: off.y };
    } else {
      setSel(null);
    }
  };
  const onBoxMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "draw") {
      const p = rel(e);
      setStrokes((s) => {
        if (!s.length) return s;
        const last = s[s.length - 1];
        return [...s.slice(0, -1), { ...last, pts: [...last.pts, [p.x, p.y] as [number, number]] }];
      });
    } else if (d.kind === "pan") {
      const r = boxRef.current!.getBoundingClientRect();
      setOff(clampOff({ x: d.ox + (e.clientX - d.sx) / r.width, y: d.oy + (e.clientY - d.sy) / r.height }, zoom));
    } else if (d.kind === "item" && d.id != null) {
      const p = rel(e);
      setItems((arr) => arr.map((it) => (it.id === d.id ? { ...it, x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) } : it)));
    }
  };
  const onBoxUp = () => { drag.current = null; };

  const onItemDown = (e: React.PointerEvent, id: number) => {
    if (tool === "draw" || tool === "crop") return;
    e.stopPropagation();
    (e.currentTarget.parentElement as HTMLElement).setPointerCapture?.(e.pointerId);
    setSel(id);
    drag.current = { kind: "item", id, sx: 0, sy: 0, ox: 0, oy: 0 };
  };

  // ---------- item helpers ----------
  const selItem = items.find((i) => i.id === sel) ?? null;
  const addItem = (text: string, extra: Partial<Item> = {}) => {
    const id = idRef.current++;
    setItems((a) => [...a, { id, text, color: textColor, size: 0.07, x: 0.5, y: 0.5, bg: null, ...extra }]);
    setSel(id);
  };
  const patchSel = (p: Partial<Item>) => setItems((a) => a.map((i) => (i.id === sel ? { ...i, ...p } : i)));
  const delSel = () => { setItems((a) => a.filter((i) => i.id !== sel)); setSel(null); };

  // ---------- export ----------
  const outSize = (long: number) => {
    const W = ratio >= 1 ? long : Math.round(long * ratio);
    const H = ratio >= 1 ? Math.round(long / ratio) : long;
    return { W: even(W), H: even(H) };
  };

  const dirty =
    aspect !== "orig" || rot !== 0 || zoom !== 1 || off.x !== 0 || off.y !== 0 || items.length > 0 || strokes.length > 0 ||
    (isVideo && (trim[0] > 0.05 || trim[1] < dur - 0.05 || speed !== 1 || vol !== 1));

  const exportImage = async (): Promise<File> => {
    const { W, H } = outSize(1080);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d")!;
    drawBase(ctx, W, H);
    drawStrokes(ctx, W, H);
    drawItems(ctx, W, H);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    if (!blob) throw new Error("blob");
    return new File([blob], "story.jpg", { type: "image/jpeg" });
  };

  const exportVideo = async (): Promise<File> => {
    const v = mediaRef.current as HTMLVideoElement;
    if (typeof MediaRecorder === "undefined") throw new Error("no recorder");
    const { W, H } = outSize(720);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d")!;
    const stream = c.captureStream(30);

    // audio through a gain node so the volume setting is baked in
    try {
      if (!audioRef.current) {
        const ac = new AudioContext();
        const source = ac.createMediaElementSource(v);
        const gain = ac.createGain();
        const dest = ac.createMediaStreamDestination();
        source.connect(gain);
        gain.connect(dest);
        audioRef.current = { ac, gain, dest };
      }
      await audioRef.current.ac.resume();
      audioRef.current.gain.gain.value = vol;
      audioRef.current.dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch { /* export without sound if the browser refuses */ }

    const mimes = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const mime = mimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 3_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>((r) => { rec.onstop = () => r(); });

    exporting.current = true;
    v.pause();
    await new Promise<void>((r) => { v.onseeked = () => r(); v.currentTime = trim[0]; });
    v.onseeked = null;
    v.muted = false;
    v.volume = 1;
    v.playbackRate = speed;
    rec.start(250);
    await v.play();
    await new Promise<void>((resolve) => {
      const tick = () => {
        drawBase(ctx, W, H);
        drawStrokes(ctx, W, H);
        drawItems(ctx, W, H);
        setProgress(Math.min(1, (v.currentTime - trim[0]) / Math.max(0.1, trim[1] - trim[0])));
        if (v.currentTime >= trim[1] - 0.04 || v.ended) resolve();
        else requestAnimationFrame(tick);
      };
      tick();
    });
    v.pause();
    rec.stop();
    await stopped;
    exporting.current = false;
    stream.getTracks().forEach((t) => t.stop());
    const type = (rec.mimeType || mime || "video/webm").split(";")[0];
    const ext = type.includes("mp4") ? "mp4" : "webm";
    return new File([new Blob(chunks, { type })], `story.${ext}`, { type });
  };

  const finish = async () => {
    if (busy) return;
    setErr("");
    if (!dirty) { onDone(file); return; }
    setBusy(true);
    setProgress(0);
    try {
      const out = isVideo ? await exportVideo() : await exportImage();
      onDone(out);
    } catch {
      exporting.current = false;
      setErr(hi ? "एडिट सेव नहीं हो सका" : "Couldn't save the edit");
      setBusy(false);
    }
  };

  // ---------- UI ----------
  const tabs: { k: Tool; icon: string; en: string; hi: string; video?: boolean }[] = [
    { k: "cut", icon: "✂️", en: "Cut", hi: "काटें", video: true },
    { k: "speed", icon: "⏩", en: "Speed", hi: "स्पीड", video: true },
    { k: "volume", icon: "🔊", en: "Volume", hi: "वॉल्यूम", video: true },
    { k: "crop", icon: "⟳", en: "Crop", hi: "क्रॉप", },
    { k: "text", icon: "Aa", en: "Text", hi: "टेक्स्ट" },
    { k: "draw", icon: "✏️", en: "Draw", hi: "ब्रश" },
    { k: "stickers", icon: "😀", en: "Stickers", hi: "स्टिकर" },
  ];

  const selBar = selItem && (
    <div className="flex items-center gap-2 mb-2">
      <span className="text-xs text-white/60">{hi ? "चुना हुआ" : "Selected"}</span>
      <button onClick={() => patchSel({ size: Math.max(0.03, selItem.size - 0.015) })} className="w-9 h-9 rounded-full bg-white/10 press text-lg">−</button>
      <button onClick={() => patchSel({ size: Math.min(0.3, selItem.size + 0.015) })} className="w-9 h-9 rounded-full bg-white/10 press text-lg">＋</button>
      <button onClick={delSel} className="w-9 h-9 rounded-full bg-red-500/80 press" aria-label="delete">🗑</button>
    </div>
  );

  const dots = (value: string, onPick: (c: string) => void) => (
    <div className="flex gap-2 overflow-x-auto py-1">
      {COLORS.map((c) => (
        <button key={c} onClick={() => onPick(c)} className="w-7 h-7 rounded-full shrink-0 press" style={{ background: c, boxShadow: value === c ? "0 0 0 3px rgba(255,255,255,.9)" : "0 0 0 1px rgba(255,255,255,.4)" }} aria-label={c} />
      ))}
    </div>
  );

  const visibleTabs = tabs.filter((t) => !t.video || isVideo);

  return createPortal(
    <div className="fixed inset-0 z-[96] bg-black text-white flex flex-col select-none anim-fade">
      <div className="flex items-center justify-between px-3 py-2 shrink-0">
        <button onClick={onCancel} disabled={busy} className="p-2 rounded-full hover:bg-white/10 press" aria-label="close">✕</button>
        <div className="text-sm font-semibold">{hi ? "स्टोरी एडिट करें" : "Edit story"}</div>
        <button onClick={() => void finish()} disabled={busy || !ready} className="px-4 py-1.5 rounded-full text-sm font-semibold press disabled:opacity-50" style={{ background: "var(--color-primary)" }}>
          {busy ? (isVideo ? `${Math.round(progress * 100)}%` : "…") : (hi ? "हो गया" : "Done")}
        </button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center">
        {!ready ? (
          <div className="text-sm text-white/60">{err || (hi ? "लोड हो रहा है…" : "Loading…")}</div>
        ) : (
          <div
            ref={boxRef}
            className="relative overflow-hidden touch-none rounded-xl bg-neutral-900"
            style={{ width: dispW, height: dispH }}
            onPointerDown={onBoxDown}
            onPointerMove={onBoxMove}
            onPointerUp={onBoxUp}
            onPointerCancel={onBoxUp}
          >
            <canvas ref={previewRef} width={pw} height={ph} className="absolute inset-0 w-full h-full" />
            {items.map((it) => (
              <div
                key={it.id}
                onPointerDown={(e) => onItemDown(e, it.id)}
                className="absolute touch-none"
                style={{
                  left: `${it.x * 100}%`,
                  top: `${it.y * 100}%`,
                  transform: "translate(-50%,-50%)",
                  fontSize: it.size * dispH,
                  lineHeight: 1.2,
                  fontWeight: 700,
                  fontFamily: "sans-serif",
                  whiteSpace: "nowrap",
                  color: it.color,
                  background: it.bg ?? undefined,
                  padding: it.bg ? "0.15em 0.45em" : undefined,
                  borderRadius: it.bg ? "0.5em" : undefined,
                  textShadow: it.bg ? undefined : "0 1px 4px rgba(0,0,0,.6)",
                  outline: sel === it.id ? "2px dashed rgba(255,255,255,.9)" : "none",
                  outlineOffset: 4,
                }}
              >
                {it.text}
              </div>
            ))}
            {isVideo && !busy && (
              <button
                onPointerDown={(e) => e.stopPropagation()}
                onClick={togglePlay}
                className="absolute left-2 bottom-2 w-10 h-10 rounded-full bg-black/55 flex items-center justify-center press"
                aria-label="play"
              >
                {playing ? "⏸" : "▶"}
              </button>
            )}
            {busy && (
              <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-2 text-sm">
                <div>{hi ? "सेव हो रहा है…" : "Saving…"}</div>
                {isVideo && <div className="text-white/70 text-xs px-6 text-center">{hi ? "वीडियो असली रफ़्तार से बनता है, स्क्रीन बंद न करें" : "Video is saved in real time — keep this screen open"}</div>}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 px-3 pt-2" style={{ minHeight: 120 }}>
        {err && ready && <div className="text-xs text-red-300 text-center pb-1">{err}</div>}

        {tool === "cut" && isVideo && (
          <div>
            <div className="flex justify-between text-xs text-white/70"><span>{fmt(trim[0])}</span><span>{hi ? "चुनी हुई लंबाई" : "Selected"}: {fmt(Math.max(0, trim[1] - trim[0]))}</span><span>{fmt(trim[1])}</span></div>
            <div className="text-[11px] text-white/50 mt-1">{hi ? "शुरू" : "Start"}</div>
            <input type="range" className="w-full accent-[var(--color-primary)]" min={0} max={Math.max(0.1, dur)} step={0.05} value={trim[0]}
              onChange={(e) => { const s = Math.min(Number(e.target.value), trim[1] - 0.5); setTrim([Math.max(0, s), trim[1]]); const v = mediaRef.current as HTMLVideoElement; v.currentTime = Math.max(0, s); }} />
            <div className="text-[11px] text-white/50">{hi ? "अंत" : "End"}</div>
            <input type="range" className="w-full accent-[var(--color-primary)]" min={0} max={Math.max(0.1, dur)} step={0.05} value={trim[1]}
              onChange={(e) => { const t = Math.max(Number(e.target.value), trim[0] + 0.5); setTrim([trim[0], Math.min(dur, t, trim[0] + 60)]); }} />
            <div className="text-[11px] text-white/50">{hi ? "स्टोरी ज़्यादा से ज़्यादा 60 सेकंड" : "Stories can be up to 60 seconds"} · {fmt(now)}</div>
          </div>
        )}

        {tool === "speed" && isVideo && (
          <div className="flex justify-center gap-2 py-3">
            {[0.5, 1, 1.5, 2].map((s) => (
              <button key={s} onClick={() => setSpeed(s)} className={`px-4 py-2 rounded-full text-sm press border ${speed === s ? "bg-white text-black border-white font-semibold" : "border-white/40"}`}>{s}×</button>
            ))}
          </div>
        )}

        {tool === "volume" && isVideo && (
          <div className="py-3">
            <div className="flex items-center gap-3">
              <button onClick={() => setVol(vol === 0 ? 1 : 0)} className="text-xl press" aria-label="mute">{vol === 0 ? "🔇" : "🔊"}</button>
              <input type="range" min={0} max={1} step={0.05} value={vol} onChange={(e) => setVol(Number(e.target.value))} className="flex-1 accent-[var(--color-primary)]" />
              <span className="text-sm w-10 text-right">{Math.round(vol * 100)}%</span>
            </div>
          </div>
        )}

        {tool === "crop" && (
          <div>
            <div className="flex gap-2 overflow-x-auto pb-2">
              {ASPECTS.map((a) => (
                <button key={a.k} onClick={() => { setAspect(a.k); setOff({ x: 0, y: 0 }); }} className={`px-3 py-1.5 rounded-full text-xs shrink-0 press border ${aspect === a.k ? "bg-white text-black border-white font-semibold" : "border-white/40"}`}>{a.label}</button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <button onClick={() => { setRot((r) => (r + 270) % 360); setOff({ x: 0, y: 0 }); }} className="w-10 h-10 rounded-full bg-white/10 press" aria-label="rotate left">⟲</button>
              <button onClick={() => { setRot((r) => (r + 90) % 360); setOff({ x: 0, y: 0 }); }} className="w-10 h-10 rounded-full bg-white/10 press" aria-label="rotate right">⟳</button>
              <input type="range" min={1} max={4} step={0.02} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-[var(--color-primary)]" aria-label="zoom" />
              <button onClick={() => { setRot(0); setAspect("orig"); setZoom(1); setOff({ x: 0, y: 0 }); }} className="text-xs underline press">{hi ? "रीसेट" : "Reset"}</button>
            </div>
            <div className="text-[11px] text-white/50 mt-1 text-center">{hi ? "फ़ोटो को ऊँगली से खिसकाएँ" : "Drag the picture to position it"}</div>
          </div>
        )}

        {tool === "text" && (
          <div>
            {selBar}
            {dots(selItem && !selItem.bg ? selItem.color : textColor, (c) => { setTextColor(c); if (selItem) patchSel({ color: c }); })}
            <div className="flex gap-2 mt-1">
              <input
                value={selItem ? selItem.text : draft}
                maxLength={60}
                onChange={(e) => (selItem ? patchSel({ text: e.target.value }) : setDraft(e.target.value))}
                placeholder={hi ? "यहाँ लिखें…" : "Type here…"}
                className="flex-1 bg-white/10 rounded-full px-4 py-2 text-sm outline-none"
              />
              <button
                onClick={() => { if (selItem) setSel(null); else if (draft.trim()) { addItem(draft.trim()); setDraft(""); } }}
                className="px-4 rounded-full text-sm font-semibold press"
                style={{ background: "var(--color-primary)" }}
              >
                {selItem ? (hi ? "ठीक" : "OK") : (hi ? "जोड़ें" : "Add")}
              </button>
            </div>
          </div>
        )}

        {tool === "draw" && (
          <div>
            {dots(brushColor, setBrushColor)}
            <div className="flex items-center gap-3 mt-1">
              <span className="text-xs text-white/60">{hi ? "मोटाई" : "Size"}</span>
              <input type="range" min={0.003} max={0.03} step={0.001} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="flex-1 accent-[var(--color-primary)]" />
              <button onClick={() => setStrokes((s) => s.slice(0, -1))} disabled={!strokes.length} className="px-3 py-1.5 rounded-full bg-white/10 text-xs press disabled:opacity-40">↩ {hi ? "पीछे" : "Undo"}</button>
              <button onClick={() => setStrokes([])} disabled={!strokes.length} className="px-3 py-1.5 rounded-full bg-white/10 text-xs press disabled:opacity-40">{hi ? "साफ़" : "Clear"}</button>
            </div>
          </div>
        )}

        {tool === "stickers" && (
          <div>
            {selBar}
            <div className="flex gap-2 overflow-x-auto pb-2">
              {BADGES.map((b) => (
                <button key={b.t} onClick={() => addItem(b.t, { bg: b.bg, color: b.c, size: 0.05 })} className="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 press" style={{ background: b.bg, color: b.c }}>{b.t}</button>
              ))}
              <button onClick={() => addItem(new Date().toLocaleDateString(hi ? "hi-IN" : "en-IN", { day: "numeric", month: "short", year: "numeric" }), { bg: "#ffffff", color: "#000000", size: 0.045 })} className="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 bg-white text-black press">📅 {hi ? "तारीख़" : "Date"}</button>
            </div>
            <div className="flex flex-wrap gap-1 max-h-[96px] overflow-y-auto">
              {EMOJIS.map((e) => (
                <button key={e} onClick={() => addItem(e, { size: 0.14 })} className="w-10 h-10 text-2xl press">{e}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="shrink-0 flex justify-around px-1 pt-1" style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
        {visibleTabs.map((t) => (
          <button
            key={t.k}
            onClick={() => { setTool(tool === t.k ? null : t.k); setSel(null); }}
            className={`flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-xl press min-w-[3.2rem] ${tool === t.k ? "bg-white/20" : ""}`}
          >
            <span className="text-xl leading-none">{t.icon}</span>
            <span className="text-[10px]">{hi ? t.hi : t.en}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
