import { isSoundOn, volumeScale } from "@/lib/ui-sound";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { isBlockedByMe } from "@/lib/chat-db";
import { addCallLog } from "@/lib/call-log";
import { useNavigate } from "@tanstack/react-router";

/**
 * 1-to-1 voice and video calls over WebRTC (video is just one more track; same signalling).
 * Signalling uses Supabase Realtime broadcast only (no database tables):
 *   - `call-in:<userId>`  : a user's "doorbell" (offer / cancel)
 *   - `call:<callId>`     : the private line of one call (answer / decline / hangup)
 * Offers and answers carry complete SDP (ICE gathered first) so no trickle signalling is needed.
 * Limits: the other person must have the app open; without a TURN server some mobile networks can't connect.
 */

type Phase = "idle" | "calling" | "incoming" | "connecting" | "active";
type CallInfo = { callId: string; peerId: string; peerName: string; video: boolean };

// STUN finds each phone's public address. TURN relays the audio when two phones can't reach each other
// directly (typical on mobile data). These are this app's own Metered TURN credentials. A TURN login is
// always visible to the app's users, so it is not a private key; if it is ever abused, rotate it in the Metered dashboard.
const ICE: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.relay.metered.ca:80" },
    { urls: "stun:stun.l.google.com:19302" },
    {
      urls: [
        "turn:global.relay.metered.ca:80",
        "turn:global.relay.metered.ca:80?transport=tcp",
        "turn:global.relay.metered.ca:443",
        "turns:global.relay.metered.ca:443?transport=tcp",
      ],
      username: "f534b9394ec7cc9e53f48bc2",
      credential: "tPJXZkzJuKQtOGjn",
    },
  ],
};
const RING_TIMEOUT_MS = 45_000;

interface Ctx {
  phase: Phase;
  startCall: (peerId: string, peerName: string, opts?: { video?: boolean }) => void;
}
const CallContext = createContext<Ctx>({ phase: "idle", startCall: () => {} });
export const useCall = () => useContext(CallContext);

function waitIce(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === "complete") return resolve();
    const done = () => {
      clearTimeout(t);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const t = setTimeout(done, 3500);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

// ---------- video quality ----------
// "ideal" values: a phone that can't do 720p gives its closest size (e.g. 480p) instead of failing.
const camera = (facing: "user" | "environment"): MediaTrackConstraints => ({
  facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 },
});
// Steps we move between as the network gets worse / better. `short` = the shorter side of the picture.
const TIERS = [
  { short: 720, bitrate: 1_800_000, fps: 30 },
  { short: 480, bitrate: 800_000, fps: 24 },
  { short: 270, bitrate: 300_000, fps: 20 },
];
const RELAY_MAX_BITRATE = 900_000; // relayed (TURN) calls use the server's data quota

function tuneVideo(pc: RTCPeerConnection, tier: number, relay: boolean) {
  const sender = pc.getSenders().find((x) => x.track?.kind === "video");
  if (!sender?.track) return;
  try {
    const t = TIERS[tier];
    const size = sender.track.getSettings();
    const short = Math.min(size.width ?? t.short, size.height ?? t.short);
    const prm = sender.getParameters();
    if (!prm.encodings || prm.encodings.length === 0) prm.encodings = [{}];
    prm.encodings[0].maxBitrate = relay ? Math.min(t.bitrate, RELAY_MAX_BITRATE) : t.bitrate;
    prm.encodings[0].maxFramerate = t.fps;
    prm.encodings[0].scaleResolutionDownBy = Math.max(1, short / t.short);
    (prm as any).degradationPreference = "balanced";
    void sender.setParameters(prm).catch(() => {});
  } catch { /* not supported */ }
}

function subscribe(ch: RealtimeChannel): Promise<boolean> {
  return new Promise((resolve) => {
    ch.subscribe((s) => {
      if (s === "SUBSCRIBED") resolve(true);
      else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") resolve(false);
    });
  });
}

