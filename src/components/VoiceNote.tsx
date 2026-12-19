import { useEffect, useRef, useState } from "react";

function fmt(s: number) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, "0")}`;
}

const PlayIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
);
const PauseIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
);

export function VoicePlayer({ src }: { src: string | null }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);

  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  };

  return (
    <div className="flex items-center gap-2 min-w-52 py-1">
      <button
        type="button"
        onClick={toggle}
        disabled={!src}
        className="w-9 h-9 shrink-0 rounded-full bg-primary text-primary-foreground flex items-center justify-center press disabled:opacity-50"
        aria-label={playing ? "pause" : "play"}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <input
        type="range"
        min={0}
        max={dur || 0}
        step={0.1}
        value={cur}
        onChange={(e) => {
          const a = ref.current;
          if (a) a.currentTime = Number(e.target.value);
        }}
        className="flex-1 accent-[var(--color-primary)]"
        aria-label="seek"
      />
      <span className="text-[11px] tabular-nums text-muted-foreground w-9 text-right">{fmt(playing || cur ? cur : dur)}</span>
      {src && (
        <audio
          ref={ref}
          src={src}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setCur(0); }}
          onTimeUpdate={(e) => setCur(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            const a = e.currentTarget;
            if (isFinite(a.duration)) setDur(a.duration);
            else {
              // webm files often report Infinity until seeked
              a.currentTime = 1e9;
              a.ontimeupdate = () => { a.ontimeupdate = null; setDur(a.duration); a.currentTime = 0; };
            }
          }}
          className="hidden"
        />
      )}
    </div>
  );
}


export type VoiceFx = "none" | "chipmunk" | "deep" | "robot" | "echo" | "radio";
const FX_LIST: { id: VoiceFx; emoji: string; en: string; hi: string }[] = [
  { id: "none", emoji: "🎙️", en: "Normal", hi: "सामान्य" },
  { id: "chipmunk", emoji: "🐿️", en: "Chipmunk", hi: "चिपमंक" },
  { id: "deep", emoji: "👹", en: "Deep", hi: "भारी" },
  { id: "robot", emoji: "🤖", en: "Robot", hi: "रोबोट" },
  { id: "echo", emoji: "🏔️", en: "Echo", hi: "इको" },
  { id: "radio", emoji: "📻", en: "Radio", hi: "रेडियो" },
];

function encodeWav(buf: AudioBuffer): Blob {
  const ch = buf.getChannelData(0);
  const n = ch.length, rate = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (o: number, str: string) => { for (let i = 0; i < str.length; i++) out.setUint8(o + i, str.charCodeAt(i)); };
  w(0, "RIFF"); out.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  w(36, "data"); out.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, ch[i])); out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([out], { type: "audio/wav" });
}

/** Re-renders a recording through Web Audio with a voice effect and returns a WAV file. */
async function applyVoiceFx(blob: Blob, fx: VoiceFx): Promise<File> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const AC = window.AudioContext || (window as any).webkitAudioContext;
  const dctx = new AC();
  const decoded = await dctx.decodeAudioData(await blob.arrayBuffer());
  void dctx.close();
  const RATE = 22050;
  const factor = fx === "chipmunk" ? 1.55 : fx === "deep" ? 0.72 : 1;
  const tail = fx === "echo" ? 2 : 0.2;
  const length = Math.ceil((decoded.duration / factor + tail) * RATE);
  const ctx = new OfflineAudioContext(1, length, RATE);
  const src = ctx.createBufferSource();
  src.buffer = decoded;
  src.playbackRate.value = factor;
  let last: AudioNode = src;
  const chain = (n: AudioNode) => { last.connect(n); last = n; };
  if (fx === "deep") {
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3200; chain(lp);
    const g = ctx.createGain(); g.gain.value = 1.4; chain(g);
  } else if (fx === "robot") {
    const ring = ctx.createGain(); ring.gain.value = 0;
    const osc = ctx.createOscillator(); osc.type = "sine"; osc.frequency.value = 55;
    osc.connect(ring.gain); osc.start();
    chain(ring);
    const g = ctx.createGain(); g.gain.value = 2.2; chain(g);
  } else if (fx === "echo") {
    const dry = ctx.createGain(); const delay = ctx.createDelay(1); delay.delayTime.value = 0.27;
    const fb = ctx.createGain(); fb.gain.value = 0.5; const wet = ctx.createGain(); wet.gain.value = 0.6;
    const merge = ctx.createGain();
    src.connect(dry); dry.connect(merge);
    src.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(merge);
    last = merge;
  } else if (fx === "radio") {
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 600; chain(hp);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2600; chain(lp);
    const sh = ctx.createWaveShaper(); const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = (i / 128) - 1; curve[i] = Math.tanh(x * 3); }
    sh.curve = curve; chain(sh);
    const g = ctx.createGain(); g.gain.value = 0.9; chain(g);
  }
  last.connect(ctx.destination);
  src.start();
  const rendered = await ctx.startRendering();
  const wav = encodeWav(rendered);
  return new File([wav], `voice-${Date.now()}-${fx}.wav`, { type: "audio/wav" });
}

function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

/** Mic button → recording bar → preview (play/pause, delete, send). */
export function VoiceRecorder({
  disabled,
  hi,
  onSend,
  onError,
}: {
  disabled?: boolean;
  hi: boolean;
  onSend: (file: File) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [state, setState] = useState<"idle" | "recording" | "preview">("idle");
  const [secs, setSecs] = useState(0);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const fileRef = useRef<File | null>(null);
  const origRef = useRef<File | null>(null);
  const [fx, setFx] = useState<VoiceFx>("none");
  const [busyFx, setBusyFx] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  useEffect(() => () => { stopStream(); if (blobUrl) URL.revokeObjectURL(blobUrl); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    if (disabled) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = () => {
        stopStream();
        const type = (rec.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunks.current, { type });
        if (blob.size < 500) { setState("idle"); return; }
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        fileRef.current = new File([blob], `voice-${Date.now()}.${ext}`, { type });
        origRef.current = fileRef.current;
        setFx("none");
        setBlobUrl(URL.createObjectURL(blob));
        setState("preview");
      };
      recRef.current = rec;
      rec.start();
      setSecs(0);
      setState("recording");
      timer.current = setInterval(() => setSecs((s) => {
        if (s + 1 >= 300) rec.state === "recording" && rec.stop();
        return s + 1;
      }), 1000);
    } catch (err) {
      stopStream();
      const name = (err as { name?: string })?.name ?? "";
      let site = "?";
      try { site = (await navigator.permissions.query({ name: "microphone" as PermissionName })).state; } catch { /* not supported */ }
      const detail = ` [${name || "error"} · site:${site}]`;
      if (!navigator.mediaDevices?.getUserMedia) onError(hi ? "इस ब्राउज़र में माइक सपोर्ट नहीं है (https चाहिए)" : "Microphone not supported here (needs https)");
      else if (name === "NotAllowedError" || name === "SecurityError") onError((site === "denied" ? (hi ? "इस साइट पर माइक Block है — साइट सेटिंग में Allow करो" : "Mic is blocked for this site — set it to Allow in site settings") : site === "prompt" ? (hi ? "फ़ोन की Android सेटिंग में Chrome का Microphone बंद है" : "Chrome has no microphone access in Android settings") : (hi ? "माइक की अनुमति नहीं मिली" : "Microphone permission denied")) + detail);
      else if (name === "NotFoundError") onError(hi ? "कोई माइक नहीं मिला" : "No microphone found");
      else if (name === "NotReadableError") onError(hi ? "माइक दूसरे ऐप में चालू है" : "Microphone is busy in another app");
      else onError((hi ? "रिकॉर्डिंग शुरू नहीं हुई: " : "Couldn't start recording: ") + (name || "error"));
    }
  };

  const stop = () => recRef.current?.state === "recording" && recRef.current.stop();

  const discard = () => {
    if (recRef.current?.state === "recording") {
      recRef.current.onstop = () => stopStream();
      recRef.current.stop();
    }
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    setBlobUrl(null);
    fileRef.current = null;
    origRef.current = null;
    setFx("none");
    setState("idle");
  };

  const pickFx = async (id: VoiceFx) => {
    if (!origRef.current || busyFx || id === fx) return;
    setBusyFx(true);
    try {
      const f = id === "none" ? origRef.current : await applyVoiceFx(origRef.current, id);
      fileRef.current = f;
      setBlobUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(f); });
      setFx(id);
    } catch {
      onError(hi ? "यह इफ़ेक्ट इस फ़ोन पर नहीं चला" : "Couldn't apply this effect on this device");
    } finally {
      setBusyFx(false);
    }
  };

  const send = async () => {
    if (!fileRef.current || busyFx) return;
    setSending(true);
    try {
      await onSend(fileRef.current);
      discard();
    } catch {
      /* the caller already showed why it failed; keep the recording so the user can retry */
    } finally {
      setSending(false);
    }
  };

  const TrashBtn = (
    <button type="button" onClick={discard} className="p-2 text-destructive press" aria-label={hi ? "हटाएँ" : "delete"}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg>
    </button>
  );

  if (state === "idle") {
    return (
      <button
        type="button"
        onClick={() => void start()}
        disabled={disabled}
        className="w-11 h-11 rounded-full flex items-center justify-center bg-primary text-primary-foreground shadow press disabled:opacity-50"
        aria-label={hi ? "वॉइस मैसेज रिकॉर्ड करें" : "record voice message"}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v5" /></svg>
      </button>
    );
  }

  return (
    <div className="absolute inset-0 flex items-center gap-2 bg-card rounded-full px-2 shadow-sm border border-border anim-slide-up">
      {state === "preview" && (
        <div className="absolute bottom-full left-0 right-0 mb-2 flex gap-2 overflow-x-auto px-1 pb-1" style={{ scrollbarWidth: "none" }}>
          {FX_LIST.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => void pickFx(f.id)}
              disabled={busyFx}
              className={"shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border press disabled:opacity-60 " + (fx === f.id ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border")}
            >
              {f.emoji} {hi ? f.hi : f.en}
            </button>
          ))}
          {busyFx && <span className="shrink-0 self-center text-xs text-muted-foreground">…</span>}
        </div>
      )}
      {TrashBtn}
      {state === "recording" ? (
        <>
          <span className="w-2.5 h-2.5 rounded-full bg-destructive animate-pulse" />
          <span className="flex-1 text-sm tabular-nums">{fmt(secs)} <span className="text-muted-foreground text-xs">{hi ? "रिकॉर्डिंग…" : "Recording…"}</span></span>
          <button type="button" onClick={stop} className="w-9 h-9 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center press" aria-label="stop">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
          </button>
        </>
      ) : (
        <>
          <div className="flex-1 min-w-0"><VoicePlayer src={blobUrl} /></div>
          <button type="button" onClick={() => void send()} disabled={sending} className="w-9 h-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center press disabled:opacity-50" aria-label="send">
            {sending ? <span className="block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M2 21l21-9L2 3v7l15 2-15 2v7Z" /></svg>}
          </button>
        </>
      )}
    </div>
  );
}
