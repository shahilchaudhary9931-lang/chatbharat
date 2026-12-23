import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { readPrivacy } from "@/lib/privacy-store";
import { tick } from "@/lib/feedback";

/** Mutual-Tap Echo: both people open the same 1-to-1 thread within this window. */
export const ECHO_WINDOW_MS = 30_000;
/** How long the pill stays before fading out. */
export const ECHO_SHOW_MS = 12_000;
/** Minimum gap between two echoes of the same thread in one session. */
export const ECHO_COOLDOWN_MS = 120_000;
const FADE_MS = 400;

interface EchoState { since: number }

/** Pure rule (unit-tested): the peer is present and opened the thread within the window of when I did. */
export function isEchoMatch(mineSince: number | null, peer: EchoState[] | undefined, windowMs = ECHO_WINDOW_MS): boolean {
  if (mineSince == null || !peer?.length) return false;
  const peerSince = Math.max(...peer.map((p) => Number(p.since) || 0));
  return peerSince > 0 && Math.abs(peerSince - mineSince) <= windowMs;
}

/** Echo only runs if I allow it: Privacy > "Echo / Sync check" on, and I'm not hiding my presence entirely. */
export function echoAllowed(): boolean {
  const p = readPrivacy();
  return p.echo !== false && p.lastSeen !== "nobody";
}

const lastShown = new Map<string, number>(); // thread -> time of last echo (per session)

export interface EchoOptions {
  me: string | undefined;
  peerId: string;
  /** false while the chat is loading / blocked */
  enabled: boolean;
  /** changes whenever a new message arrives -> the pill fades out right away */
  activityKey?: string | null;
}

/**
 * Ephemeral presence on the private channel `chat_echo:<threadId>` (no DB, no polling).
 * While this thread is open AND visible I announce `{ since }`; when the other person is announcing too and
 * both `since` values are within 30 s, the pill shows for ~12 s. One-sided opens show nothing.
 */
export function useEchoPresence({ me, peerId, enabled, activityKey }: EchoOptions) {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const fadeRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!me || !peerId || me === peerId || !enabled || !echoAllowed()) return;
    const thread = [me, peerId].sort().join(":");
    // private channel: Realtime checks the RLS policy from SQL 27, so only these two people can join
    const ch = supabase.channel(`chat_echo:${thread}`, { config: { private: true, presence: { key: me } } });

    let joinedAt: number | null = null;
    let matched = false;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    let unmountTimer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;

    const fadeOut = () => {
      clearTimeout(hideTimer);
      setVisible(false);
      clearTimeout(unmountTimer);
      unmountTimer = setTimeout(() => alive && setMounted(false), FADE_MS);
    };
    fadeRef.current = fadeOut;

    const show = () => {
      const now = Date.now();
      if (now - (lastShown.get(thread) ?? 0) < ECHO_COOLDOWN_MS) return;
      lastShown.set(thread, now);
      clearTimeout(unmountTimer);
      setMounted(true);
      requestAnimationFrame(() => alive && setVisible(true)); // next frame so the fade-in animates
      tick();
      clearTimeout(hideTimer);
      hideTimer = setTimeout(fadeOut, ECHO_SHOW_MS);
    };

    const evaluate = () => {
      const state = ch.presenceState() as unknown as Record<string, EchoState[]>;
      const ok = isEchoMatch(joinedAt, state[peerId]);
      if (ok && !matched) { matched = true; show(); }
      else if (!ok) matched = false;
    };

    const join = () => {
      if (document.hidden || !echoAllowed() || joinedAt != null) return;
      joinedAt = Date.now();
      void ch.track({ since: joinedAt });
    };
    const leave = () => {
      if (joinedAt == null) return;
      joinedAt = null;
      matched = false;
      void ch.untrack();
      fadeOut();
    };
    const onVisibility = () => (document.hidden ? leave() : join());

    ch.on("presence", { event: "sync" }, evaluate).subscribe((status) => {
      if (status === "SUBSCRIBED") join();
    });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);

    return () => {
      alive = false;
      clearTimeout(hideTimer);
      clearTimeout(unmountTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      fadeRef.current = () => {};
      void supabase.removeChannel(ch); // also drops my presence
      setVisible(false);
      setMounted(false);
    };
  }, [me, peerId, enabled]);

  // a new message arrived -> get out of the way
  const prevKey = useRef(activityKey);
  useEffect(() => {
    if (prevKey.current !== activityKey) {
      prevKey.current = activityKey;
      fadeRef.current();
    }
  }, [activityKey]);

  return { mounted, visible };
}