function fmt(sec: number) {
  return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  navRef.current = navigate;
  const [phase, setPhaseState] = useState<Phase>("idle");
  const [info, setInfo] = useState<CallInfo | null>(null);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsTap, setNeedsTap] = useState(false);
  const [stats, setStats] = useState<{ sent: number; recv: number; remote: boolean; micLvl: number; hearLvl: number; route: string; video: string } | null>(null);
  const [altAudio, setAltAudio] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [camOff, setCamOff] = useState(false);
  const [veil, setVeil] = useState(false); // I hide my face from them
  const [remoteVeil, setRemoteVeil] = useState(false); // they hid their face from me
  const [swapped, setSwapped] = useState(false); // tap the small picture to swap big/small
  const facingRef = useRef<"user" | "environment">("user");
  const altRef = useRef<{ ctx: AudioContext; src: MediaStreamAudioSourceNode } | null>(null);
  const gotRemote = useRef(false);
  const dirRef = useRef<"out" | "in">("out");
  const connectedAt = useRef(0);
  const peak = useRef({ mic: 0, hear: 0, t: 0 });
  const weak = useRef(0);
  const good = useRef(0);
  const tier = useRef(0); // index into TIERS
  const relay = useRef(false);
  const flipping = useRef(false);
  const cancelled = useRef<Set<string>>(new Set()); // calls the caller hung up before I even started ringing

  const phaseRef = useRef<Phase>("idle");
  const infoRef = useRef<CallInfo | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lineRef = useRef<RealtimeChannel | null>(null); // call:<id>
  const doorbellRef = useRef<RealtimeChannel | null>(null); // caller's channel to callee's doorbell
  const pendingOffer = useRef<string | null>(null);
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const ringCtx = useRef<{ ctx: AudioContext; timer: ReturnType<typeof setInterval> } | null>(null);

  const setPhase = (p: Phase) => { phaseRef.current = p; setPhaseState(p); };
  const flash = useCallback((m: string) => { setNotice(m); setTimeout(() => setNotice(null), 2800); }, []);

  const playRemote = () => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = !!altRef.current;
    el.volume = 1;
    el.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true));
  };

  const stopAlt = () => {
    if (altRef.current) {
      try { altRef.current.src.disconnect(); void altRef.current.ctx.close(); } catch { /* ignore */ }
      altRef.current = null;
    }
  };
  // Alternate playback path: element stays muted (keeps the stream alive), sound goes through Web Audio.
  const toggleAlt = () => {
    const el = audioRef.current;
    if (!el) return;
    if (altRef.current) {
      stopAlt(); setAltAudio(false);
      playRemote();
      return;
    }
    const stream = el.srcObject as MediaStream | null;
    if (!stream) return;
    try {
      const ctx = new AudioContext();
      void ctx.resume();
      const src = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      gain.gain.value = 1.5;
      src.connect(gain); gain.connect(ctx.destination);
      altRef.current = { ctx, src };
      el.muted = true;
      void el.play().catch(() => {});
      setAltAudio(true);
      setNeedsTap(false);
    } catch { flash("Alternate sound not supported."); }
  };

  // Called from a tap (Call / Accept) so the browser lets sound play later
  const primeAudio = () => {
    const el = audioRef.current;
    if (!el) return;
    try {
      if (!el.srcObject) el.srcObject = new MediaStream();
      void el.play().catch(() => {});
    } catch { /* ignore */ }
  };

  const stopRing = () => {
    if (ringCtx.current) {
      clearInterval(ringCtx.current.timer);
      void ringCtx.current.ctx.close().catch(() => {});
      ringCtx.current = null;
    }
    try { navigator.vibrate?.(0); } catch { /* ignore */ }
  };
  const startRing = () => {
    stopRing();
    if (!isSoundOn("ring")) {
      try { navigator.vibrate?.([300, 150, 300]); } catch { /* ignore */ }
      return;
    }
    try {
      const ctx = new AudioContext();
      const beep = () => {
        [0, 0.35].forEach((delay) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = 440;
          g.gain.value = Math.min(0.4, 0.08 * volumeScale());
          o.connect(g); g.connect(ctx.destination);
          o.start(ctx.currentTime + delay);
          o.stop(ctx.currentTime + delay + 0.25);
        });
        try { navigator.vibrate?.([300, 150, 300]); } catch { /* ignore */ }
      };
      beep();
      ringCtx.current = { ctx, timer: setInterval(beep, 2200) };
    } catch { /* audio may be blocked until the user taps */ }
  };

  const cleanup = useCallback(() => {
    const ci = infoRef.current;
    if (ci) {
      const duration = connectedAt.current ? Math.round((Date.now() - connectedAt.current) / 1000) : 0;
      const kind = dirRef.current === "out" ? "out" : connectedAt.current ? "in" : "missed";
      addCallLog({ id: ci.callId, peerId: ci.peerId, name: ci.peerName, kind, ts: Date.now(), duration, video: ci.video });
      // after the call ends / is missed, land in that person's chat
      setTimeout(() => { try { void navRef.current({ to: "/chat/$id", params: { id: ci.peerId } }); } catch { /* ignore */ } }, 0);
    }
    connectedAt.current = 0;
    if (ringTimer.current) clearTimeout(ringTimer.current);
    if (tickTimer.current) clearInterval(tickTimer.current);
    ringTimer.current = null; tickTimer.current = null;
    stopRing(); stopAlt(); setAltAudio(false);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    if (lineRef.current) void supabase.removeChannel(lineRef.current);
    if (doorbellRef.current) void supabase.removeChannel(doorbellRef.current);
    lineRef.current = null; doorbellRef.current = null;
    pendingOffer.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    infoRef.current = null;
    gotRemote.current = false;
    setNeedsTap(false); setStats(null);
    setInfo(null); setMuted(false); setSeconds(0);
    setLocalStream(null); setRemoteStream(null); setCamOff(false); setVeil(false); setRemoteVeil(false); setSwapped(false);
    facingRef.current = "user";
    weak.current = 0; good.current = 0; tier.current = 0; relay.current = false;
    setPhase("idle");
  }, []);

  const end = useCallback((message?: string) => {
    cleanup();
    if (message) flash(message);
  }, [cleanup, flash]);

  const makePc = useCallback((): RTCPeerConnection => {
    const pc = new RTCPeerConnection(ICE);
    pc.ontrack = (e) => {
      gotRemote.current = true;
      if (e.track.kind === "video") {
        setRemoteStream(e.streams[0] ?? new MediaStream([e.track]));
        e.track.onunmute = () => setRemoteStream(e.streams[0] ?? new MediaStream([e.track]));
        return;
      }
      if (audioRef.current) {
        audioRef.current.srcObject = new MediaStream([e.track]); // audio-only stream, separate from the video one
        playRemote();
        setTimeout(playRemote, 800);
        e.track.onunmute = () => playRemote();
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        if (!connectedAt.current) connectedAt.current = Date.now();
        if (ringTimer.current) { clearTimeout(ringTimer.current); ringTimer.current = null; }
        setPhase("active");
        // start sharp; protect the voice
        tuneVideo(pc, tier.current, relay.current);
        pc.getSenders().forEach((sd) => {
          if (sd.track?.kind !== "audio") return;
          try {
            const prm = sd.getParameters();
            if (!prm.encodings || prm.encodings.length === 0) prm.encodings = [{}];
            prm.encodings[0].maxBitrate = 32_000;
            (prm.encodings[0] as any).priority = "high";
            (prm.encodings[0] as any).networkPriority = "high";
            void sd.setParameters(prm).catch(() => {});
          } catch { /* not supported */ }
        });
        if (!tickTimer.current) tickTimer.current = setInterval(() => setSeconds((s) => s + 1), 1000);
      } else if (pc.connectionState === "failed") {
        end(connectedAt.current ? "Connection lost (weak network)" : "Couldn't connect. Try on Wi-Fi.");
      }
    };
    return pc;
  }, [end]);

  const getMic = async (video = false): Promise<MediaStream | null> => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: video ? camera("user") : false,
      });
      st.getVideoTracks().forEach((t) => { t.contentHint = "motion"; });
      if (video) setLocalStream(st);
      return st;
    } catch {
      flash(video ? "Camera and microphone permission is needed for video calls." : "Microphone permission is needed for calls.");
      return null;
    }
  };

  const joinLine = async (callId: string): Promise<RealtimeChannel | null> => {
    const ch = supabase.channel(`call:${callId}`);
    ch.on("broadcast", { event: "answer" }, async ({ payload }) => {
      const pc = pcRef.current;
      if (!pc || pc.signalingState !== "have-local-offer") return;
      try {
        await pc.setRemoteDescription({ type: "answer", sdp: String(payload?.sdp ?? "") });
        if (phaseRef.current === "calling") setPhase("connecting");
      } catch { end("Call failed"); }
    });
    ch.on("broadcast", { event: "veil" }, ({ payload }) => setRemoteVeil(payload?.on === true));
    ch.on("broadcast", { event: "decline" }, () => end(infoRef.current ? "Call declined" : undefined));
    ch.on("broadcast", { event: "hangup" }, () => end("Call ended"));
    const ok = await subscribe(ch);
    if (!ok) { void supabase.removeChannel(ch); return null; }
    lineRef.current = ch;
    return ch;
  };

  const startCall = useCallback((peerId: string, peerName: string, opts?: { video?: boolean }) => {
    const video = !!opts?.video;
    if (!user || phaseRef.current !== "idle") return;
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
        flash("Calls aren't supported on this browser.");
        return;
      }
      primeAudio();
      dirRef.current = "out";
      const callId = crypto.randomUUID();
      const ci: CallInfo = { callId, peerId, peerName, video };
      infoRef.current = ci; setInfo(ci); setPhase("calling");
      const stream = await getMic(video);
      if (infoRef.current?.callId !== callId) { stream?.getTracks().forEach((t) => t.stop()); setLocalStream(null); return; }
      if (!stream) return cleanup();
      streamRef.current = stream;
      try {
        const pc = makePc();
        pcRef.current = pc;
        stream.getTracks().forEach((t) => pc.addTrack(t, stream));
        const line = await joinLine(callId);
        if (!line) return end("Couldn't start the call. Check your connection.");
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitIce(pc);
        if (infoRef.current?.callId !== callId) return; // I hung up before the call was even sent
        const bell = supabase.channel(`call-in:${peerId}`);
        if (!(await subscribe(bell))) { void supabase.removeChannel(bell); return end("Couldn't reach the other person."); }
        if (infoRef.current?.callId !== callId) { void supabase.removeChannel(bell); return; }
        doorbellRef.current = bell;
        await bell.send({
          type: "broadcast",
          event: "offer",
          payload: { callId, from: user.id, name: profile?.username || "Someone", sdp: pc.localDescription?.sdp, video },
        });
        ringTimer.current = setTimeout(() => {
          void bell.send({ type: "broadcast", event: "cancel", payload: { callId } });
          end("No answer");
        }, RING_TIMEOUT_MS);
      } catch {
        end("Call failed");
      }
    })();
  }, [user, profile?.username, cleanup, end, flash, makePc]);

  const accept = async () => {
    const ci = infoRef.current;
    const sdp = pendingOffer.current;
    if (!ci || !sdp || phaseRef.current !== "incoming") return;
    stopRing();
    primeAudio();
    if (ringTimer.current) { clearTimeout(ringTimer.current); ringTimer.current = null; }
    setPhase("connecting");
    const stream = await getMic(ci.video);
    if (infoRef.current?.callId !== ci.callId) { stream?.getTracks().forEach((t) => t.stop()); setLocalStream(null); return; }
    if (!stream) {
      const l = await joinLine(ci.callId);
      void l?.send({ type: "broadcast", event: "decline", payload: {} });
      return cleanup();
    }
    streamRef.current = stream;
    try {
      const pc = makePc();
      pcRef.current = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      await pc.setRemoteDescription({ type: "offer", sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitIce(pc);
      const line = await joinLine(ci.callId);
      if (!line) return end("Couldn't join the call.");
      await line.send({ type: "broadcast", event: "answer", payload: { sdp: pc.localDescription?.sdp } });
    } catch {
      end("Call failed");
    }
  };

  const decline = async () => {
    const ci = infoRef.current;
    if (!ci) return;
    const line = await joinLine(ci.callId);
    void line?.send({ type: "broadcast", event: "decline", payload: {} });
    setTimeout(cleanup, 150);
  };

  const hangup = () => {
    if (phaseRef.current === "calling" && doorbellRef.current && infoRef.current) {
      void doorbellRef.current.send({ type: "broadcast", event: "cancel", payload: { callId: infoRef.current.callId } });
    }
    void lineRef.current?.send({ type: "broadcast", event: "hangup", payload: {} });
    setTimeout(() => end(), 120);
  };

  const toggleMute = () => {
    const next = !muted;
    streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  };

  const toggleVeil = () => {
    const next = !veil;
    setVeil(next);
    void lineRef.current?.send({ type: "broadcast", event: "veil", payload: { on: next } });
  };

  const toggleCam = () => {
    const next = !camOff;
    streamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !next; });
    setCamOff(next);
  };

  const flipCam = async () => {
    const pc = pcRef.current;
    const st = streamRef.current;
    const old = st?.getVideoTracks()[0];
    if (!pc || !st || !old || flipping.current) return;
    flipping.current = true;
    const prev = facingRef.current;
    const want = prev === "user" ? "environment" : "user";
    const sender = pc.getSenders().find((x) => x.track === old) ?? pc.getSenders().find((x) => x.track?.kind === "video");
    const use = async (facing: "user" | "environment"): Promise<boolean> => {
      const ns = await navigator.mediaDevices.getUserMedia({ video: camera(facing) });
      const nt = ns.getVideoTracks()[0];
      if (pcRef.current !== pc) { nt.stop(); return false; } // the call ended while the camera was opening
      nt.contentHint = "motion";
      nt.enabled = !camOff;
      try { await sender?.replaceTrack(nt); } // same sender: no new track, no renegotiation
      catch (e) { nt.stop(); throw e; }
      st.removeTrack(old); st.addTrack(nt);
      const got = nt.getSettings().facingMode;
      facingRef.current = got === "user" || got === "environment" ? got : facing;
      setLocalStream(new MediaStream(st.getTracks())); // new object so the preview refreshes
      tuneVideo(pc, tier.current, relay.current);
      return true;
    };
    try {
      old.stop(); // some phones can't open two cameras at once
      await use(want);
    } catch {
      flash("Couldn't switch the camera.");
      await use(prev).catch(() => {}); // bring the previous camera back
    } finally {
      flipping.current = false;
    }
  };

  // Listen on my own doorbell while signed in
  useEffect(() => {
    if (!user) return;
    const bell = supabase.channel(`call-in:${user.id}`);
    bell.on("broadcast", { event: "offer" }, ({ payload }) => {
      void (async () => {
        const callId = String(payload?.callId ?? "");
        const from = String(payload?.from ?? "");
        const sdp = String(payload?.sdp ?? "");
        if (!callId || !from || !sdp || from === user.id) return;
        const tell = async (event: string) => {
          const l = supabase.channel(`call:${callId}`);
          if (await subscribe(l)) {
            await l.send({ type: "broadcast", event, payload: {} });
          }
          setTimeout(() => void supabase.removeChannel(l), 500);
        };
        if (cancelled.current.has(callId)) return;
        if (phaseRef.current !== "idle") return void tell("decline"); // busy
        // Only ring for people I've chatted with and haven't blocked
        const [blocked, chat] = await Promise.all([
          isBlockedByMe(from),
          supabase.from("messages").select("id").or(`sender_id.eq.${from},receiver_id.eq.${from}`).limit(1),
        ]);
        if (blocked || !chat.data || chat.data.length === 0) return;
        if (phaseRef.current !== "idle") return void tell("decline");
        if (cancelled.current.has(callId)) {
          // caller already hung up while I was checking: just a missed call, no ringing
          const nm = String(payload?.name ?? "Someone");
          addCallLog({ id: callId, peerId: from, name: nm, kind: "missed", ts: Date.now(), duration: 0, video: payload?.video === true });
          flash(`Missed call from ${nm}`);
          return;
        }
        const ci: CallInfo = { callId, peerId: from, peerName: String(payload?.name ?? "Someone"), video: payload?.video === true };
        infoRef.current = ci; setInfo(ci);
        pendingOffer.current = sdp;
        dirRef.current = "in";
        setPhase("incoming");
        startRing();
        ringTimer.current = setTimeout(() => end(`Missed call from ${ci.peerName}`), RING_TIMEOUT_MS);
      })();
    });
    bell.on("broadcast", { event: "cancel" }, ({ payload }) => {
      if (payload?.callId) {
        cancelled.current.add(String(payload.callId));
        if (cancelled.current.size > 20) cancelled.current = new Set([...cancelled.current].slice(-10));
      }
      if (phaseRef.current === "incoming" && infoRef.current?.callId === payload?.callId) {
        end(`Missed call from ${infoRef.current?.peerName ?? "someone"}`);
      }
    });
    void subscribe(bell);
    return () => { void supabase.removeChannel(bell); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Live numbers so a silent call can be diagnosed: how much audio is sent / received
  useEffect(() => {
    if (phase !== "active" && phase !== "connecting") return;
    const id = setInterval(async () => {
      const pc = pcRef.current;
      if (!pc) return;
      try {
        let sent = 0, recv = 0, micLvl = 0, hearLvl = 0, route = "?";
        let vLoss = 0, vRtt = 0;
        let up = "", down = "";
        const rep = await pc.getStats();
        const byId = new Map<string, any>();
        rep.forEach((r) => byId.set(r.id, r));
        rep.forEach((r: any) => {
          if (r.type === "outbound-rtp" && r.kind === "audio") sent += r.bytesSent ?? 0;
          if (r.type === "inbound-rtp" && r.kind === "audio") { recv += r.bytesReceived ?? 0; hearLvl = Math.max(hearLvl, r.audioLevel ?? 0); }
          if (r.type === "remote-inbound-rtp" && r.kind === "video") { vLoss = Math.max(vLoss, r.fractionLost ?? 0); vRtt = Math.max(vRtt, r.roundTripTime ?? 0); }
          if (r.type === "outbound-rtp" && r.kind === "video" && r.frameHeight) up = `${Math.min(r.frameWidth, r.frameHeight)}p ${Math.round(r.framesPerSecond ?? 0)}fps ${String(byId.get(r.codecId)?.mimeType ?? "").replace("video/", "")}`;
          if (r.type === "inbound-rtp" && r.kind === "video" && r.frameHeight) down = `${Math.min(r.frameWidth, r.frameHeight)}p ${Math.round(r.framesPerSecond ?? 0)}fps`;
          if (r.type === "media-source" && r.kind === "audio") micLvl = Math.max(micLvl, r.audioLevel ?? 0);
          if (r.type === "candidate-pair" && (r.selected || (r.nominated && r.state === "succeeded"))) {
            const l = byId.get(r.localCandidateId)?.candidateType;
            const rm = byId.get(r.remoteCandidateId)?.candidateType;
            if (l || rm) route = l === "relay" || rm === "relay" ? "relay" : "direct";
          }
        });
        // Adaptive video: lower the quality first; pause the camera only if even the lowest step can't get through
        const isRelay = route === "relay";
        if (isRelay !== relay.current) { relay.current = isRelay; tuneVideo(pc, tier.current, isRelay); }
        const vt = streamRef.current?.getVideoTracks()[0];
        if (infoRef.current?.video && phaseRef.current === "active" && vt?.enabled) {
          const bad = vLoss > 0.06 || vRtt > 0.6;
          weak.current = bad ? weak.current + 1 : 0;
          good.current = !bad && vLoss < 0.02 && vRtt < 0.35 ? good.current + 1 : 0;
          if (weak.current >= 4 && tier.current < TIERS.length - 1) {
            weak.current = 0; tier.current += 1; tuneVideo(pc, tier.current, relay.current);
          } else if (weak.current >= 6 && (vLoss > 0.12 || vRtt > 1.0)) {
            weak.current = 0; vt.enabled = false; setCamOff(true); flash("Weak network: your video is paused. Tap Camera to retry.");
          } else if (good.current >= 12 && tier.current > 0) {
            good.current = 0; tier.current -= 1; tuneVideo(pc, tier.current, relay.current);
          }
        }
        // keep the loudest level of the last ~4 seconds so a pause in speech doesn't read as "silent"
        const now = Date.now();
        if (now - peak.current.t > 4000) peak.current = { mic: 0, hear: 0, t: now };
        peak.current.mic = Math.max(peak.current.mic, micLvl);
        peak.current.hear = Math.max(peak.current.hear, hearLvl);
        setStats({ sent: Math.round(sent / 1024), recv: Math.round(recv / 1024), remote: gotRemote.current, micLvl: peak.current.mic, hearLvl: peak.current.hear, route, video: up || down ? `↑ ${up || "–"} · ↓ ${down || "–"} · ${route}` : "" });
        if (audioRef.current && audioRef.current.paused && gotRemote.current) setNeedsTap(true);
      } catch { /* ignore */ }
    }, 1000);
    return () => clearInterval(id);
  }, [phase]);

  // Safety: release mic if the provider goes away
  useEffect(() => () => cleanup(), [cleanup]);

  const name = info?.peerName ?? "";
  const status =
    phase === "calling" ? "Calling…" :
    phase === "incoming" ? (info?.video ? "Incoming video call" : "Incoming voice call") :
    phase === "connecting" ? "Connecting…" :
    phase === "active" ? fmt(seconds) : "";

  return (
    <CallContext.Provider value={{ phase, startCall }}>
      {children}
      <audio ref={audioRef} autoPlay playsInline />
      {notice && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[95] px-4 py-2 rounded-full text-sm font-medium bg-foreground text-background shadow-lg anim-pop">
          {notice}
        </div>
      )}
      {phase !== "idle" && phase !== "incoming" && info?.video && (
        <div className="fixed inset-0 z-[90] bg-black text-white anim-page overflow-hidden">
          {/* big picture: the other person (or me, if swapped) */}
          <VideoEl stream={swapped ? localStream : remoteStream} mirror={swapped && facingRef.current === "user"}
            className={`absolute inset-0 w-full h-full object-cover transition-[filter] duration-300 ${(swapped ? veil : remoteVeil) ? "blur-2xl" : ""}`} />
          {!(swapped ? localStream : remoteStream) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" style={{ background: "linear-gradient(180deg, #1f2937 0%, #0b1220 100%)" }}>
              <div className="w-24 h-24 rounded-full flex items-center justify-center text-4xl font-bold text-primary-foreground" style={{ background: "var(--color-primary)" }}>
                {(name[0] ?? "?").toUpperCase()}
              </div>
              <p className="text-sm opacity-80">{phase === "active" ? "Waiting for their video…" : status}</p>
            </div>
          )}
          <div className="absolute top-0 inset-x-0 px-4 pt-6 pb-10 flex items-start justify-between" style={{ background: "linear-gradient(180deg, rgba(0,0,0,.55), transparent)" }}>
            <div>
              <h2 className="text-lg font-semibold">{name}</h2>
              <p className="text-xs opacity-80">{status}</p>
              {stats?.video && <p className="text-[10px] opacity-60">{stats.video}</p>}
            </div>
            <button onClick={toggleVeil} className="px-3 py-1.5 rounded-full bg-white/15 backdrop-blur text-xs font-medium press">
              {veil ? "Show my face" : "Hide my face"}
            </button>
          </div>
          {/* small picture: tap to swap */}
          <button onClick={() => setSwapped((v) => !v)} className="absolute right-3 top-24 w-24 h-36 rounded-2xl overflow-hidden border border-white/30 shadow-xl bg-black press" aria-label="Swap video">
            <VideoEl stream={swapped ? remoteStream : localStream} mirror={!swapped && facingRef.current === "user"}
              className={`w-full h-full object-cover ${(swapped ? remoteVeil : veil) ? "blur-xl" : ""} ${!swapped && camOff ? "opacity-0" : ""}`} />
            {!swapped && camOff && <span className="absolute inset-0 flex items-center justify-center text-[11px] opacity-80">Camera off</span>}
          </button>
          {phase === "active" && gotRemote.current && !needsTap && (
            <button onClick={toggleAlt} className="absolute top-24 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-white/15 backdrop-blur text-xs font-medium press">
              {altAudio ? "Sound mode B (tap to switch back)" : "No sound? Tap here"}
            </button>
          )}
          {needsTap && (
            <button onClick={playRemote} className="absolute top-40 left-1/2 -translate-x-1/2 px-5 py-2 rounded-full bg-white text-black text-sm font-semibold press">
              Tap to turn on sound
            </button>
          )}
          <div className="absolute bottom-0 inset-x-0 pb-10 pt-16 flex gap-5 justify-center items-end" style={{ background: "linear-gradient(0deg, rgba(0,0,0,.6), transparent)" }}>
            <CallBtn color={muted ? "#f8fafc" : "#334155"} dark={muted} label={muted ? "Unmute" : "Mute"} onClick={toggleMute}><MicIcon off={muted} /></CallBtn>
            <CallBtn color={camOff ? "#f8fafc" : "#334155"} dark={camOff} label={camOff ? "Camera on" : "Camera off"} onClick={toggleCam}><CamIcon off={camOff} /></CallBtn>
            <CallBtn color="#334155" label="Flip" onClick={() => void flipCam()}><FlipIcon /></CallBtn>
            <CallBtn color="#ef4444" label="End" onClick={hangup}><PhoneDown /></CallBtn>
          </div>
        </div>
      )}
      {phase !== "idle" && !(info?.video && phase !== "incoming") && (
        <div className="fixed inset-0 z-[90] flex flex-col items-center justify-between py-16 px-6 text-white anim-page"
          style={{ background: "linear-gradient(180deg, #1f2937 0%, #0b1220 100%)" }}>
          <div className="flex flex-col items-center gap-3 mt-10">
            <div className={`w-28 h-28 rounded-full flex items-center justify-center text-5xl font-bold text-primary-foreground ${phase === "calling" || phase === "incoming" ? "animate-pulse" : ""}`}
              style={{ background: "var(--color-primary)" }}>
              {(name[0] ?? "?").toUpperCase()}
            </div>
            <h2 className="text-2xl font-semibold mt-2">{name}</h2>
            <p className="text-sm opacity-80">{status}</p>
            {needsTap && (
              <button onClick={playRemote} className="mt-3 px-5 py-2 rounded-full bg-white text-black text-sm font-semibold press">
                Tap to turn on sound
              </button>
            )}
            {phase === "active" && gotRemote.current && !needsTap && (
              <button onClick={toggleAlt} className="mt-3 px-4 py-1.5 rounded-full bg-white/15 text-white text-xs font-medium press">
                {altAudio ? "Sound mode: B (tap to switch back)" : "No sound? Tap here"}
              </button>
            )}
            {stats && (
              <p className="mt-2 text-[11px] opacity-60 text-center leading-relaxed">
                sent {stats.sent} KB · got {stats.recv} KB · {stats.route}<br />
                my mic {stats.micLvl > 0.01 ? "OK" : "silent"} · their voice {stats.hearLvl > 0.01 ? "OK" : "silent"}
              </p>
            )}
          </div>

          {phase === "incoming" ? (
            <div className="flex gap-16 mb-6">
              <CallBtn color="#ef4444" label="Decline" onClick={() => void decline()}><PhoneDown /></CallBtn>
              <CallBtn color="#22c55e" label="Accept" onClick={() => void accept()}><PhoneUp /></CallBtn>
            </div>
          ) : (
            <div className="flex gap-10 mb-6 items-end">
              <CallBtn color={muted ? "#f8fafc" : "#334155"} dark={muted} label={muted ? "Unmute" : "Mute"} onClick={toggleMute}><MicIcon off={muted} /></CallBtn>
              <CallBtn color="#ef4444" label="End" onClick={hangup}><PhoneDown /></CallBtn>
            </div>
          )}
        </div>
      )}
    </CallContext.Provider>
  );
}

function CallBtn({ children, color, label, onClick, dark }: { children: ReactNode; color: string; label: string; onClick: () => void; dark?: boolean }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-2 press" aria-label={label}>
      <span className="w-16 h-16 rounded-full flex items-center justify-center shadow-lg" style={{ background: color, color: dark ? "#0f172a" : "#fff" }}>{children}</span>
      <span className="text-xs opacity-80">{label}</span>
    </button>
  );
}
const ic = { width: 28, height: 28, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const PHONE = "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z";
const PhoneUp = () => <svg {...ic}><path d={PHONE} /></svg>;
const PhoneDown = () => <svg {...ic} style={{ transform: "rotate(135deg)" }}><path d={PHONE} /></svg>;
const MicIcon = ({ off }: { off: boolean }) => (
  <svg {...ic}><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4" />{off && <path d="M3 3l18 18" />}</svg>
);

function VideoEl({ stream, mirror, className }: { stream: MediaStream | null; mirror?: boolean; className?: string }) {
  return (
    <video
      ref={(el) => {
        if (el && el.srcObject !== stream) {
          el.srcObject = stream;
          if (stream) void el.play().catch(() => {});
        }
      }}
      autoPlay playsInline muted className={className} // sound comes from the <audio> element; a second copy here would echo
      style={mirror ? { transform: "scaleX(-1)" } : undefined}
    />
  );
}
const CamIcon = ({ off }: { off: boolean }) => (
  <svg {...ic}><path d="m22 8-6 4 6 4V8Z" /><rect x="2" y="6" width="14" height="12" rx="2" />{off && <path d="M3 3l18 18" />}</svg>
);
const FlipIcon = () => (
  <svg {...ic}><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5" /></svg>
);
